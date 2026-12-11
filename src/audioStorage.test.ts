import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  deleteVerseAudio,
  readVerseAudio,
  saveVerseAudio,
} from './audioStorage'
import { LEGACY_AUDIO_DATABASE } from './legacyStorage'

const DATABASE_NAME = LEGACY_AUDIO_DATABASE

function readBlobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsText(blob)
  })
}

describe('local verse audio storage', () => {
  beforeEach(async () => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(DATABASE_NAME)
      request.onsuccess = () => resolve()
      request.onerror = () => reject(request.error)
      request.onblocked = () => reject(new Error('Audio database reset was blocked.'))
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('stores and reads an audio Blob by verse ID', async () => {
    const blob = new Blob(['recorded verse'], { type: 'audio/mpeg' })

    await saveVerseAudio('verse-1', blob)
    const stored = await readVerseAudio('verse-1')

    expect(stored).toBeInstanceOf(Blob)
    expect(stored?.type).toBe('audio/mpeg')
    if (!stored) throw new Error('The saved recording was not returned.')
    expect(await readBlobText(stored)).toBe('recorded verse')
  })

  it('reads recordings already stored under the previous database identity', async () => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, 1)
      request.onupgradeneeded = () => {
        request.result.createObjectStore('recordings', { keyPath: 'id' })
      }
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const database = request.result
        const transaction = database.transaction('recordings', 'readwrite')
        transaction.objectStore('recordings').put({
          id: 'existing',
          bytes: new TextEncoder().encode('saved audio').buffer,
          type: 'audio/mpeg',
        })
        transaction.oncomplete = () => {
          database.close()
          resolve()
        }
        transaction.onerror = () => reject(transaction.error)
      }
    })

    const stored = await readVerseAudio('existing')
    if (!stored) throw new Error('The existing recording was not returned.')
    expect(await readBlobText(stored)).toBe('saved audio')
  })

  it('returns null for a missing recording', async () => {
    await expect(readVerseAudio('missing')).resolves.toBeNull()
  })

  it('deletes recordings and treats deleting a missing recording as successful', async () => {
    await saveVerseAudio('verse-1', new Blob(['audio']))
    await deleteVerseAudio('verse-1')
    await deleteVerseAudio('missing')

    await expect(readVerseAudio('verse-1')).resolves.toBeNull()
  })

  it('surfaces database open errors', async () => {
    vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new Error('IndexedDB unavailable')
    })

    await expect(readVerseAudio('verse-1')).rejects.toThrow('IndexedDB unavailable')
  })

  it('rejects recordings when FileReader returns a non-binary result', async () => {
    class NonBinaryFileReader {
      result: string | null = null
      error: DOMException | null = null
      onload: ((event: ProgressEvent<FileReader>) => void) | null = null
      onerror: ((event: ProgressEvent<FileReader>) => void) | null = null

      readAsArrayBuffer() {
        this.result = 'not binary'
        this.onload?.(new ProgressEvent('load') as ProgressEvent<FileReader>)
      }
    }
    vi.stubGlobal('FileReader', NonBinaryFileReader)

    await expect(
      saveVerseAudio('verse-1', new Blob(['recording'])),
    ).rejects.toThrow('The audio recording could not be read as binary data.')
  })

  it('surfaces FileReader failures while preparing audio for storage', async () => {
    class FailedFileReader {
      result: string | null = null
      error: DOMException | null = null
      onload: ((event: ProgressEvent<FileReader>) => void) | null = null
      onerror: ((event: ProgressEvent<FileReader>) => void) | null = null

      readAsArrayBuffer() {
        this.onerror?.(new ProgressEvent('error') as ProgressEvent<FileReader>)
      }
    }
    vi.stubGlobal('FileReader', FailedFileReader)

    await expect(
      saveVerseAudio('verse-1', new Blob(['recording'])),
    ).rejects.toThrow('The audio recording could not be read.')
  })

  it('surfaces asynchronous IndexedDB open failures', async () => {
    const request = {
      error: new DOMException('Open failed'),
      onerror: null as ((event: Event) => void) | null,
      onupgradeneeded: null as ((event: Event) => void) | null,
      onsuccess: null as ((event: Event) => void) | null,
      result: undefined,
    }
    vi.spyOn(indexedDB, 'open').mockReturnValue(
      request as unknown as IDBOpenDBRequest,
    )

    const result = readVerseAudio('verse-1')
    request.onerror?.(new Event('error'))

    await expect(result).rejects.toThrow('Open failed')
  })

  it('reports when IndexedDB is unavailable', async () => {
    vi.stubGlobal('indexedDB', undefined)
    Reflect.deleteProperty(window, 'indexedDB')

    await expect(readVerseAudio('verse-1')).rejects.toThrow(
      'IndexedDB is not available in this browser.',
    )
  })

  it('uses a descriptive error when an IndexedDB open request has no error', async () => {
    const request = {
      error: null,
      onerror: null as ((event: Event) => void) | null,
      onupgradeneeded: null as ((event: Event) => void) | null,
      onsuccess: null as ((event: Event) => void) | null,
      result: undefined,
    }
    vi.spyOn(indexedDB, 'open').mockReturnValue(
      request as unknown as IDBOpenDBRequest,
    )
    const result = readVerseAudio('verse-1')
    request.onerror?.(new Event('error'))
    await expect(result).rejects.toThrow('The local audio database could not be opened.')
  })

  it.each([
    ['saving', () => saveVerseAudio('verse-1', new Blob(['recording']))],
    ['deleting', () => deleteVerseAudio('verse-1')],
  ])('reports an aborted transaction when %s a recording', async (_operation, run) => {
    const originalTransaction = IDBDatabase.prototype.transaction
    vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (this: IDBDatabase, storeNames, mode, options) {
      const transaction = originalTransaction.call(this, storeNames, mode, options)
      queueMicrotask(() => transaction.abort())
      return transaction
    })

    await expect(run()).rejects.toThrow(/aborted/i)
  })

  it.each([
    ['saving', 'error', 'The audio recording could not be saved.', () => saveVerseAudio('verse-1', new Blob(['recording']))],
    ['saving', 'abort', 'Saving the audio recording was cancelled.', () => saveVerseAudio('verse-1', new Blob(['recording']))],
    ['deleting', 'error', 'The audio recording could not be deleted.', () => deleteVerseAudio('verse-1')],
    ['deleting', 'abort', 'Deleting the audio recording was cancelled.', () => deleteVerseAudio('verse-1')],
  ])('reports %s transaction %s events without an underlying error', async (_operation, eventType, message, run) => {
    const originalTransaction = IDBDatabase.prototype.transaction
    vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (this: IDBDatabase, storeNames, mode, options) {
      const transaction = originalTransaction.call(this, storeNames, mode, options)
      queueMicrotask(() => {
        const handler = eventType === 'error' ? transaction.onerror : transaction.onabort
        handler?.call(transaction, new Event(eventType))
      })
      return transaction
    })

    await expect(run()).rejects.toThrow(message)
  })

  it('reports an IndexedDB read request error', async () => {
    const request = {
      error: null,
      onerror: null as ((event: Event) => void) | null,
      onsuccess: null as ((event: Event) => void) | null,
    }
    vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(() => {
      queueMicrotask(() => request.onerror?.(new Event('error')))
      return request as unknown as IDBRequest
    })
    await expect(readVerseAudio('verse-1')).rejects.toThrow(
      'The audio recording could not be read.',
    )
  })
})
