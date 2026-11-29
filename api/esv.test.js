import { afterEach, describe, expect, it, vi } from 'vitest'
import esvApi, { createEsvHandler } from './esv.js'

function response() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(name, value) { this.headers[name] = value },
    end(value) { this.body = value },
  }
}

describe('ESV proxy', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('keeps the key on the server and returns the selected verse', async () => {
    const fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ parsed: [[64001015, 64001015]], canonical: '3 John 15', passages: ['Example verse.'] }),
    }))
    vi.stubGlobal('fetch', fetch)
    const res = response()
    await createEsvHandler(() => 'secret')({ method: 'GET', url: '/api/esv?reference=3%20John%201%3A15' }, res)
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body).data).toEqual({ id: '64001015', reference: '3 John 15', content: 'Example verse.' })
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Token secret')
    expect(res.headers['Cache-Control']).toBe('no-store')
  })

  it('reports missing credentials, invalid references, and verses returned as a range', async () => {
    const missing = response()
    await createEsvHandler(() => '')({ method: 'GET' }, missing)
    expect(missing.statusCode).toBe(503)
    const invalid = response()
    await createEsvHandler(() => 'key')({ method: 'GET', url: '/api/esv?reference=John%203' }, invalid)
    expect(invalid.statusCode).toBe(400)
    const missingReference = response()
    await createEsvHandler(() => 'key')({ method: 'GET' }, missingReference)
    expect(missingReference.statusCode).toBe(400)
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ parsed: [[40017020, 40017022]], canonical: 'Matthew 17:20–22', passages: ['Example.'] }),
    })))
    const grouped = response()
    await createEsvHandler(() => 'key')({ method: 'GET', url: '/api/esv?reference=Matthew%2017%3A21' }, grouped)
    expect(grouped.statusCode).toBe(404)
  })

  it('rejects non-GET requests and upstream failures', async () => {
    const method = response()
    await createEsvHandler(() => 'key')({ method: 'POST' }, method)
    expect(method.statusCode).toBe(405)
    expect(method.headers.Allow).toBe('GET')
    for (const [status, expected] of [[429, 429], [401, 502]]) {
      vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status })))
      const res = response()
      await createEsvHandler(() => 'key')({ method: 'GET', url: '/api/esv?reference=John%203%3A16' }, res)
      expect(res.statusCode).toBe(expected)
      expect(JSON.parse(res.body).message).toBeTruthy()
    }
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network error')))
    const res = response()
    await createEsvHandler(() => 'key')({ method: 'GET', url: '/api/esv?reference=John%203%3A16' }, res)
    expect(res.statusCode).toBe(502)
    expect(JSON.parse(res.body).message).toContain('temporarily unavailable')
  })

  it('does not expose malformed upstream data', async () => {
    for (const data of [
      {},
      { parsed: [[43003016]], canonical: 'John 3:16', passages: ['Example.'] },
      { parsed: [[43003016, 43003016]], passages: ['Example.'] },
      { parsed: [[43003016, 43003016]], canonical: 'John 3:16', passages: [''] },
    ]) {
      vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => data })))
      const res = response()
      await createEsvHandler(() => 'key')({ method: 'GET', url: '/api/esv?reference=John%203%3A16' }, res)
      expect(res.statusCode).toBe(404)
    }
  })

  it('reads the deployment key only on the server', async () => {
    vi.stubEnv('ESV_API_KEY', 'deployment-key')
    const fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ parsed: [[43003016, 43003016]], canonical: 'John 3:16', passages: ['Example.'] }),
    }))
    vi.stubGlobal('fetch', fetch)
    const res = response()
    await esvApi({ method: 'GET', url: '/api/esv?reference=John%203%3A16' }, res)
    expect(res.statusCode).toBe(200)
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Token deployment-key')
  })
})
