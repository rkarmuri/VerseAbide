import { afterEach, describe, expect, it, vi } from 'vitest'
import { countEsvStorage, esvBooks, esvChapters, esvVerses, fetchEsvAudio, fetchEsvVerse, validateEsvStorage } from './esv'

describe('ESV references and storage', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('uses the ESV canon and includes 3 John 15', () => {
    expect(esvBooks()).toHaveLength(66)
    expect(esvChapters('3John')).toHaveLength(1)
    expect(esvVerses('3John.1')[14].reference).toBe('3 John 1:15')
    expect(esvVerses('Matt.17').map((verse) => verse.id)).not.toContain('Matt.17.21')
  })

  it('does not present chapters or verses for unknown picker identifiers', () => {
    expect(esvChapters('unknown')).toEqual([])
    expect(esvVerses('unknown.1')).toEqual([])
  })

  it('counts valid existing references and blocks unrecognized or truncated ranges', () => {
    expect(() => validateEsvStorage(['3 John 15', 'John 3:16-17'])).not.toThrow()
    expect(() => validateEsvStorage(['John 3:16 extra'])).toThrow('Cannot count')
    expect(() => validateEsvStorage(['John 3:16-999'])).toThrow('Cannot count')
  })

  it('reports duplicate and overlapping references, invalid references, and book limits', () => {
    expect(countEsvStorage(['John 3:16-17', 'John 3:17', 'not a reference', '2 John 1-7'])).toEqual({
      count: 10,
      uncounted: ['not a reference'],
      overLimitBooks: ['2 John'],
    })
    expect(() => validateEsvStorage(['not a reference', ...Array(501).fill('John 3:16')])).toThrow('Cannot count the ESV reference "not a reference"')
  })

  it('enforces the half-book limit for a short book', () => {
    expect(() => validateEsvStorage(['2 John 1-6'])).not.toThrow()
    expect(() => validateEsvStorage(['2 John 1-7'])).toThrow('half of 2 John')
  })

  it('excludes omitted ESV verse numbers from a book limit', () => {
    expect(() => validateEsvStorage(Array(336).fill('Mark 1:1'))).not.toThrow()
    expect(() => validateEsvStorage(Array(337).fill('Mark 1:1'))).toThrow('half of Mark')
  })

  it('enforces the 500-verse limit across books', () => {
    const references = [...Array(250).fill('John 3:16'), ...Array(250).fill('Psalm 23:1')]
    expect(() => validateEsvStorage(references)).not.toThrow()
    expect(() => validateEsvStorage([...references, 'Psalm 23:2'])).toThrow('500 verses')
  })

  it('counts references spanning chapters and books', () => {
    expect(() => validateEsvStorage(['John 3:35-4:2', '2 John 1:5-7'])).not.toThrow()
    expect(() => validateEsvStorage(['2 John 1:12-3 John 1:5'])).not.toThrow()
    expect(() => validateEsvStorage(['2 John 1:12-3 John 1:8'])).toThrow('half of 3 John')
  })

  it('surfaces proxy errors instead of showing an empty verse', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false,
      json: async () => ({ message: 'ESV unavailable.' }),
    })))
    await expect(fetchEsvVerse({ id: 'John.3.16', reference: 'John 3:16' })).rejects.toThrow('ESV unavailable.')
  })

  it('rejects a successful proxy response with no verse', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({}),
    })))
    await expect(fetchEsvVerse({ id: 'John.3.16', reference: 'John 3:16' })).rejects.toThrow('The ESV verse could not be loaded.')
  })

  it('uses a clear error if the proxy returns no error message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false,
      json: async () => ({ message: '' }),
    })))
    await expect(fetchEsvVerse({ id: 'John.3.16', reference: 'John 3:16' })).rejects.toThrow('The ESV verse could not be loaded.')
  })

  it('surfaces audio errors and rejects invalid audio blobs', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false,
      json: async () => ({ message: 'Audio unavailable.' }),
    })))
    await expect(fetchEsvAudio('John 3:16')).rejects.toThrow('Audio unavailable.')
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      blob: async () => new Blob(['not audio'], { type: 'text/plain' }),
    })))
    await expect(fetchEsvAudio('John 3:16')).rejects.toThrow('invalid audio')
  })
})
