import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PracticeRecordings from './PracticeRecordings'
import PracticeProgress from './PracticeProgress'
import { readPracticeRecording, readPracticeRecalls, savePracticeRecording } from './practiceStorage'
import * as practiceStorage from './practiceStorage'

const treasure = { id: 'one', reference: 'Psalm 23:1', translation: 'ESV', text: 'The Lord is my shepherd.', rememberedCount: 1 }
const weeklyId = '2027-1-Adults & Youth'
const audioInstances: MockAudio[] = []

class MockAudio {
  dataset: DOMStringMap = {}
  play = vi.fn().mockResolvedValue(undefined)
  pause = vi.fn()
  onended: (() => void) | null = null
  onerror: (() => void) | null = null
  constructor() { audioInstances.push(this) }
}

describe('practice recordings and progress', () => {
  beforeEach(async () => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase('verseabide-practice')
      request.onsuccess = () => resolve()
      request.onerror = () => reject(request.error)
      request.onblocked = () => reject(new Error('Practice database reset was blocked.'))
    })
    vi.setSystemTime(new Date(2026, 11, 3, 12))
    audioInstances.length = 0
    vi.stubGlobal('Audio', MockAudio)
    vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:recording'), revokeObjectURL: vi.fn() })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('filters, plays, renames, downloads and deletes recordings without removing recall', async () => {
    const now = Date.now()
    await savePracticeRecording('treasures', 'one', new Blob(['personal'], { type: 'audio/webm' }), 12, now)
    await savePracticeRecording('weekly', weeklyId, new Blob(['weekly'], { type: 'audio/mp4' }), 20, new Date(2026, 10, 28, 12).getTime())
    const onStartPlayback = vi.fn()
    const user = userEvent.setup()
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    const view = render(<PracticeRecordings treasures={[treasure]} onBack={vi.fn()} onStartPlayback={onStartPlayback} />)
    expect(await screen.findByRole('button', { name: 'All (2)' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'This Week (1)' }))
    expect(screen.queryByText(/Deuteronomy 30:11/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'All (2)' }))
    await user.click(screen.getByRole('button', { name: 'Play Psalm 23:1' }))
    await waitFor(() => expect(audioInstances[0].play).toHaveBeenCalled())
    expect(onStartPlayback).toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Options for Psalm 23:1' }))
    await user.click(screen.getByRole('button', { name: /Rename/ }))
    await user.clear(screen.getByLabelText('Recording name'))
    await user.type(screen.getByLabelText('Recording name'), 'Evening practice')
    await user.click(screen.getByRole('button', { name: 'Save name' }))
    expect(await screen.findByText('Recording renamed.')).toBeInTheDocument()
    expect((await readPracticeRecording('treasures', 'one'))?.name).toBe('Evening practice')
    expect(screen.getByText('Psalm 23:1')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Options for Evening practice' }))
    await user.click(screen.getByRole('button', { name: /Save to Device/ }))
    expect(await screen.findByText(/Downloaded copies are not automatically deleted/)).toBeInTheDocument()
    expect(anchorClick).toHaveBeenCalledOnce()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    await user.click(screen.getByRole('button', { name: 'Options for Evening practice' }))
    await user.click(screen.getByRole('button', { name: /Delete Recording/ }))
    expect(await screen.findByText(/Recording deleted/)).toBeInTheDocument()
    expect(audioInstances[0].pause).toHaveBeenCalled()
    expect(await readPracticeRecording('treasures', 'one')).toBeNull()
    expect(await readPracticeRecalls()).toHaveLength(2)
    view.unmount()
  })

  it('reports rename failures and keeps the recording unchanged', async () => {
    await savePracticeRecording('treasures', 'one', new Blob(['personal']), 12)
    vi.spyOn(practiceStorage, 'renamePracticeRecording').mockRejectedValue(new Error('Storage unavailable'))
    const user = userEvent.setup()
    render(<PracticeRecordings treasures={[treasure]} onBack={vi.fn()} onStartPlayback={vi.fn()} />)
    await user.click(await screen.findByRole('button', { name: 'Options for Psalm 23:1' }))
    await user.click(screen.getByRole('button', { name: /Rename/ }))
    await user.click(screen.getByRole('button', { name: 'Save name' }))
    expect(await screen.findByText(/could not be renamed/)).toBeInTheDocument()
    expect((await readPracticeRecording('treasures', 'one'))?.name).toBeUndefined()
  })

  it('preserves restricted recordings but disables playback and download', async () => {
    await savePracticeRecording('treasures', 'one', new Blob(['personal']), 12)
    const user = userEvent.setup()
    render(<PracticeRecordings treasures={[{ ...treasure, translation: 'TLB' }]} onBack={vi.fn()} onStartPlayback={vi.fn()} />)
    expect(await screen.findByRole('button', { name: 'Play Psalm 23:1' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Options for Psalm 23:1' }))
    const dialog = screen.getByRole('dialog', { name: 'Psalm 23:1' })
    expect(within(dialog).getByRole('button', { name: /Play Recording/ })).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: /Save to Device/ })).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: /Delete Recording/ })).toBeEnabled()
    expect(await readPracticeRecording('treasures', 'one')).not.toBeNull()
  })

  it('preserves recordings for removed weekly verses but disables playback', async () => {
    const removedId = '2026-1-Adults & Youth'
    await savePracticeRecording('weekly', removedId, new Blob(['recording']), 12)
    render(<PracticeRecordings treasures={[]} onBack={vi.fn()} onStartPlayback={vi.fn()} />)
    expect(await screen.findByText('Weekly verse no longer available')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Play Weekly verse no longer available' })).toBeDisabled()
    expect(await readPracticeRecording('weekly', removedId)).not.toBeNull()
  })

  it('slides recording options closed before dismissing them on mobile', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 760px)' }))
    await savePracticeRecording('treasures', 'one', new Blob(['personal']), 12)
    const user = userEvent.setup()
    render(<PracticeRecordings treasures={[treasure]} onBack={vi.fn()} onStartPlayback={vi.fn()} />)
    await user.click(await screen.findByRole('button', { name: 'Options for Psalm 23:1' }))
    const dialog = screen.getByRole('dialog', { name: 'Psalm 23:1' })
    const animation = { cancel: vi.fn(), onfinish: null as (() => void) | null }
    const animate = vi.fn(() => animation)
    Object.defineProperty(dialog, 'animate', { value: animate, configurable: true })
    fireEvent.click(dialog)
    expect(dialog).toHaveClass('is-closing')
    expect(animate).toHaveBeenCalledWith(expect.any(Array), expect.objectContaining({ duration: 280 }))
    act(() => animation.onfinish?.())
    expect(dialog).not.toBeInTheDocument()
  })

  it('shows unique source totals and places each verse at its latest recall date', async () => {
    const old = new Date(2026, 10, 28, 12).getTime()
    const recent = new Date(2026, 11, 3, 9).getTime()
    const user = userEvent.setup()
    const onListenTreasure = vi.fn()
    const recalls = [
      { id: 'treasures:one', source: 'treasures' as const, verseId: 'one', recalledAt: old },
      { id: `weekly:${weeklyId}`, source: 'weekly' as const, verseId: weeklyId, recalledAt: recent },
    ]
    const treasures = [
      { ...treasure, lastRememberedAt: new Date(recent).toISOString() },
      { ...treasure, id: 'legacy', reference: 'John 3:16' },
    ]
    render(<PracticeProgress treasures={treasures} recalls={recalls} onBack={vi.fn()} onListenTreasure={onListenTreasure} onListenWeekly={vi.fn()} />)
    expect(within(screen.getByRole('region', { name: 'Your Recall Progress' })).getByText('3')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /From My Treasures/ }))
    expect(screen.getByRole('heading', { name: 'From My Treasures (2)' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Listen to Psalm 23:1' }))
    expect(onListenTreasure).toHaveBeenCalledWith('one')
    await user.click(screen.getByRole('button', { name: 'By Time' }))
    expect(screen.getByRole('button', { name: /This Week/ })).toHaveTextContent('This Week2')
    expect(screen.getByRole('button', { name: /This Month/ })).toHaveTextContent('This Month2')
    expect(screen.getByText(/1 previously recalled verse has no recorded date/)).toBeInTheDocument()
    const bars = screen.getByRole('list', { name: 'Recalled verses in the last five weeks' })
    expect(within(bars).getByRole('listitem', { name: /Week of Nov 22: 0 verses/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /This Week/ }))
    expect(screen.getByText('Psalm 23:1')).toBeInTheDocument()
    expect(screen.getByText('Deuteronomy 30:11, NASB')).toBeInTheDocument()
    expect(screen.queryByText('John 3:16')).not.toBeInTheDocument()
  })

  it('stops recording playback when another app player starts', async () => {
    await savePracticeRecording('treasures', 'one', new Blob(['personal']), 12)
    const user = userEvent.setup()
    render(<PracticeRecordings treasures={[treasure]} onBack={vi.fn()} onStartPlayback={vi.fn()} />)
    await user.click(await screen.findByRole('button', { name: 'Play Psalm 23:1' }))
    await waitFor(() => expect(audioInstances[0].play).toHaveBeenCalled())
    act(() => window.dispatchEvent(new Event('practice-stop-audio')))
    expect(audioInstances[0].pause).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Play Psalm 23:1' })).toBeInTheDocument()
  })

  it('returns from nested progress views to the progress overview', async () => {
    const user = userEvent.setup()
    const onBack = vi.fn()
    render(<PracticeProgress treasures={[treasure]} recalls={[]} onBack={onBack} onListenTreasure={vi.fn()} onListenWeekly={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /From Weekly Verses/ }))
    await user.click(screen.getByRole('button', { name: '← Back' }))
    expect(screen.getByRole('region', { name: 'Your Recall Progress' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'View progress over time' }))
    await user.click(screen.getByRole('button', { name: '← Back' }))
    expect(screen.getByRole('region', { name: 'Your Recall Progress' })).toBeInTheDocument()
    expect(onBack).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: '← Back' }))
    expect(onBack).toHaveBeenCalledOnce()
  })
})
