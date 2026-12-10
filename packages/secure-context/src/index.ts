import { sha256 as sha256Js, sha512 as sha512Js } from '@noble/hashes/sha2.js'

function subtle() {
  return globalThis.crypto?.subtle
}

/** A v4 UUID. `crypto.randomUUID` where available (HTTPS/localhost); otherwise built from
 *  `crypto.getRandomValues`, which works on plain HTTP too. */
export function randomId(): string {
  const webCrypto = globalThis.crypto
  if (typeof webCrypto?.randomUUID === 'function') return webCrypto.randomUUID()
  const bytes = new Uint8Array(16)
  webCrypto.getRandomValues(bytes)
  // Version 4, variant 1, per RFC 4122 — the same shape randomUUID returns.
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** SHA-256 digest of `bytes`. `crypto.subtle` where available, else a pure-JS fallback — same
 *  output either way. */
export async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  const sc = subtle()
  if (sc) return new Uint8Array(await sc.digest('SHA-256', bytes as unknown as BufferSource))
  return sha256Js(bytes)
}

/** Lowercase hex SHA-256 of `bytes`. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await sha256(bytes)
  let hex = ''
  for (const byte of digest) hex += byte.toString(16).padStart(2, '0')
  return hex
}

/** SHA-512 digest of `bytes`. `crypto.subtle` where available, else a pure-JS fallback — same
 *  output either way. */
export async function sha512(bytes: Uint8Array): Promise<Uint8Array> {
  const sc = subtle()
  if (sc) return new Uint8Array(await sc.digest('SHA-512', bytes as unknown as BufferSource))
  return sha512Js(bytes)
}
