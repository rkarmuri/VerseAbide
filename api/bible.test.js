import { afterEach, describe, expect, it, vi } from 'vitest'
import { createBibleHandler } from './bible.js'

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
})
