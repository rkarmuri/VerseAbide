import { ASSETS, CACHE_NAME, type Asset } from './assets'
import { KokoroError, type DownloadProgress } from './types'

function failure(error: unknown): KokoroError {
  if (error instanceof KokoroError) return error
  if (error instanceof DOMException && error.name === 'AbortError') return new KokoroError('cancelled', 'Kokoro download was cancelled.', { cause: error })
  if (error instanceof DOMException && error.name === 'QuotaExceededError') return new KokoroError('quota', 'Not enough storage for Kokoro assets.', { cause: error })
  return new KokoroError('storage', 'Could not access Kokoro asset storage.', { cause: error })
}

async function valid(response: Response | undefined, asset: Asset): Promise<boolean> {
  if (!response || !response.ok) return false
  const bytes = await response.arrayBuffer()
  if (bytes.byteLength !== asset.size) return false
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
  return hex === asset.sha256
}

function cancelled(signal?: AbortSignal) {
  if (signal?.aborted) throw new KokoroError('cancelled', 'Kokoro download was cancelled.')
}

export class KokoroAssetManager {
  constructor(private readonly assets: readonly Asset[] = ASSETS, private readonly cacheName = CACHE_NAME) {}

  private async cache(): Promise<Cache> {
    if (!globalThis.caches || !globalThis.crypto?.subtle) {
      throw new KokoroError('unavailable', 'Secure browser storage and Web Crypto are required for Kokoro.')
    }
    return caches.open(this.cacheName)
  }

  async isAvailable(): Promise<boolean> {
    try {
      const cache = await this.cache()
      for (const asset of this.assets) {
        if (!await valid(await cache.match(asset.key), asset)) return false
      }
      return true
    } catch (error) {
      throw failure(error)
    }
  }

  async download(onProgress?: (progress: DownloadProgress) => void, signal?: AbortSignal): Promise<void> {
    try {
      if (!globalThis.navigator?.locks) throw new KokoroError('unavailable', 'Web Locks are required to manage Kokoro assets safely.')
      await navigator.locks.request(this.cacheName, { signal }, () => this.downloadLocked(onProgress, signal))
    } catch (error) {
      throw failure(error)
    }
  }

  private async downloadLocked(onProgress?: (progress: DownloadProgress) => void, signal?: AbortSignal): Promise<void> {
    const cache = await this.cache()
    const total = this.assets.reduce((sum, asset) => sum + asset.size, 0)
    let completed = 0
    for (const asset of this.assets) {
      cancelled(signal)
      if (await valid(await cache.match(asset.key), asset)) {
        completed += asset.size
        onProgress?.({ file: asset.file, loaded: completed, total })
        continue
      }
      await cache.delete(asset.key)
      let response: Response
      try {
        response = asset.contents === undefined
          ? await fetch(asset.url, { signal })
          : new Response(asset.contents)
      } catch (error) {
        cancelled(signal)
        throw new KokoroError('network', `Failed to download ${asset.file}.`, { cause: error })
      }
      if (!response.ok || !response.body) throw new KokoroError('network', `Failed to download ${asset.file} (${response.status}).`)
      const reader = response.body.getReader()
      const chunks: Uint8Array<ArrayBuffer>[] = []
      let loaded = 0
      let complete = false
      let streamFailed = false
      try {
        while (true) {
          cancelled(signal)
          let part: ReadableStreamReadResult<Uint8Array>
          try {
            part = await reader.read()
          } catch (error) {
            streamFailed = true
            cancelled(signal)
            throw new KokoroError('network', `Download interrupted for ${asset.file}.`, { cause: error })
          }
          if (part.done) { complete = true; break }
          const chunk = new Uint8Array(part.value)
          chunks.push(chunk)
          loaded += chunk.byteLength
          if (loaded > asset.size) throw new KokoroError('corrupt', `Invalid size for ${asset.file}.`)
          onProgress?.({ file: asset.file, loaded: completed + loaded, total })
        }
      } finally {
        if (!complete && !streamFailed && !signal?.aborted) {
          try { await reader.cancel() } catch (error) { console.warn('Could not cancel Kokoro asset stream.', error) }
        }
        reader.releaseLock()
      }
      cancelled(signal)
      const blob = new Blob(chunks)
      if (!await valid(new Response(blob), asset)) throw new KokoroError('corrupt', `Integrity verification failed for ${asset.file}.`)
      cancelled(signal)
      await cache.put(asset.key, new Response(blob))
      cancelled(signal)
      completed += asset.size
      onProgress?.({ file: asset.file, loaded: completed, total })
    }
    if (!await this.isAvailable()) throw new KokoroError('corrupt', 'Kokoro assets are incomplete or corrupted.')
  }

  async remove(): Promise<void> {
    try {
      if (!globalThis.caches) throw new KokoroError('unavailable', 'Browser cache storage is unavailable.')
      if (!globalThis.navigator?.locks) throw new KokoroError('unavailable', 'Web Locks are required to manage Kokoro assets safely.')
      await navigator.locks.request(this.cacheName, () => caches.delete(this.cacheName))
    } catch (error) {
      throw failure(error)
    }
  }
}
