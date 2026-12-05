import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  fetchAvailableBibles,
  fetchBibleBooks,
  fetchBibleChapters,
  fetchBibleChapter,
  fetchBibleVerse,
  fetchBibleVerses,
  trackBibleView,
  searchBible,
} from './apiBible'

describe('Bible selection client', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('recognizes supported translations, deduplicates them, and keeps their intended order', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({
        data: [
          { id: 'other', abbreviation: 'ESV', name: 'English Standard Version' },
          { id: 'nkjv', abbreviation: '', name: 'New King James Version' },
          { id: 'nlt', abbreviation: '', name: '', nameLocal: 'New Living Translation' },
          { id: 'nasb', abbreviation: 'NASB 1995', name: 'NASB 1995' },
          { id: 'duplicate', abbreviation: 'NASB', name: 'Another NASB' },
        ],
      }),
    })))
    const bibles = await fetchAvailableBibles()
    expect(bibles.map(({ bible, code, label }) => ({ id: bible.id, code, label }))).toEqual([
      { id: 'nasb', code: 'NASB', label: 'NASB 1995' },
      { id: 'nlt', code: 'NLT', label: 'NLT' },
      { id: 'nkjv', code: 'NKJV', label: 'New King James Version' },
    ])
  })

  it('requests books, chapters and verses with encoded identifiers', async () => {
    const fetch = vi.fn(async (url: string) => ({
      url,
      ok: true,
      json: async () => ({ data: [{ id: 'result' }] }),
    }))
    vi.stubGlobal('fetch', fetch)
    await expect(fetchBibleBooks('bible')).resolves.toEqual([{ id: 'result' }])
    await expect(fetchBibleChapters('bible', 'GEN')).resolves.toEqual([{ id: 'result' }])
    await expect(fetchBibleVerses('bible', 'GEN.1')).resolves.toEqual([{ id: 'result' }])
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      '/api/bible?resource=books&bibleId=bible',
      '/api/bible?resource=chapters&bibleId=bible&bookId=GEN',
      '/api/bible?resource=verses&bibleId=bible&chapterId=GEN.1',
    ])
  })

  it('returns verse data and tracks attribution only when a token exists', async () => {
    const track = vi.fn()
    vi.stubGlobal('fums', track)
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({
        data: { id: 'GEN.1.1', reference: 'Genesis 1:1', content: 'In the beginning.' },
      }),
    })))
    const result = await fetchBibleVerse('bible', 'GEN.1.1')
    expect(result.verse.reference).toBe('Genesis 1:1')
    expect(result.fumsToken).toBeNull()
    trackBibleView(result.fumsToken)
    expect(track).not.toHaveBeenCalled()
    trackBibleView('view-token')
    expect(track).toHaveBeenCalledWith('trackView', 'view-token')
  })

  it('requests chapter content and paginated search results with view tokens', async () => {
    const fetch = vi.fn(async (url: string) => ({
      url, ok: true, json: async () => ({ data: { id: 'result' }, meta: { fumsToken: 'token' } }),
    }))
    vi.stubGlobal('fetch', fetch)
    await expect(fetchBibleChapter('bible', 'JHN.15')).resolves.toEqual({ chapter: { id: 'result' }, fumsToken: 'token' })
    await expect(searchBible('bible', 'hope & peace', 20)).resolves.toEqual({ results: { id: 'result' }, fumsToken: 'token' })
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      '/api/bible?resource=chapter&bibleId=bible&chapterId=JHN.15',
      '/api/bible?resource=search&bibleId=bible&query=hope+%26+peace&offset=20',
    ])
  })

  it.each([
    ['Selection not found.', 'Selection not found.'],
    ['', 'The Bible selection could not be loaded.'],
  ])('surfaces a failed request with message %s', async (message, expected) => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false,
      json: async () => ({ message }),
    })))
    await expect(fetchBibleBooks('missing')).rejects.toThrow(expected)
  })
})
