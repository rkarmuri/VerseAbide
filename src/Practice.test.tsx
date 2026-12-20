import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Practice from './Practice'
import { readPracticeRecording, readPracticeRecalls, savePracticeRecording } from './practiceStorage'
import * as practiceStorage from './practiceStorage'
import weeklySchedule from './weeklySchedule.json'

const treasure = { id: 'one', reference: 'Psalm 23:1', translation: 'ESV', text: 'The Lord is my shepherd.', rememberedCount: 1 }
const stopTrack = vi.fn()
let stream: MediaStream
const recorders: MockRecorder[] = []

class MockRecorder {
  state: 'inactive' | 'recording' = 'inactive'
  mimeType = 'audio/webm'
  ondataavailable: ((event: { data: Blob }) => void) | null = null
  onstop: (() => void) | null = null
  onerror: (() => void) | null = null
  constructor() { recorders.push(this) }
  start() { this.state = 'recording' }
  stop() {
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob(['recording'], { type: this.mimeType }) })
    this.onstop?.()
  }
}

function renderPractice() {
  const onListenTreasure = vi.fn()
  const onListenWeekly = vi.fn()
  const onStartRecording = vi.fn()
  const view = render(<Practice treasures={[treasure]} folders={[]} favoriteIds={[]} onListenTreasure={onListenTreasure} onListenWeekly={onListenWeekly} onStartRecording={onStartRecording} />)
  return { ...view, onListenTreasure, onListenWeekly, onStartRecording }
}

async function selectTreasure(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: /From My Treasures/ }))
  await user.click(screen.getByRole('checkbox', { name: /Psalm 23:1/ }))
  await user.click(screen.getByRole('button', { name: 'Practice 1 verse' }))
  await waitFor(() => expect(screen.getByRole('button', { name: /Save & Mark/ })).toBeDisabled())
}

describe('practice and recall', () => {
  beforeEach(async () => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase('verseabide-practice')
      request.onsuccess = () => resolve()
      request.onerror = () => reject(request.error)
      request.onblocked = () => reject(new Error('Practice database reset was blocked.'))
    })
    stopTrack.mockClear()
    recorders.length = 0
    vi.stubGlobal('MediaRecorder', MockRecorder)
    vi.stubGlobal('MediaStream', class { getTracks() { return [{ stop: stopTrack }] } })
    stream = new MediaStream()
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn().mockResolvedValue(stream) } })
    vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:practice'), revokeObjectURL: vi.fn() })
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    delete (navigator as { mediaDevices?: MediaDevices }).mediaDevices
  })

  it('filters treasures by saved folders and shows empty default folders', async () => {
    const user = userEvent.setup()
    render(<Practice
      treasures={[{ ...treasure, folderId: 'faith' }, { ...treasure, id: 'two', reference: 'John 3:16', folderId: 'custom' }, { ...treasure, id: 'three', reference: 'Luke 1:37', folderId: null }, { ...treasure, id: 'four', reference: 'Mark 9:23', folderId: 'missing' }]}
      folders={[{ id: 'faith', name: 'faith' }, { id: 'custom', name: 'Custom' }, { id: null, name: 'Hope' }]}
      favoriteIds={[]} onListenTreasure={vi.fn()} onListenWeekly={vi.fn()} onStartRecording={vi.fn()}
    />)
    await user.click(screen.getByRole('button', { name: /From My Treasures/ }))
    expect(screen.getByRole('checkbox', { name: /Luke 1:37.*No folder/ })).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /Mark 9:23.*Folder unavailable/ })).toBeInTheDocument()
    const folder = screen.getByRole('combobox', { name: 'Folder' })
    await user.selectOptions(folder, 'folder:faith')
    expect(screen.getByRole('checkbox', { name: /Psalm 23:1.*faith/ })).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: /John 3:16/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: /Psalm 23:1/ }))
    await user.selectOptions(folder, 'topic:Hope')
    expect(screen.getByText('No verses in this folder yet.')).toBeInTheDocument()
    await user.selectOptions(folder, 'folder:custom')
    expect(screen.getByRole('checkbox', { name: /John 3:16.*Custom/ })).not.toBeChecked()
    expect(screen.getByRole('button', { name: 'Practice 0 verses' })).toBeDisabled()
  })

  it('switches selection views and sources and clears all selected verses', async () => {
    const user = userEvent.setup()
    renderPractice()
    await user.click(screen.getByRole('button', { name: /From Weekly Verses/ }))
    const list = screen.getByLabelText('List view')
    fireEvent.click(list)
    expect(list).toHaveAttribute('aria-pressed', 'true')
    expect(document.querySelector('.practice-verse-list')).toHaveClass('is-list')
    await user.click(screen.getByRole('checkbox', { name: /Deuteronomy 30:11/ }))
    expect(screen.getByRole('button', { name: 'Practice 1 verse' })).toBeEnabled()
    fireEvent.click(screen.getByText('Clear selection'))
    expect(screen.getByRole('button', { name: 'Practice 0 verses' })).toBeDisabled()
    await user.type(screen.getByRole('searchbox', { name: 'Search verses' }), 'Deuteronomy')
    const sidebar = screen.getByLabelText('Practice sections')
    fireEvent.click(within(sidebar).getByText('My Treasures'))
    expect(screen.getByRole('combobox', { name: 'Folder' })).toBeInTheDocument()
    expect(screen.getByRole('searchbox', { name: 'Search verses' })).toHaveValue('')
    expect(screen.getByRole('checkbox', { name: /Psalm 23:1/ })).toBeInTheDocument()
  })

  it('offers only current weekly years and excludes older weekly favorites from practice', async () => {
    const older = weeklySchedule.find((verse) => verse.year === 2025)
    const current = weeklySchedule.find((verse) => verse.year === 2027)
    if (!older || !current) throw new Error('Expected old and current weekly verses.')
    const user = userEvent.setup()
    render(<Practice treasures={[treasure]} folders={[]} favoriteIds={[`weekly:${older.id}`, `weekly:${current.id}`, `treasure:${treasure.id}`]} onListenTreasure={vi.fn()} onListenWeekly={vi.fn()} onStartRecording={vi.fn()} />)
    expect(screen.queryByText('Curated Passages for Deeper Study')).not.toBeInTheDocument()
    expect(screen.queryByText('Sermon on the Mount')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /From Weekly Verses/ }))
    const year = screen.getByRole('combobox', { name: 'Year' })
    expect(within(year).getAllByRole('option').map((option) => option.textContent)).toEqual(['2027'])
    await user.click(screen.getByRole('button', { name: '← Back' }))
    await user.click(screen.getByRole('button', { name: /From Favorites/ }))
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
    expect(screen.getByRole('checkbox', { name: /Psalm 23:1/ })).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /Deuteronomy 30:11/ })).toBeInTheDocument()
  })

  it('records, previews, saves, replaces and deletes without losing recalled progress', async () => {
    const user = userEvent.setup()
    const view = renderPractice()
    expect(await screen.findByText(/verse marked as recalled/)).toHaveTextContent('1 verse marked as recalled')
    await selectTreasure(user)
    await user.click(screen.getByRole('button', { name: /Listen to verse/ }))
    expect(view.onListenTreasure).toHaveBeenCalledWith('one')
    expect(screen.queryByText('The Lord is my shepherd.')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reveal verse' }))
    expect(screen.getByText('The Lord is my shepherd.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Hide verse' }))
    expect(screen.queryByText('The Lord is my shepherd.')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Start recording' }))
    expect(view.onStartRecording).toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Stop recording' }))
    expect(stopTrack).toHaveBeenCalled()
    expect(screen.getByText('Preview your recording')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: /Save & Mark/ })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: /Save & Mark/ }))
    expect(await screen.findByText(/Saved and marked as recalled/)).toBeInTheDocument()
    expect(await readPracticeRecording('treasures', 'one')).not.toBeNull()
    expect(await readPracticeRecalls()).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Start recording' }))
    await user.click(screen.getByRole('button', { name: 'Stop recording' }))
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true)
    await user.click(screen.getByRole('button', { name: /Save & Mark/ }))
    expect(screen.getByText('Preview your recording')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Save & Mark/ }))
    await screen.findByText(/Saved and marked as recalled/)
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Replace'))
    await user.click(screen.getByRole('button', { name: 'Delete saved recording' }))
    expect(await screen.findByText(/Recording deleted/)).toBeInTheDocument()
    expect(await readPracticeRecording('treasures', 'one')).toBeNull()
    expect(await readPracticeRecalls()).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: '← Choose verses' }))
    expect(screen.getByText(/verse marked as recalled/)).toHaveTextContent('1 verse marked as recalled')
  })

  it('automatically stops at three minutes and releases the microphone on unmount', async () => {
    const user = userEvent.setup()
    const setTimeoutSpy = vi.spyOn(window, 'setTimeout')
    const view = renderPractice()
    await selectTreasure(user)
    await user.click(screen.getByRole('button', { name: 'Start recording' }))
    const limit = setTimeoutSpy.mock.calls.find((call) => call[1] === 180_000)
    expect(limit).toBeDefined()
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now + 180_000)
    act(() => { (limit?.[0] as () => void)() })
    expect(recorders[0].state).toBe('inactive')
    expect(stopTrack).toHaveBeenCalledTimes(1)
    expect(screen.getByLabelText('Recording time 03:00 of 03:00')).toBeInTheDocument()
    expect(screen.getByText('Preview your recording')).toBeInTheDocument()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    await user.click(screen.getByRole('button', { name: 'Start recording' }))
    view.unmount()
    expect(recorders[1].state).toBe('inactive')
    expect(stopTrack).toHaveBeenCalledTimes(2)
  })

  it('releases a microphone granted after leaving the page', async () => {
    let grant: (value: MediaStream) => void = () => undefined
    vi.mocked(navigator.mediaDevices.getUserMedia).mockImplementation(() => new Promise((resolve) => { grant = resolve }))
    const user = userEvent.setup()
    const view = renderPractice()
    await selectTreasure(user)
    await user.click(screen.getByRole('button', { name: 'Start recording' }))
    view.unmount()
    await act(async () => grant(stream))
    expect(stopTrack).toHaveBeenCalled()
    expect(view.onStartRecording).not.toHaveBeenCalled()
  })

  it('shows microphone permission errors and supports weekly selection', async () => {
    vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValue(new DOMException('Denied', 'NotAllowedError'))
    const user = userEvent.setup()
    const view = renderPractice()
    await user.click(screen.getByRole('button', { name: /From Weekly Verses/ }))
    await user.selectOptions(screen.getByLabelText('Week'), '1')
    await user.click(screen.getByRole('checkbox', { name: /Deuteronomy 30:11/ }))
    await user.click(screen.getByRole('button', { name: 'Practice 1 verse' }))
    expect(screen.getByText(/NASB 1995 Scripture text/)).toHaveTextContent('All rights reserved.')
    expect(screen.getByRole('link', { name: 'The Lockman Foundation' })).toHaveAttribute('href', 'https://www.lockman.org/')
    await user.click(screen.getByRole('button', { name: /Listen to verse/ }))
    expect(view.onListenWeekly).toHaveBeenCalledWith(expect.objectContaining({ week: 1, year: 2027 }))
    await user.click(screen.getByRole('button', { name: 'Start recording' }))
    expect(await screen.findByText(/Microphone access was denied/)).toBeInTheDocument()
  })

  it.each(['NLT', 'NKJV', 'TLB'])('disables listening and recording for %s verses', async (translation) => {
    const user = userEvent.setup()
    render(<Practice treasures={[{ ...treasure, translation }]} folders={[]} favoriteIds={[]} onListenTreasure={vi.fn()} onListenWeekly={vi.fn()} onStartRecording={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /From My Treasures/ }))
    await user.click(screen.getByRole('checkbox', { name: /Psalm 23:1/ }))
    await user.click(screen.getByRole('button', { name: 'Practice 1 verse' }))
    expect(screen.getByRole('button', { name: /Listen to verse/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Start recording' })).toBeDisabled()
    expect(screen.getByText(`${translation} playback and recording are unavailable until permission is confirmed.`)).toBeInTheDocument()
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled()
  })

  it('practices mixed favorites using their original sources even when IDs match', async () => {
    const weekly = weeklySchedule.find((item) => item.year === 2027 && item.week === 1 && item.audience === 'Adults & Youth')
    if (!weekly) throw new Error('Expected the first weekly verse.')
    const user = userEvent.setup()
    const onListenTreasure = vi.fn()
    const onListenWeekly = vi.fn()
    render(<Practice treasures={[{ ...treasure, id: weekly.id }]} folders={[]} favoriteIds={[`treasure:${weekly.id}`, `weekly:${weekly.id}`]} onListenTreasure={onListenTreasure} onListenWeekly={onListenWeekly} onStartRecording={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /From Favorites/ }))
    await user.click(screen.getByRole('button', { name: 'Select all' }))
    await user.click(screen.getByRole('button', { name: 'Practice 2 verses' }))
    await user.click(screen.getByRole('button', { name: /Listen to verse/ }))
    expect(onListenTreasure).toHaveBeenCalledWith(weekly.id)
    await user.click(screen.getByRole('button', { name: 'Next ›' }))
    await user.click(screen.getByRole('button', { name: /Listen to verse/ }))
    expect(onListenWeekly).toHaveBeenCalledWith(expect.objectContaining({ id: weekly.id }))
    await user.click(screen.getByRole('button', { name: 'Start recording' }))
    await user.click(screen.getByRole('button', { name: 'Stop recording' }))
    await waitFor(() => expect(screen.getByRole('button', { name: /Save & Mark/ })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: /Save & Mark/ }))
    await screen.findByText(/Saved and marked as recalled/)
    expect(await readPracticeRecording('weekly', weekly.id)).not.toBeNull()
    expect(await readPracticeRecording('treasures', weekly.id)).toBeNull()
  })

  it('shows NET attribution and recording guidance for a manual verse', async () => {
    const user = userEvent.setup()
    render(<Practice treasures={[{ ...treasure, translation: 'NET', isManual: true }]} folders={[]} favoriteIds={[]} onListenTreasure={vi.fn()} onListenWeekly={vi.fn()} onStartRecording={vi.fn()} />)
    await selectTreasure(user)
    expect(screen.getByText(/NET Bible, copyright/)).toHaveTextContent('1996, 2019')
    expect(screen.getByText(/include a spoken credit to Biblical Studies Press/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: '(NET)' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reveal verse' }))
    expect(screen.getByRole('link', { name: '(NET)' })).toHaveAttribute('href', 'https://netbible.com/')
  })

  it('searches treasures and keeps hidden selections when selecting and clearing matches', async () => {
    const user = userEvent.setup()
    render(<Practice treasures={[treasure, { id: 'two', reference: 'John 3:16', translation: 'NIV', text: 'For God so loved the world.', rememberedCount: 0 }]} folders={[]} favoriteIds={[]} onListenTreasure={vi.fn()} onListenWeekly={vi.fn()} onStartRecording={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /From My Treasures/ }))
    await user.click(screen.getByRole('checkbox', { name: /Psalm 23:1/ }))
    const search = screen.getByRole('searchbox', { name: 'Search verses' })
    await user.type(search, ' LOVED ')
    expect(screen.queryByRole('checkbox', { name: /Psalm 23:1/ })).not.toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /John 3:16/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Select all' }))
    expect(screen.getByRole('button', { name: 'Practice 2 verses' })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Clear all' }))
    expect(screen.getByRole('button', { name: 'Practice 1 verse' })).toBeEnabled()
    await user.clear(search)
    await user.type(search, 'no match')
    expect(screen.getByText('No verses match your search.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Practice 1 verse' }))
    expect(screen.queryByText('The Lord is my shepherd.')).not.toBeInTheDocument()
  })

  it('starts each selected verse and new session hidden', async () => {
    const user = userEvent.setup()
    render(<Practice treasures={[treasure, { id: 'two', reference: 'John 3:16', translation: 'NIV', text: 'For God so loved the world.', rememberedCount: 0 }]} folders={[]} favoriteIds={[]} onListenTreasure={vi.fn()} onListenWeekly={vi.fn()} onStartRecording={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /From My Treasures/ }))
    await user.click(screen.getByRole('button', { name: 'Select all' }))
    await user.click(screen.getByRole('button', { name: 'Practice 2 verses' }))
    expect(screen.queryByText(treasure.text)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reveal verse' })).toHaveAttribute('aria-expanded', 'false')
    await user.click(screen.getByRole('button', { name: 'Reveal verse' }))
    expect(screen.getByRole('button', { name: 'Hide verse' })).toHaveAttribute('aria-expanded', 'true')
    await user.click(screen.getByRole('button', { name: 'Next ›' }))
    expect(screen.queryByText('For God so loved the world.')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reveal verse' }))
    await user.click(screen.getByRole('button', { name: '‹ Previous' }))
    expect(screen.queryByText(treasure.text)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reveal verse' }))
    await user.click(screen.getByRole('button', { name: '← Choose verses' }))
    await user.click(screen.getByRole('checkbox', { name: /Psalm 23:1/ }))
    await user.click(screen.getByRole('button', { name: 'Practice 1 verse' }))
    expect(screen.queryByText(treasure.text)).not.toBeInTheDocument()
  })

  it('searches weekly verses within the chosen filters and resets search for another source', async () => {
    const user = userEvent.setup()
    renderPractice()
    await user.click(screen.getByRole('button', { name: /From Weekly Verses/ }))
    const search = screen.getByRole('searchbox', { name: 'Search verses' })
    await user.type(search, 'psalm 66:18')
    expect(screen.getByRole('checkbox', { name: /Psalm 66:18/ })).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: /Deuteronomy 30:11/ })).not.toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Week'), '1')
    expect(screen.getByText('No verses match your search.')).toBeInTheDocument()
    await user.clear(search)
    await user.type(search, 'out of reach')
    expect(screen.getByRole('checkbox', { name: /Deuteronomy 30:11/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '← Back' }))
    await user.click(screen.getByRole('button', { name: /From My Treasures/ }))
    expect(screen.getByRole('searchbox', { name: 'Search verses' })).toHaveValue('')
    expect(screen.getByRole('checkbox', { name: /Psalm 23:1/ })).toBeInTheDocument()
  })

  it('asks before replacing a recording already stored for the selected verse', async () => {
    await savePracticeRecording('treasures', 'one', new Blob(['old']), 4)
    const user = userEvent.setup()
    renderPractice()
    await selectTreasure(user)
    await screen.findByText(/Saved recording/)
    await user.click(screen.getByRole('button', { name: 'Start recording' }))
    await user.click(screen.getByRole('button', { name: 'Stop recording' }))
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await user.click(screen.getByRole('button', { name: /Save & Mark/ }))
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Replace'))
    expect((await readPracticeRecording('treasures', 'one'))?.blob.size).toBe(3)
  })

  it('surfaces save errors and keeps the unsaved take available', async () => {
    vi.spyOn(practiceStorage, 'savePracticeRecording').mockRejectedValue(new Error('Storage unavailable'))
    const user = userEvent.setup()
    renderPractice()
    await selectTreasure(user)
    await user.click(screen.getByRole('button', { name: 'Start recording' }))
    await user.click(screen.getByRole('button', { name: 'Stop recording' }))
    await waitFor(() => expect(screen.getByRole('button', { name: /Save & Mark/ })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: /Save & Mark/ }))
    expect(await screen.findByText(/could not be saved/)).toBeInTheDocument()
    expect(screen.getByText('Preview your recording')).toBeInTheDocument()
    expect(await readPracticeRecalls()).toEqual([])
  })

  it('protects an active or unsaved take when navigating the practice sidebar', async () => {
    const user = userEvent.setup()
    renderPractice()
    await selectTreasure(user)
    const sidebar = screen.getByRole('navigation', { name: 'Practice sections' })
    await user.click(screen.getByRole('button', { name: 'Start recording' }))
    expect(within(sidebar).getByRole('button', { name: 'My Recordings' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Stop recording' }))
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true)
    await user.click(within(sidebar).getByRole('button', { name: 'My Recordings' }))
    expect(screen.getByText('Preview your recording')).toBeInTheDocument()
    await user.click(within(sidebar).getByRole('button', { name: 'My Recordings' }))
    expect(screen.getByRole('heading', { name: 'My Recordings' })).toBeInTheDocument()
    await user.click(within(sidebar).getByRole('button', { name: 'Practice' }))
    expect(screen.getByRole('heading', { name: 'Psalm 23:1' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reveal verse' })).toBeInTheDocument()
    expect(screen.queryByText('Preview your recording')).not.toBeInTheDocument()
    expect(confirm).toHaveBeenCalledTimes(2)
  })
})
