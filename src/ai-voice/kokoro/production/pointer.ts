const DATABASE = 'verseabide-kokoro-experimental'
const STORE = 'state'
const ACTIVE_KEY = 'activeBundleVersion'
const CACHE_KEY = 'activeBundleCache'

async function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onerror = () => reject(request.error ?? new Error('Could not open Kokoro storage.'))
    request.onblocked = () => reject(new Error('Kokoro storage is blocked by another tab.'))
    request.onsuccess = () => resolve(request.result)
  })
}

export async function activeBundle(): Promise<{ version: string; cacheName: string | null } | null> {
  const db = await openDatabase()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly')
      const store = tx.objectStore(STORE)
      const version = store.get(ACTIVE_KEY)
      const cache = store.get(CACHE_KEY)
      tx.oncomplete = () => {
        const value: unknown = version.result
        const name: unknown = cache.result
        if ((value !== undefined && typeof value !== 'string') ||
            (name !== undefined && typeof name !== 'string') || (value === undefined && name !== undefined)) {
          reject(new Error('Invalid active Kokoro bundle pointer.'))
        } else {
          resolve(value === undefined ? null : { version: value, cacheName: name ?? null })
        }
      }
      tx.onerror = () => reject(tx.error ?? new Error('Could not read the active Kokoro bundle.'))
      tx.onabort = () => reject(tx.error ?? new Error('Reading the Kokoro bundle was aborted.'))
    })
  } finally {
    db.close()
  }
}

export async function activeVersion(): Promise<string | null> {
  return (await activeBundle())?.version ?? null
}

async function storedString(key: string, label: string): Promise<string | null> {
  const db = await openDatabase()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly')
      const request = tx.objectStore(STORE).get(key)
      tx.oncomplete = () => {
        const value: unknown = request.result
        if (value !== undefined && typeof value !== 'string') reject(new Error(`Invalid stored Kokoro ${label}.`))
        else resolve(value ?? null)
      }
      tx.onerror = () => reject(tx.error ?? new Error(`Could not read the Kokoro ${label}.`))
      tx.onabort = () => reject(tx.error ?? new Error(`Reading the Kokoro ${label} was aborted.`))
    })
  } finally {
    db.close()
  }
}

export function knownManifest(version: string): Promise<string | null> {
  return storedString(`manifest:${version}`, 'manifest identity')
}

export function versionCache(version: string): Promise<string | null> {
  return storedString(`cache:${version}`, 'cache pointer')
}

export async function setActiveVersion(version: string, signal: AbortSignal | undefined, cacheName: string, manifest: string): Promise<void> {
  signal?.throwIfAborted()
  const db = await openDatabase()
  try {
    signal?.throwIfAborted()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      const abort = () => tx.abort()
      signal?.addEventListener('abort', abort, { once: true })
      const store = tx.objectStore(STORE)
      let collision = false
      const request = store.get(`manifest:${version}`)
      request.onsuccess = () => {
        const previous: unknown = request.result
        if (previous !== undefined && (typeof previous !== 'string' || previous !== manifest)) {
          collision = true
          tx.abort()
          return
        }
        store.put(manifest, `manifest:${version}`)
        store.put(cacheName, `cache:${version}`)
        store.put(version, ACTIVE_KEY)
        store.put(cacheName, CACHE_KEY)
      }
      tx.oncomplete = () => {
        signal?.removeEventListener('abort', abort)
        resolve()
      }
      tx.onerror = () => {
        signal?.removeEventListener('abort', abort)
        reject(tx.error ?? new Error('Could not activate the Kokoro bundle.'))
      }
      tx.onabort = () => {
        signal?.removeEventListener('abort', abort)
        reject(signal?.aborted ? signal.reason : collision ? new Error('Bundle version already exists with different content.') : tx.error ?? new Error('Kokoro bundle activation was aborted.'))
      }
    })
  } finally {
    db.close()
  }
}

export async function clearBundlePointers(): Promise<void> {
  const db = await openDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).clear()
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('Could not clear Kokoro storage metadata.'))
      tx.onabort = () => reject(tx.error ?? new Error('Clearing Kokoro storage metadata was aborted.'))
    })
  } finally {
    db.close()
  }
}
