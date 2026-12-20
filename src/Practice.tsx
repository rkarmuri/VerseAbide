import { useEffect, useRef, useState, type ReactNode } from 'react'
import { formatScheduleDate, studySchedule, type WeeklyVerse } from './weeklySchedule'
import {
  deletePracticeRecording,
  practiceKey,
  readPracticeRecording,
  readPracticeRecalls,
  savePracticeRecording,
  type PracticeRecall,
  type PracticeRecording,
  type PracticeSource,
} from './practiceStorage'
import PracticeProgress from './PracticeProgress'
import { recalledVerses, type PracticeTreasure } from './recallProgress'
import PracticeRecordings from './PracticeRecordings'
import { manualAttribution, weeklyAttribution } from './scriptureAttribution'
import { ManualAttribution, ManualTranslationTag } from './ManualAttribution'
import WeeklyAttribution from './WeeklyAttribution'
import { restrictedAudioMessage, weeklyTranslation } from './translationLimits'
import './Practice.css'

type PracticeVerse = {
  id: string
  source: PracticeSource
  reference: string
  text: string
  translation: string
  detail: string
  copyright?: string
  isManual?: boolean
  folderId?: string | null
  weekly?: WeeklyVerse
}

type Props = {
  treasures: PracticeTreasure[]
  folders: Array<{ id: string | null; name: string }>
  favoriteIds: string[]
  onListenTreasure: (id: string) => void
  onListenWeekly: (verse: WeeklyVerse) => void
  onStartRecording: () => void
}

const MAX_SECONDS = 180
const years = Array.from(new Set(studySchedule.map((verse) => verse.year))).sort((a, b) => b - a)
type PracticeSection = 'practice' | 'recordings' | 'progress'

function PracticeLayout({ section, busy, onNavigate, selectionSource, onChooseSource, children }: {
  section: PracticeSection
  busy: boolean
  onNavigate: (section: PracticeSection) => void
  selectionSource?: PracticeSource
  onChooseSource?: (source: PracticeSource) => void
  children: ReactNode
}) {
  const items = [
    { id: 'practice', label: 'Practice', icon: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6' },
    { id: 'recordings', label: 'My Recordings', icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 7v5l3 2' },
    { id: 'progress', label: 'Progress', icon: 'M4 20h16M6 17v-4h3v4M11 17V8h3v9M16 17V4h3v13' },
  ] as const
  return (
    <div className={`practice-page${selectionSource ? ' is-choosing-verses' : ''}`}>
      <div className="practice-layout">
        <nav className="practice-sidebar" aria-label="Practice sections">
          {items.map((item) => (
            <button type="button" key={item.id} aria-current={section === item.id ? 'page' : undefined} disabled={busy} onClick={() => onNavigate(item.id)}>
              <svg aria-hidden="true" viewBox="0 0 24 24"><path d={item.icon} /></svg><span>{item.label}</span>
            </button>
          ))}
          {selectionSource && onChooseSource && (
            <div className="practice-sidebar-sources">
              <p>Practice from</p>
              <button type="button" aria-pressed={selectionSource === 'treasures'} onClick={() => onChooseSource('treasures')}>
                <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 6h7l2 2h9v10H3z" /></svg><span>My Treasures</span>
              </button>
              <button type="button" aria-pressed={selectionSource === 'weekly'} onClick={() => onChooseSource('weekly')}>
                <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 5h16v16H4zM4 9h16M8 3v4M16 3v4" /></svg><span>Weekly Verses</span>
              </button>
            </div>
          )}
        </nav>
        <div className="practice-main">{children}</div>
      </div>
    </div>
  )
}

function formatTime(seconds: number) {
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

function Practice({ treasures, folders, favoriteIds, onListenTreasure, onListenWeekly, onStartRecording }: Props) {
  const [source, setSource] = useState<PracticeSource | 'favorites' | null>(null)
  const [section, setSection] = useState<PracticeSection>('practice')
  const [year, setYear] = useState(years[0])
  const [level, setLevel] = useState('Adults & Youth')
  const [week, setWeek] = useState('all')
  const [folderFilter, setFolderFilter] = useState('all')
  const [selectionView, setSelectionView] = useState<'grid' | 'list'>('grid')
  const [chosen, setChosen] = useState<string[]>([])
  const [query, setQuery] = useState('')
  const [session, setSession] = useState<PracticeVerse[]>([])
  const [index, setIndex] = useState(0)
  const [recalls, setRecalls] = useState<PracticeRecall[]>([])
  const [saved, setSaved] = useState<PracticeRecording | null>(null)
  const [loadingSaved, setLoadingSaved] = useState(false)
  const [savedLoadFailed, setSavedLoadFailed] = useState(false)
  const [cleanupVersion, setCleanupVersion] = useState(0)
  const [take, setTake] = useState<{ blob: Blob; duration: number } | null>(null)
  const [takeUrl, setTakeUrl] = useState('')
  const [savedUrl, setSavedUrl] = useState('')
  const [status, setStatus] = useState<'idle' | 'requesting' | 'recording' | 'processing' | 'saving'>('idle')
  const [seconds, setSeconds] = useState(0)
  const [showVerse, setShowVerse] = useState(false)
  const [message, setMessage] = useState('')
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const timerRef = useRef<number | null>(null)
  const tickRef = useRef<number | null>(null)
  const startedRef = useRef(0)
  const generationRef = useRef(0)
  const mountedRef = useRef(false)
  const takeAudioRef = useRef<HTMLAudioElement | null>(null)
  const savedAudioRef = useRef<HTMLAudioElement | null>(null)
  const current = session[index]
  const currentAudioRestriction = current ? restrictedAudioMessage(current.weekly ? weeklyTranslation(current.weekly.reference) : current.translation) : null
  const busy = status !== 'idle'

  useEffect(() => {
    const refresh = () => setCleanupVersion((value) => value + 1)
    window.addEventListener('practice-recordings-cleaned', refresh)
    return () => window.removeEventListener('practice-recordings-cleaned', refresh)
  }, [])

  useEffect(() => {
    mountedRef.current = true
    void readPracticeRecalls().then((items) => {
      if (mountedRef.current) setRecalls(items)
    }).catch(() => {
      if (mountedRef.current) setMessage('Recall progress could not be loaded from this device.')
    })
    return () => {
      mountedRef.current = false
      generationRef.current += 1
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      if (tickRef.current !== null) window.clearInterval(tickRef.current)
      const recorder = recorderRef.current
      if (recorder && recorder.state !== 'inactive') recorder.stop()
      streamRef.current?.getTracks().forEach((track) => track.stop())
    }
  }, [])

  useEffect(() => {
    if (!current) return
    let active = true
    setLoadingSaved(true)
    setSavedLoadFailed(false)
    setSaved(null)
    void readPracticeRecording(current.source, current.id).then((recording) => {
      if (active) setSaved(recording)
    }).catch(() => {
      if (active) {
        setSavedLoadFailed(true)
        setMessage('The saved recording could not be loaded. Try selecting the verse again.')
      }
    }).finally(() => {
      if (active) setLoadingSaved(false)
    })
    return () => { active = false }
  }, [current, cleanupVersion])

  useEffect(() => {
    if (!take) { setTakeUrl(''); return }
    const url = URL.createObjectURL(take.blob)
    setTakeUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [take])

  useEffect(() => {
    if (!saved) { setSavedUrl(''); return }
    const url = URL.createObjectURL(saved.blob)
    setSavedUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [saved])

  const recalledCount = recalledVerses(treasures, recalls).length
  const levels = Array.from(new Set(studySchedule.filter((verse) => verse.year === year).map((verse) => verse.audience)))
  const weeks = Array.from(new Set(studySchedule.filter((verse) => verse.year === year && verse.audience === level).map((verse) => verse.week))).sort((a, b) => a - b)
  const treasureOptions: PracticeVerse[] = treasures.map((verse) => ({
    ...verse,
    source: 'treasures',
    detail: `My Treasures · ${verse.folderId ? folders.find((folder) => folder.id === verse.folderId)?.name ?? 'Folder unavailable' : 'No folder'}`,
  }))
  const weeklyOption = (verse: WeeklyVerse): PracticeVerse => ({
        id: verse.id,
        source: 'weekly',
        reference: verse.reference,
        text: verse.text,
        translation: '',
        detail: `${verse.audience} · Week ${verse.week} · ${formatScheduleDate(verse.date)}`,
        weekly: verse,
      })
  const selectedFolder = folders.find((folder) => (folder.id ? `folder:${folder.id}` : `topic:${folder.name}`) === folderFilter)
  const available: PracticeVerse[] = source === 'treasures'
    ? folderFilter === 'all' ? treasureOptions : treasureOptions.filter((verse) => selectedFolder?.id != null && verse.folderId === selectedFolder.id)
    : source === 'favorites'
      ? favoriteIds.flatMap((id) => {
        if (id.startsWith('treasure:')) {
          const verse = treasureOptions.find((item) => item.id === id.slice(9))
          return verse ? [verse] : []
        }
        if (id.startsWith('weekly:')) {
          const verse = studySchedule.find((item) => item.id === id.slice(7))
          return verse ? [weeklyOption(verse)] : []
        }
        return []
      })
      : studySchedule.filter((verse) => verse.year === year && verse.audience === level && (week === 'all' || verse.week === Number(week))).map(weeklyOption)
  const search = query.trim().toLocaleLowerCase()
  const visible = available.filter((verse) => (
    [verse.reference, verse.text, verse.translation, verse.detail, verse.weekly?.type ?? '']
      .some((value) => value.toLocaleLowerCase().includes(search))
  ))
  const allVisibleChosen = visible.length > 0 && visible.every((verse) => chosen.includes(practiceKey(verse.source, verse.id)))
  const enhancedSelection = !current && (source === 'weekly' || source === 'treasures')

  function chooseSource(next: PracticeSource | 'favorites') {
    if (current && !leaveSession()) return
    setSource(next)
    setChosen([])
    setQuery('')
    setFolderFilter('all')
    setMessage('')
  }

  function beginSession() {
    const selected = available.filter((verse) => chosen.includes(practiceKey(verse.source, verse.id)))
    if (!selected.length) return
    setSession(selected)
    setIndex(0)
    setShowVerse(false)
    setMessage('')
  }

  function clearTimers() {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    if (tickRef.current !== null) window.clearInterval(tickRef.current)
    timerRef.current = null
    tickRef.current = null
  }

  function stopRecording() {
    const recorder = recorderRef.current
    if (!recorder || recorder.state === 'inactive') return
    clearTimers()
    setSeconds(Math.min(MAX_SECONDS, Math.floor((Date.now() - startedRef.current) / 1000)))
    setStatus('processing')
    recorder.stop()
  }

  async function startRecording() {
    if (currentAudioRestriction) { setMessage(currentAudioRestriction); return }
    if (take && !window.confirm('Discard this unsaved recording and start again?')) return
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMessage('Recording is not supported in this browser. Use a secure connection and a supported browser.')
      return
    }
    const generation = ++generationRef.current
    setMessage('')
    setStatus('requesting')
    let stream: MediaStream | null = null
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!mountedRef.current || generation !== generationRef.current) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      takeAudioRef.current?.pause()
      savedAudioRef.current?.pause()
      onStartRecording()
      streamRef.current = stream
      const recorder = new MediaRecorder(stream)
      const chunks: Blob[] = []
      recorderRef.current = recorder
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data) }
      recorder.onerror = () => {
        generationRef.current += 1
        clearTimers()
        stream?.getTracks().forEach((track) => track.stop())
        recorderRef.current = null
        streamRef.current = null
        if (mountedRef.current) {
          setStatus('idle')
          setMessage('Recording stopped because of a microphone error. Please try again.')
        }
      }
      recorder.onstop = () => {
        clearTimers()
        stream?.getTracks().forEach((track) => track.stop())
        if (recorderRef.current === recorder) recorderRef.current = null
        if (streamRef.current === stream) streamRef.current = null
        if (!mountedRef.current || generation !== generationRef.current) return
        const duration = Math.min(MAX_SECONDS, Math.floor((Date.now() - startedRef.current) / 1000))
        const blob = new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type || 'audio/webm' })
        setStatus('idle')
        setSeconds(duration)
        if (!blob.size) {
          setMessage('No audio was captured. Please try recording again.')
          return
        }
        setTake({ blob, duration })
      }
      recorder.start()
      startedRef.current = Date.now()
      setTake(null)
      setSeconds(0)
      setStatus('recording')
      tickRef.current = window.setInterval(() => {
        setSeconds(Math.min(MAX_SECONDS, Math.floor((Date.now() - startedRef.current) / 1000)))
      }, 1000)
      timerRef.current = window.setTimeout(stopRecording, MAX_SECONDS * 1000)
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop())
      recorderRef.current = null
      streamRef.current = null
      if (!mountedRef.current || generation !== generationRef.current) return
      setStatus('idle')
      setMessage(typeof error === 'object' && error !== null && 'name' in error && error.name === 'NotAllowedError'
        ? 'Microphone access was denied. Allow microphone access in your browser settings and try again.'
        : 'The microphone could not be started. Check your device and try again.')
    }
  }

  async function saveTake() {
    if (!current || !take || loadingSaved || savedLoadFailed || currentAudioRestriction) return
    if (saved && !window.confirm('Replace the saved recording for this verse? Your existing recording will be permanently deleted.')) return
    setStatus('saving')
    setMessage('')
    try {
      const now = Date.now()
      await savePracticeRecording(current.source, current.id, take.blob, take.duration, now)
      if (!mountedRef.current) return
      const id = practiceKey(current.source, current.id)
      setRecalls((items) => [...items.filter((item) => item.id !== id), { id, source: current.source, verseId: current.id, recalledAt: now }])
      setSaved({ blob: take.blob, duration: take.duration, createdAt: now })
      setTake(null)
      setMessage('Saved and marked as recalled. Keep going at your own pace.')
    } catch {
      if (mountedRef.current) setMessage('Your recording or recall progress could not be saved on this device. Please try again.')
    } finally {
      if (mountedRef.current) setStatus('idle')
    }
  }

  async function deleteSaved() {
    if (!current || !saved) return
    if (!window.confirm('Delete this saved recording? The verse will remain marked as recalled.')) return
    setStatus('saving')
    try {
      await deletePracticeRecording(current.source, current.id)
      if (mountedRef.current) { setSaved(null); setMessage('Recording deleted. This verse remains marked as recalled.') }
    } catch {
      if (mountedRef.current) setMessage('The recording could not be deleted. Please try again.')
    } finally {
      if (mountedRef.current) setStatus('idle')
    }
  }

  function changeVerse(next: number) {
    if (take && !window.confirm('Discard this unsaved recording?')) return
    setTake(null)
    setSeconds(0)
    setShowVerse(false)
    setMessage('')
    setIndex(next)
  }

  function leaveSession() {
    if (take && !window.confirm('Discard this unsaved recording?')) return false
    setTake(null)
    setShowVerse(false)
    setSeconds(0)
    setSession([])
    setChosen([])
    setMessage('')
    return true
  }

  function navigateSection(next: PracticeSection) {
    if (busy) return
    if (next !== 'practice' && take) {
      if (!window.confirm('Discard this unsaved recording?')) return
      setTake(null)
      setSeconds(0)
    }
    if (next === 'practice' && section === 'practice' && !current) {
      setSource(null)
      setChosen([])
      setQuery('')
    }
    setMessage('')
    setSection(next)
  }

  if (section !== 'practice') {
    return (
      <PracticeLayout section={section} busy={busy} onNavigate={navigateSection}>
        {section === 'recordings'
          ? <PracticeRecordings treasures={treasures} onBack={() => setSection('practice')} onStartPlayback={onStartRecording} />
          : <PracticeProgress treasures={treasures} recalls={recalls} onBack={() => setSection('practice')} onListenTreasure={onListenTreasure} onListenWeekly={onListenWeekly} />}
        {message && <p className="practice-message" role="status">{message}</p>}
      </PracticeLayout>
    )
  }

  return (
    <PracticeLayout section={section} busy={busy} onNavigate={navigateSection} selectionSource={enhancedSelection ? source : undefined} onChooseSource={chooseSource}>
        <>
          <header className={`practice-heading${current ? ' practice-dashboard-heading' : ''}`}>
            <span className="practice-heading-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6" /></svg></span>
            <div><h1>Practice &amp; Recall</h1><p>Listen, speak, and reinforce God’s Word at your own pace.</p></div>
            <svg className="practice-heading-leaf" aria-hidden="true" viewBox="0 0 220 90"><path d="M4 75C70 66 138 67 216 12M76 68C55 47 35 48 10 54c20 13 42 17 66 14Zm30-3C96 43 78 35 58 34c10 19 26 29 48 31Zm26-4c3-24-6-39-21-51-1 23 5 40 21 51Zm15-4c22-19 41-21 62-18-15 16-35 22-62 18ZM96 67c-7 11-11 20-10 23 17-4 30-14 40-27Zm52-12c-2 17 0 28 4 34 15-11 22-26 24-43Z" /></svg>
          </header>
          {!source || current ? (
            <section className={current ? 'practice-current-chooser' : undefined} aria-labelledby="practice-choose">
              <h2 id="practice-choose">Choose Verses to Practice</h2>
              <div className="practice-source-list">
                <button type="button" className="practice-source" disabled={busy} onClick={() => chooseSource('treasures')}>
                  <span className="practice-source-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 3h12v18l-6-4-6 4z" /></svg></span><span><strong>From My Treasures</strong><small>Practice verses you’ve saved to My Treasures.</small></span><span aria-hidden="true">›</span>
                </button>
                <button type="button" className="practice-source" disabled={busy} onClick={() => chooseSource('weekly')}>
                  <span className="practice-source-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 5h16v16H4zM4 9h16M8 3v4M16 3v4" /></svg></span><span><strong>From Weekly Verses</strong><small>Choose verses from a weekly album.</small></span><span aria-hidden="true">›</span>
                </button>
                <button type="button" className="practice-source" disabled={busy} onClick={() => chooseSource('favorites')}>
                  <span className="practice-source-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 20 4 12C-1 7 6 1 12 7c6-6 13 0 8 5z" /></svg></span><span><strong>From Favorites</strong><small>Practice favorites from My Treasures and Weekly Verses.</small></span><span aria-hidden="true">›</span>
                </button>
                <button type="button" className="practice-source practice-mobile-section" onClick={() => setSection('recordings')}>
                  <span className="practice-source-icon" aria-hidden="true">♩</span><span><strong>My Recordings</strong><small>Listen, manage, and delete your saved recordings.</small></span><span aria-hidden="true">›</span>
                </button>
                <button type="button" className="practice-source practice-mobile-section" onClick={() => setSection('progress')}>
                  <span className="practice-source-icon" aria-hidden="true">▥</span><span><strong>Progress</strong><small>See how many verses you’ve marked as recalled.</small></span><span aria-hidden="true">›</span>
                </button>
              </div>
            </section>
          ) : (
            <section className={`practice-selection${enhancedSelection ? ' is-enhanced' : ''}`} aria-labelledby="practice-select-title">
              <button type="button" className="practice-back" onClick={() => { setSource(null); setChosen([]); setQuery(''); setMessage('') }}>← Back</button>
              <h2 id="practice-select-title">From {source === 'weekly' ? 'Weekly Verses' : source === 'favorites' ? 'Favorites' : 'My Treasures'}</h2>
              <div className="practice-selection-filters">
              {source === 'weekly' && (
                <div className="practice-filters">
                  <label>Year<select value={year} onChange={(event) => { setYear(Number(event.target.value)); setWeek('all'); setChosen([]) }}>{years.map((item) => <option key={item}>{item}</option>)}</select></label>
                  <label>Level<select value={level} onChange={(event) => { setLevel(event.target.value); setWeek('all'); setChosen([]) }}>{levels.map((item) => <option key={item}>{item}</option>)}</select></label>
                  <label>Week<select value={week} onChange={(event) => { setWeek(event.target.value); setChosen([]) }}><option value="all">All weeks</option>{weeks.map((item) => <option value={item} key={item}>Week {item}</option>)}</select></label>
                </div>
              )}
              {source === 'treasures' && (
                <div className="practice-filters">
                  <label>Folder<select value={folderFilter} onChange={(event) => { setFolderFilter(event.target.value); setChosen([]) }}>
                    <option value="all">All folders</option>
                    {folders.map((folder) => <option key={folder.id ? `folder:${folder.id}` : `topic:${folder.name}`} value={folder.id ? `folder:${folder.id}` : `topic:${folder.name}`}>{folder.name}</option>)}
                  </select></label>
                </div>
              )}
              <label className="practice-search">
                <span>Search verses</span>
                <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Reference, verse, or keyword" />
              </label>
              </div>
              {available.length ? (
                <>
                  <div className="practice-selection-heading">
                    <h3><span className="practice-selection-mobile-title">Select verses</span>{enhancedSelection && <span className="practice-selection-desktop-title">Verses ({visible.length})</span>}</h3>
                    {enhancedSelection && <span className="practice-selected-count">{chosen.length} selected</span>}
                    {visible.length > 0 && <button type="button" onClick={() => setChosen((selected) => allVisibleChosen ? selected.filter((id) => !visible.some((verse) => practiceKey(verse.source, verse.id) === id)) : [...selected, ...visible.map((verse) => practiceKey(verse.source, verse.id)).filter((id) => !selected.includes(id))])}>{allVisibleChosen ? 'Clear all' : 'Select all'}</button>}
                    {enhancedSelection && <div className="practice-view-toggle" role="group" aria-label="Verse selection layout">
                      <button type="button" aria-label="Grid view" aria-pressed={selectionView === 'grid'} onClick={() => setSelectionView('grid')}><svg aria-hidden="true" viewBox="0 0 20 20"><rect x="3" y="3" width="5" height="5" /><rect x="12" y="3" width="5" height="5" /><rect x="3" y="12" width="5" height="5" /><rect x="12" y="12" width="5" height="5" /></svg></button>
                      <button type="button" aria-label="List view" aria-pressed={selectionView === 'list'} onClick={() => setSelectionView('list')}><svg aria-hidden="true" viewBox="0 0 20 20"><path d="M7 5h10M7 10h10M7 15h10M3 5h.1M3 10h.1M3 15h.1" /></svg></button>
                    </div>}
                  </div>
                  {visible.length ? (
                    <div className={`practice-verse-list${enhancedSelection ? ` is-${selectionView}` : ''}`}>
                      {visible.map((verse) => (
                        <div className="practice-verse-card" key={practiceKey(verse.source, verse.id)}>
                          <label className="practice-verse-option">
                            <input type="checkbox" checked={chosen.includes(practiceKey(verse.source, verse.id))} onChange={(event) => {
                              const key = practiceKey(verse.source, verse.id)
                              setChosen(event.target.checked ? [...chosen, key] : chosen.filter((id) => id !== key))
                            }} />
                            <span className="practice-verse-copy">
                              <strong>{verse.reference}{verse.translation ? ` · ${verse.translation}` : ''}</strong>
                              {enhancedSelection && <span className="practice-verse-excerpt">{verse.text}</span>}
                              <small>{verse.detail}</small>
                            </span>
                          </label>
                          {enhancedSelection && (verse.copyright || (verse.weekly && weeklyAttribution(verse.weekly.reference)) || (verse.isManual && manualAttribution(verse.translation)) || verse.translation.trim().toUpperCase() === 'ESV') && (
                            <details className="practice-card-attribution">
                              <summary>Copyright notice</summary>
                              {verse.copyright && <small>{verse.copyright} </small>}
                              {verse.weekly && <small><WeeklyAttribution reference={verse.weekly.reference} /></small>}
                              {verse.isManual && <small><ManualAttribution translation={verse.translation} /></small>}
                              {verse.translation.trim().toUpperCase() === 'ESV' && <small> ESV® Bible © 2001 Crossway. Used by permission. All rights reserved. <a href="/copyright.html">Copyright</a></small>}
                            </details>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : <p>No verses match your search.</p>}
                  <div className="practice-selection-footer">
                    {enhancedSelection && <span className="practice-selection-total">{chosen.length} {chosen.length === 1 ? 'verse' : 'verses'} selected</span>}
                    <button type="button" className="practice-primary" disabled={!chosen.length} onClick={beginSession}>Practice {chosen.length} {chosen.length === 1 ? 'verse' : 'verses'}</button>
                    {enhancedSelection && <button type="button" className="practice-clear-selection" disabled={!chosen.length} onClick={() => setChosen([])}>Clear selection</button>}
                  </div>
                </>
              ) : <p className="practice-empty">{source === 'treasures' ? folderFilter === 'all' ? 'No verses here yet. Add verses to My Treasures to practice them.' : 'No verses in this folder yet.' : source === 'favorites' ? 'No favorites yet. Use the heart in the player to add a verse.' : 'No verses available for these filters.'}</p>}
            </section>
          )}
        </>
      {current ? (
        <>
          <header className="practice-session-heading">
            <button type="button" className="practice-back" disabled={busy} onClick={() => leaveSession()}>← Choose verses</button>
            <div><h1>Practice</h1><p>{current.detail} · {index + 1} of {session.length}</p></div>
          </header>
          <h2 className="practice-desktop-session-title">Your Practice</h2>
          <div className="practice-session-card">
          <article className="practice-scripture">
            <p className="practice-label">{current.source === 'weekly' ? `Week ${current.weekly?.week}` : 'My Treasures'}</p>
            <h2>{current.reference}</h2>
            <svg className="practice-cross" aria-hidden="true" viewBox="0 0 24 24"><path d="M10 3h4v5h5v4h-5v9h-4v-9H5V8h5z" /></svg>
            <blockquote id="practice-verse-text">{showVerse ? <>{current.text}{current.isManual && <ManualTranslationTag translation={current.translation} />}</> : 'Take a moment to recall this verse.'}</blockquote>
            <button type="button" className="practice-visibility" aria-expanded={showVerse} aria-controls="practice-verse-text" onClick={() => setShowVerse((visible) => !visible)}>
              <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z" /><circle cx="12" cy="12" r="3" />{showVerse && <path d="M3 3l18 18" />}</svg>
              {showVerse ? 'Hide verse' : 'Reveal verse'}
            </button>
            {current.translation && <p className="practice-label">{current.translation}</p>}
            {current.copyright && <small>{current.copyright}</small>}
            {current.weekly && weeklyAttribution(current.weekly.reference) && <small><WeeklyAttribution reference={current.weekly.reference} /></small>}
            {current.isManual && manualAttribution(current.translation) && <small><ManualAttribution translation={current.translation} /></small>}
            {current.translation.trim().toUpperCase() === 'ESV' && <small>ESV® Bible © 2001 Crossway. Used by permission. All rights reserved. <a href="/copyright.html">Copyright</a></small>}
          </article>
          <section className="practice-recorder" aria-label="Practice recording">
            <div className="practice-record-controls">
            <button type="button" className="practice-listen" disabled={busy || Boolean(currentAudioRestriction)} onClick={() => {
              takeAudioRef.current?.pause()
              savedAudioRef.current?.pause()
              if (current.weekly) onListenWeekly(current.weekly)
              else onListenTreasure(current.id)
            }}>▶ Listen to verse</button>
            <button type="button" className={`practice-microphone${status === 'recording' ? ' is-recording' : ''}`} disabled={Boolean(currentAudioRestriction) || (status !== 'idle' && status !== 'recording')} onClick={status === 'recording' ? stopRecording : startRecording} aria-label={status === 'recording' ? 'Stop recording' : 'Start recording'}>
              <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6" /></svg>
            </button>
            <p>{currentAudioRestriction ?? (status === 'recording' ? 'Recording… tap to stop' : status === 'requesting' ? 'Waiting for microphone permission…' : status === 'processing' ? 'Preparing your recording…' : 'Tap to start recording')}</p>
            <p className="practice-timer" aria-label={`Recording time ${formatTime(seconds)} of 03:00`}>{formatTime(seconds)} / 03:00</p>
            </div>
            <div className="practice-record-actions">
            {!take && <div className="practice-preview-placeholder"><button type="button" disabled>▶ Preview</button><button type="button" disabled aria-label="Delete recording">⌫</button></div>}
            {take && takeUrl && <div className="practice-preview"><strong>Preview your recording</strong><audio ref={takeAudioRef} controls src={takeUrl} onPlay={() => {
              if (busy) { takeAudioRef.current?.pause(); return }
              savedAudioRef.current?.pause()
              onStartRecording()
            }}>Your browser cannot play this recording.</audio><button type="button" disabled={busy} onClick={() => { setTake(null); setSeconds(0); setMessage('Recording discarded.') }}>Delete recording</button></div>}
            <button type="button" className="practice-primary" disabled={!take || busy || loadingSaved || savedLoadFailed} onClick={() => void saveTake()}>✓ Save &amp; Mark as Recalled</button>
            {saved && savedUrl && <div className="practice-saved"><strong>Saved recording · {formatTime(saved.duration)}</strong>{!currentAudioRestriction && <audio ref={savedAudioRef} controls src={savedUrl} onPlay={() => {
              if (busy) { savedAudioRef.current?.pause(); return }
              takeAudioRef.current?.pause()
              onStartRecording()
            }}>Your browser cannot play this recording.</audio>}<button type="button" disabled={busy} onClick={() => void deleteSaved()}>Delete saved recording</button></div>}
            </div>
            <p className="practice-small">No score, just an opportunity to remember. Recordings expire after 30 days and are deleted while the app is open or next time it opens.</p>
            {current.isManual && current.translation.trim().toUpperCase() === 'NET' && (
              <p className="practice-small">For non-commercial ministry recordings, include a spoken credit to Biblical Studies Press, L.L.C.</p>
            )}
          </section>
          </div>
          <nav className="practice-pager" aria-label="Practice verses">
            <button type="button" disabled={busy || index === 0} onClick={() => changeVerse(index - 1)}>‹ Previous</button>
            <span>{index + 1} of {session.length}</span>
            <button type="button" disabled={busy || index === session.length - 1} onClick={() => changeVerse(index + 1)}>Next ›</button>
          </nav>
        </>
      ) : !source && (
        <section className="practice-desktop-empty" aria-labelledby="practice-empty-title">
          <h2 id="practice-empty-title">Your Practice</h2>
          <p>Choose verses above to begin listening and recording.</p>
        </section>
      )}
      <div className={current ? 'practice-session-summary' : undefined}>
        <section className="practice-progress"><h2>Your Recall Progress</h2><p><strong>{recalledCount}</strong> {recalledCount === 1 ? 'verse' : 'verses'} marked as recalled</p></section>
        <p className="practice-retention">Recordings are stored on this device and expire after <strong>30 days</strong>. They are deleted while the app is open or the next time it opens. Recall marks remain.</p>
      </div>
      {message && <p className="practice-message" role="status">{message}</p>}
    </PracticeLayout>
  )
}

export default Practice
