/** Builds pdf's platform for a browser, from a `WebDocumentStore`. */
import { extractPagesBytes, insertPdfBytes, savePdf } from '@samugen/pdf-edit'
import type { AiPort, LanguagePort } from '@samugen/platform'
import type { FrameChildLink, WebDocumentStore, WebWindowSlice } from '@samugen/platform-web'
import type {
  ExportImagesResult,
  ExtractPagesResult,
  InsertPdfResult,
  SavePdfResult,
} from '../shared/ipc'
import type { PdfFilePort, PdfPlatform, PdfWindowPort } from './platform'

export interface WebPdfPlatformDeps {
  store: WebDocumentStore
  language: LanguagePort
  ai: AiPort
  /** The dirty-state / close-guard slice; the Save As trio is added below. */
  window: WebWindowSlice
  /**
   * The web shell's frame link when this page is a tab of its strip, `null` when it is a standalone
   * browser tab.
   */
  frame?: FrameChildLink | null
}

/** pdf's document surface over the File System Access API. */
export function createWebPdfFilePort(store: WebDocumentStore): PdfFilePort {
  // Documents a host handed over as bytes: no handle to read or write, so they live here
  // under refs of our own. Everything that reads or writes a ref goes through these two.
  const hosted = new Map<string, Uint8Array>()
  const readBytes = async (ref: string): Promise<Uint8Array> => hosted.get(ref) ?? store.read(ref)
  const writeBytes = async (ref: string, bytes: Uint8Array): Promise<void> => {
    if (hosted.has(ref)) hosted.set(ref, bytes)
    else await store.write(ref, bytes)
  }

  return {
    /**
     * Always null, and honestly so: "pending" means a host queued a document into this view when it
     * created it.
     */
    consumePending: async () => null,

    openDocument: async () => {
      const picked = await store.open()
      // A browser handle exposes no path, so `location` is omitted rather than
      // invented — the field is optional for exactly this host.
      return picked ? { ref: picked.ref, name: picked.name } : null
    },

    readFile: async (ref) => toArrayBuffer(await readBytes(ref)),

    openBytes: async (bytes, name) => {
      const ref = `hosted:${Date.now()}:${name}`
      hosted.set(ref, bytes)
      return { ref, name }
    },

    save: ({ ref, target, ...edits }): Promise<SavePdfResult> =>
      attempt(async () => {
        // Save As reads the source and writes somewhere else; an in-place save reads and writes the
        // same document.
        const io = {
          read: () => readBytes(ref),
          write: (bytes: Uint8Array) =>
            target === undefined ? writeBytes(ref, bytes) : store.write(target, bytes),
        }
        await savePdf(io, edits)
        return { ok: true } as const
      }),

    saveCopy: ({ ref, suggestedName, ...edits }): Promise<ExtractPagesResult> =>
      attempt(async () => {
        // The edits are applied in memory only: the source is read, never written back.
        let copy: Uint8Array | null = null
        await savePdf(
          { read: () => readBytes(ref), write: async (bytes) => void (copy = bytes) },
          edits,
        )
        const savedAs = copy === null ? null : await store.saveBytesAs(suggestedName, copy)
        return savedAs === null
          ? ({ ok: true, canceled: true } as const)
          : ({ ok: true, savedPath: savedAs } as const)
      }),

    // Same in-memory pass as saveCopy, handed back instead of saved: a frame host sends
    // these to its agent as the "current" document.
    currentBytes: async ({ ref, ...edits }) => {
      let copy: Uint8Array | null = null
      await savePdf(
        { read: () => readBytes(ref), write: async (bytes) => void (copy = bytes) },
        edits,
      )
      return copy
    },

    extractPages: ({ ref, pages, suggestedName }): Promise<ExtractPagesResult> =>
      attempt(async () => {
        const extracted = await extractPagesBytes(await readBytes(ref), pages)
        const savedAs = await store.saveBytesAs(suggestedName, extracted)
        return savedAs === null
          ? ({ ok: true, canceled: true } as const)
          : ({ ok: true, savedPath: savedAs } as const)
      }),

    insertPdf: ({ ref, afterPageIndex }): Promise<InsertPdfResult> =>
      attempt(async () => {
        const other = await store.pickBytes()
        if (other === null) return { ok: true, canceled: true } as const
        const { merged, count } = await insertPdfBytes(await readBytes(ref), other, afterPageIndex)
        // Electron writes the merge back immediately, and so does this: the
        // renderer reloads from the document straight after.
        await writeBytes(ref, merged)
        return { ok: true, insertedCount: count } as const
      }),

    exportImages: ({ images, pageNumbers, baseName }): Promise<ExportImagesResult> =>
      attempt(async () => {
        const directory = await store.pickDirectory()
        if (directory === null) return { ok: true, canceled: true } as const
        for (const [index, base64] of images.entries()) {
          const page = pageNumbers[index] ?? index + 1
          await directory.writeFile(`${baseName}-${page}.png`, fromBase64(base64))
        }
        return { ok: true, savedDir: directory.name, count: images.length } as const
      }),
  }
}

/**
 * The window surface. Two of the three Save As members are event sources this host never emits for,
 * which is the same honest arrangement @samugen/platform-web's `createWebWindowPort` documents for
 * the close guard: the Save As request comes from the shell's menu, and there is no shell.
 */
export function createWebPdfWindowPort(
  slice: WebWindowSlice,
  store: WebDocumentStore,
  frame: FrameChildLink | null = null,
): PdfWindowPort {
  return {
    ...slice,
    ...(frame !== null
      ? {
          onToolCall: (run: Parameters<FrameChildLink['onToolCall']>[0]) => frame.onToolCall(run),
          notifyDocumentChanged: () => frame.notifyDocumentChanged(),
          requestExpand: () => frame.requestExpand(),
          requestHostAction: (action: string) => frame.requestHostAction(action),
        }
      : {}),
    onSaveAsRequest: () => () => {
      // Subscribing is legitimate; being called back never happens here.
    },
    reportSaveAsResult: (ok: boolean) => {
      console.warn(
        `[pdf] Save As result (${ok}) reported, but this host never issues a Save As request. ` +
          `Something is calling the reply half of the handshake directly.`,
      )
    },
    onSaveAsFlow: (handler) => store.onDialog(handler),
  }
}

export function createWebPdfPlatform(deps: WebPdfPlatformDeps): PdfPlatform {
  return {
    language: deps.language,
    ai: deps.ai,
    window: createWebPdfWindowPort(deps.window, deps.store, deps.frame ?? null),
    file: createWebPdfFilePort(deps.store),
  }
}

/** Turn a thrown failure into the `{ ok: false, error }` shape these channels use. */
async function attempt<T extends { ok: true }>(
  run: () => Promise<T>,
): Promise<T | { ok: false; error: string }> {
  try {
    return await run()
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * `readFile` is declared as returning an `ArrayBuffer` because that is what the Electron IPC
 * channel hands back.
 */
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

/** The renderer rasterizes pages to base64 PNG (that is what the channel carries); a browser writes bytes. */
function fromBase64(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}
