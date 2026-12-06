import { useEffect, useRef, useState } from 'react'
import {
  fetchBibleBooks, fetchBibleChapters, fetchBibleVerses,
  type LocalBible, type LocalTranslation,
} from './localBible'
import type { ApiBibleBook, ApiBibleChapter, ApiBibleVerse } from './apiBible'
import { bookAbbreviation, bookTestament, type ReferenceTarget } from './referenceUtils'
import { useReferenceDialog } from './useReferenceDialog'

type AvailableBible = LocalBible
type Translation = LocalTranslation
type Step = 'translation' | 'book' | 'chapter' | 'verse'
type Props = {
  bibles: AvailableBible[]
  translationsLoading: boolean
  translationsError: string
  currentCode: Translation
  currentChapterId: string
  currentVerse?: number
  onRetryTranslations: () => void
  onClose: () => void
  onSelect: (code: Translation, target: ReferenceTarget) => void
}

const translations: Translation[] = ['WEB', 'ASV', 'KJV', 'BSB']
const titles: Record<Step, string> = {
  translation: 'Choose translation',
  book: 'Choose book',
  chapter: 'Choose chapter',
  verse: 'Choose verse',
}

function PassagePicker({ bibles, translationsLoading, translationsError, currentCode, currentChapterId, currentVerse, onRetryTranslations, onClose, onSelect }: Props) {
  const [step, setStep] = useState<Step>('translation')
  const [bible, setBible] = useState<AvailableBible | null>(null)
  const [book, setBook] = useState<ApiBibleBook | null>(null)
  const [chapter, setChapter] = useState<ApiBibleChapter | null>(null)
  const [bookView, setBookView] = useState<'grid' | 'list'>('grid')
  const [collapsedTestaments, setCollapsedTestaments] = useState<Set<string>>(() => new Set())
  const [books, setBooks] = useState<ApiBibleBook[]>([])
  const [chapters, setChapters] = useState<ApiBibleChapter[]>([])
  const [verses, setVerses] = useState<ApiBibleVerse[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const { dialogRef, close } = useReferenceDialog(true, onClose)
  const headingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => { headingRef.current?.focus() }, [step])

  useEffect(() => {
    if (!bible || step === 'translation') return
    let active = true
    setLoading(true)
    setError('')
    const request = step === 'book'
      ? fetchBibleBooks(bible.bible.id).then((items) => {
        if (!Array.isArray(items) || items.length === 0) throw new Error('No books are available for this translation.')
        if (active) setBooks(items)
      })
      : step === 'chapter' && book
        ? fetchBibleChapters(bible.bible.id, book.id).then((items) => {
          if (!Array.isArray(items)) throw new Error('Chapters could not be loaded.')
          const numbered = items.filter((item) => /^\d+$/.test(item.number))
          if (!numbered.length) throw new Error('No chapters are available for this book.')
          if (active) setChapters(numbered)
        })
        : step === 'verse' && chapter
          ? fetchBibleVerses(bible.bible.id, chapter.id).then((items) => {
            if (!Array.isArray(items) || !items.length) throw new Error('No verses are available for this chapter.')
            if (items.some((item) => !item.id.startsWith(`${chapter.id}.`) ||
              !/^\d+(?:-\d+)?$/.test(item.id.slice(chapter.id.length + 1)))) {
              throw new Error('The verse list contains an unsupported reference.')
            }
            if (active) setVerses(items)
          })
          : null
    if (!request) {
      setLoading(false)
      setError('The Bible selection is incomplete. Close the picker and try again.')
      return () => { active = false }
    }
    void request.then(() => {
      if (active) setLoading(false)
    }).catch((reason: unknown) => {
      if (!active) return
      setLoading(false)
      setError(reason instanceof Error ? reason.message : 'The Bible selection could not be loaded.')
    })
    return () => { active = false }
  }, [step, bible, book, chapter, attempt])

  function chooseVerse(verse: ApiBibleVerse) {
    if (!bible || !chapter) return
    const [first, last] = verse.id.slice(chapter.id.length + 1).split('-').map(Number)
    const target = {
      chapterId: chapter.id, firstVerse: first, lastVerse: last ?? first, spansChapters: false,
    }
    close(() => onSelect(bible.code, target))
  }

  function isCurrentVerse(verse: ApiBibleVerse) {
    if (!chapter || bible?.code !== currentCode || chapter.id !== currentChapterId || currentVerse === undefined) return false
    const [first, last] = verse.id.slice(chapter.id.length + 1).split('-').map(Number)
    return currentVerse >= first && currentVerse <= (last ?? first)
  }

  return (
    <dialog ref={dialogRef} className="reference-settings-dialog reference-picker-dialog" aria-labelledby="passage-picker-title"
      onCancel={(event) => { event.preventDefault(); close() }}
      onKeyDown={(event) => { if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); close() } }}
      onClick={(event) => { if (event.target === event.currentTarget) close() }}>
      <div className="reference-picker-heading">
        <button type="button" onClick={() => close()}>← Back</button>
        <h2 id="passage-picker-title" ref={headingRef} tabIndex={-1}>{titles[step]}</h2>
      </div>
      {bible && <p className="reference-picker-selection">{[bible.code, book?.name, chapter?.number].filter(Boolean).join(' · ')}</p>}
      {step === 'translation' && translationsLoading && <p role="status">Loading translations...</p>}
      {step === 'translation' && translationsError && <p role="alert">{translationsError} <button type="button" onClick={onRetryTranslations}>Try again</button></p>}
      {step !== 'translation' && loading && <p role="status">Loading {step === 'book' ? 'books' : step === 'chapter' ? 'chapters' : 'verses'}...</p>}
      {step !== 'translation' && error && <p role="alert">{error} <button type="button" onClick={() => setAttempt((value) => value + 1)}>Try again</button></p>}
      {step === 'book' && (
        <div className="book-view-toggle reference-picker-view" role="group" aria-label="Book view">
          <button type="button" aria-pressed={bookView === 'grid'} onClick={() => setBookView('grid')}>
            <svg aria-hidden="true" viewBox="0 0 20 20"><path d="M3 3h5v5H3zM12 3h5v5h-5zM3 12h5v5H3zM12 12h5v5h-5z" /></svg>
            Grid
          </button>
          <button type="button" aria-pressed={bookView === 'list'} onClick={() => setBookView('list')}>
            <svg aria-hidden="true" viewBox="0 0 20 20"><path d="M3 5h2m3 0h9M3 10h2m3 0h9M3 15h2m3 0h9" /></svg>
            List
          </button>
        </div>
      )}
      <div className={`reference-picker-options${step === 'chapter' || step === 'verse' ? ' is-numbered' : ''}${step === 'translation' ? ' is-translations' : ''}`}>
        {step === 'translation' && !translationsLoading && !translationsError && translations.map((code) => {
          const item = bibles.find((entry) => entry.code === code)
          return <button type="button" key={code} disabled={!item} aria-pressed={code === currentCode} onClick={() => { if (item) { setBible(item); setStep('book') } }}>{code}{!item && ' (unavailable)'}</button>
        })}
        {step === 'book' && !loading && !error && (['Old Testament', 'New Testament', 'Other books'] as const).map((testament) => {
          const items = books.filter((item) => bookTestament(item.id) === testament)
          const expanded = bookView === 'grid' || !collapsedTestaments.has(testament)
          return items.length > 0 && <section className="reference-picker-book-group" key={testament}>
            <h3>{bookView === 'list' ? (
              <button type="button" className="reference-picker-book-toggle" aria-expanded={expanded} onClick={() => {
                setCollapsedTestaments((current) => {
                  const next = new Set(current)
                  if (next.has(testament)) next.delete(testament)
                  else next.add(testament)
                  return next
                })
              }}>
                {testament}
                <svg aria-hidden="true" viewBox="0 0 20 20"><path d="m5 7 5 5 5-5" /></svg>
              </button>
            ) : testament}</h3>
            {expanded && <div className={`reference-picker-book-grid is-${bookView}`}>
              {items.map((item) => <button type="button" key={item.id} aria-label={item.name} title={item.name} aria-pressed={bible?.code === currentCode && currentChapterId.startsWith(`${item.id}.`)} onClick={() => { setBook(item); setStep('chapter') }}>
                {bookView === 'grid' ? bookAbbreviation(item.id) ?? item.name : item.name}
                {bookView === 'list' && <svg aria-hidden="true" viewBox="0 0 20 20"><path d="m7 5 5 5-5 5" /></svg>}
              </button>)}
            </div>}
          </section>
        })}
        {step === 'chapter' && !loading && !error && chapters.map((item) => <button type="button" key={item.id} aria-pressed={bible?.code === currentCode && item.id === currentChapterId} onClick={() => { setChapter(item); setStep('verse') }}>{item.number}</button>)}
        {step === 'verse' && !loading && !error && verses.map((item) => <button type="button" key={item.id} aria-label={item.reference} aria-pressed={isCurrentVerse(item)} onClick={() => chooseVerse(item)}>{item.id.slice(chapter!.id.length + 1)}</button>)}
      </div>
    </dialog>
  )
}

export default PassagePicker
