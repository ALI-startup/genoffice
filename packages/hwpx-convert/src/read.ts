/** `.hwpx` bytes → the restricted HTML fragment docs' editor imports. */
import { normalizeHwpxHtml, type BlockAlign } from './normalize'
import { readParagraphInfo } from './outline'

export interface HwpxImport {
  /** Restricted HTML fragment: `h1`–`h6`, `p`, `ul`/`ol`/`li`, inline marks, tables. */
  html: string
  /** Alignment per emitted top-level block; the fragment has nowhere to carry it. */
  align: BlockAlign
  /** Pictures the fragment cannot express, so the caller can report the loss. */
  droppedImages: number
}

/** Copy out a standalone `ArrayBuffer` for the reader. */
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

/**
 * The upstream reader skips pictures inside paragraph runs: neither its
 * structural-run filter nor `getBinaryData` looks at `hp:run > hp:pic > hc:img`.
 * Both do understand a direct `img` child, so lift each pic's `hc:img` onto the
 * run after parsing and the reader's own rendering picks it up.
 */
function liftRunPictures(node: unknown): void {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    node.forEach(liftRunPictures)
    return
  }
  const record = node as Record<string, unknown>
  for (const value of Object.values(record)) liftRunPictures(value)
  const pics = record.pic ?? record['hp:pic']
  const first = (Array.isArray(pics) ? pics[0] : pics) as Record<string, unknown> | undefined
  const img = first?.img ?? first?.['hc:img']
  if (img && !record.img && !record['hc:img']) record.img = img
}

function patchRunPictures(reader: unknown): void {
  const r = reader as { parseXml: (text: string) => unknown }
  const parse = r.parseXml.bind(r)
  r.parseXml = (text) => {
    const xml = parse(text)
    liftRunPictures(xml)
    return xml
  }
}

/** Read a `.hwpx` package. */
export async function hwpxToHtml(bytes: Uint8Array): Promise<HwpxImport> {
  const { HwpxReader } = await import('neoali-hwpxjs')
  const reader = new HwpxReader()
  patchRunPictures(reader)
  await reader.loadFromArrayBuffer(toArrayBuffer(bytes))
  // embedImages so the normaliser can count what it drops rather than see a
  // dangling reference; tableHeaderFirstRow so a leading header row arrives as
  // <th> and survives into the editor as a bold, shaded header row.
  const rendered = (
    await reader.extractHtml({ embedImages: true, tableHeaderFirstRow: true })
  ).replace(/data:application\/octet-stream;base64,(?=SUkq|TU0A)/g, 'data:image/tiff;base64,')

  // Role recovery is best-effort by contract: a package whose header or sections
  // will not parse still imports, just without headings and lists.
  const info = await readParagraphInfo(bytes)
  return normalizeHwpxHtml(rendered, info)
}
