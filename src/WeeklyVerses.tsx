import { useEffect, useMemo, useState } from 'react'
import { fetchAvailableBibles, fetchBibleVerse, trackBibleView } from './apiBible'
import './WeeklyVerses.css'

type WeeklyVerse = {
  id: string
  reference: string
  date: string
  audience: string
  type: 'Promise' | 'Command'
  year: number
}

const weeklyVerses: WeeklyVerse[] = [
  { id: 'ROM.8.28', reference: 'Romans 8:28', date: 'Apr 12, 2026', audience: 'Adults & Youth', type: 'Promise', year: 2026 },
  { id: 'EPH.4.32', reference: 'Ephesians 4:32', date: 'Apr 12, 2026', audience: 'Young Children', type: 'Command', year: 2026 },
  { id: 'PSA.34.8', reference: 'Psalm 34:8', date: 'Apr 12, 2026', audience: 'Preschool Children', type: 'Promise', year: 2026 },
]

const albumYears = [2026, 2025, 2024, 2023]
const yearIcons: Record<number, string> = {
  2026: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0-14v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4m0-12.8L17 7M7 17l-1.4 1.4',
  2025: 'M12 21v-9M12 15C7 15 4 12 4 7c5 0 8 2 8 6M12 12c0-4 3-6 8-6 0 5-3 8-8 8',
  2024: 'm12 3 2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.5 6.6 19.5l1.2-6L3.3 9.3l6.1-.7Z',
  2023: 'M12 7c-2-2-5-3-9-2v13c4-1 7 0 9 2m0-13c2-2 5-3 9-2v13c-4-1-7 0-9 2m0-13v13',
}
type SortMode = 'year-newest' | 'year-oldest'

type VerseResult =
  | { status: 'loaded'; text: string; copyright?: string; fumsToken: string | null }
  | { status: 'error'; message: string }

function WeeklyVerses() {
  const [results, setResults] = useState<Record<string, VerseResult> | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortMode>('year-newest')
  const [direction, setDirection] = useState<'next' | 'prev'>('next')
  const [paused, setPaused] = useState(false)
  const [touchStart, setTouchStart] = useState<number | null>(null)
  const [year, setYear] = useState(2026)
  const [slide, setSlide] = useState(0)

  useEffect(() => {
    let active = true
    const bibleId = fetchAvailableBibles().then((bibles) => {
      const nasb = bibles.find(({ code }) => code === 'NASB')
      if (!nasb) throw new Error('NASB is not available for this API.Bible key.')
      return nasb.bible.id
    })
    void Promise.all(weeklyVerses.map(async ({ id }): Promise<[string, VerseResult]> => {
      try {
        const { verse, fumsToken } = await fetchBibleVerse(await bibleId, id)
        if (typeof verse.content !== 'string' || !verse.content.trim()) {
          throw new Error('The verse response was empty.')
        }
        return [id, { status: 'loaded', text: verse.content, copyright: verse.copyright, fumsToken }]
      } catch (error) {
        return [id, {
          status: 'error',
          message: error instanceof Error ? error.message : 'The verse could not be loaded.',
        }]
      }
    })).then((entries) => {
      if (active) setResults(Object.fromEntries(entries))
    })
    return () => { active = false }
  }, [attempt])

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase()
    return weeklyVerses.filter((verse) => {
      if (verse.year !== year) return false
      if (!term) return true
      const result = results?.[verse.id]
      const text = result?.status === 'loaded' ? result.text : ''
      return `${verse.reference} ${verse.audience} ${verse.type} ${text}`.toLowerCase().includes(term)
    })
  }, [query, results, year])

  const albums = sort === 'year-oldest' ? [...albumYears].reverse() : albumYears
  const index = Math.min(slide, Math.max(visible.length - 1, 0))
  const current = visible[index]
  const currentResult = current ? results?.[current.id] : undefined

  useEffect(() => {
    if (currentResult?.status === 'loaded') trackBibleView(currentResult.fumsToken)
  }, [currentResult])

  function go(step: 1 | -1) {
    if (visible.length < 2) return
    setDirection(step === 1 ? 'next' : 'prev')
    setSlide((index + step + visible.length) % visible.length)
  }

  useEffect(() => {
    if (paused || visible.length < 2 || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const timer = window.setInterval(() => {
      setDirection('next')
      setSlide((value) => (value + 1) % visible.length)
    }, 7000)
    return () => window.clearInterval(timer)
  }, [paused, visible.length, slide])

  function selectYear(next: number) {
    setYear(next)
    setSlide(0)
  }

  return (
    <div className="weekly-page">
      <section className="weekly-hero" aria-labelledby="weekly-title">
        <svg className="weekly-leaf" aria-hidden="true" viewBox="0 0 120 90">
          <path d="M4 86C30 62 58 36 112 6M40 58c-14-1-22-9-24-20 13 1 21 8 24 20Zm20-18c-11-6-15-17-12-28 12 6 16 16 12 28Zm20-14c-3-12 2-20 12-24 5 11 0 20-12 24Z" />
        </svg>
        <p className="weekly-kicker">Weekly Verses</p>
        <h1 id="weekly-title">Church Scripture Memory</h1>
        <p className="weekly-sub">Promises and commands for our church family.</p>

        {current ? (
          <div
            className="weekly-carousel"
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
            onFocus={() => setPaused(true)}
            onBlur={() => setPaused(false)}
            onTouchStart={(event) => setTouchStart(event.touches[0].clientX)}
            onTouchEnd={(event) => {
              if (touchStart === null) return
              const delta = event.changedTouches[0].clientX - touchStart
              setTouchStart(null)
              if (Math.abs(delta) > 50) go(delta < 0 ? 1 : -1)
            }}
          >
          {visible.length > 1 && (
            <button type="button" className="weekly-arrow weekly-arrow-prev" aria-label="Previous verse" onClick={() => go(-1)}>
              <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m15 6-6 6 6 6" /></svg>
            </button>
          )}
          <article className={`weekly-card weekly-slide-${direction}`} key={current.id} aria-live="polite">
            <div className="weekly-card-tags">
              <span className="weekly-pill">{current.audience}</span>
              <span className="weekly-pill weekly-pill-type">{current.type}</span>
            </div>
            <p className="weekly-date">{current.date}</p>
            <h2>{current.reference}</h2>
            {currentResult?.status === 'loaded' && (
              <>
                <blockquote>{currentResult.text}</blockquote>
                <p className="weekly-attribution">NASB. Scripture text provided by API.Bible. {currentResult.copyright}</p>
              </>
            )}
            {currentResult?.status === 'error' && (
              <p className="weekly-status" role="status">
                {currentResult.message}{' '}
                <button type="button" onClick={() => { setResults(null); setAttempt((n) => n + 1) }}>Try again</button>
              </p>
            )}
            {!currentResult && <p className="weekly-status" role="status">Loading NASB verse…</p>}
          </article>
          {visible.length > 1 && (
            <button type="button" className="weekly-arrow weekly-arrow-next" aria-label="Next verse" onClick={() => go(1)}>
              <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" /></svg>
            </button>
          )}
          </div>
        ) : (
          <p className="weekly-empty" role="status">
            {query.trim() ? 'No weekly verses match your search.' : `No weekly verses have been published for ${year} yet.`}
          </p>
        )}

        {visible.length > 1 && (
          <div className="weekly-dots" role="group" aria-label="Choose weekly verse">
            {visible.map((verse, position) => (
              <button
                key={verse.id}
                type="button"
                className={position === index ? 'is-active' : ''}
                aria-label={`Show ${verse.reference}`}
                aria-current={position === index}
                onClick={() => { setDirection(position > index ? 'next' : 'prev'); setSlide(position) }}
              />
            ))}
          </div>
        )}
      </section>

      <section className="weekly-intro" aria-label="About Weekly Verses">
        <div className="weekly-intro-heading">
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 21v-9M12 15C7 15 4 12 4 7c5 0 8 2 8 6M12 12c0-4 3-6 8-6 0 5-3 8-8 8" /></svg>
          <span>Growing Together in His Word</span>
        </div>
        <div className="weekly-intro-body">
          <p>We invite you to join our church family as we memorize these Scriptural promises and commands.</p>
          <p>The purpose of this discipline is primarily to help us remember what God has said and where to find it in the Bible.</p>
          <p>Please take the time to read the entire verse and, more importantly, to obey it! The Holy Spirit will help us.</p>
        </div>
      </section>

      <section className="weekly-albums" aria-labelledby="weekly-albums-title">
        <p className="weekly-kicker">Explore the collection</p>
        <h2 id="weekly-albums-title">Weekly Verse Albums</h2>
        <div className="weekly-tools">
          <label className="weekly-search">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m21 21-4.3-4.3M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Z" /></svg>
            <input
              type="search"
              placeholder="Search verses, reference, or keyword"
              aria-label="Search weekly verses"
              value={query}
              onChange={(event) => { setQuery(event.target.value); setSlide(0) }}
            />
          </label>
          <label className="weekly-sort">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M8 4v16m0 0-3-3m3 3 3-3m5 3V4m0 0-3 3m3-3 3 3" /></svg>
            <span>Sort by</span>
            <select value={sort} onChange={(event) => { setSort(event.target.value as SortMode); setSlide(0) }}>
              <option value="year-newest">Year (Newest)</option>
              <option value="year-oldest">Year (Oldest)</option>
            </select>
          </label>
        </div>
        <div className="weekly-album-grid">
          {albums.map((albumYear) => (
            <button
              key={albumYear}
              type="button"
              className={`weekly-album ${albumYear === year ? 'is-selected' : ''}`}
              aria-pressed={albumYear === year}
              onClick={() => selectYear(albumYear)}
            >
              <svg className="weekly-album-icon" aria-hidden="true" viewBox="0 0 24 24"><path d={yearIcons[albumYear]} /></svg>
              <strong>{albumYear}</strong>
              <span>52 Weeks</span>
              <svg className="weekly-chevron-right" aria-hidden="true" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" /></svg>
              <svg className="weekly-album-hills" aria-hidden="true" viewBox="0 0 200 60" preserveAspectRatio="none"><path d="M0 30C40 18 80 38 120 30s60-16 80-12v42H0Z" /></svg>
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}

export default WeeklyVerses
