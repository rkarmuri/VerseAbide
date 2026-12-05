export type ApiBible = {
  id: string
  abbreviation: string
  abbreviationLocal: string
  name: string
  nameLocal: string
}

export type ApiBibleBook = {
  id: string
  name: string
  nameLong: string
}

export type ApiBibleChapter = {
  id: string
  number: string
  reference: string
}

export type ApiBibleVerse = {
  id: string
  reference: string
}

export type ApiBibleVerseText = ApiBibleVerse & {
  content: string
  copyright?: string
}

export type ApiBibleVerseResult = {
  verse: ApiBibleVerseText
  fumsToken: string | null
}

export type ApiBibleChapterText = ApiBibleChapter & {
  content: string
  copyright?: string
  next?: { id: string; bookId: string; number: string } | null
  previous?: { id: string; bookId: string; number: string } | null
}

export type ApiBibleSearch = {
  total: number
  offset: number
  limit: number
  verses: Array<{ id: string; chapterId: string; reference: string; text: string }>
  passages?: Array<{ reference: string; chapterIds: string[]; content: string; copyright?: string }>
}

type ApiResponse<T> = {
  data: T
  meta?: { fumsToken?: string }
}

const API_PATH = '/api/bible'
const TRANSLATION_CODES = ['NASB', 'NLT', 'NKJV'] as const

async function requestApiBible<T>(
  params: Record<string, string>,
): Promise<ApiResponse<T>> {
  const query = new URLSearchParams(params)
  const response = await fetch(`${API_PATH}?${query.toString()}`)
  const result = (await response.json()) as ApiResponse<T> & {
    message?: string
  }
  if (!response.ok) {
    throw new Error(result.message || 'The Bible selection could not be loaded.')
  }
  return result
}

function translationCode(bible: ApiBible): (typeof TRANSLATION_CODES)[number] | null {
  const identifyingText = [
    bible.abbreviation,
    bible.abbreviationLocal,
    bible.name,
    bible.nameLocal,
  ]
    .join(' ')
    .toUpperCase()

  return (
    TRANSLATION_CODES.find((code) => {
      if (code === 'NASB') {
        return /\bNASB(?:\s*1995|\s*95)?\b|\bNEW AMERICAN STANDARD BIBLE\b/.test(
          identifyingText,
        )
      }
      if (code === 'NLT') {
        return /\bNLT\b|\bNEW LIVING TRANSLATION\b/.test(identifyingText)
      }
      return /\bNKJV\b|\bNEW KING JAMES VERSION\b/.test(identifyingText)
    }) ?? null
  )
}

export async function fetchAvailableBibles(): Promise<Array<{
  bible: ApiBible
  code: (typeof TRANSLATION_CODES)[number]
  label: string
}>> {
  const { data } = await requestApiBible<ApiBible[]>({ resource: 'bibles' })
  const byCode = new Map<string, { bible: ApiBible; code: string; label: string }>()
  for (const bible of data) {
    const code = translationCode(bible)
    if (code && !byCode.has(code)) {
      byCode.set(code, {
        bible,
        code,
        label: bible.name || bible.abbreviation || code,
      })
    }
  }
  return TRANSLATION_CODES.flatMap((code) => {
    const match = byCode.get(code)
    return match ? [{ ...match, code }] : []
  })
}

export async function fetchBibleBooks(bibleId: string): Promise<ApiBibleBook[]> {
  const { data } = await requestApiBible<ApiBibleBook[]>({
    resource: 'books',
    bibleId,
  })
  return data
}

export async function fetchBibleChapters(
  bibleId: string,
  bookId: string,
): Promise<ApiBibleChapter[]> {
  const { data } = await requestApiBible<ApiBibleChapter[]>({
    resource: 'chapters',
    bibleId,
    bookId,
  })
  return data
}

export async function fetchBibleVerses(
  bibleId: string,
  chapterId: string,
): Promise<ApiBibleVerse[]> {
  const { data } = await requestApiBible<ApiBibleVerse[]>({
    resource: 'verses',
    bibleId,
    chapterId,
  })
  return data
}

export async function fetchBibleVerse(
  bibleId: string,
  verseId: string,
): Promise<ApiBibleVerseResult> {
  const { data, meta } = await requestApiBible<ApiBibleVerseText>({
    resource: 'verse',
    bibleId,
    verseId,
  })
  return { verse: data, fumsToken: meta?.fumsToken ?? null }
}

export async function fetchBibleChapter(
  bibleId: string,
  chapterId: string,
): Promise<{ chapter: ApiBibleChapterText; fumsToken: string | null }> {
  const { data, meta } = await requestApiBible<ApiBibleChapterText>({
    resource: 'chapter', bibleId, chapterId,
  })
  return { chapter: data, fumsToken: meta?.fumsToken ?? null }
}

export async function searchBible(
  bibleId: string,
  query: string,
  offset = 0,
): Promise<{ results: ApiBibleSearch; fumsToken: string | null }> {
  const { data, meta } = await requestApiBible<ApiBibleSearch>({
    resource: 'search', bibleId, query, offset: String(offset),
  })
  return { results: data, fumsToken: meta?.fumsToken ?? null }
}

export function trackBibleView(token: string | null) {
  if (token) window.fums?.('trackView', token)
}
