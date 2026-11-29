function send(response, status, body) {
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Cache-Control', 'no-store')
  response.end(JSON.stringify(body))
}

export function createEsvHandler(getKey) {
  return async function esvHandler(request, response) {
    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET')
      send(response, 405, { message: 'Only GET requests are supported.' })
      return
    }
    const key = getKey()
    if (!key) {
      send(response, 503, { message: 'ESV_API_KEY is not configured on the server.' })
      return
    }
    const reference = new URL(request.url || '/', 'http://localhost').searchParams.get('reference') ?? ''
    if (!/^(?:[1-3] )?[A-Za-z ]{2,40} \d{1,3}:\d{1,3}$/.test(reference)) {
      send(response, 400, { message: 'Choose a valid ESV verse.' })
      return
    }
    const params = new URLSearchParams({
      q: reference,
      'include-passage-references': 'false',
      'include-verse-numbers': 'false',
      'include-headings': 'false',
      'include-footnotes': 'false',
      'include-short-copyright': 'false',
      'indent-paragraphs': '0',
      'indent-poetry': 'false',
    })
    try {
      const upstream = await fetch(`https://api.esv.org/v3/passage/text/?${params}`, {
        headers: { Authorization: `Token ${key}`, Accept: 'application/json' },
      })
      if (!upstream.ok) {
        send(response, upstream.status === 429 ? 429 : 502, {
          message: upstream.status === 429
            ? 'The ESV API request limit has been reached. Please try again later.'
            : 'ESV could not complete the request. Check the API key and try again.',
        })
        return
      }
      const result = await upstream.json()
      const range = result.parsed?.[0]
      if (!Array.isArray(range) || result.parsed.length !== 1 || range.length !== 2 ||
          range[0] !== range[1] || typeof result.canonical !== 'string' ||
          typeof result.passages?.[0] !== 'string' || !result.passages[0].trim()) {
        send(response, 404, { message: 'This verse is not available individually in the ESV. Choose another verse.' })
        return
      }
      send(response, 200, { data: {
        id: String(range[0]),
        reference: result.canonical,
        content: result.passages[0].trim(),
      } })
    } catch {
      send(response, 502, { message: 'ESV is temporarily unavailable. Please try again.' })
    }
  }
}

export default function esvApi(request, response) {
  return createEsvHandler(() => process.env.ESV_API_KEY)(request, response)
}
