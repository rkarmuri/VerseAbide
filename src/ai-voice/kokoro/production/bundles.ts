import { AssetVerificationError, verifyAsset, verifyManifest, type Bundle, type SignedManifest } from './integrity'
import { activeBundle, clearBundlePointers, knownManifest, setActiveVersion, versionCache } from './pointer'
import type { DownloadProgress } from './protocol'

const PREFIX = 'verseabide-kokoro-bundle-'
const LOCK = 'verseabide-kokoro-bundle-activation'

function manifestUrl(origin: string, version: string): string {
  return new URL(`/experimental/kokoro-tts/${version}/manifest.json`, origin).href
}

function cacheName(version: string, stored: string | null): string {
  const base = PREFIX + version
  if (stored === null || stored === base) return base
  if (!stored.startsWith(`${base}-repair-`) ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(stored.slice(`${base}-repair-`.length))) {
    throw new Error('Invalid active Kokoro cache pointer.')
  }
  return stored
}

async function snapshots(cache: Cache, bundle: Bundle): Promise<Map<string, ArrayBuffer>> {
  const result = new Map<string, ArrayBuffer>()
  for (const asset of bundle.assets) result.set(asset.path, await verifyAsset(await cache.match(asset.url), asset))
  return result
}

async function removeCache(name: string): Promise<void> {
  try {
    await caches.delete(name)
  } catch (error) {
    console.warn('Could not remove experimental Kokoro staging cache.', error)
  }
}

export async function activateBundle(
  envelope: SignedManifest,
  publicKey: string,
  origin: string,
  signal?: AbortSignal,
  onProgress?: (progress: DownloadProgress) => void,
): Promise<string> {
  signal?.throwIfAborted()
  const bundle = await verifyManifest(envelope, publicKey, origin)
  signal?.throwIfAborted()
  if (!navigator.locks) throw new Error('Web Locks are required for safe bundle activation.')
  return navigator.locks.request(LOCK, { signal }, async () => {
    signal?.throwIfAborted()
    const active = await activeBundle()
    const base = PREFIX + bundle.version
    const indexed = await versionCache(bundle.version)
    const existing = cacheName(bundle.version, indexed ?? (active?.version === bundle.version ? active.cacheName : null))
    const key = manifestUrl(origin, bundle.version)
    const identity = JSON.stringify(envelope)
    const known = await knownManifest(bundle.version)
    if (known && known !== identity) throw new Error('Bundle version already exists with different content.')
    let invalid: string | undefined
    if (await caches.has(existing)) {
      const cache = await caches.open(existing)
      const previous = await cache.match(key)
      const manifestMatches = previous && await previous.text() === identity
      if (previous && !manifestMatches && !known) throw new Error('Bundle version already exists with different content.')
      try {
        if (!manifestMatches) throw new AssetVerificationError('The cached Kokoro manifest is missing or corrupt.')
        await snapshots(cache, bundle)
        signal?.throwIfAborted()
        await setActiveVersion(bundle.version, signal, existing, identity)
        return bundle.version
      } catch (error) {
        if (!(error instanceof AssetVerificationError)) throw error
        invalid = existing
      }
    }

    const name = await caches.has(base) ? `${base}-repair-${crypto.randomUUID()}` : base
    const stagingName = `verseabide-kokoro-staging-${crypto.randomUUID()}`
    const totalBytes = bundle.assets.reduce((total, asset) => total + asset.size, 0)
    let completedBytes = 0
    let created = false
    let activated = false
    try {
      const staging = await caches.open(stagingName)
      for (const asset of bundle.assets) {
        signal?.throwIfAborted()
        const response = await fetch(asset.url, { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store', signal })
        if (response.redirected || (response.url && response.url !== asset.url)) throw new Error(`Unexpected asset URL: ${asset.path}`)
        const data = await verifyAsset(response, asset, receivedBytes => {
          onProgress?.({ completedBytes: completedBytes + receivedBytes, totalBytes, assetPath: asset.path })
        })
        completedBytes += asset.size
        await staging.put(asset.url, new Response(data))
      }

      await snapshots(staging, bundle)
      const final = await caches.open(name)
      created = true
      for (const asset of bundle.assets) {
        signal?.throwIfAborted()
        const data = await verifyAsset(await staging.match(asset.url), asset)
        await final.put(asset.url, new Response(data))
      }
      signal?.throwIfAborted()
      await final.put(key, new Response(JSON.stringify(envelope), { headers: { 'Content-Type': 'application/json' } }))
      await snapshots(final, bundle)
      signal?.throwIfAborted()
      await setActiveVersion(bundle.version, signal, name, identity)
      activated = true
      if (invalid && invalid !== name) await removeCache(invalid)
      return bundle.version
    } finally {
      await removeCache(stagingName)
      if (created && !activated) await removeCache(name)
    }
  })
}

export async function removeStoredBundles(): Promise<void> {
  if (!navigator.locks) throw new Error('Web Locks are required to safely remove the Kokoro bundle.')
  await navigator.locks.request(LOCK, async () => {
    await clearBundlePointers()
    const names = await caches.keys()
    const owned = names.filter(name => name.startsWith(PREFIX) || name.startsWith('verseabide-kokoro-staging-'))
    const results = await Promise.all(owned.map(name => caches.delete(name)))
    if (results.some(deleted => !deleted)) {
      throw new Error('Some Kokoro data could not be removed from browser storage. Try again.')
    }
  })
}

export async function loadActiveBundle(publicKey: string, origin: string): Promise<{ bundle: Bundle; data: Map<string, ArrayBuffer> }> {
  const active = await activeBundle()
  if (!active) throw new Error('No Kokoro bundle is active.')
  const { version } = active
  const name = cacheName(version, active.cacheName)
  if (!await caches.has(name)) throw new Error('The active Kokoro bundle was evicted.')
  const cache = await caches.open(name)
  const response = await cache.match(manifestUrl(origin, version))
  if (!response?.ok) throw new Error('The active Kokoro manifest is missing.')
  const envelope: SignedManifest = await response.json()
  const bundle = await verifyManifest(envelope, publicKey, origin)
  if (bundle.version !== version) throw new Error('The active bundle version does not match its signed manifest.')
  return { bundle, data: await snapshots(cache, bundle) }
}
