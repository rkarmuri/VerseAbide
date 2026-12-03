import { beforeEach, describe, expect, it } from 'vitest'
import {
  deleteExpiredPracticeRecordings,
  deletePracticeRecording,
  deleteTreasurePracticeHistory,
  PRACTICE_RETENTION_MS,
  readPracticeRecording,
  readPracticeRecordings,
  readPracticeRecalls,
  renamePracticeRecording,
  savePracticeRecording,
} from './practiceStorage'
import { readVerseAudio, saveVerseAudio } from './audioStorage'

describe('practice recording storage', () => {
  beforeEach(async () => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase('verseabide-practice')
      request.onsuccess = () => resolve()
      request.onerror = () => reject(request.error)
      request.onblocked = () => reject(new Error('Practice database reset was blocked.'))
    })
  })

  it('replaces a verse recording atomically without duplicating its recall mark', async () => {
    const now = Date.now()
    await savePracticeRecording('weekly', 'verse-1', new Blob(['first'], { type: 'audio/webm' }), 12, now - 1000)
    await savePracticeRecording('weekly', 'verse-1', new Blob(['second'], { type: 'audio/mp4' }), 25, now)
    const saved = await readPracticeRecording('weekly', 'verse-1')
    expect(saved).toMatchObject({ createdAt: now, duration: 25 })
    expect(saved?.blob.type).toBe('audio/mp4')
    expect(saved?.blob.size).toBe(6)
    expect(await readPracticeRecalls()).toEqual([{ id: 'weekly:verse-1', source: 'weekly', verseId: 'verse-1', recalledAt: now }])
    expect(await readPracticeRecording('treasures', 'verse-1')).toBeNull()
  })

  it('expires only practice audio at 30 days and preserves recall marks and uploaded audio', async () => {
    const now = Date.now()
    await saveVerseAudio('verse-1', new Blob(['uploaded']))
    await savePracticeRecording('treasures', 'verse-1', new Blob(['expired']), 10, now - PRACTICE_RETENTION_MS)
    await savePracticeRecording('weekly', 'verse-2', new Blob(['fresh']), 10, now - PRACTICE_RETENTION_MS + 60_000)
    await deleteExpiredPracticeRecordings(now)
    expect(await readPracticeRecording('treasures', 'verse-1')).toBeNull()
    expect(await readPracticeRecording('weekly', 'verse-2')).not.toBeNull()
    expect(await readPracticeRecalls()).toHaveLength(2)
    expect(await readVerseAudio('verse-1')).not.toBeNull()
    await deletePracticeRecording('weekly', 'verse-2')
    expect(await readPracticeRecording('weekly', 'verse-2')).toBeNull()
    expect(await readPracticeRecalls()).toHaveLength(2)
  })

  it('removes a deleted treasure’s practice history without affecting weekly entries', async () => {
    await savePracticeRecording('treasures', 'verse-1', new Blob(['personal']), 10)
    await savePracticeRecording('weekly', 'verse-1', new Blob(['weekly']), 10)
    await deleteTreasurePracticeHistory(['verse-1'])
    expect(await readPracticeRecording('treasures', 'verse-1')).toBeNull()
    expect(await readPracticeRecording('weekly', 'verse-1')).not.toBeNull()
    expect(await readPracticeRecalls()).toEqual([expect.objectContaining({ id: 'weekly:verse-1' })])
  })

  it('lists unexpired recordings and persists names across replacement without changing recall dates', async () => {
    const now = Date.now()
    await savePracticeRecording('treasures', 'one', new Blob(['old']), 4, now - 1000)
    await savePracticeRecording('weekly', 'two', new Blob(['expired']), 4, now - PRACTICE_RETENTION_MS)
    await renamePracticeRecording('treasures', 'one', '  Evening practice  ')
    expect(await readPracticeRecalls()).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'treasures:one', recalledAt: now - 1000 })]))
    expect(await readPracticeRecordings(now)).toEqual([expect.objectContaining({ id: 'treasures:one', name: 'Evening practice' })])
    await savePracticeRecording('treasures', 'one', new Blob(['new']), 8, now)
    expect(await readPracticeRecording('treasures', 'one')).toMatchObject({ name: 'Evening practice', duration: 8 })
    expect(await readPracticeRecalls()).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'treasures:one', recalledAt: now })]))
    await expect(renamePracticeRecording('weekly', 'two', 'Expired')).rejects.toThrow('no longer available')
    await expect(renamePracticeRecording('treasures', 'one', '  ')).rejects.toThrow('Enter a recording name')
  })
})
