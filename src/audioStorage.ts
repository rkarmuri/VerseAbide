import { LEGACY_AUDIO_DATABASE } from './legacyStorage'

const DATABASE_NAME = LEGACY_AUDIO_DATABASE
const DATABASE_VERSION = 1
const RECORDINGS_STORE = 'recordings'

type StoredRecording = {
  id: string
  bytes: ArrayBuffer
  type: string
}

export function blobToArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(reader.result)
      } else {
        reject(new Error('The audio recording could not be read as binary data.'))
      }
    }
    reader.onerror = () => {
      reject(reader.error ?? new Error('The audio recording could not be read.'))
    }
    reader.readAsArrayBuffer(blob)
  })
}

function openDatabase(): Promise<IDBDatabase> {
  if (!('indexedDB' in window)) {
    return Promise.reject(new Error('IndexedDB is not available in this browser.'))
  }

  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DATABASE_NAME, DATABASE_VERSION)
    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(RECORDINGS_STORE)) {
        database.createObjectStore(RECORDINGS_STORE, { keyPath: 'id' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => {
      reject(request.error ?? new Error('The local audio database could not be opened.'))
    }
  })
}

export async function saveVerseAudio(id: string, blob: Blob): Promise<void> {
  const bytes = await blobToArrayBuffer(blob)
  const database = await openDatabase()

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(RECORDINGS_STORE, 'readwrite')
    transaction.objectStore(RECORDINGS_STORE).put({
      id,
      bytes,
      type: blob.type,
    } satisfies StoredRecording)
    transaction.oncomplete = () => {
      database.close()
      resolve()
    }
    transaction.onerror = () => {
      database.close()
      reject(transaction.error ?? new Error('The audio recording could not be saved.'))
    }
    transaction.onabort = () => {
      database.close()
      reject(transaction.error ?? new Error('Saving the audio recording was cancelled.'))
    }
  })
}

export async function readVerseAudio(id: string): Promise<Blob | null> {
  const database = await openDatabase()

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(RECORDINGS_STORE, 'readonly')
    const request = transaction.objectStore(RECORDINGS_STORE).get(id)
    request.onsuccess = () => {
      database.close()
      const recording = request.result as StoredRecording | undefined
      resolve(
        recording
          ? new Blob([recording.bytes], { type: recording.type })
          : null,
      )
    }
    request.onerror = () => {
      database.close()
      reject(request.error ?? new Error('The audio recording could not be read.'))
    }
  })
}

export async function readVerseAudioSizes(): Promise<Array<{ id: string; bytes: number }>> {
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(RECORDINGS_STORE, 'readonly')
    const request = transaction.objectStore(RECORDINGS_STORE).openCursor()
    const sizes: Array<{ id: string; bytes: number }> = []
    let invalid = false
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) return
      const recording = cursor.value as StoredRecording
      if (typeof recording.id !== 'string' || Object.prototype.toString.call(recording.bytes) !== '[object ArrayBuffer]') {
        invalid = true
        transaction.abort()
        return
      }
      sizes.push({ id: recording.id, bytes: recording.bytes.byteLength })
      cursor.continue()
    }
    transaction.oncomplete = () => { database.close(); resolve(sizes) }
    transaction.onabort = transaction.onerror = () => {
      database.close()
      reject(new Error(invalid ? 'An uploaded recording has an invalid size.' : 'Uploaded recording sizes could not be read.'))
    }
  })
}

export async function deleteVerseAudio(id: string): Promise<void> {
  const database = await openDatabase()

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(RECORDINGS_STORE, 'readwrite')
    transaction.objectStore(RECORDINGS_STORE).delete(id)
    transaction.oncomplete = () => {
      database.close()
      resolve()
    }
    transaction.onerror = () => {
      database.close()
      reject(transaction.error ?? new Error('The audio recording could not be deleted.'))
    }
    transaction.onabort = () => {
      database.close()
      reject(transaction.error ?? new Error('Deleting the audio recording was cancelled.'))
    }
  })
}
