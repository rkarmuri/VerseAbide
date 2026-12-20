import { bcv_parser } from 'bible-passage-reference-parser'
import * as english from 'bible-passage-reference-parser/esm/lang/en.js'
import weeklySchedule from './weeklySchedule.json'
import { studyCollections } from './studyCollections'

export const homeFoundationReferences = {
  colossians: 'Colossians 3:16',
  john: 'John 15:7',
  psalm: 'Psalm 119:11',
} as const

export const translationLimits = { NASB: 1000, NLT: 500, NKJV: 500, TLB: 500 } as const
export type LimitedTranslation = keyof typeof translationLimits
type VerseReference = { reference: string; translation: string }
type TranslationCount = { count: number; uncounted: string[]; completeBooks: string[] }

const parser = new bcv_parser(english)
parser.set_options({ osis_compaction_strategy: 'bcv' })
const translationSystems: Record<LimitedTranslation, string> = { NASB: 'default', NLT: 'nlt', NKJV: 'kjv', TLB: 'default' }
const canonicalBooks = parser.translation_info().books.slice(0, 66)
const referenceCache = new Map<string, string[] | null>()

export function limitedTranslation(translation: string): LimitedTranslation | null {
  const value = translation.trim().toUpperCase().replace(/[®™]/g, '')
  if (/^(?:NASB(?:[\s-]*(?:1995|95|2020)|\s*\((?:1995|95|2020)\))?|NEW AMERICAN STANDARD BIBLE(?:\s+(?:1995|2020))?)$/.test(value)) return 'NASB'
  if (/^(?:NLT|NEW LIVING TRANSLATION)$/.test(value)) return 'NLT'
  if (/^(?:NKJV|NEW KING JAMES VERSION)$/.test(value)) return 'NKJV'
  if (/^(?:TLB|THE LIVING BIBLE|LIVING BIBLE)$/.test(value)) return 'TLB'
  return null
}

export function restrictedAudioMessage(translation: string): string | null {
  const code = limitedTranslation(translation)
  return code && code !== 'NASB'
    ? `${code} playback and recording are unavailable until permission is confirmed.`
    : null
}

export function weeklyTranslation(reference: string): string {
  return /,\s*(NASB|NLT|NKJV|TLB)\s*$/i.exec(reference)?.[1] ?? ''
}

function verseIds(reference: string, translation: LimitedTranslation): string[] | null {
  const text = reference.trim()
  const cacheKey = `${translation}:${text}`
  if (referenceCache.has(cacheKey)) return referenceCache.get(cacheKey) ?? null
  const system = translationSystems[translation]
  parser.set_options({ versification_system: system })
  const versification = parser.translation_info(system)
  parser.parse(text)
  const parsed = parser.osis_and_indices()
  const invalid = parser.parsed_entities().some((entity) =>
    entity.entities.some((item) =>
      'valid' in item ? !item.valid.valid : item.entities.some((part) => !part.valid.valid),
    ),
  )
  if (invalid || parsed.length !== 1 || parsed[0].indices[0] !== 0 || parsed[0].indices[1] !== text.length) {
    referenceCache.set(cacheKey, null)
    return null
  }
  const ids = new Set<string>()
  for (const range of parsed[0].osis.split(',')) {
    const match = /^(\d?[A-Za-z]+)\.(\d+)\.(\d+)(?:-(\d?[A-Za-z]+)\.(\d+)\.(\d+))?$/.exec(range)
    if (!match) {
      referenceCache.set(cacheKey, null)
      return null
    }
    const firstBook = canonicalBooks.indexOf(match[1])
    const lastBook = canonicalBooks.indexOf(match[4] ?? match[1])
    if (firstBook < 0 || lastBook < firstBook) {
      referenceCache.set(cacheKey, null)
      return null
    }
    const startChapter = Number(match[2])
    const endChapter = Number(match[5] ?? match[2])
    const startVerse = Number(match[3])
    const endVerse = Number(match[6] ?? match[3])
    for (let bookIndex = firstBook; bookIndex <= lastBook; bookIndex += 1) {
      const book = canonicalBooks[bookIndex]
      const chapters = versification.chapters[book]
      const firstChapter = bookIndex === firstBook ? startChapter : 1
      const lastChapter = bookIndex === lastBook ? endChapter : chapters.length
      for (let chapter = firstChapter; chapter <= lastChapter; chapter += 1) {
        const first = bookIndex === firstBook && chapter === startChapter ? startVerse : 1
        const last = bookIndex === lastBook && chapter === endChapter ? endVerse : chapters[chapter - 1]
        for (let verse = first; verse <= last; verse += 1) ids.add(`${book}.${chapter}.${verse}`)
      }
    }
  }
  const result = [...ids]
  referenceCache.set(cacheKey, result)
  return result
}

const bundledReferences: VerseReference[] = [
  ...weeklySchedule.flatMap((verse) => {
    const match = /,\s*(NASB|NLT|NKJV|TLB)\s*$/i.exec(verse.reference)
    return match ? [{ reference: verse.reference.slice(0, match.index), translation: match[1] }] : []
  }),
  ...Object.values(homeFoundationReferences).map((reference) => ({ reference, translation: 'NASB' })),
  ...studyCollections.flatMap(({ passage }) => passage ? [{ reference: passage.reference, translation: passage.translation }] : []),
]

export function countTranslationVerses(saved: VerseReference[]): Record<LimitedTranslation, TranslationCount> {
  const empty = () => ({ ids: new Set<string>(), uncounted: new Set<string>() })
  const counts: Record<LimitedTranslation, ReturnType<typeof empty>> = {
    NASB: empty(), NLT: empty(), NKJV: empty(), TLB: empty(),
  }
  for (const entry of [...bundledReferences, ...saved]) {
    const code = limitedTranslation(entry.translation)
    if (!code) continue
    const ids = verseIds(entry.reference, code)
    if (!ids) counts[code].uncounted.add(entry.reference)
    else for (const id of ids) counts[code].ids.add(id)
  }
  function summary(code: LimitedTranslation): TranslationCount {
    const { ids, uncounted } = counts[code]
    const versification = parser.translation_info(translationSystems[code])
    const completeBooks = canonicalBooks.filter((book) => {
      const chapters = versification.chapters[book]
      if (ids.size < chapters.reduce((sum, length) => sum + length, 0)) return false
      return chapters.every((length, chapter) =>
        Array.from({ length }, (_, verse) => `${book}.${chapter + 1}.${verse + 1}`).every((id) => ids.has(id)),
      )
    })
    return { count: ids.size, uncounted: [...uncounted], completeBooks }
  }
  return { NASB: summary('NASB'), NLT: summary('NLT'), NKJV: summary('NKJV'), TLB: summary('TLB') }
}

export function validateTranslationChange(existing: VerseReference[], next: VerseReference[], translation: string, isEdit: boolean): string | null {
  const code = limitedTranslation(translation)
  if (!code) return null
  const current = countTranslationVerses(existing)[code]
  const updated = countTranslationVerses(next)[code]
  if (updated.uncounted.length && !(isEdit && updated.uncounted.length < current.uncounted.length)) {
    return `Cannot verify the ${code} verse limit. Correct these references first: ${updated.uncounted.join(', ')}.`
  }
  const newCompleteBook = updated.completeBooks.find((book) => !current.completeBooks.includes(book))
  if (newCompleteBook || (updated.completeBooks.length && !isEdit)) {
    return `${code} cannot include a complete Bible book (${newCompleteBook ?? updated.completeBooks[0]}).`
  }
  if (updated.count > translationLimits[code] && (!isEdit || updated.count >= current.count)) {
    return `The ${code} limit is ${translationLimits[code]} distinct verses, including bundled and saved verses.`
  }
  return null
}
