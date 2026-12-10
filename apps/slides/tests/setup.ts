// Node >= 25 defines its own global `localStorage`, which is undefined unless Node runs with
// --localstorage-file. Vitest's jsdom environment does not override globals Node already defines,
// so tests would see Node's missing storage instead of jsdom's. Install an in-memory Storage
// when that happens; on older Node, jsdom's storage is used as is.
if (!globalThis.localStorage) {
  const data = new Map<string, string>()
  const storage: Storage = {
    get length() {
      return data.size
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(String(key)) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => {
      data.delete(String(key))
    },
    setItem: (key, value) => {
      data.set(String(key), String(value))
    },
  }
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
    writable: true,
  })
}
