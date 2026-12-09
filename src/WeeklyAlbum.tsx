import { useEffect, useRef, useState } from 'react'
import { formatScheduleDate, type WeeklyVerse } from './weeklySchedule'
import { RepeatIcon, ShuffleIcon } from './PlayerIcons'
import { WeeklyCardAttribution } from './WeeklyAttribution'
import './WeeklyAlbum.css'

type Props = {
  year: number
  verses: WeeklyVerse[]
  onBack: () => void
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

const levels = ['All Levels', 'Adults & Youth', 'Young Children', 'Preschool Children'] as const
type Level = (typeof levels)[number]

const levelIcons: Record<Level, string> = {
  'All Levels': 'M4 5h16M4 12h16M4 19h16',
  'Adults & Youth': 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM3 20v-1c0-3 2-5 6-5s6 2 6 5v1M16 5a3 3 0 0 1 0 6M17 14c3 0 4 2 4 5',
  'Young Children': 'M12 21v-9M12 15C7 15 4 12 4 7c5 0 8 2 8 6M12 12c0-4 3-6 8-6 0 5-3 8-8 8',
  'Preschool Children': 'M12 20 4 12C-1 7 6 1 12 7c6-6 13 0 8 5z',
}

function WeeklyAlbum({ year, verses, onBack, onPlay, onPrewarm, onTogglePlayback, activeAlbumYear, isPaused, playingId, isPlaying, canPlay, isShuffle, isLoop, onToggleShuffle, onToggleLoop }: Props) {
  const [level, setLevel] = useState<Level>('All Levels')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('week-ascending')
  const headingRef = useRef<HTMLHeadingElement>(null)
  const search = query.trim().toLocaleLowerCase()
  const visible = verses.filter((verse) => (
    (level === 'All Levels' || verse.audience === level) &&
    [verse.reference, verse.text, verse.type, verse.audience, `week ${verse.week}`]
      .some((value) => value.toLocaleLowerCase().includes(search))
  )).sort((a, b) => {
    if (sort === 'week-descending') return b.week - a.week
    if (sort === 'promise-first') return Number(a.type !== 'Promise') - Number(b.type !== 'Promise') || a.week - b.week
    if (sort === 'command-first') return Number(a.type !== 'Command') - Number(b.type !== 'Command') || a.week - b.week
    return a.week - b.week
  })

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  const firstVisible = visible[0]
  useEffect(() => {
    onPrewarm(firstVisible ?? null)
  }, [firstVisible, onPrewarm])

  return (
    <div className="weekly-page weekly-album-view">
      <button className="weekly-album-back" type="button" onClick={onBack}>
        <span aria-hidden="true">←</span> All weekly albums
      </button>
      <header className="weekly-album-header">
        <div className="weekly-album-cover" aria-hidden="true">
          <span>{year}<br />Weekly<br />Verses</span>
        </div>
        <div className="weekly-album-summary">
          <div className="weekly-album-details">
            <p className="weekly-kicker">Weekly collection</p>
            <h1 ref={headingRef} tabIndex={-1}>{year} Weekly Verses</h1>
            <p>Promises and commands for our church family.</p>
            <p className="weekly-album-meta">
              {new Set(verses.map((verse) => verse.week)).size} weeks · 3 levels
            </p>
          </div>
          <div className="weekly-album-playback" role="group" aria-label="Album playback controls">
            <button
              type="button"
              className="weekly-play-all"
              disabled={!canPlay || verses.length === 0}
              onClick={() => {
                if (activeAlbumYear === year) {
                  onTogglePlayback()
                  return
                }
                const ordered = [...verses].sort((a, b) => a.week - b.week)
                if (ordered[0]) onPlay(ordered[0], ordered, true)
              }}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d={activeAlbumYear === year && !isPaused ? 'M8 5h3v14H8zM14 5h3v14h-3z' : 'M8 4 20 12 8 20z'} />
              </svg>
              {activeAlbumYear === year ? (isPaused ? 'Resume playing' : 'Stop playing') : 'Play all'}
            </button>
            <button type="button" className="weekly-album-mode" aria-label="Shuffle album" aria-pressed={isShuffle} onClick={onToggleShuffle} title="Shuffle album">
              <ShuffleIcon />
            </button>
            <button type="button" className="weekly-album-mode" aria-label="Loop album" aria-pressed={isLoop} onClick={onToggleLoop} title="Loop album">
              <RepeatIcon />
            </button>
          </div>
        </div>
      </header>

      <section className="weekly-album-collection" aria-labelledby="weekly-collection-title">
        <h2 id="weekly-collection-title" className="weekly-collection-title">Scripture collection</h2>
        {verses.length > 0 ? (
          <>
            <div className="weekly-levels" role="group" aria-label="Filter by level">
              {levels.map((item) => (
                <button
                  type="button"
                  key={item}
                  aria-pressed={level === item}
                  onClick={() => setLevel(item)}
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24"><path d={levelIcons[item]} /></svg>
                  {item}
                </button>
              ))}
            </div>
            <div className="weekly-album-tools">
              <label className="weekly-search-control">
                <span>Search verses</span>
                <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Reference, verse, or keyword" />
              </label>
              <label className="weekly-sort-control">
                <span>Sort by</span>
                <span className="weekly-sort-select">
                  <svg className="weekly-sort-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M8 4v16m0 0-3-3m3 3 3-3m5 3V4m0 0-3 3m3-3 3 3" /></svg>
                  <select value={sort} onChange={(event) => setSort(event.target.value)}>
                    <option value="week-ascending">Week (earliest first)</option>
                    <option value="week-descending">Week (latest first)</option>
                    <option value="promise-first">Promises first</option>
                    <option value="command-first">Commands first</option>
                  </select>
                  <svg className="weekly-sort-chevron" aria-hidden="true" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6" /></svg>
                </span>
              </label>
            </div>
            {!canPlay && <p className="weekly-album-audio-note" role="status">Audio playback is not supported in this browser.</p>}
            <ol className="weekly-verse-list">
              {visible.map((verse) => (
                  <li className="weekly-verse-row" key={verse.id} onMouseEnter={() => onPrewarm(verse)} onFocus={() => onPrewarm(verse)} onTouchStart={() => onPrewarm(verse)}>
                    <button
                      type="button"
                      className="weekly-row-play"
                      aria-label={`${playingId === verse.id && isPlaying ? 'Pause' : 'Play'} ${verse.reference}, week ${verse.week}, ${verse.audience}`}
                      disabled={!canPlay}
                      onClick={() => onPlay(verse, visible)}
                    >
                      {playingId === verse.id && isPlaying
                        ? <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M8 5h3v14H8zM14 5h3v14h-3z" /></svg>
                        : <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M8 4 20 12 8 20z" /></svg>}
                    </button>
                    <div className="weekly-verse-date">
                      <span>Week {verse.week} · {formatScheduleDate(verse.date)}</span>
                      <span>{verse.audience}</span>
                    </div>
                    <div className="weekly-verse-content">
                      <h3>{verse.reference}</h3>
                      <p className="weekly-verse-excerpt">{verse.text}</p>
                      <WeeklyCardAttribution reference={verse.reference} />
                    </div>
                    <span className={`weekly-type weekly-type-${verse.type.toLowerCase()}`}>{verse.type}</span>
                  </li>
              ))}
            </ol>
            {visible.length === 0 && <p className="weekly-album-empty" role="status">No verses match your search and level.</p>}
          </>
        ) : (
          <p className="weekly-album-empty" role="status">The {year} weekly collection has not been added yet.</p>
        )}
      </section>
    </div>
  )
}

export default WeeklyAlbum
