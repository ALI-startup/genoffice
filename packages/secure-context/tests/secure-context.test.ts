import { afterEach, describe, expect, it } from 'vitest'

/** `crypto.subtle` as Node's global `crypto` actually has it; restored after each test that removes it. */
const realSubtle = globalThis.crypto.subtle
const realRandomUUID = globalThis.crypto.randomUUID

function removeSubtle(): void {
  Reflect.deleteProperty(globalThis.crypto, 'subtle')
}

function removeRandomUUID(): void {
  Reflect.deleteProperty(globalThis.crypto, 'randomUUID')
}

afterEach(() => {
  Object.defineProperty(globalThis.crypto, 'subtle', {
    value: realSubtle,
    writable: true,
    configurable: true,
  })
  Object.defineProperty(globalThis.crypto, 'randomUUID', {
    value: realRandomUUID,
    writable: true,
    configurable: true,
  })
})

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

// SHA-256("abc") and SHA-512("abc"), per the standard NIST test vectors.
const SHA256_ABC = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
const SHA512_ABC =
  'ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39' +
  'a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f'

describe('randomId', () => {
  it('matches UUID v4 shape with crypto.randomUUID present', async () => {
    const { randomId } = await import('../src/index')
    expect(randomId()).toMatch(UUID_V4)
  })

  it('matches UUID v4 shape with crypto.randomUUID absent (HTTP fallback)', async () => {
    removeRandomUUID()
    const { randomId } = await import('../src/index')
    expect(randomId()).toMatch(UUID_V4)
  })
})

describe('sha256Hex', () => {
  it('matches the known test vector with crypto.subtle present', async () => {
    const { sha256Hex } = await import('../src/index')
    const bytes = new TextEncoder().encode('abc')
    expect(await sha256Hex(bytes)).toBe(SHA256_ABC)
  })

  it('matches the known test vector with crypto.subtle absent (JS fallback)', async () => {
    removeSubtle()
    const { sha256Hex } = await import('../src/index')
    const bytes = new TextEncoder().encode('abc')
    expect(await sha256Hex(bytes)).toBe(SHA256_ABC)
  })
})

describe('sha512', () => {
  it('gives byte-identical hex with and without crypto.subtle', async () => {
    const { sha512 } = await import('../src/index')
    const bytes = new TextEncoder().encode('abc')

    const withSubtle = await sha512(bytes)
    removeSubtle()
    const withoutSubtle = await sha512(bytes)

    const hexOf = (digest: Uint8Array) =>
      [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('')

    expect(hexOf(withSubtle)).toBe(SHA512_ABC)
    expect(hexOf(withoutSubtle)).toBe(SHA512_ABC)
  })
})

describe('hasClipboard', () => {
  it('is true when navigator.clipboard is present', async () => {
    const original = globalThis.navigator
    Object.defineProperty(globalThis, 'navigator', {
      value: { clipboard: {} },
      writable: true,
      configurable: true,
    })
    const { hasClipboard } = await import('../src/clipboard')
    expect(hasClipboard()).toBe(true)
    Object.defineProperty(globalThis, 'navigator', {
      value: original,
      writable: true,
      configurable: true,
    })
  })

  it('is false when navigator.clipboard is absent', async () => {
    const original = globalThis.navigator
    Object.defineProperty(globalThis, 'navigator', {
      value: { clipboard: undefined },
      writable: true,
      configurable: true,
    })
    const { hasClipboard } = await import('../src/clipboard')
    expect(hasClipboard()).toBe(false)
    Object.defineProperty(globalThis, 'navigator', {
      value: original,
      writable: true,
      configurable: true,
    })
  })

  it('is false when navigator itself is undefined', async () => {
    const original = globalThis.navigator
    // @ts-expect-error -- simulating an environment with no navigator global at all.
    delete globalThis.navigator
    const { hasClipboard } = await import('../src/clipboard')
    expect(hasClipboard()).toBe(false)
    Object.defineProperty(globalThis, 'navigator', {
      value: original,
      writable: true,
      configurable: true,
    })
  })
})
