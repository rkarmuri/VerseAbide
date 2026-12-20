import { useEffect, useRef, useState, type FormEvent } from 'react'
import { slideDialogIn, slideDialogOut } from './dialogMotion'
import weeklySchedule from './weeklySchedule.json'
import { formatScheduleDate } from './weeklySchedule'
import {
  deletePracticeRecording,
  readPracticeRecording,
  readPracticeRecordings,
  renamePracticeRecording,
  type PracticeRecordingSummary,
} from './practiceStorage'
import type { PracticeTreasure } from './recallProgress'
import { restrictedAudioMessage, weeklyTranslation } from './translationLimits'

type Props = {
  treasures: PracticeTreasure[]
  onBack: () => void
  onStartPlayback: () => void
}

function formatTime(seconds: number) {
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

function extension(type: string) {
  if (type.includes('webm')) return 'webm'
  if (type.includes('mp4')) return 'm4a'
  if (type.includes('ogg')) return 'ogg'
  if (type.includes('wav')) return 'wav'
  if (type.includes('mpeg')) return 'mp3'
  return 'audio'
}

function PracticeRecordings({ treasures, onBack, onStartPlayback }: Props) {
  const [recordings, setRecordings] = useState<PracticeRecordingSummary[]>([])
  const [filter, setFilter] = useState<'all' | 'week' | 'month'>('all')
  const [selected, setSelected] = useState<PracticeRecordingSummary | null>(null)
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState('')
  const [playingId, setPlayingId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const audioUrlRef = useRef<string | null>(null)
  const dialogRef = useRef<HTMLDialogElement | null>(null)
  const mountedRef = useRef(false)
  const requestRef = useRef(0)
  const now = new Date()
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay()).getTime()
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime()
  const valid = (item: PracticeRecordingSummary) => item.createdAt <= now.getTime()
  const tabs = [
    { id: 'all', label: 'All', count: recordings.length },
    { id: 'week', label: 'This Week', count: recordings.filter((item) => valid(item) && item.createdAt >= weekStart).length },
    { id: 'month', label: 'This Month', count: recordings.filter((item) => valid(item) && item.createdAt >= monthStart).length },
  ] as const
  const visible = recordings.filter((item) => filter === 'all' || (valid(item) && item.createdAt >= (filter === 'week' ? weekStart : monthStart)))

  function reference(item: PracticeRecordingSummary) {
    return item.source === 'treasures'
      ? treasures.find((verse) => verse.id === item.verseId)?.reference ?? 'Verse no longer available'
      : weeklySchedule.find((verse) => verse.id === item.verseId)?.reference ?? 'Weekly verse no longer available'
  }

  function detail(item: PracticeRecordingSummary) {
    const recorded = new Date(item.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
    const weekly = item.source === 'weekly' ? weeklySchedule.find((verse) => verse.id === item.verseId) : undefined
    return weekly ? `Week ${weekly.week} · ${formatScheduleDate(weekly.date)} · Recorded ${recorded}` : `Recorded ${recorded}`
  }

  function audioRestriction(item: PracticeRecordingSummary) {
    if (item.source === 'treasures') {
      const verse = treasures.find((entry) => entry.id === item.verseId)
      return verse ? restrictedAudioMessage(verse.translation) : 'Playback is unavailable because the verse translation could not be found.'
    }
    const verse = weeklySchedule.find((entry) => entry.id === item.verseId)
    return verse ? restrictedAudioMessage(weeklyTranslation(verse.reference)) : 'Playback is unavailable because the verse translation could not be found.'
  }

  function stopAudio() {
    requestRef.current += 1
    audioRef.current?.pause()
    audioRef.current = null
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current)
    audioUrlRef.current = null
    if (mountedRef.current) setPlayingId(null)
  }

  useEffect(() => {
    mountedRef.current = true
    let active = true
    const load = () => {
      void readPracticeRecordings().then((items) => {
        if (!active) return
        setRecordings(items)
        if (audioRef.current && !items.some((item) => item.id === audioRef.current?.dataset.practiceId)) stopAudio()
      }).catch(() => {
        if (active) setMessage('Recordings could not be loaded from this device. Please try again later.')
      }).finally(() => { if (active) setLoading(false) })
    }
    load()
    window.addEventListener('practice-recordings-cleaned', load)
    window.addEventListener('practice-stop-audio', stopAudio)
    return () => {
      active = false
      mountedRef.current = false
      window.removeEventListener('practice-recordings-cleaned', load)
      window.removeEventListener('practice-stop-audio', stopAudio)
      stopAudio()
    }
  }, [])

  useEffect(() => {
    if (!selected || !dialogRef.current) return
    const dialog = dialogRef.current
    if (typeof dialog.showModal === 'function') dialog.showModal()
    else dialog.setAttribute('open', '')
    slideDialogIn(dialog, 360)
    return () => { if (dialog.open && typeof dialog.close === 'function') dialog.close() }
  }, [selected])

  function closeSelected() {
    const dialog = dialogRef.current
    if (dialog?.open) slideDialogOut(dialog, () => setSelected(null), 280)
    else setSelected(null)
  }

  async function play(item: PracticeRecordingSummary) {
    const restriction = audioRestriction(item)
    if (restriction) { setMessage(restriction); return }
    if (playingId === item.id) { stopAudio(); return }
    stopAudio()
    const request = requestRef.current
    setMessage('')
    try {
      const recording = await readPracticeRecording(item.source, item.verseId)
      if (!mountedRef.current || request !== requestRef.current) return
      if (!recording) {
        setRecordings((items) => items.filter((value) => value.id !== item.id))
        setMessage('This recording has expired or is no longer available.')
        return
      }
      onStartPlayback()
      const url = URL.createObjectURL(recording.blob)
      const audio = new Audio(url)
      audio.dataset.practiceId = item.id
      audioUrlRef.current = url
      audioRef.current = audio
      audio.onended = () => { if (audioRef.current === audio) stopAudio() }
      audio.onerror = () => {
        if (audioRef.current === audio) { stopAudio(); setMessage('The recording could not be played on this device.') }
      }
      setPlayingId(item.id)
      await audio.play()
    } catch {
      if (mountedRef.current && request === requestRef.current) {
        stopAudio()
        setMessage('The recording could not be played on this device.')
      }
    }
  }

  async function rename(event: FormEvent) {
    event.preventDefault()
    if (!selected || busy) return
    if (!name.trim()) { setMessage('Enter a recording name.'); return }
    setBusy(true)
    try {
      await renamePracticeRecording(selected.source, selected.verseId, name)
      if (!mountedRef.current) return
      setRecordings((items) => items.map((item) => item.id === selected.id ? { ...item, name: name.trim() } : item))
      closeSelected()
      setMessage('Recording renamed.')
    } catch {
      if (mountedRef.current) setMessage('The recording could not be renamed. It may have expired.')
    } finally { if (mountedRef.current) setBusy(false) }
  }

  async function remove() {
    if (!selected || busy || !window.confirm('Delete this recording? The verse will remain marked as recalled.')) return
    setBusy(true)
    try {
      await deletePracticeRecording(selected.source, selected.verseId)
      if (!mountedRef.current) return
      if (playingId === selected.id) stopAudio()
      setRecordings((items) => items.filter((item) => item.id !== selected.id))
      closeSelected()
      setMessage('Recording deleted. The verse remains marked as recalled.')
    } catch {
      if (mountedRef.current) setMessage('The recording could not be deleted. Please try again.')
    } finally { if (mountedRef.current) setBusy(false) }
  }

  async function download() {
    if (!selected || busy) return
    const restriction = audioRestriction(selected)
    if (restriction) { setMessage(restriction); return }
    setBusy(true)
    try {
      const recording = await readPracticeRecording(selected.source, selected.verseId)
      if (!recording) throw new Error('Recording is no longer available.')
      if (!mountedRef.current) return
      const url = URL.createObjectURL(recording.blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `${(selected.name || reference(selected)).replace(/[\\/:*?"<>|]/g, '-').trim() || 'practice-recording'}.${extension(recording.blob.type)}`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
      closeSelected()
      setMessage('Download requested. Downloaded copies are not automatically deleted by VerseAbide.')
    } catch {
      if (mountedRef.current) setMessage('The recording could not be downloaded. It may have expired.')
    } finally { if (mountedRef.current) setBusy(false) }
  }

  return (
    <div className="practice-subpage">
      <header className="practice-subpage-heading"><button type="button" className="practice-back" onClick={onBack}>← Back</button><h1>My Recordings</h1></header>
      <div className="practice-tabs" role="group" aria-label="Filter recordings">
        {tabs.map((tab) => <button type="button" key={tab.id} aria-pressed={filter === tab.id} onClick={() => setFilter(tab.id)}>{tab.label} ({tab.count})</button>)}
      </div>
      {loading ? <p className="practice-empty">Loading recordings…</p> : visible.length ? (
        <ul className="practice-recording-list">
          {visible.map((item) => (
            <li key={item.id}>
              <button type="button" className="practice-round-play" disabled={Boolean(audioRestriction(item))} onClick={() => void play(item)} aria-label={`${playingId === item.id ? 'Stop' : 'Play'} ${item.name || reference(item)}`}>{playingId === item.id ? '■' : '▶'}</button>
              <div><strong>{item.name || reference(item)}</strong>{item.name && <small>{reference(item)}</small>}<small>{detail(item)}</small>{audioRestriction(item) && <small>{audioRestriction(item)}</small>}</div>
              <span className="practice-recording-duration">{formatTime(item.duration)}</span>
              <button type="button" className="practice-recording-menu" aria-label={`Options for ${item.name || reference(item)}`} onClick={() => { setSelected(item); setRenaming(false); setMessage('') }}>⋮</button>
            </li>
          ))}
        </ul>
      ) : <p className="practice-empty">No recordings {filter === 'all' ? 'saved yet' : filter === 'week' ? 'this week' : 'this month'}.</p>}
      <p className="practice-retention">Recordings expire after <strong>30 days</strong> and are deleted while the app is open or the next time it opens. Recall marks remain.</p>
      {selected && (
        <dialog ref={dialogRef} className="practice-actions-dialog" aria-labelledby="practice-actions-title" onCancel={(event) => { event.preventDefault(); if (!busy) closeSelected() }} onClick={(event) => { if (event.target === event.currentTarget && !busy) closeSelected() }}>
          <div className="practice-actions-header"><div><h2 id="practice-actions-title">{selected.name || reference(selected)}</h2><p>{detail(selected)} · {formatTime(selected.duration)}</p></div><button type="button" aria-label="Close recording options" disabled={busy} onClick={() => closeSelected()}>×</button></div>
          {renaming ? (
            <form onSubmit={(event) => void rename(event)} className="practice-rename">
              <label htmlFor="practice-recording-name">Recording name</label>
              <input id="practice-recording-name" maxLength={100} value={name} onChange={(event) => setName(event.target.value)} autoFocus />
              <p>This changes the recording name, not the verse reference.</p>
              <div><button type="button" disabled={busy} onClick={() => setRenaming(false)}>Cancel</button><button type="submit" disabled={busy}>Save name</button></div>
            </form>
          ) : (
            <div className="practice-actions">
              <button type="button" disabled={busy || Boolean(audioRestriction(selected))} onClick={() => { void play(selected); closeSelected() }}>{playingId === selected.id ? '■ Stop Recording' : '▶ Play Recording'}</button>
              <button type="button" disabled={busy} onClick={() => { setName(selected.name || reference(selected)); setRenaming(true) }}>✎ Rename</button>
              <button type="button" disabled={busy || Boolean(audioRestriction(selected))} onClick={() => void download()}>↓ Save to Device</button>
              <button type="button" className="practice-delete" disabled={busy} onClick={() => void remove()}>× Delete Recording</button>
              {audioRestriction(selected) && <p>{audioRestriction(selected)}</p>}
            </div>
          )}
          {message && <p className="practice-dialog-message" role="status">{message}</p>}
        </dialog>
      )}
      {message && !selected && <p className="practice-message" role="status">{message}</p>}
    </div>
  )
}

export default PracticeRecordings
