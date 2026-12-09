// @vitest-environment node
import { webcrypto } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { IDBDatabase, IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { activateBundle, loadActiveBundle, removeStoredBundles } from '../production/bundles'
import { REQUIRED_PATHS, verifyAsset, verifyManifest, type Asset, type SignedManifest } from '../production/integrity'
import { disableNetwork } from '../production/network'
import { activeBundle, activeVersion } from '../production/pointer'
import { TEST_PUBLIC_KEY_SPKI } from './trust'

const origin = 'https://verseabide.example'

class TestCache {
  entries = new Map<string, Response>()
  constructor(private readonly name: string, private readonly owner: TestCacheStorage) {}

  async match(key: string) {
    return this.entries.get(key)?.clone()
  }

  async put(key: string, response: Response) {
    if (this.name === this.owner.failOnPut) throw new DOMException('Storage full', 'QuotaExceededError')
    this.entries.set(key, response.clone())
  }
}

class TestCacheStorage {
  entries = new Map<string, TestCache>()
  failOnPut = ''

  async open(name: string) {
    let cache = this.entries.get(name)
    if (!cache) {
      cache = new TestCache(name, this)
      this.entries.set(name, cache)
    }
    return cache
  }

  async has(name: string) { return this.entries.has(name) }
  async keys() { return [...this.entries.keys()] }
  async delete(name: string) { return this.entries.delete(name) }
}

async function signingKey() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const publicKey = Buffer.from(await crypto.subtle.exportKey('spki', pair.publicKey)).toString('base64')
  return { pair, publicKey }
}

async function signed(version: string, pair: CryptoKeyPair, suffix = '') {
  const files = new Map<string, Uint8Array<ArrayBuffer>>()
  const assets: Asset[] = []
  for (const path of REQUIRED_PATHS) {
    const data = new TextEncoder().encode(`${version}:${path}:${suffix}`)
    const hash = Buffer.from(await crypto.subtle.digest('SHA-256', data)).toString('hex')
    const url = `${origin}/experimental/kokoro-tts/${version}/${path}`
    files.set(url, data)
    assets.push({ path, url, size: data.byteLength, sha256: hash })
  }
  const bytes = new TextEncoder().encode(JSON.stringify({ version, assets }))
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, bytes)
  return { manifest: { payload: Buffer.from(bytes).toString('base64'), signature: Buffer.from(signature).toString('base64') }, files, assets }
}

let storage: TestCacheStorage
let fetchAsset: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto)
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('navigator', {
    locks: {
      request: async (_name: string, options: LockOptions | (() => Promise<unknown>), operation?: () => Promise<unknown>) => {
        const callback = typeof options === 'function' ? options : operation
        if (!callback) throw new Error('Missing lock callback.')
        return callback()
      },
    },
  })
  storage = new TestCacheStorage()
  vi.stubGlobal('caches', storage)
  fetchAsset = vi.fn()
  vi.stubGlobal('fetch', fetchAsset)
})

describe('Stage 1 manifest and bundles', () => {
  it('blocks worker network APIs for the rest of the inference worker lifetime', () => {
    const names = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'WebTransport']
    const originals = new Map(names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]))
    Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: () => true })
    try {
      disableNetwork()
      expect(() => fetch('https://outside.example/')).toThrow('Network access is disabled')
      expect(() => new XMLHttpRequest()).toThrow('Network access is disabled')
      expect(() => new WebSocket('wss://outside.example/')).toThrow('Network access is disabled')
      expect(() => navigator.sendBeacon('https://outside.example/')).toThrow('Network access is disabled')
    } finally {
      Reflect.deleteProperty(navigator, 'sendBeacon')
      for (const [name, descriptor] of originals) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor)
        else Reflect.deleteProperty(globalThis, name)
      }
    }
  })

  it('accepts the checked-in test signature and rejects a modified payload before downloading', async () => {
    const fixture: SignedManifest = JSON.parse(await readFile(new URL('./signed-test-bundle.json', import.meta.url), 'utf8'))
    expect((await verifyManifest(fixture, TEST_PUBLIC_KEY_SPKI, origin)).version).toBe('stage2-test-v1')
    const update: SignedManifest = JSON.parse(await readFile(new URL('./signed-test-update.json', import.meta.url), 'utf8'))
    expect((await verifyManifest(update, TEST_PUBLIC_KEY_SPKI, origin)).version).toBe('stage2-test-v2')
    const bytes = Buffer.from(fixture.payload, 'base64')
    bytes[bytes.length - 2] ^= 1
    await expect(activateBundle({ ...fixture, payload: bytes.toString('base64') }, TEST_PUBLIC_KEY_SPKI, origin))
      .rejects.toThrow('Manifest signature verification failed')
    expect(fetchAsset).not.toHaveBeenCalled()
  })

  it('checks asset length and digest and rejects signed cross-origin asset URLs', async () => {
    const { pair, publicKey } = await signingKey()
    const test = await signed('one', pair)
    const asset = test.assets[0]
    const data = test.files.get(asset.url)
    if (!data) throw new Error('Test asset is missing.')
    await expect(verifyAsset(new Response(data), asset)).resolves.toBeInstanceOf(ArrayBuffer)
    await expect(verifyAsset(new Response('short'), asset)).rejects.toThrow('Incorrect size')
    const altered = new Uint8Array(data)
    altered[0] ^= 1
    await expect(verifyAsset(new Response(altered), asset)).rejects.toThrow('Hash mismatch')
    const payload = JSON.parse(Buffer.from(test.manifest.payload, 'base64').toString())
    payload.assets[0].url = 'https://outside.example/model'
    const bytes = new TextEncoder().encode(JSON.stringify(payload))
    const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, bytes)
    await expect(verifyManifest({ payload: Buffer.from(bytes).toString('base64'), signature: Buffer.from(signature).toString('base64') }, publicKey, origin))
      .rejects.toThrow('same-origin')
  })

  it('reports byte progress while verifying streamed asset chunks', async () => {
    const { pair } = await signingKey()
    const test = await signed('progress', pair)
    const asset = test.assets[0]
    const data = test.files.get(asset.url)!
    const progress: number[] = []
    let chunk = 0
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (chunk === 2) {
          controller.close()
          return
        }
        controller.enqueue(data.subarray(chunk * 2, chunk === 0 ? 2 : data.byteLength))
        chunk++
      },
    })
    await expect(verifyAsset(new Response(stream), asset, bytes => progress.push(bytes))).resolves.toBeInstanceOf(ArrayBuffer)
    expect(progress).toEqual([2, data.byteLength])
  })

  it('preserves the active bundle on partial download or quota failure, then activates a verified replacement', async () => {
    const { pair, publicKey } = await signingKey()
    const first = await signed('one', pair)
    const second = await signed('two', pair)
    const files = new Map([...first.files, ...second.files])
    fetchAsset.mockImplementation(async (url: string) => {
      const data = files.get(url)
      if (!data) throw new Error('Network interrupted')
      return new Response(data)
    })
    await activateBundle(first.manifest, publicKey, origin)
    expect(await activeVersion()).toBe('one')
    const missing = second.assets[4].url
    const original = files.get(missing)!
    files.delete(missing)
    await expect(activateBundle(second.manifest, publicKey, origin)).rejects.toThrow('Network interrupted')
    expect(await activeVersion()).toBe('one')
    expect((await loadActiveBundle(publicKey, origin)).bundle.version).toBe('one')
    files.set(missing, original)
    const corrupted = new Uint8Array(original)
    corrupted[0] ^= 1
    files.set(missing, corrupted)
    await expect(activateBundle(second.manifest, publicKey, origin)).rejects.toThrow('Hash mismatch')
    expect(await activeVersion()).toBe('one')
    files.set(missing, original)
    storage.failOnPut = 'verseabide-kokoro-bundle-two'
    await expect(activateBundle(second.manifest, publicKey, origin)).rejects.toMatchObject({ name: 'QuotaExceededError' })
    expect(await activeVersion()).toBe('one')
    expect(await storage.has('verseabide-kokoro-bundle-two')).toBe(false)
    storage.failOnPut = ''
    await activateBundle(second.manifest, publicKey, origin)
    expect(await activeVersion()).toBe('two')
    expect(await storage.has('verseabide-kokoro-bundle-one')).toBe(true)
    expect((await loadActiveBundle(publicKey, origin)).bundle.version).toBe('two')
  })

  it('leaves the old pointer and cache intact when the IndexedDB activation transaction aborts', async () => {
    const { pair, publicKey } = await signingKey()
    const first = await signed('one', pair)
    const second = await signed('two', pair)
    const files = new Map([...first.files, ...second.files])
    fetchAsset.mockImplementation(async (url: string) => {
      const data = files.get(url)
      if (!data) throw new Error('Test asset is missing.')
      return new Response(data)
    })

    await activateBundle(first.manifest, publicKey, origin)
    const transaction = IDBDatabase.prototype.transaction
    const spy = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (this: IDBDatabase, stores, mode, options) {
      const tx = transaction.call(this, stores, mode, options)
      if (mode === 'readwrite') queueMicrotask(() => tx.abort())
      return tx
    })
    await expect(activateBundle(second.manifest, publicKey, origin)).rejects.toThrow('Could not activate')
    spy.mockRestore()
    expect(await activeVersion()).toBe('one')
    expect(await storage.has('verseabide-kokoro-bundle-one')).toBe(true)
    expect(await storage.has('verseabide-kokoro-bundle-two')).toBe(false)
  })

  it('removes all stored Kokoro versions and metadata without touching unrelated caches', async () => {
    const { pair, publicKey } = await signingKey()
    const first = await signed('one', pair)
    fetchAsset.mockImplementation(async (url: string) => {
      const data = first.files.get(url)
      if (!data) throw new Error('Test asset is missing.')
      return new Response(data)
    })
    await activateBundle(first.manifest, publicKey, origin)
    await storage.open('unrelated-cache')
    await storage.open('verseabide-kokoro-staging-orphan')

    await removeStoredBundles()

    expect(await activeVersion()).toBeNull()
    expect(await storage.has('verseabide-kokoro-bundle-one')).toBe(false)
    expect(await storage.has('verseabide-kokoro-staging-orphan')).toBe(false)
    expect(await storage.has('unrelated-cache')).toBe(true)
  })

  it('cancels a replacement during download and retains the verified active bundle', async () => {
    const { pair, publicKey } = await signingKey()
    const first = await signed('one', pair)
    const second = await signed('two', pair)
    fetchAsset.mockImplementation(async (url: string) => {
      const data = first.files.get(url)
      if (!data) throw new Error('Test asset is missing.')
      return new Response(data)
    })
    await activateBundle(first.manifest, publicKey, origin)
    let downloadStarted!: () => void
    const started = new Promise<void>(resolve => { downloadStarted = resolve })
    fetchAsset.mockImplementation(async (_url: string, options: RequestInit) => {
      downloadStarted()
      return new Promise((_resolve, reject) => {
        options.signal?.addEventListener('abort', () => reject(options.signal?.reason), { once: true })
      })
    })
    const abort = new AbortController()
    const replacement = activateBundle(second.manifest, publicKey, origin, abort.signal)
    await started
    abort.abort()
    await expect(replacement).rejects.toMatchObject({ name: 'AbortError' })
    expect(await activeVersion()).toBe('one')
    expect((await loadActiveBundle(publicKey, origin)).bundle.version).toBe('one')
    expect([...storage.entries.keys()].some(name => name.startsWith('verseabide-kokoro-staging-'))).toBe(false)
    expect(await storage.has('verseabide-kokoro-bundle-two')).toBe(false)
  })

  it('repairs a corrupt active version in a new cache only after full verification', async () => {
    const { pair, publicKey } = await signingKey()
    const first = await signed('one', pair)
    const second = await signed('two', pair)
    const files = new Map([...first.files, ...second.files])
    fetchAsset.mockImplementation(async (url: string) => {
      const data = files.get(url)
      if (!data) throw new Error('Network interrupted')
      return new Response(data)
    })
    await activateBundle(first.manifest, publicKey, origin)
    await activateBundle(second.manifest, publicKey, origin)
    const damaged = await storage.open('verseabide-kokoro-bundle-two')
    damaged.entries.delete(second.assets[0].url)
    files.delete(second.assets[1].url)
    await expect(activateBundle(second.manifest, publicKey, origin)).rejects.toThrow('Network interrupted')
    expect(await activeBundle()).toEqual({ version: 'two', cacheName: 'verseabide-kokoro-bundle-two' })
    expect(await storage.has('verseabide-kokoro-bundle-one')).toBe(true)
    expect(await storage.has('verseabide-kokoro-bundle-two')).toBe(true)
    expect([...storage.entries.keys()].some(name => name.includes('-repair-'))).toBe(false)

    files.set(second.assets[1].url, second.files.get(second.assets[1].url)!)
    fetchAsset.mockClear()
    await activateBundle(second.manifest, publicKey, origin)
    expect(fetchAsset).toHaveBeenCalledTimes(REQUIRED_PATHS.length)
    expect((await activeBundle())?.cacheName).toMatch(/^verseabide-kokoro-bundle-two-repair-/)
    expect((await loadActiveBundle(publicKey, origin)).bundle.version).toBe('two')
    expect(await storage.has('verseabide-kokoro-bundle-one')).toBe(true)
    expect(await storage.has('verseabide-kokoro-bundle-two')).toBe(false)
    await activateBundle(first.manifest, publicKey, origin)
    fetchAsset.mockClear()
    await activateBundle(second.manifest, publicKey, origin)
    expect(fetchAsset).not.toHaveBeenCalled()
    expect((await loadActiveBundle(publicKey, origin)).bundle.version).toBe('two')
  })

  it('repairs an evicted active cache without changing another verified version', async () => {
    const { pair, publicKey } = await signingKey()
    const first = await signed('one', pair)
    const second = await signed('two', pair)
    const files = new Map([...first.files, ...second.files])
    fetchAsset.mockImplementation(async (url: string) => new Response(files.get(url)))
    await activateBundle(first.manifest, publicKey, origin)
    await activateBundle(second.manifest, publicKey, origin)
    await storage.delete('verseabide-kokoro-bundle-two')
    await expect(loadActiveBundle(publicKey, origin)).rejects.toThrow('evicted')
    await activateBundle(second.manifest, publicKey, origin)
    expect((await loadActiveBundle(publicKey, origin)).bundle.version).toBe('two')
    expect(await storage.has('verseabide-kokoro-bundle-one')).toBe(true)
  })

  it('rejects a different signed manifest for the same version even after cache eviction', async () => {
    const { pair, publicKey } = await signingKey()
    const first = await signed('one', pair)
    const other = await signed('one', pair, 'different')
    let files = first.files
    fetchAsset.mockImplementation(async (url: string) => new Response(files.get(url)))
    await activateBundle(first.manifest, publicKey, origin)
    await storage.delete('verseabide-kokoro-bundle-one')
    files = other.files
    await expect(activateBundle(other.manifest, publicKey, origin)).rejects.toThrow('different content')
    expect(await activeVersion()).toBe('one')
    expect(await storage.has('verseabide-kokoro-bundle-one')).toBe(false)
  })

  it('repairs a corrupt cached manifest when its signed identity was previously recorded', async () => {
    const { pair, publicKey } = await signingKey()
    const first = await signed('one', pair)
    fetchAsset.mockImplementation(async (url: string) => new Response(first.files.get(url)))
    await activateBundle(first.manifest, publicKey, origin)
    const cache = await storage.open('verseabide-kokoro-bundle-one')
    await cache.put(`${origin}/experimental/kokoro-tts/one/manifest.json`, new Response('corrupt'))
    await activateBundle(first.manifest, publicKey, origin)
    expect((await loadActiveBundle(publicKey, origin)).bundle.version).toBe('one')
    expect((await activeBundle())?.cacheName).toMatch(/^verseabide-kokoro-bundle-one-repair-/)
  })

  it('redownloads and verifies a same-size corrupt cached asset', async () => {
    const { pair, publicKey } = await signingKey()
    const first = await signed('one', pair)
    fetchAsset.mockImplementation(async (url: string) => new Response(first.files.get(url)))
    await activateBundle(first.manifest, publicKey, origin)
    const cache = await storage.open('verseabide-kokoro-bundle-one')
    const asset = first.assets[0]
    const corrupted = new Uint8Array(first.files.get(asset.url)!)
    corrupted[0] ^= 1
    await cache.put(asset.url, new Response(corrupted))
    await expect(loadActiveBundle(publicKey, origin)).rejects.toThrow('Hash mismatch')
    fetchAsset.mockClear()
    await activateBundle(first.manifest, publicKey, origin)
    expect(fetchAsset).toHaveBeenCalledTimes(REQUIRED_PATHS.length)
    expect((await loadActiveBundle(publicKey, origin)).bundle.version).toBe('one')
  })

  it('refuses version reuse with different signed content and rejects a corrupted active asset', async () => {
    const { pair, publicKey } = await signingKey()
    const first = await signed('one', pair)
    fetchAsset.mockImplementation(async (url: string) => {
      const data = first.files.get(url)
      if (!data) throw new Error('Test asset is missing.')
      return new Response(data)
    })
    await activateBundle(first.manifest, publicKey, origin)
    const other = await signed('one', pair, 'different')
    await expect(activateBundle(other.manifest, publicKey, origin)).rejects.toThrow('different content')
    const snapshot = await loadActiveBundle(publicKey, origin)
    const cache = await storage.open('verseabide-kokoro-bundle-one')
    await cache.put(first.assets[0].url, new Response('corrupt'))
    await expect(loadActiveBundle(publicKey, origin)).rejects.toThrow('Incorrect size')
    expect(new Uint8Array(snapshot.data.get(first.assets[0].path)!)).toEqual(first.files.get(first.assets[0].url))
    await storage.delete('verseabide-kokoro-bundle-one')
    await expect(loadActiveBundle(publicKey, origin)).rejects.toThrow('evicted')
    expect(await activeVersion()).toBe('one')
  })
})
