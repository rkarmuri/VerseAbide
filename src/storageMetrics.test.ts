import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveVerseAudio } from './audioStorage'
import { LEGACY_AUDIO_DATABASE } from './legacyStorage'
import { PRACTICE_RETENTION_MS, readPracticeRecordingSizes, savePracticeRecording } from './practiceStorage'
import { estimateFolderUsage, readAiCacheUsage } from './storageMetrics'

describe('folder storage estimates', () => {
  beforeEach(async () => {
    for (const name of [LEGACY_AUDIO_DATABASE, 'verseabide-practice']) {
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.deleteDatabase(name)
        request.onsuccess = () => resolve()
        request.onerror = () => reject(request.error)
        request.onblocked = () => reject(new Error('Storage reset was blocked.'))
      })
      afterEach(() => {
        vi.restoreAllMocks()
        vi.unstubAllGlobals()
      })
    }
  })

  it('groups serialized data and audio by folder without deleting expired recordings', async () => {
    const folders = [{ id: 'one', name: 'Faith' }]
    const verses = [
      { id: 'a', folderId: 'one', audioId: 'audio-a', text: 'é' },
      { id: 'b', folderId: null, audioId: 'missing' },
      { id: 'c', folderId: 'removed', audioId: null },
    ]
    await saveVerseAudio('audio-a', new Blob(['uploaded']))
    await saveVerseAudio('orphan', new Blob(['other']))
    await savePracticeRecording('treasures', 'a', new Blob(['practice']), 2, Date.now() - PRACTICE_RETENTION_MS)
    await savePracticeRecording('weekly', 'old', new Blob(['weekly']), 2)

    const result = await estimateFolderUsage(folders, verses)
    expect(result.folders).toEqual([
      { id: 'one', name: 'Faith', text: new Blob([JSON.stringify(folders[0])]).size + new Blob([JSON.stringify(verses[0])]).size, uploaded: 8, practice: 8, verses: 1 },
      { id: '', name: 'Unfiled', text: new Blob([JSON.stringify(verses[1])]).size, uploaded: 0, practice: 0, verses: 1 },
      { id: '', name: 'Unavailable folders', text: new Blob([JSON.stringify(verses[2])]).size, uploaded: 0, practice: 0, verses: 1 },
    ])
    expect(result).toMatchObject({ otherUploaded: 5, otherPractice: 6, missingAudio: 1 })
    expect(await readPracticeRecordingSizes()).toHaveLength(2)
  })

  it('surfaces storage failures rather than reporting empty folders', async () => {
    vi.spyOn(indexedDB, 'open').mockImplementation(() => { throw new Error('Storage unavailable') })
    await expect(estimateFolderUsage([], [])).rejects.toThrow('Storage unavailable')
    vi.restoreAllMocks()
  })

  it('counts readable AI cache response bytes without counting unrelated caches', async () => {
    const cache = { keys: vi.fn().mockResolvedValue(['one', 'two']), match: vi.fn()
      .mockImplementation(async (key: string) => new Response(key === 'one' ? 'model' : 'abc')) }
    const open = vi.fn().mockResolvedValue(cache)
    vi.stubGlobal('caches', { keys: vi.fn().mockResolvedValue(['other-app', 'verseabide-kokoro-bundle-v1']), open })
    await expect(readAiCacheUsage(new AbortController().signal)).resolves.toBe(8)
    expect(open).toHaveBeenCalledOnce()
    expect(open).toHaveBeenCalledWith('verseabide-kokoro-bundle-v1')
  })

  it('reports inaccessible AI cache responses', async () => {
    vi.stubGlobal('caches', {
      keys: vi.fn().mockResolvedValue(['verseabide-kokoro-bundle-v1']),
      open: vi.fn().mockResolvedValue({ keys: vi.fn().mockResolvedValue(['one']), match: vi.fn().mockResolvedValue(undefined) }),
    })
    await expect(readAiCacheUsage(new AbortController().signal)).rejects.toThrow('could not be measured')
  })

  it('stops measuring AI cache when cancelled', async () => {
    const open = vi.fn()
    vi.stubGlobal('caches', { keys: vi.fn().mockResolvedValue(['verseabide-kokoro-bundle-v1']), open })
    const controller = new AbortController()
    controller.abort()
    await expect(readAiCacheUsage(controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(open).not.toHaveBeenCalled()
  })
})
