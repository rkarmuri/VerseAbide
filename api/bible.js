const API_BASE_URL = 'https://rest.api.bible/v1'
const SAFE_ID = /^[a-zA-Z0-9._-]{1,80}$/

function sendJson(response, status, body) {
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.end(JSON.stringify(body))
}

function readId(url, name, response) {
  const value = url.searchParams.get(name)
  if (!value || !SAFE_ID.test(value)) {
    sendJson(response, 400, { message: `A valid ${name} is required.` })
    return null
  }
  return value
}

export function createBibleHandler(
  getApiKey,
  missingKeyMessage = 'API_BIBLE_KEY is not configured in the Vercel project settings.',
) {
  return async function bibleHandler(request, response) {
    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET')
      sendJson(response, 405, { message: 'Only GET requests are supported.' })
      return
    }

    const apiKey = getApiKey()
    if (!apiKey) {
      sendJson(response, 503, {
        message: missingKeyMessage,
      })
      return
    }

    const url = new URL(request.url || '/', 'http://localhost')
    const resource = url.searchParams.get('resource')
    let path

    if (resource === 'bibles') {
      path = '/bibles?language=eng'
    } else if (resource === 'books') {
      const bibleId = readId(url, 'bibleId', response)
      if (!bibleId) return
      path = `/bibles/${bibleId}/books`
    } else if (resource === 'chapters') {
      const bibleId = readId(url, 'bibleId', response)
      if (!bibleId) return
      const bookId = readId(url, 'bookId', response)
      if (!bookId) return
      path = `/bibles/${bibleId}/books/${bookId}/chapters`
    } else if (resource === 'verses') {
      const bibleId = readId(url, 'bibleId', response)
      if (!bibleId) return
      const chapterId = readId(url, 'chapterId', response)
      if (!chapterId) return
      path = `/bibles/${bibleId}/chapters/${chapterId}/verses`
    } else if (resource === 'verse') {
      const bibleId = readId(url, 'bibleId', response)
      if (!bibleId) return
      const verseId = readId(url, 'verseId', response)
      if (!verseId) return
      path = `/bibles/${bibleId}/verses/${verseId}?content-type=text&include-titles=false&include-verse-numbers=false`
    } else if (resource === 'chapter') {
      const bibleId = readId(url, 'bibleId', response)
      if (!bibleId) return
      const chapterId = readId(url, 'chapterId', response)
      if (!chapterId) return
      path = `/bibles/${bibleId}/chapters/${chapterId}?content-type=html&include-titles=true&include-verse-numbers=true&include-verse-spans=true`
    } else if (resource === 'search') {
      const bibleId = readId(url, 'bibleId', response)
      if (!bibleId) return
      const query = url.searchParams.get('query')?.trim()
      const offset = url.searchParams.get('offset') || '0'
      if (!query || query.length > 200 || !/^\d{1,6}$/.test(offset)) {
        sendJson(response, 400, { message: 'Enter a search of up to 200 characters and a valid offset.' })
        return
      }
      const params = new URLSearchParams({ query, limit: '20', offset })
      path = `/bibles/${bibleId}/search?${params}`
    } else {
      sendJson(response, 400, { message: 'Choose a supported Bible resource.' })
      return
    }

    try {
      const upstream = await fetch(`${API_BASE_URL}${path}`, {
        headers: {
          Accept: 'application/json',
          'api-key': apiKey,
        },
      })
      if (!upstream.ok) {
        if (upstream.status === 404) {
          sendJson(response, 404, { message: 'That Bible selection was not found.' })
        } else if (upstream.status === 429) {
          sendJson(response, 429, {
            message: 'The API.Bible request limit has been reached. Please try again later.',
          })
        } else {
          sendJson(response, 502, {
            message: 'API.Bible could not complete the request. Check the key and Bible access.',
          })
        }
        return
      }

      response.statusCode = 200
      response.setHeader('Content-Type', 'application/json; charset=utf-8')
      response.end(JSON.stringify(await upstream.json()))
    } catch {
      sendJson(response, 502, {
        message: 'API.Bible is temporarily unavailable. Please try again.',
      })
    }
  }
}

export default function bibleApi(request, response) {
  return createBibleHandler(() => process.env.API_BIBLE_KEY)(request, response)
}
