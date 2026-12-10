/** Byte and text conversions, in the one form that works in both hosts. */
import { randomId, sha256Hex as secureSha256Hex } from '@samugen/secure-context'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

/** UTF-8 bytes of `text`. The replacement for `Buffer.from(text, 'utf8')`. */
export function utf8Bytes(text: string): Uint8Array {
  return new Uint8Array(encoder.encode(text))
}

/** `bytes` decoded as UTF-8. The replacement for `Buffer.from(bytes).toString('utf8')`. */
export function utf8Text(bytes: Uint8Array): string {
  return decoder.decode(bytes)
}

/** Concatenate byte runs. */
export function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0
  for (const part of parts) total += part.byteLength
  const out = new Uint8Array(total)
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.byteLength
  }
  return out
}

/** Decode standard base64 to bytes. */
export function base64Bytes(base64: string): Uint8Array {
  const binary = atob(base64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

/** Encode bytes as standard base64. */
export function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000
  let binary = ''
  for (let at = 0; at < bytes.length; at += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(at, at + CHUNK))
  }
  return btoa(binary)
}

/** Lowercase hex sha256 of `bytes`. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  // The view itself, not a copy of its bytes: `digest` hashes exactly the range the view covers, so
  // a JSZip view onto a larger pooled buffer is already safe.
  return secureSha256Hex(bytes)
}

/** A GUID for a new part or section. */
export function randomGuid(): string {
  return randomId()
}
