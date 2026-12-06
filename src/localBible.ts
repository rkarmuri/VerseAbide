import { esvBooks } from './esv'
import type { ApiBibleBook, ApiBibleChapter, ApiBibleChapterText, ApiBibleVerse } from './apiBible'

export type LocalTranslation = 'WEB' | 'ASV' | 'KJV' | 'BSB'
export type LocalBible = { bible: { id: LocalTranslation }; code: LocalTranslation; label: string }

const ids = ('GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL ' +
  'MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV').split(' ')
const names = esvBooks().map((book) => book.name)
const books: ApiBibleBook[] = ids.map((id, index) => ({ id, name: names[index], nameLong: names[index] }))
const translations: LocalBible[] = [
  { bible: { id: 'WEB' }, code: 'WEB', label: 'World English Bible' },
  { bible: { id: 'ASV' }, code: 'ASV', label: 'American Standard Version' },
  { bible: { id: 'KJV' }, code: 'KJV', label: 'King James Version' },
  { bible: { id: 'BSB' }, code: 'BSB', label: 'Berean Standard Bible' },
]
type Verses = Array<[number, string]>
type BibleData = Record<string, Verses>
const cache = new Map<string, Promise<BibleData>>()

function isTranslation(id: string): id is LocalTranslation {
  return translations.some((item) => item.code === id)
}

async function load(id: string): Promise<BibleData> {
  if (!isTranslation(id)) throw new Error('This translation is not available.')
  let request = cache.get(id)
  if (!request) {
    request = fetch(`${import.meta.env.BASE_URL}bibles/${id.toLowerCase()}.json`).then(async (response) => {
      if (!response.ok) throw new Error(`${id} could not be loaded. Please try again.`)
      const data: unknown = await response.json()
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(`${id} data is invalid.`)
      return data as BibleData
    })
    cache.set(id, request)
    void request.catch(() => { if (cache.get(id) === request) cache.delete(id) })
  }
  return request
}

export async function fetchAvailableBibles(): Promise<LocalBible[]> {
  return translations
}

export async function fetchBibleBooks(id: string): Promise<ApiBibleBook[]> {
  await load(id)
  return books
}

export async function fetchBibleChapters(id: string, bookId: string): Promise<ApiBibleChapter[]> {
  const data = await load(id)
  const book = books.find((item) => item.id === bookId)
  if (!book) throw new Error('The selected book is unavailable.')
  return Object.keys(data).filter((key) => key.startsWith(`${bookId}.`))
    .map((key) => ({ id: key, number: key.split('.')[1], reference: `${book.name} ${key.split('.')[1]}` }))
    .sort((a, b) => Number(a.number) - Number(b.number))
}

export async function fetchBibleVerses(id: string, chapterId: string): Promise<ApiBibleVerse[]> {
  const data = await load(id)
  const verses = data[chapterId]
  const [bookId, chapter] = chapterId.split('.')
  const book = books.find((item) => item.id === bookId)
  if (!book || !verses) throw new Error('The selected chapter is unavailable.')
  return verses.filter(([, text]) => text.trim()).map(([number]) => ({ id: `${chapterId}.${number}`, reference: `${book.name} ${chapter}:${number}` }))
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export async function fetchBibleChapter(id: string, chapterId: string): Promise<{ chapter: ApiBibleChapterText; fumsToken: null }> {
  const data = await load(id)
  const verses = data[chapterId]
  const keys = Object.keys(data)
  const index = keys.indexOf(chapterId)
  const [bookId, number] = chapterId.split('.')
  const book = books.find((item) => item.id === bookId)
  if (!book || !verses || index < 0) throw new Error('The selected chapter is unavailable.')
  const link = (key: string | undefined) => {
    if (!key) return null
    const [bookId, chapterNumber] = key.split('.')
    return { id: key, bookId, number: chapterNumber }
  }
  return { chapter: {
    id: chapterId, number, reference: `${book.name} ${number}`,
    content: verses.filter(([, text]) => text.trim()).map(([verse, text]) => `<p><span class="v" data-number="${verse}">${verse}</span>${escapeHtml(text)}</p>`).join(''),
    previous: link(keys[index - 1]), next: link(keys[index + 1]),
  }, fumsToken: null }
}
