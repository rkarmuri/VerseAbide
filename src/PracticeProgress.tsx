import { useState } from 'react'
import { type PracticeRecall, type PracticeSource } from './practiceStorage'
import { recalledVerses, type PracticeTreasure, type RecallEntry } from './recallProgress'
import type { WeeklyVerse } from './weeklySchedule'

type Props = {
  treasures: PracticeTreasure[]
  recalls: PracticeRecall[]
  onBack: () => void
  onListenTreasure: (id: string) => void
  onListenWeekly: (verse: WeeklyVerse) => void
}

function startOfWeek(date: Date) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  start.setDate(start.getDate() - start.getDay())
  return start
}

function inRange(entry: RecallEntry, start: number, end: number) {
  return entry.recalledAt !== null && entry.recalledAt >= start && entry.recalledAt < end
}

function PracticeProgress({ treasures, recalls, onBack, onListenTreasure, onListenWeekly }: Props) {
  const [view, setView] = useState<'overview' | 'source' | 'time'>('overview')
  const [sourceFilter, setSourceFilter] = useState<PracticeSource | null>(null)
  const [expanded, setExpanded] = useState<PracticeSource[]>([])
  const [period, setPeriod] = useState<'week' | 'month' | 'year' | null>(null)
  const entries = recalledVerses(treasures, recalls)
  const now = new Date()
  const weekStart = startOfWeek(now)
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
  const yearStart = new Date(now.getFullYear(), 0, 1)
  const end = now.getTime() + 1
  const periods = [
    { id: 'week', label: 'This Week', start: weekStart.getTime() },
    { id: 'month', label: 'This Month', start: monthStart.getTime() },
    { id: 'year', label: 'This Year', start: yearStart.getTime() },
  ] as const
  const weeks = Array.from({ length: 5 }, (_, position) => {
    const start = new Date(weekStart)
    start.setDate(start.getDate() - (4 - position) * 7)
    const next = new Date(start)
    next.setDate(next.getDate() + 7)
    return { start, count: entries.filter((entry) => inRange(entry, start.getTime(), Math.min(next.getTime(), end))).length }
  })
  const max = Math.max(1, ...weeks.map((item) => item.count))
  const undated = entries.filter((entry) => entry.recalledAt === null).length
  const selectedPeriod = periods.find((item) => item.id === period)

  function listen(entry: RecallEntry) {
    if (entry.source === 'treasures') onListenTreasure(entry.verseId)
    else if (entry.weekly) onListenWeekly(entry.weekly)
  }

  function renderEntries(items: RecallEntry[]) {
    return items.length ? (
      <ul className="practice-progress-list">
        {items.map((entry) => (
          <li key={entry.id}>
            <button type="button" className="practice-round-play" disabled={entry.source === 'weekly' && !entry.weekly} aria-label={`Listen to ${entry.reference}`} onClick={() => listen(entry)}>▶</button>
            <span>{entry.reference}</span>
            {view === 'time' && entry.recalledAt !== null && <small>{new Date(entry.recalledAt).toLocaleDateString()}</small>}
          </li>
        ))}
      </ul>
    ) : <p className="practice-empty">No recalled verses here yet.</p>
  }

  return (
    <div className="practice-subpage">
      <header className={`practice-subpage-heading${view !== 'overview' ? ' is-nested' : ''}`}>
        <button type="button" className="practice-back" onClick={view === 'overview' ? onBack : () => { setView('overview'); setPeriod(null); setSourceFilter(null) }}>← Back</button>
        <h1>Progress</h1>
      </header>
      {view === 'overview' ? (
        <>
          <section className="practice-progress-hero" aria-label="Your Recall Progress">
            <span aria-hidden="true">❧</span><h2>Your Recall Progress</h2>
            <strong>{entries.length}</strong><p>{entries.length === 1 ? 'verse' : 'verses'} marked as recalled</p>
          </section>
          <div className="practice-progress-links">
            {(['treasures', 'weekly'] as const).map((source) => (
              <button type="button" key={source} onClick={() => { setSourceFilter(source); setView('source') }}>
                <span>{source === 'treasures' ? 'From My Treasures' : 'From Weekly Verses'}</span><strong>{entries.filter((entry) => entry.source === source).length}</strong><span aria-hidden="true">›</span>
              </button>
            ))}
            <button type="button" onClick={() => setView('time')}><span>View progress over time</span><span aria-hidden="true">›</span></button>
          </div>
        </>
      ) : (
        <>
          <div className="practice-tabs" role="group" aria-label="Progress view">
            <button type="button" aria-pressed={view === 'source'} onClick={() => { setView('source'); setPeriod(null); setSourceFilter(null) }}>By Source</button>
            <button type="button" aria-pressed={view === 'time'} onClick={() => { setView('time'); setPeriod(null) }}>By Time</button>
          </div>
          {view === 'source' ? (
            <div className="practice-progress-sections">
              {sourceFilter && <button type="button" className="practice-back" onClick={() => setSourceFilter(null)}>Show both sources</button>}
              {(['treasures', 'weekly'] as const).filter((source) => !sourceFilter || sourceFilter === source).map((source) => {
                const items = entries.filter((entry) => entry.source === source)
                const isExpanded = expanded.includes(source)
                return (
                  <section key={source}>
                    <h2>From {source === 'treasures' ? 'My Treasures' : 'Weekly Verses'} ({items.length})</h2>
                    <div className="practice-progress-panel">
                      {renderEntries(isExpanded ? items : items.slice(0, 3))}
                      {items.length > 3 && <button type="button" className="practice-view-all" onClick={() => setExpanded(isExpanded ? expanded.filter((value) => value !== source) : [...expanded, source])}>{isExpanded ? 'Show fewer' : `View All ${items.length} Verses`} <span aria-hidden="true">›</span></button>}
                    </div>
                  </section>
                )
              })}
            </div>
          ) : selectedPeriod ? (
            <section className="practice-progress-panel">
              <button type="button" className="practice-back" onClick={() => setPeriod(null)}>← All time periods</button>
              <h2>{selectedPeriod.label}</h2>
              {renderEntries(entries.filter((entry) => inRange(entry, selectedPeriod.start, end)))}
            </section>
          ) : (
            <>
              <section className="practice-progress-panel practice-chart">
                <h2>Verses Recalled</h2><p>Most recent recall · last 5 weeks</p>
                <div className="practice-chart-bars" role="list" aria-label="Recalled verses in the last five weeks">
                  {weeks.map(({ start, count }) => {
                    const label = start.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
                    return <div key={start.toISOString()} role="listitem" aria-label={`Week of ${label}: ${count} ${count === 1 ? 'verse' : 'verses'}`}><strong>{count}</strong><span style={{ height: `${Math.max(3, count / max * 75)}%` }} /><small>{label}</small></div>
                  })}
                </div>
              </section>
              <div className="practice-progress-links">
                {periods.map((item) => <button type="button" key={item.id} onClick={() => setPeriod(item.id)}><span>{item.label}</span><strong>{entries.filter((entry) => inRange(entry, item.start, end)).length}</strong><span aria-hidden="true">›</span></button>)}
              </div>
              {undated > 0 && <p className="practice-small">{undated} previously recalled {undated === 1 ? 'verse has' : 'verses have'} no recorded date and {undated === 1 ? 'is' : 'are'} included only in overall and source totals.</p>}
            </>
          )}
        </>
      )}
    </div>
  )
}

export default PracticeProgress
