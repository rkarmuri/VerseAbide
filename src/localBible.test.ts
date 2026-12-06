import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchBibleChapter, fetchBibleChapters, fetchBibleVerses } from './localBible'

describe('bundled Reference translations', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('navigates across books and omits blank source verses', async () => {
    const fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        'JHN.21': [[1, 'Last chapter'], [2, '']],
        'ACT.1': [[1, 'Next book']],
      }),
    }))
    vi.stubGlobal('fetch', fetch)
    const { chapter } = await fetchBibleChapter('WEB', 'JHN.21')
    expect(chapter.next?.id).toBe('ACT.1')
    expect(chapter.content).not.toContain('data-number="2"')
    expect((await fetchBibleChapter('WEB', 'ACT.1')).chapter.previous?.id).toBe('JHN.21')
    expect(await fetchBibleVerses('WEB', 'JHN.21')).toEqual([{ id: 'JHN.21.1', reference: 'John 21:1' }])
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('reports loading failures and retries', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ 'GEN.1': [[1, 'Example']] }) })
    vi.stubGlobal('fetch', fetch)
    await expect(fetchBibleChapters('ASV', 'GEN')).rejects.toThrow('ASV could not be loaded')
    expect(await fetchBibleChapters('ASV', 'GEN')).toHaveLength(1)
    expect(fetch).toHaveBeenCalledTimes(2)
    await expect(fetchBibleChapter('NASB', 'GEN.1')).rejects.toThrow('not available')
  })
})
