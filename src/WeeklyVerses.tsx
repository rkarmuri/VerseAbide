import { useEffect, useMemo, useState } from 'react'
import weeklySchedule from './weeklySchedule.json'
import { formatScheduleDate, type WeeklyVerse } from './weeklySchedule'
import WeeklyAlbum from './WeeklyAlbum'
import { WeeklyCardAttribution } from './WeeklyAttribution'
import './WeeklyVerses.css'

const albumYears = Array.from(new Set(weeklySchedule.map((verse) => verse.year))).sort((a, b) => b - a)
const yearIcons: Record<number, string> = {
  2027: 'M12 3v18M3 12h18M5.6 5.6l12.8 12.8m0-12.8L5.6 18.4',
  2026: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0-14v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4m0-12.8L17 7M7 17l-1.4 1.4',
  2025: 'M12 21v-9M12 15C7 15 4 12 4 7c5 0 8 2 8 6M12 12c0-4 3-6 8-6 0 5-3 8-8 8',
  2024: 'm12 3 2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.5 6.6 19.5l1.2-6L3.3 9.3l6.1-.7Z',
  2023: 'M12 7c-2-2-5-3-9-2v13c4-1 7 0 9 2m0-13c2-2 5-3 9-2v13c-4-1-7 0-9 2m0-13v13',
}

function localDateKey() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

type Props = {
  onPlay: (verse: WeeklyVerse, queue: WeeklyVerse[], restart?: boolean) => void
  onPrewarm: (verse: WeeklyVerse | null) => void
  onTogglePlayback: () => void
  activeAlbumYear: number | null
  isPaused: boolean
  playingId: string | null
  isPlaying: boolean
  canPlay: boolean
  isShuffle: boolean
  isLoop: boolean
  onToggleShuffle: () => void
  onToggleLoop: () => void
}

function WeeklyVerses({ onPlay, onPrewarm, onTogglePlayback, activeAlbumYear, isPaused, playingId, isPlaying, canPlay, isShuffle, isLoop, onToggleShuffle, onToggleLoop }: Props) {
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

  const albums = albumYears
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

  function selectYear(next: number) {
    setAlbumYear(next)
  }

  if (albumYear !== null) {
    return (
      <WeeklyAlbum
        key={albumYear}
        year={albumYear}
        verses={weeklySchedule.filter((verse) => verse.year === albumYear)}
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
        <div className="weekly-album-grid">
          {albums.map((albumYear) => (
            <button
              key={albumYear}
              type="button"
              className="weekly-album"
              aria-label={`Open ${albumYear} weekly verses`}
              onClick={() => selectYear(albumYear)}
            >
              <svg className="weekly-album-icon" aria-hidden="true" viewBox="0 0 24 24"><path d={yearIcons[albumYear]} /></svg>
              <strong>{albumYear}</strong>
              <span>{new Set(weeklySchedule.filter((verse) => verse.year === albumYear).map((verse) => verse.week)).size} weeks</span>
                            <svg className="weekly-album-hills" aria-hidden="true" viewBox="0 0 200 60" preserveAspectRatio="none"><path d="M0 30C40 18 80 38 120 30s60-16 80-12v42H0Z" /></svg>
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}

export default WeeklyVerses
