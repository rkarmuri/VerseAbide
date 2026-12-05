import { afterEach, describe, expect, it, vi } from 'vitest'
import bibleApi, { createBibleHandler } from './bible.js'

function createResponse() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(name, value) {
      this.headers[name] = value
    },
    end(body) {
      this.body = body
    },
  }
}

describe('API.Bible server proxy', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('requires an environment key and never calls API.Bible without one', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const response = createResponse()

    await createBibleHandler(() => undefined)(
      { method: 'GET', url: '/api/bible?resource=bibles' },
      response,
    )

    expect(response.statusCode).toBe(503)
    expect(JSON.parse(response.body).message).toContain('Vercel project settings')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('can provide a local setup message when the key is missing', async () => {
    const response = createResponse()
    await createBibleHandler(
      () => undefined,
      'API_BIBLE_KEY is missing from .env.local. Add your key, then restart the dev server.',
    )({ method: 'GET', url: '/api/bible?resource=bibles' }, response)

    expect(response.statusCode).toBe(503)
    expect(JSON.parse(response.body).message).toContain('.env.local')
    expect(JSON.parse(response.body).message).toContain('restart')
  })

  it('proxies only the requested resource with the key in a server-side header', async () => {
    const fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ data: [{ id: 'nasb-id' }] }),
    }))
    vi.stubGlobal('fetch', fetch)
    const response = createResponse()

    await createBibleHandler(() => 'server-only-key')(
      { method: 'GET', url: '/api/bible?resource=bibles' },
      response,
    )

    expect(fetch).toHaveBeenCalledWith(
      'https://rest.api.bible/v1/bibles?language=eng',
      {
        headers: {
          Accept: 'application/json',
          'api-key': 'server-only-key',
        },
      },
    )
    expect(response.statusCode).toBe(200)
    expect(JSON.parse(response.body)).toEqual({ data: [{ id: 'nasb-id' }] })
  })

  it('rejects unsupported resources without constructing arbitrary upstream paths', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const response = createResponse()

    await createBibleHandler(() => 'server-only-key')(
      { method: 'GET', url: '/api/bible?resource=../../private' },
      response,
    )

    expect(response.statusCode).toBe(400)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('rejects methods other than GET', async () => {
    const response = createResponse()
    await createBibleHandler(() => 'key')({ method: 'POST' }, response)
    expect(response.statusCode).toBe(405)
    expect(response.headers.Allow).toBe('GET')
    expect(JSON.parse(response.body).message).toContain('Only GET')
  })

  it.each([
    ['books&bibleId=bible-1', '/bibles/bible-1/books'],
    ['chapters&bibleId=bible-1&bookId=GEN', '/bibles/bible-1/books/GEN/chapters'],
    ['verses&bibleId=bible-1&chapterId=GEN.1', '/bibles/bible-1/chapters/GEN.1/verses'],
    ['verse&bibleId=bible-1&verseId=GEN.1.1', '/bibles/bible-1/verses/GEN.1.1?content-type=text&include-titles=false&include-verse-numbers=false'],
    ['chapter&bibleId=bible-1&chapterId=GEN.1', '/bibles/bible-1/chapters/GEN.1?content-type=html&include-titles=true&include-verse-numbers=true&include-verse-spans=true'],
    ['search&bibleId=bible-1&query=hope+peace&offset=20', '/bibles/bible-1/search?query=hope+peace&limit=20&offset=20'],
  ])('proxies the %s request to the expected path', async (query, path) => {
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ data: [] }) }))
    vi.stubGlobal('fetch', fetch)
    const response = createResponse()
    await createBibleHandler(() => 'key')({ method: 'GET', url: `/api/bible?resource=${query}` }, response)
    expect(fetch).toHaveBeenCalledWith(
      `https://rest.api.bible/v1${path}`,
      expect.objectContaining({ headers: expect.objectContaining({ 'api-key': 'key' }) }),
    )
    expect(response.statusCode).toBe(200)
  })

  it.each([
    ['books', 'bibleId'],
    ['chapters', 'bibleId'],
    ['verses', 'bibleId'],
    ['verse', 'bibleId'],
    ['chapters&bibleId=bible-1', 'bookId'],
    ['verses&bibleId=bible-1', 'chapterId'],
    ['verse&bibleId=bible-1', 'verseId'],
    ['chapter&bibleId=bible-1', 'chapterId'],
    ['search', 'bibleId'],
    ['books&bibleId=..%2Fsecret', 'bibleId'],
    ['chapters&bibleId=bible-1&bookId=..%2Fsecret', 'bookId'],
    ['verses&bibleId=bible-1&chapterId=..%2Fsecret', 'chapterId'],
    ['verse&bibleId=bible-1&verseId=..%2Fsecret', 'verseId'],
  ])('rejects missing or unsafe IDs for %s', async (query, field) => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const response = createResponse()
    await createBibleHandler(() => 'key')({ method: 'GET', url: `/api/bible?resource=${query}` }, response)
    expect(response.statusCode).toBe(400)
    expect(JSON.parse(response.body).message).toBe(`A valid ${field} is required.`)
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each(['search&bibleId=bible-1&query=', 'search&bibleId=bible-1&query=hope&offset=-1', `search&bibleId=bible-1&query=${'a'.repeat(201)}`])(
    'rejects invalid search inputs without calling the provider: %s', async (query) => {
      const fetch = vi.fn()
      vi.stubGlobal('fetch', fetch)
      const response = createResponse()
      await createBibleHandler(() => 'key')({ method: 'GET', url: `/api/bible?resource=${query}` }, response)
      expect(response.statusCode).toBe(400)
      expect(fetch).not.toHaveBeenCalled()
    },
  )

  it.each([
    [404, 404, 'That Bible selection was not found.'],
    [429, 429, 'The API.Bible request limit has been reached. Please try again later.'],
    [500, 502, 'API.Bible could not complete the request. Check the key and Bible access.'],
  ])('maps upstream status %i to %i', async (status, expected, message) => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status })))
    const response = createResponse()
    await createBibleHandler(() => 'key')({ method: 'GET', url: '/api/bible?resource=bibles' }, response)
    expect(response.statusCode).toBe(expected)
    expect(JSON.parse(response.body).message).toBe(message)
  })

  it('reports network or response decoding failures', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network failed')))
    const response = createResponse()
    await createBibleHandler(() => 'key')({ method: 'GET', url: '/api/bible?resource=bibles' }, response)
    expect(response.statusCode).toBe(502)
    expect(JSON.parse(response.body).message).toContain('temporarily unavailable')
  })

  it('reads the deployment key through the default handler', async () => {
    vi.stubEnv('API_BIBLE_KEY', 'test-key')
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ data: [] }) }))
    vi.stubGlobal('fetch', fetch)
    const response = createResponse()
    await bibleApi({ method: 'GET', url: '/api/bible?resource=bibles' }, response)
    expect(fetch.mock.calls[0][1].headers['api-key']).toBe('test-key')
    expect(response.statusCode).toBe(200)
  })
})
