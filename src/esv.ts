import { bcv_parser } from 'bible-passage-reference-parser'
import * as english from 'bible-passage-reference-parser/esm/lang/en.js'
import type { ApiBibleBook, ApiBibleChapter, ApiBibleVerse, ApiBibleVerseResult } from './apiBible'

const parser = new bcv_parser(english)
export const ESV_STORAGE_LIMIT = 500

export function isEsvTranslation(translation: string) {
  return translation.trim().toUpperCase() === 'ESV'
}
parser.set_options({ osis_compaction_strategy: 'bcv' })
const versification = parser.translation_info()
const books = versification.books.slice(0, 66)
const omittedVerses: Record<string, string[]> = {
  Matt: ['17.21', '18.11', '23.14'],
  Mark: ['7.16', '9.44', '9.46', '11.26', '15.28'],
  Luke: ['17.36', '23.17'],
  John: ['5.4'],
  Acts: ['8.37', '15.34', '24.7', '28.29'],
  Rom: ['16.24'],
}
const names = [
  'Genesis', 'Exodus', 'Leviticus', 'Numbers', 'Deuteronomy', 'Joshua', 'Judges',
  'Ruth', '1 Samuel', '2 Samuel', '1 Kings', '2 Kings', '1 Chronicles', '2 Chronicles',
  'Ezra', 'Nehemiah', 'Esther', 'Job', 'Psalms', 'Proverbs', 'Ecclesiastes',
  'Song of Solomon', 'Isaiah', 'Jeremiah', 'Lamentations', 'Ezekiel', 'Daniel',
  'Hosea', 'Joel', 'Amos', 'Obadiah', 'Jonah', 'Micah', 'Nahum', 'Habakkuk',
  'Zephaniah', 'Haggai', 'Zechariah', 'Malachi', 'Matthew', 'Mark', 'Luke',
  'John', 'Acts', 'Romans', '1 Corinthians', '2 Corinthians', 'Galatians',
  'Ephesians', 'Philippians', 'Colossians', '1 Thessalonians', '2 Thessalonians',
  '1 Timothy', '2 Timothy', 'Titus', 'Philemon', 'Hebrews', 'James', '1 Peter',
  '2 Peter', '1 John', '2 John', '3 John', 'Jude', 'Revelation',
]

export function esvBooks(): ApiBibleBook[] {
  return books.map((id, index) => ({ id, name: names[index], nameLong: names[index] }))
}

export function esvChapters(book: string): ApiBibleChapter[] {
  return (versification.chapters[book] ?? []).map((_, index) => ({
    id: `${book}.${index + 1}`,
    number: String(index + 1),
    reference: `${book} ${index + 1}`,
  }))
}

export function esvVerses(chapter: string): ApiBibleVerse[] {
  const [book, chapterNumber] = chapter.split('.')
  const count = versification.chapters[book]?.[Number(chapterNumber) - 1] ?? 0
  const name = names[books.indexOf(book)]
  return Array.from({ length: count }, (_, index) => ({
    id: `${chapter}.${index + 1}`,
    reference: `${name} ${chapterNumber}:${index + 1}`,
  })).filter((verse) => !omittedVerses[book]?.includes(`${chapterNumber}.${verse.id.split('.').pop()}`))
}

export async function fetchEsvVerse(verse: ApiBibleVerse): Promise<ApiBibleVerseResult> {
  const query = new URLSearchParams({ reference: verse.reference })
  const response = await fetch(`/api/esv?${query}`)
  const result = await response.json() as { data?: { id: string; reference: string; content: string }; message?: string }
  if (!response.ok || !result.data) {
    throw new Error(result.message || 'The ESV verse could not be loaded.')
  }
  return { verse: result.data, fumsToken: null }
}

export async function fetchEsvAudio(reference: string): Promise<Blob> {
  const query = new URLSearchParams({ resource: 'audio', reference })
  const response = await fetch(`/api/esv?${query}`)
  if (!response.ok) {
    const result = await response.json() as { message?: string }
    throw new Error(result.message || 'ESV audio could not be loaded.')
  }
  const audio = await response.blob()
  if (!audio.size || !audio.type.startsWith('audio/')) throw new Error('ESV returned invalid audio.')
  return audio
}

export function countEsvStorage(references: string[]) {
  const totals = new Map<string, number>()
  let total = 0
  const uncounted: string[] = []
  const isInvalid = (valid: { valid: boolean; messages: object }) =>
    !valid.valid || Object.keys(valid.messages).some((message) =>
      message !== 'start_chapter_not_exist_in_single_chapter_book' && message !== 'start_chapter_1',
    )
  for (const reference of references) {
    const text = reference.trim()
    parser.parse(text)
    const parsed = parser.osis_and_indices()
    const invalid = parser.parsed_entities().some((entity) =>
      entity.entities.some((item) =>
        'valid' in item
          ? isInvalid(item.valid)
          : item.entities.some((part) => isInvalid(part.valid)),
      ),
    )
    const match = !invalid && parsed.length === 1 && parsed[0].indices[0] === 0 && parsed[0].indices[1] === text.length
      ? /^(\d?[A-Za-z]+)\.(\d+)\.(\d+)(?:-(\d?[A-Za-z]+)\.(\d+)\.(\d+))?$/.exec(parsed[0].osis)
      : null
    if (!match) {
      uncounted.push(reference)
      continue
    }
    const startBook = books.indexOf(match[1])
    const endBook = books.indexOf(match[4] ?? match[1])
    const startChapter = Number(match[2])
    const startVerse = Number(match[3])
    const endChapter = Number(match[5] ?? match[2])
    const endVerse = Number(match[6] ?? match[3])
    if (startBook < 0 || endBook < startBook) {
      uncounted.push(reference)
      continue
    }
    for (let bookIndex = startBook; bookIndex <= endBook; bookIndex += 1) {
      const book = books[bookIndex]
      const chapters = versification.chapters[book]
      const firstChapter = bookIndex === startBook ? startChapter : 1
      const lastChapter = bookIndex === endBook ? endChapter : chapters.length
      let count = 0
      for (let chapter = firstChapter; chapter <= lastChapter; chapter += 1) {
        const firstVerse = bookIndex === startBook && chapter === startChapter ? startVerse : 1
        const lastVerse = bookIndex === endBook && chapter === endChapter ? endVerse : chapters[chapter - 1]
        count += lastVerse - firstVerse + 1
      }
      total += count
      totals.set(book, (totals.get(book) ?? 0) + count)
    }
  }
  const overLimitBooks: string[] = []
  for (const [book, count] of totals) {
    const bookSize = versification.chapters[book].reduce((sum, chapter) => sum + chapter, 0) -
      (omittedVerses[book]?.length ?? 0)
    if (count > Math.floor(bookSize / 2)) {
      overLimitBooks.push(names[books.indexOf(book)])
    }
  }
  return { count: total, uncounted, overLimitBooks }
}

export function validateEsvStorage(references: string[]): void {
  const { count, uncounted, overLimitBooks } = countEsvStorage(references)
  if (uncounted.length) throw new Error(`Cannot count the ESV reference "${uncounted[0]}". Remove it before saving ESV verses.`)
  if (count > ESV_STORAGE_LIMIT) throw new Error('The ESV storage limit is 500 verses. Remove ESV verses before adding another.')
  if (overLimitBooks.length) throw new Error(`The ESV storage limit is half of ${overLimitBooks[0]}. Remove ESV verses from this book before adding another.`)
}
