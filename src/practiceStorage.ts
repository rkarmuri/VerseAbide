import { blobToArrayBuffer } from './audioStorage'

const DATABASE_NAME = 'verseabide-practice'
const RECORDINGS = 'recordings'
const RECALLS = 'recalls'
export const PRACTICE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000

export type PracticeSource = 'treasures' | 'weekly'

export type PracticeRecall = {
  id: string
  source: PracticeSource
  verseId: string
  recalledAt: number
}

type StoredPracticeRecording = {
  id: string
  bytes: ArrayBuffer
  type: string
  createdAt: number
  duration: number
  name?: string
}

export type PracticeRecording = {
  blob: Blob
  createdAt: number
  duration: number
  name?: string
}

export type PracticeRecordingSummary = {
  id: string
  source: PracticeSource
  verseId: string
  createdAt: number
  duration: number
  name?: string
}

export function practiceKey(source: PracticeSource, verseId: string) {
  return `${source}:${verseId}`
}

function openPracticeDatabase(): Promise<IDBDatabase> {
  if (!window.indexedDB) return Promise.reject(new Error('Local practice storage is unavailable.'))
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DATABASE_NAME, 1)
    request.onupgradeneeded = () => {
      const database = request.result
      database.createObjectStore(RECORDINGS, { keyPath: 'id' }).createIndex('createdAt', 'createdAt')
      database.createObjectStore(RECALLS, { keyPath: 'id' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Practice storage could not be opened.'))
  })
}

export async function savePracticeRecording(
  source: PracticeSource,
  verseId: string,
  blob: Blob,
  duration: number,
  now = Date.now(),
): Promise<void> {
  const bytes = await blobToArrayBuffer(blob)
  const database = await openPracticeDatabase()
  const id = practiceKey(source, verseId)
  return new Promise((resolve, reject) => {
    const transaction = database.transaction([RECORDINGS, RECALLS], 'readwrite')
    const recordings = transaction.objectStore(RECORDINGS)
    const existing = recordings.get(id)
    existing.onsuccess = () => {
      const previous = existing.result as StoredPracticeRecording | undefined
      recordings.put({
        id, bytes, type: blob.type, createdAt: now, duration,
        ...(previous?.name && previous.createdAt > now - PRACTICE_RETENTION_MS ? { name: previous.name } : {}),
      } satisfies StoredPracticeRecording)
    }
    transaction.objectStore(RECALLS).put({ id, source, verseId, recalledAt: now } satisfies PracticeRecall)
    transaction.oncomplete = () => { database.close(); resolve() }
    transaction.onabort = transaction.onerror = () => {
      database.close()
      reject(transaction.error ?? new Error('The practice recording and recall mark could not be saved.'))
    }
  })
}

export async function readPracticeRecording(source: PracticeSource, verseId: string): Promise<PracticeRecording | null> {
  const database = await openPracticeDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(RECORDINGS, 'readwrite')
    const store = transaction.objectStore(RECORDINGS)
    const request = store.get(practiceKey(source, verseId))
    let result: PracticeRecording | null = null
    request.onsuccess = () => {
      const recording = request.result as StoredPracticeRecording | undefined
      if (recording && recording.createdAt <= Date.now() - PRACTICE_RETENTION_MS) {
        store.delete(recording.id)
        return
      }
      result = recording ? {
        blob: new Blob([recording.bytes], { type: recording.type }),
        createdAt: recording.createdAt,
        duration: recording.duration,
        name: recording.name,
      } : null
    }
    transaction.oncomplete = () => { database.close(); resolve(result) }
    transaction.onabort = transaction.onerror = () => {
      database.close()
      reject(transaction.error ?? new Error('The practice recording could not be read.'))
    }
  })
}

export async function readPracticeRecordings(now = Date.now()): Promise<PracticeRecordingSummary[]> {
  const database = await openPracticeDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(RECORDINGS, 'readwrite')
    const store = transaction.objectStore(RECORDINGS)
    const request = store.openCursor()
    const result: PracticeRecordingSummary[] = []
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) return
      const recording = cursor.value as StoredPracticeRecording
      if (recording.createdAt <= now - PRACTICE_RETENTION_MS) {
        cursor.delete()
      } else {
        const separator = recording.id.indexOf(':')
        const source = recording.id.slice(0, separator)
        if (separator < 0 || (source !== 'treasures' && source !== 'weekly')) {
          transaction.abort()
          return
        }
        result.push({
          id: recording.id, source, verseId: recording.id.slice(separator + 1),
          createdAt: recording.createdAt, duration: recording.duration, name: recording.name,
        })
      }
      cursor.continue()
    }
    transaction.oncomplete = () => { database.close(); resolve(result.sort((a, b) => b.createdAt - a.createdAt)) }
    transaction.onabort = transaction.onerror = () => {
      database.close()
      reject(transaction.error ?? new Error('Practice recordings could not be loaded.'))
    }
  })
}

export async function readPracticeRecordingSizes(): Promise<Array<{ source: PracticeSource; verseId: string; bytes: number }>> {
  const database = await openPracticeDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(RECORDINGS, 'readonly')
    const request = transaction.objectStore(RECORDINGS).openCursor()
    const sizes: Array<{ source: PracticeSource; verseId: string; bytes: number }> = []
    let invalid = false
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) return
      const recording = cursor.value as StoredPracticeRecording
      const separator = typeof recording.id === 'string' ? recording.id.indexOf(':') : -1
      const source = separator >= 0 ? recording.id.slice(0, separator) : ''
      if ((source !== 'treasures' && source !== 'weekly') || Object.prototype.toString.call(recording.bytes) !== '[object ArrayBuffer]') {
        invalid = true
        transaction.abort()
        return
      }
      sizes.push({ source, verseId: recording.id.slice(separator + 1), bytes: recording.bytes.byteLength })
      cursor.continue()
    }
    transaction.oncomplete = () => { database.close(); resolve(sizes) }
    transaction.onabort = transaction.onerror = () => {
      database.close()
      reject(new Error(invalid ? 'A practice recording has an invalid size.' : 'Practice recording sizes could not be read.'))
    }
  })
}

export async function renamePracticeRecording(source: PracticeSource, verseId: string, name: string): Promise<void> {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('Enter a recording name.')
  const database = await openPracticeDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(RECORDINGS, 'readwrite')
    const store = transaction.objectStore(RECORDINGS)
    const request = store.get(practiceKey(source, verseId))
    let missing = false
    request.onsuccess = () => {
      const recording = request.result as StoredPracticeRecording | undefined
      if (!recording || recording.createdAt <= Date.now() - PRACTICE_RETENTION_MS) {
        if (recording) store.delete(recording.id)
        missing = true
        return
      }
      store.put({ ...recording, name: trimmed })
    }
    transaction.oncomplete = () => {
      database.close()
      if (missing) reject(new Error('This recording is no longer available.'))
      else resolve()
    }
    transaction.onabort = transaction.onerror = () => {
      database.close()
      reject(transaction.error ?? new Error('The recording could not be renamed.'))
    }
  })
}

export async function readPracticeRecalls(): Promise<PracticeRecall[]> {
  const database = await openPracticeDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(RECALLS, 'readonly')
    const request = transaction.objectStore(RECALLS).getAll()
    let result: PracticeRecall[] = []
    request.onsuccess = () => { result = request.result as PracticeRecall[] }
    transaction.oncomplete = () => { database.close(); resolve(result) }
    transaction.onabort = transaction.onerror = () => {
      database.close()
      reject(transaction.error ?? new Error('Recall progress could not be read.'))
    }
  })
}

export async function deletePracticeRecording(source: PracticeSource, verseId: string): Promise<void> {
  const database = await openPracticeDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(RECORDINGS, 'readwrite')
    transaction.objectStore(RECORDINGS).delete(practiceKey(source, verseId))
    transaction.oncomplete = () => { database.close(); resolve() }
    transaction.onabort = transaction.onerror = () => {
      database.close()
      reject(transaction.error ?? new Error('The practice recording could not be deleted.'))
    }
  })
}

export async function deleteTreasurePracticeHistory(verseIds: string[]): Promise<void> {
  if (!verseIds.length) return
  const database = await openPracticeDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction([RECORDINGS, RECALLS], 'readwrite')
    for (const verseId of verseIds) {
      const id = practiceKey('treasures', verseId)
      transaction.objectStore(RECORDINGS).delete(id)
      transaction.objectStore(RECALLS).delete(id)
    }
    transaction.oncomplete = () => { database.close(); resolve() }
    transaction.onabort = transaction.onerror = () => {
      database.close()
      reject(transaction.error ?? new Error('Practice history could not be deleted.'))
    }
  })
}

export async function deleteExpiredPracticeRecordings(now = Date.now()): Promise<void> {
  const database = await openPracticeDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(RECORDINGS, 'readwrite')
    const store = transaction.objectStore(RECORDINGS)
    const request = store.index('createdAt').openKeyCursor(IDBKeyRange.upperBound(now - PRACTICE_RETENTION_MS))
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) return
      store.delete(cursor.primaryKey)
      cursor.continue()
    }
    transaction.oncomplete = () => { database.close(); resolve() }
    transaction.onabort = transaction.onerror = () => {
      database.close()
      reject(transaction.error ?? new Error('Expired practice recordings could not be deleted.'))
    }
  })
}
