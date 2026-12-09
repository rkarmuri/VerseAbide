// @vitest-environment node
import { createHash, webcrypto } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { KokoroAssetManager } from './assetManager'
import type { Asset } from './assets'

const entries = new Map<string, Response>()
const cache = {
  match: vi.fn(async (key: string) => entries.get(key)?.clone()),
  put: vi.fn(async (key: string, value: Response) => { entries.set(key, value.clone()) }),
  delete: vi.fn(async (key: string) => entries.delete(key)),
}
const content = new TextEncoder().encode('abc')
const asset: Asset = {
  file: 'sample', key: 'https://example.test/asset', url: 'https://example.test/download',
  size: 3, sha256: createHash('sha256').update(content).digest('hex'),
}

describe('Kokoro assets', () => {
  beforeEach(() => {
    entries.clear()
    vi.stubGlobal('crypto', webcrypto)
    vi.stubGlobal('navigator', { locks: { request: async (_name: string, options: object | (() => Promise<unknown>), callback?: () => Promise<unknown>) => {
      return typeof options === 'function' ? options() : callback?.()
    } } })
    vi.stubGlobal('caches', {
      open: vi.fn(async () => cache),
      delete: vi.fn(async (name: string) => {
        if (name === 'test-kokoro') entries.clear()
        return true
      }),
    })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(content)))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('checks, downloads with progress, verifies and reuses cached assets', async () => {
    const manager = new KokoroAssetManager([asset], 'test-kokoro')
    const progress = vi.fn()
    expect(await manager.isAvailable()).toBe(false)
    await manager.download(progress)
    expect(await manager.isAvailable()).toBe(true)
    expect(progress).toHaveBeenLastCalledWith({ file: 'sample', loaded: 3, total: 3 })
    await manager.download()
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('rejects corrupt data and redownloads a corrupt cache entry', async () => {
    const manager = new KokoroAssetManager([asset], 'test-kokoro')
    entries.set(asset.key, new Response('bad'))
    expect(await manager.isAvailable()).toBe(false)
    vi.stubGlobal('fetch', vi.fn(async () => new Response('bad')))
    await expect(manager.download()).rejects.toMatchObject({ code: 'corrupt' })
    expect(await manager.isAvailable()).toBe(false)
    vi.stubGlobal('fetch', vi.fn(async () => new Response(content)))
    await manager.download()
    expect(await manager.isAvailable()).toBe(true)
  })

  it('rejects interrupted downloads and permits retry', async () => {
    const manager = new KokoroAssetManager([asset], 'test-kokoro')
    const controller = new AbortController()
    vi.stubGlobal('fetch', vi.fn((_url, options: RequestInit) => new Promise((_resolve, reject) => {
      options.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
    })))
    const promise = manager.download(undefined, controller.signal)
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled())
    controller.abort()
    await expect(promise).rejects.toMatchObject({ code: 'cancelled' })
    expect(await manager.isAvailable()).toBe(false)
    vi.stubGlobal('fetch', vi.fn(async () => new Response(content)))
    await manager.download()
    expect(await manager.isAvailable()).toBe(true)
  })

  it('resumes completed files but does not mark a partial set ready', async () => {
    const second: Asset = { ...asset, file: 'second', key: 'https://example.test/second', url: 'https://example.test/second-download' }
    const manager = new KokoroAssetManager([asset, second], 'test-kokoro')
    entries.set(asset.key, new Response(content))
    expect(await manager.isAvailable()).toBe(false)
    await manager.download()
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch).toHaveBeenCalledWith(second.url, expect.anything())
    expect(await manager.isAvailable()).toBe(true)
  })

  it('reports a stream that fails mid-download', async () => {
    const stream = new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array([97])); controller.error(new Error('connection lost')) },
    })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(stream)))
    await expect(new KokoroAssetManager([asset], 'test-kokoro').download()).rejects.toMatchObject({ code: 'network' })
    expect(entries.size).toBe(0)
  })

  it('reports network and quota failures', async () => {
    const manager = new KokoroAssetManager([asset], 'test-kokoro')
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    await expect(manager.download()).rejects.toMatchObject({ code: 'network' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(content)))
    cache.put.mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError'))
    await expect(manager.download()).rejects.toMatchObject({ code: 'quota' })
    expect(await manager.isAvailable()).toBe(false)
  })

  it('removes only its own cache', async () => {
    const manager = new KokoroAssetManager([asset], 'test-kokoro')
    await manager.download()
    await manager.remove()
    expect(caches.delete).toHaveBeenCalledWith('test-kokoro')
    expect(caches.delete).toHaveBeenCalledTimes(1)
    expect(await manager.isAvailable()).toBe(false)
  })
})
