import { useEffect, useMemo, useState } from 'react'
import weeklySchedule from './weeklySchedule.json'
import { formatScheduleDate, studySchedule, type WeeklyVerse } from './weeklySchedule'
import WeeklyAlbum from './WeeklyAlbum'
import { WeeklyCardAttribution } from './WeeklyAttribution'
import { studyCollections, type StudyCollection } from './studyCollections'
import './StudyVerses.css'

function localDateKey() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

type Props = {
  onPlay: (verse: WeeklyVerse, queue: WeeklyVerse[], restart?: boolean) => void
  onPrewarm: (verse: WeeklyVerse | null) => void
  onTogglePlayback: () => void
  onPlayCollection: (collection: StudyCollection) => void
  activeCollectionId: string | null
  activeAlbumYear: number | null
  isPaused: boolean
  playingId: string | null
  isPlaying: boolean
  canPlay: boolean
  canPlayCollection: boolean
  isShuffle: boolean
  isLoop: boolean
  onToggleShuffle: () => void
  onToggleLoop: () => void
}

function StudyVerses({ onPlay, onPrewarm, onTogglePlayback, onPlayCollection, activeCollectionId, activeAlbumYear, isPaused, playingId, isPlaying, canPlay, canPlayCollection, isShuffle, isLoop, onToggleShuffle, onToggleLoop }: Props) {
  const [direction, setDirection] = useState<'next' | 'prev'>('next')
  const [paused, setPaused] = useState(false)
  const [touchStart, setTouchStart] = useState<number | null>(null)
  const [albumYear, setAlbumYear] = useState<number | null>(null)
  const [slide, setSlide] = useState(0)
  const [today, setToday] = useState(localDateKey)

  useEffect(() => {
    const timer = window.setInterval(() => setToday(localDateKey()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const visible = useMemo(() => {
    const dates = Array.from(new Set(weeklySchedule.map((verse) => verse.date))).sort()
    const pastDates = dates.filter((item) => item <= today)
    const date = pastDates[pastDates.length - 1] ?? dates[0]
    return weeklySchedule.filter((verse) => verse.date === date)
  }, [today])

  const index = Math.min(slide, Math.max(visible.length - 1, 0))
  const current = visible[index]

  useEffect(() => {
    if (albumYear === null) onPrewarm(current ?? null)
  }, [albumYear, current, onPrewarm])

  function go(step: 1 | -1) {
    if (visible.length < 2) return
    setDirection(step === 1 ? 'next' : 'prev')
    setSlide((index + step + visible.length) % visible.length)
  }

  useEffect(() => {
    if (albumYear !== null || paused || visible.length < 2 || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const timer = window.setInterval(() => {
      setDirection('next')
      setSlide((value) => (value + 1) % visible.length)
    }, 7000)
    return () => window.clearInterval(timer)
  }, [albumYear, paused, visible.length, slide])

  if (albumYear !== null) {
    return (
      <WeeklyAlbum
        key={albumYear}
        year={albumYear}
        verses={studySchedule.filter((verse) => verse.year === albumYear)}
        onBack={() => setAlbumYear(null)}
        onPlay={onPlay}
        onPrewarm={onPrewarm}
        onTogglePlayback={onTogglePlayback}
        activeAlbumYear={activeAlbumYear}
        isPaused={isPaused}
        playingId={playingId}
        isPlaying={isPlaying}
        canPlay={canPlay}
        isShuffle={isShuffle}
        isLoop={isLoop}
        onToggleShuffle={onToggleShuffle}
        onToggleLoop={onToggleLoop}
      />
    )
  }

  return (
    <div className="weekly-page">
      <section className="weekly-hero" aria-labelledby="weekly-title">
        <svg className="weekly-leaf" aria-hidden="true" viewBox="0 0 120 90">
          <path d="M4 86C30 62 58 36 112 6M40 58c-14-1-22-9-24-20 13 1 21 8 24 20Zm20-18c-11-6-15-17-12-28 12 6 16 16 12 28Zm20-14c-3-12 2-20 12-24 5 11 0 20-12 24Z" />
        </svg>
        <p className="weekly-kicker">Study Verses</p>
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
            <p className="weekly-date">Week {current.week} · {formatScheduleDate(current.date)}</p>
            <h2>{current.reference}</h2>
            <p className="weekly-card-excerpt">{current.text}</p>
            <WeeklyCardAttribution reference={current.reference} />
            <button
              type="button"
              className="weekly-card-play"
              aria-label={`${playingId === current.id && isPlaying ? 'Pause' : 'Play'} ${current.reference}, week ${current.week}, ${current.audience}`}
              disabled={!canPlay}
              onClick={() => onPlay(current, [current])}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d={playingId === current.id && isPlaying ? 'M8 5h3v14H8zM14 5h3v14h-3z' : 'M8 4 20 12 8 20z'} />
              </svg>
              {playingId === current.id && isPlaying ? 'Pause verse' : 'Play verse'}
            </button>
            {!canPlay && <p className="weekly-status" role="status">Audio playback is not supported in this browser.</p>}
          </article>
          {visible.length > 1 && (
            <button type="button" className="weekly-arrow weekly-arrow-next" aria-label="Next verse" onClick={() => go(1)}>
              <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" /></svg>
            </button>
          )}
          </div>
        ) : (
          <p className="weekly-empty" role="status">
            No weekly verses are available yet.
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
        <button type="button" className="weekly-view-album" onClick={() => setAlbumYear(2027)}>
          View 2027 Weekly Verses <span aria-hidden="true">→</span>
        </button>
      </section>

      <section className="study-collections" aria-labelledby="study-collections-title">
        <p className="weekly-kicker">Collections</p>
        <h2 id="study-collections-title">Curated Passages for Deeper Study</h2>
        <p className="study-collections-note">More collections are coming soon.</p>
        <div className="study-collection-grid">
          {studyCollections.map((collection) => (
            <div className="study-collection-card" key={collection.title}>
              <div className="study-collection-header">
                <svg className="study-collection-icon" aria-hidden="true" viewBox="0 0 24 24"><path d={collection.icon} /></svg>
                <button
                  className="study-collection-play"
                  type="button"
                  disabled={!collection.passage || !canPlayCollection}
                  aria-label={!collection.passage ? `Play ${collection.title} (coming soon)` : `${activeCollectionId === collection.id && isPlaying ? 'Pause' : 'Play'} ${collection.title}`}
                  title={!collection.passage ? 'Playback coming soon' : undefined}
                  onClick={() => onPlayCollection(collection)}
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24"><path d={activeCollectionId === collection.id && isPlaying ? 'M8 5h3v14H8zM14 5h3v14h-3z' : 'M8 4 20 12 8 20z'} /></svg>
                </button>
              </div>
              <div>
                <h3>{collection.title}</h3>
                <p>{collection.reference}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

export default StudyVerses
