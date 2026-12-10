/** The `postMessage` contract between the web shell and the editor frames it hosts. */

/** Protocol tag carried by every message, versioned in the string. */
export const FRAME_PROTOCOL = 'samugen.shell.frame.v1'

/** Query parameter naming the frame, set by the shell on the iframe URL. */
export const FRAME_ID_PARAM = 'shellFrame'

/** Shell → frame. */
export type ShellToFrameMessage =
  | {
      protocol: typeof FRAME_PROTOCOL
      /** "Would closing you lose work?" Answered with `close-check-result`. */
      kind: 'close-check'
      requestId: string
    }
  | {
      protocol: typeof FRAME_PROTOCOL
      /** "Save now, then tell me how it went." Answered with `close-save-result`. */
      kind: 'close-save'
      requestId: string
    }
  | {
      protocol: typeof FRAME_PROTOCOL
      /**
       * "Run this document tool and hand back its output." The name/input pair is
       * the same one `ai/tools.ts` executes for the in-frame agent, so the host
       * reaches the document through exactly the tools the model uses.
       * Answered with `tool-result`.
       */
      kind: 'tool-call'
      requestId: string
      call: { name: string; input: unknown }
    }

/** Frame → shell. */
export type FrameToShellMessage =
  | {
      protocol: typeof FRAME_PROTOCOL
      /** Sent once, when the frame's protocol client is installed. */
      kind: 'ready'
      frameId: string
    }
  | {
      protocol: typeof FRAME_PROTOCOL
      kind: 'close-check-result'
      frameId: string
      requestId: string
      dirty: boolean
    }
  | {
      protocol: typeof FRAME_PROTOCOL
      kind: 'close-save-result'
      frameId: string
      requestId: string
      ok: boolean
    }
  | {
      protocol: typeof FRAME_PROTOCOL
      kind: 'tool-result'
      frameId: string
      requestId: string
      /** False when the tool reported an error; `output` then carries the message. */
      ok: boolean
      output: string
    }
  | {
      protocol: typeof FRAME_PROTOCOL
      /**
       * The document changed. Fire-and-forget and deliberately payload-free: it
       * tells a host that persists documents itself when to come and fetch the
       * bytes, without putting a document on every keystroke.
       */
      kind: 'document-changed'
      frameId: string
    }
  | {
      protocol: typeof FRAME_PROTOCOL
      /**
       * "Give me the whole window, or give it back." A frame cannot resize the
       * element it sits in, so the control lives in its ribbon and the decision
       * stays with the host. Fire-and-forget; the host reports the result back
       * by telling the frame what state it ended up in.
       */
      kind: 'expand-request'
      frameId: string
    }
  | {
      protocol: typeof FRAME_PROTOCOL
      /** The user picked a menu item the host owns (e.g. `create-template`). Fire-and-forget. */
      kind: 'host-action'
      frameId: string
      action: string
      /** The item's box in frame-viewport coordinates, when the host should anchor its UI to it. */
      rect?: { left: number; top: number; width: number; height: number }
    }
  | {
      protocol: typeof FRAME_PROTOCOL
      /**
       * The user picked an AI action from the frame's selection menu. The frame
       * remembers which range was selected; the host runs the generation and
       * applies the result back through `host:apply_at_selection`. `rect` is the
       * selection's bounding box in frame-viewport coordinates, so the host can
       * anchor its UI to it.
       */
      kind: 'selection-action'
      frameId: string
      action: string
      text: string
      /** A free-form instruction typed into the menu, when the user gave one. */
      instruction?: string
      rect: { left: number; top: number; width: number; height: number }
    }
  | {
      protocol: typeof FRAME_PROTOCOL
      /** The user opened a file only the host can convert (a PDF). Fire-and-forget. */
      kind: 'open-file'
      frameId: string
      name: string
      bytes: ArrayBuffer
    }

/** The parts of a `MessageEvent` the validators read. */
export interface FrameMessageLike {
  origin: string
  data: unknown
}

/** Is this message from our own origin? */
function originAllowed(origin: string, expectedOrigin: string): boolean {
  return origin !== 'null' && origin === expectedOrigin
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function tagged(data: unknown): data is Record<string, unknown> {
  return isRecord(data) && data.protocol === FRAME_PROTOCOL
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

/** Validate a message the shell received from a frame. `null` if it is not one. */
export function parseFrameToShell(
  event: FrameMessageLike,
  expectedOrigin: string,
): FrameToShellMessage | null {
  if (!originAllowed(event.origin, expectedOrigin)) return null
  const data = event.data
  if (!tagged(data)) return null
  if (!isNonEmptyString(data.frameId)) return null
  switch (data.kind) {
    case 'ready':
      return { protocol: FRAME_PROTOCOL, kind: 'ready', frameId: data.frameId }
    case 'document-changed':
      return { protocol: FRAME_PROTOCOL, kind: 'document-changed', frameId: data.frameId }
    case 'expand-request':
      return { protocol: FRAME_PROTOCOL, kind: 'expand-request', frameId: data.frameId }
    case 'host-action': {
      if (!isNonEmptyString(data.action)) return null
      const rect = data.rect as Record<string, unknown> | undefined
      const box =
        isRecord(rect) &&
        typeof rect.left === 'number' &&
        typeof rect.top === 'number' &&
        typeof rect.width === 'number' &&
        typeof rect.height === 'number'
          ? { rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height } }
          : {}
      return {
        protocol: FRAME_PROTOCOL,
        kind: 'host-action',
        frameId: data.frameId,
        action: data.action,
        ...box,
      }
    }
    case 'selection-action': {
      if (!isNonEmptyString(data.action) || typeof data.text !== 'string') return null
      const rect = data.rect as Record<string, unknown> | undefined
      if (
        !isRecord(rect) ||
        typeof rect.left !== 'number' ||
        typeof rect.top !== 'number' ||
        typeof rect.width !== 'number' ||
        typeof rect.height !== 'number'
      ) {
        return null
      }
      return {
        protocol: FRAME_PROTOCOL,
        kind: 'selection-action',
        frameId: data.frameId,
        action: data.action,
        text: data.text,
        ...(isNonEmptyString(data.instruction) ? { instruction: data.instruction } : {}),
        rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      }
    }
    case 'open-file':
      if (!isNonEmptyString(data.name) || !(data.bytes instanceof ArrayBuffer)) return null
      return {
        protocol: FRAME_PROTOCOL,
        kind: 'open-file',
        frameId: data.frameId,
        name: data.name,
        bytes: data.bytes,
      }
    case 'close-check-result':
      if (!isNonEmptyString(data.requestId) || typeof data.dirty !== 'boolean') return null
      return {
        protocol: FRAME_PROTOCOL,
        kind: 'close-check-result',
        frameId: data.frameId,
        requestId: data.requestId,
        dirty: data.dirty,
      }
    case 'close-save-result':
      if (!isNonEmptyString(data.requestId) || typeof data.ok !== 'boolean') return null
      return {
        protocol: FRAME_PROTOCOL,
        kind: 'close-save-result',
        frameId: data.frameId,
        requestId: data.requestId,
        ok: data.ok,
      }
    case 'tool-result':
      if (!isNonEmptyString(data.requestId) || typeof data.ok !== 'boolean') return null
      if (typeof data.output !== 'string') return null
      return {
        protocol: FRAME_PROTOCOL,
        kind: 'tool-result',
        frameId: data.frameId,
        requestId: data.requestId,
        ok: data.ok,
        output: data.output,
      }
    default:
      return null
  }
}

/** Validate a message a frame received from the shell. `null` if it is not one. */
export function parseShellToFrame(
  event: FrameMessageLike,
  expectedOrigin: string,
): ShellToFrameMessage | null {
  if (!originAllowed(event.origin, expectedOrigin)) return null
  const data = event.data
  if (!tagged(data)) return null
  if (!isNonEmptyString(data.requestId)) return null
  switch (data.kind) {
    case 'close-check':
      return { protocol: FRAME_PROTOCOL, kind: 'close-check', requestId: data.requestId }
    case 'close-save':
      return { protocol: FRAME_PROTOCOL, kind: 'close-save', requestId: data.requestId }
    case 'tool-call': {
      const call = data.call
      if (!isRecord(call) || !isNonEmptyString(call.name)) return null
      return {
        protocol: FRAME_PROTOCOL,
        kind: 'tool-call',
        requestId: data.requestId,
        call: { name: call.name, input: call.input },
      }
    }
    default:
      return null
  }
}
