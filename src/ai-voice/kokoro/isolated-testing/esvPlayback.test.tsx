import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from '../../../App'
import weeklySchedule from '../../../weeklySchedule.json'
import { studyCollections } from '../../../studyCollections'
import * as bibleFacts from '../../../bibleFacts'
import type { KokoroPlaybackCallbacks } from '../production/appRuntime'
import type { PlaybackStatus } from '../production/controller'

let onStatus: ((status: PlaybackStatus) => void) | undefined

const kokoro = vi.hoisted(() => ({
  play: vi.fn(),
  prewarm: vi.fn(),
  cancelPrewarm: vi.fn(),
  prepareUpcoming: vi.fn(),
  cancelUpcoming: vi.fn(),
  download: vi.fn(),
  removeModel: vi.fn(async () => undefined),
  cancelDownload: vi.fn(),
  prepare: vi.fn(async () => undefined),
  activeVersion: vi.fn(async (): Promise<string | null> => null),
  stop: vi.fn(),
  dispose: vi.fn(),
  setPlaybackRate: vi.fn(),
  setVolume: vi.fn(() => true),
}))

vi.mock('../production/releaseConfig', () => ({ kokoroReleaseConfigured: () => true }))
vi.mock('../production/appRuntime', () => ({
  KokoroAppRuntime: class {
    constructor(callback: (status: PlaybackStatus) => void) {
      onStatus = callback
    }
    play = kokoro.play
    prewarm = kokoro.prewarm
    cancelPrewarm = kokoro.cancelPrewarm
    prepareUpcoming = kokoro.prepareUpcoming
    cancelUpcoming = kokoro.cancelUpcoming
    download = kokoro.download
    removeModel = kokoro.removeModel
    cancelDownload = kokoro.cancelDownload
    prepare = kokoro.prepare
    stop = kokoro.stop
    dispose = kokoro.dispose
    setPlaybackRate = kokoro.setPlaybackRate
    setVolume = kokoro.setVolume
    activeVersion = kokoro.activeVersion
  },
}))

beforeEach(() => {
  vi.clearAllMocks()
  kokoro.activeVersion.mockResolvedValue(null)
  onStatus = undefined
  window.history.replaceState(null, '', '/settings')
  window.localStorage.clear()
  window.localStorage.setItem('scripture-memory.scriptures.v1', JSON.stringify([{
    id: 'verse-1',
    reference: 'John 3:16',
    translation: 'ESV',
    text: 'Example verse.',
    folderId: null,
    tags: [],
    audioId: null,
    isManual: false,
    practiceCount: 0,
    rememberedCount: 0,
    lastPracticedAt: null,
  }]))
  vi.stubGlobal('speechSynthesis', {
    getVoices: () => [],
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    cancel: vi.fn(),
    speak: vi.fn(),
  })
  vi.stubGlobal('SpeechSynthesisUtterance', class {
    voice = null
    lang = ''
    rate = 1
    onend: (() => void) | null = null
    constructor(public text: string) {}
  })
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))
  vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:esv'), revokeObjectURL: vi.fn() })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.localStorage.clear()
})

async function closeVoiceSetup(user: ReturnType<typeof userEvent.setup>) {
  if (screen.queryByRole('dialog', { name: 'Voice setup' })) {
    await user.click(screen.getByRole('button', { name: 'Close voice setup' }))
  }
}

async function openTreasures(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('link', { name: 'My Treasures' }))
  const browseButton = screen.queryByRole('button', { name: 'Browse all topics' })
  if (browseButton) {
    await user.click(browseButton)
    await user.click(screen.getByRole('button', { name: /^Favorites/ }))
    await user.click(screen.getAllByRole('button', { name: /^All verses/ })[0])
  }
}

it('shows instructions outside the voice setup dialog and preserves the selected voice', async () => {
  const user = userEvent.setup()
  render(<App />)
  const instructions = screen.getByRole('list')
  expect(within(instructions).getAllByRole('listitem')).toHaveLength(4)
  expect(screen.queryByRole('dialog', { name: 'Voice setup' })).not.toBeInTheDocument()

  const openButton = screen.getByRole('button', { name: 'Open voice setup' })
  await user.click(openButton)
  const dialog = screen.getByRole('dialog', { name: 'Voice setup' })
  expect(within(dialog).getByLabelText('Voice engine')).toBeInTheDocument()
  await user.selectOptions(within(dialog).getByLabelText('Kokoro voice'), 'am_michael')
  await user.click(within(dialog).getByRole('button', { name: 'Close voice setup' }))
  expect(openButton).toHaveFocus()
  await user.click(openButton)
  expect(screen.getByLabelText('Kokoro voice')).toHaveValue('am_michael')
})

it('does not repeat downloaded bundle details in a second voice status panel', async () => {
  kokoro.activeVersion.mockResolvedValue('kokoro-20261209-v1')
  const user = userEvent.setup()
  render(<App />)
  await waitFor(() => expect(kokoro.setPlaybackRate).toHaveBeenCalled())
  await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
  await user.selectOptions(screen.getByLabelText('Voice engine'), 'kokoro')

  await waitFor(() => expect(screen.getByText('Downloaded, but not prepared')).toBeInTheDocument())
  expect(screen.queryByText(/Bundle kokoro-20261209-v1 is stored on this device/)).not.toBeInTheDocument()
})

it('shows successful downloads in the summary without a redundant feedback panel', async () => {
  kokoro.download.mockResolvedValueOnce('test-version')
  const user = userEvent.setup()
  render(<App />)
  await waitFor(() => expect(kokoro.setPlaybackRate).toHaveBeenCalled())
  await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
  const dialog = screen.getByRole('dialog', { name: 'Voice setup' })
  await user.selectOptions(within(dialog).getByLabelText('Voice engine'), 'kokoro')
  await user.click(within(dialog).getByRole('button', { name: 'Download model' }))

  expect(await within(dialog).findByText('Downloaded, but not prepared')).toBeInTheDocument()
  expect(dialog.querySelector('.voice-setup-feedback')).not.toBeInTheDocument()
  await user.click(within(dialog).getByRole('button', { name: 'Close voice setup' }))
  expect(screen.queryByText(/is verified and stored on this device/)).not.toBeInTheDocument()
})

it('shows model removal in the summary without a redundant feedback panel', async () => {
  kokoro.activeVersion.mockResolvedValue('test-version')
  vi.stubGlobal('confirm', vi.fn(() => true))
  const user = userEvent.setup()
  render(<App />)
  await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
  const setup = screen.getByRole('dialog', { name: 'Voice setup' })
  await user.selectOptions(within(setup).getByLabelText('Voice engine'), 'kokoro')
  await user.click(await within(setup).findByRole('button', { name: 'Remove downloaded model' }))
  await waitFor(() => expect(kokoro.removeModel).toHaveBeenCalledOnce())
  expect(await within(setup).findByText('AI voice needs setup')).toBeInTheDocument()
  expect(setup.querySelector('.voice-setup-feedback')).not.toBeInTheDocument()
})

it('still reports failures when removing the voice model', async () => {
  kokoro.activeVersion.mockResolvedValue('test-version')
  kokoro.removeModel.mockRejectedValueOnce(new Error('Storage unavailable'))
  vi.stubGlobal('confirm', vi.fn(() => true))
  const user = userEvent.setup()
  render(<App />)
  await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
  const setup = screen.getByRole('dialog', { name: 'Voice setup' })
  await user.selectOptions(within(setup).getByLabelText('Voice engine'), 'kokoro')
  await user.click(await within(setup).findByRole('button', { name: 'Remove downloaded model' }))
  expect(await within(setup).findByText('Kokoro data could not be fully removed: Storage unavailable')).toHaveAttribute('role', 'status')
})

it('returns home with a celebration after a returning user prepares from the fact prompt', async () => {
  const version = 'test-version'
  kokoro.activeVersion.mockResolvedValue(version)
  kokoro.prepare.mockRejectedValueOnce(new Error('Preparation failed'))
  vi.spyOn(bibleFacts, 'loadRandomBibleFact').mockResolvedValue({ id: 'one', text: 'A Bible fact.', reference: '' })
  window.history.replaceState(null, '', '/verses')
  window.localStorage.setItem('verseabide.speech-engine.v1', 'kokoro')
  window.localStorage.setItem('verseabide.kokoro-prepared-version.v1', version)
  const user = userEvent.setup()
  render(<App />)

  await user.click(await screen.findByRole('button', { name: /Set up AI Voice/ }))
  const setup = await screen.findByRole('dialog', { name: 'Voice setup' })
  await waitFor(() => expect(within(setup).getByRole('button', { name: 'Prepare local voice' })).toBeEnabled())
  await user.click(within(setup).getByRole('button', { name: 'Prepare local voice' }))
  expect(await within(setup).findByText(/Kokoro could not be prepared/)).toBeInTheDocument()
  expect(window.location.pathname).toBe('/settings')

  await user.click(within(setup).getByRole('button', { name: 'Prepare local voice' }))
  const celebration = await screen.findByRole('dialog', { name: 'Your AI voice is ready!' })
  expect(window.location.pathname).toBe('/')
  expect(screen.getByRole('heading', { name: 'Welcome to VerseAbide' })).toBeInTheDocument()
  expect(screen.queryByRole('dialog', { name: 'Voice setup' })).not.toBeInTheDocument()
  await user.click(within(celebration).getByRole('button', { name: /Explore VerseAbide/ }))
  expect(screen.queryByRole('dialog', { name: 'Your AI voice is ready!' })).not.toBeInTheDocument()
})

it('does not redirect a first preparation from the fact prompt', async () => {
  kokoro.activeVersion.mockResolvedValue('test-version')
  vi.spyOn(bibleFacts, 'loadRandomBibleFact').mockResolvedValue({ id: 'one', text: 'A Bible fact.', reference: '' })
  window.history.replaceState(null, '', '/verses')
  window.localStorage.setItem('verseabide.speech-engine.v1', 'kokoro')
  const user = userEvent.setup()
  render(<App />)

  await user.click(await screen.findByRole('button', { name: /Set up AI Voice/ }))
  const setup = await screen.findByRole('dialog', { name: 'Voice setup' })
  await waitFor(() => expect(within(setup).getByRole('button', { name: 'Prepare local voice' })).toBeEnabled())
  await user.click(within(setup).getByRole('button', { name: 'Prepare local voice' }))
  expect(await within(setup).findByText('AI voice is ready')).toBeInTheDocument()
  expect(setup.querySelector('.voice-setup-feedback')).not.toBeInTheDocument()
  expect(window.localStorage.getItem('verseabide.kokoro-prepared-version.v1')).toBe('test-version')
  expect(window.location.pathname).toBe('/settings')
  expect(screen.queryByRole('dialog', { name: 'Your AI voice is ready!' })).not.toBeInTheDocument()
})

it('does not redirect after the prompted setup is closed and opened normally', async () => {
  kokoro.activeVersion.mockResolvedValue('test-version')
  vi.spyOn(bibleFacts, 'loadRandomBibleFact').mockResolvedValue({ id: 'one', text: 'A Bible fact.', reference: '' })
  window.history.replaceState(null, '', '/verses')
  window.localStorage.setItem('verseabide.speech-engine.v1', 'kokoro')
  window.localStorage.setItem('verseabide.kokoro-prepared-version.v1', 'test-version')
  const user = userEvent.setup()
  render(<App />)

  await user.click(await screen.findByRole('button', { name: /Set up AI Voice/ }))
  await closeVoiceSetup(user)
  await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
  const setup = screen.getByRole('dialog', { name: 'Voice setup' })
  await waitFor(() => expect(within(setup).getByRole('button', { name: 'Prepare local voice' })).toBeEnabled())
  await user.click(within(setup).getByRole('button', { name: 'Prepare local voice' }))
  expect(await within(setup).findByText('AI voice is ready')).toBeInTheDocument()
  expect(window.location.pathname).toBe('/settings')
  expect(screen.queryByRole('dialog', { name: 'Your AI voice is ready!' })).not.toBeInTheDocument()
})

it('keeps normal Settings preparation in Settings for a returning user', async () => {
  kokoro.activeVersion.mockResolvedValue('test-version')
  window.localStorage.setItem('verseabide.speech-engine.v1', 'kokoro')
  window.localStorage.setItem('verseabide.kokoro-prepared-version.v1', 'test-version')
  const user = userEvent.setup()
  render(<App />)

  await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
  const setup = screen.getByRole('dialog', { name: 'Voice setup' })
  await waitFor(() => expect(within(setup).getByRole('button', { name: 'Prepare local voice' })).toBeEnabled())
  await user.click(within(setup).getByRole('button', { name: 'Prepare local voice' }))
  expect(await within(setup).findByText('AI voice is ready')).toBeInTheDocument()
  expect(window.location.pathname).toBe('/settings')
  expect(screen.queryByRole('dialog', { name: 'Your AI voice is ready!' })).not.toBeInTheDocument()
})

it('does not redirect if the prompted setup is closed while preparation is in progress', async () => {
  let finishPreparation: () => void = () => {}
  kokoro.prepare.mockImplementationOnce(() => new Promise((resolve) => { finishPreparation = () => resolve(undefined) }))
  kokoro.activeVersion.mockResolvedValue('test-version')
  vi.spyOn(bibleFacts, 'loadRandomBibleFact').mockResolvedValue({ id: 'one', text: 'A Bible fact.', reference: '' })
  window.history.replaceState(null, '', '/verses')
  window.localStorage.setItem('verseabide.speech-engine.v1', 'kokoro')
  window.localStorage.setItem('verseabide.kokoro-prepared-version.v1', 'test-version')
  const user = userEvent.setup()
  render(<App />)

  await user.click(await screen.findByRole('button', { name: /Set up AI Voice/ }))
  const setup = await screen.findByRole('dialog', { name: 'Voice setup' })
  await waitFor(() => expect(within(setup).getByRole('button', { name: 'Prepare local voice' })).toBeEnabled())
  await user.click(within(setup).getByRole('button', { name: 'Prepare local voice' }))
  await closeVoiceSetup(user)
  await act(async () => finishPreparation())
  expect(window.location.pathname).toBe('/settings')
  expect(screen.queryByRole('dialog', { name: 'Your AI voice is ready!' })).not.toBeInTheDocument()
})

it('does not redirect if the user switches to device voice during preparation', async () => {
  let finishPreparation: () => void = () => {}
  kokoro.prepare.mockImplementationOnce(() => new Promise((resolve) => { finishPreparation = () => resolve(undefined) }))
  kokoro.activeVersion.mockResolvedValue('test-version')
  vi.spyOn(bibleFacts, 'loadRandomBibleFact').mockResolvedValue({ id: 'one', text: 'A Bible fact.', reference: '' })
  window.history.replaceState(null, '', '/verses')
  window.localStorage.setItem('verseabide.speech-engine.v1', 'kokoro')
  window.localStorage.setItem('verseabide.kokoro-prepared-version.v1', 'test-version')
  const user = userEvent.setup()
  render(<App />)

  await user.click(await screen.findByRole('button', { name: /Set up AI Voice/ }))
  const setup = await screen.findByRole('dialog', { name: 'Voice setup' })
  await waitFor(() => expect(within(setup).getByRole('button', { name: 'Prepare local voice' })).toBeEnabled())
  await user.click(within(setup).getByRole('button', { name: 'Prepare local voice' }))
  await user.selectOptions(within(setup).getByLabelText('Voice engine'), 'native')
  await act(async () => finishPreparation())
  expect(window.location.pathname).toBe('/settings')
  expect(screen.queryByRole('dialog', { name: 'Your AI voice is ready!' })).not.toBeInTheDocument()
})

it('warns when selected AI voice needs setup and opens voice setup from the player', async () => {
  kokoro.download.mockResolvedValueOnce('test-version')
  const user = userEvent.setup()
  render(<App />)
  await waitFor(() => expect(kokoro.setPlaybackRate).toHaveBeenCalled())
  await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
  await user.selectOptions(screen.getByLabelText('Voice engine'), 'kokoro')
  await closeVoiceSetup(user)
  await openTreasures(user)
  const dock = screen.getByRole('region', { name: 'Verse playlist player' })
  expect(within(dock).getByText('AI voice not ready')).toBeInTheDocument()
  await user.click(within(dock).getByRole('button', { name: /Open player for/ }))
  const player = screen.getByRole('dialog', { name: 'Verse Player' })
  expect(within(player).getByText(/AI voice not ready\. Download/)).toBeInTheDocument()
  await user.click(within(player).getByRole('button', { name: 'Player settings' }))
  const options = screen.getByRole('dialog', { name: 'Player Settings' })
  expect(within(options).getByText(/AI voice not ready\. Download/)).toBeInTheDocument()
  await user.click(within(options).getByRole('button', { name: /AI voice setup/ }))
  expect(screen.queryByRole('dialog', { name: 'Verse Player' })).not.toBeInTheDocument()
  const setup = await screen.findByRole('dialog', { name: 'Voice setup' })
  await user.click(within(setup).getByRole('button', { name: 'Download model' }))
  await waitFor(() => expect(within(setup).getByRole('button', { name: 'Prepare local voice' })).toBeEnabled())
  kokoro.activeVersion.mockResolvedValue('test-version')
  await closeVoiceSetup(user)
  await openTreasures(user)
  const downloadedDock = screen.getByRole('region', { name: 'Verse playlist player' })
  expect(within(downloadedDock).getByText('AI voice not ready')).toBeInTheDocument()
  await user.click(within(downloadedDock).getByRole('button', { name: /Open player for/ }))
  await user.click(screen.getByRole('button', { name: 'Player settings' }))
  await user.click(screen.getByRole('button', { name: /AI voice setup/ }))
  await user.click(screen.getByRole('button', { name: 'Prepare local voice' }))
  await waitFor(() => expect(kokoro.prepare).toHaveBeenCalled())
  await closeVoiceSetup(user)
  await openTreasures(user)
  expect(within(screen.getByRole('region', { name: 'Verse playlist player' })).queryByText('AI voice not ready')).not.toBeInTheDocument()
})

it('warns for a saved AI preference before Settings is opened but not for device voice', async () => {
  window.history.replaceState(null, '', '/my-verses')
  window.localStorage.setItem('verseabide.speech-engine.v1', 'kokoro')
  const user = userEvent.setup()
  render(<App />)
  expect(screen.getByText('AI voice not ready')).toBeInTheDocument()
  await user.click(screen.getByRole('link', { name: 'Settings' }))
  await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
  await user.selectOptions(screen.getByLabelText('Voice engine'), 'native')
  await closeVoiceSetup(user)
  expect(screen.queryByText('AI voice not ready')).not.toBeInTheDocument()
})

it('reports a download failure when the voice setup dialog was closed', async () => {
  let rejectDownload: (error: Error) => void = () => {}
  kokoro.download.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectDownload = reject }))
  const user = userEvent.setup()
  render(<App />)
  await waitFor(() => expect(kokoro.setPlaybackRate).toHaveBeenCalled())
  await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
  await user.click(screen.getByRole('button', { name: 'Download model' }))
  await user.click(screen.getByRole('button', { name: 'Close voice setup' }))
  act(() => rejectDownload(new Error('Network unavailable')))
  expect(await screen.findByText('Kokoro download failed: Network unavailable')).toBeInTheDocument()
})

it('keeps download feedback in the voice setup dialog', async () => {
  let rejectDownload: (error: Error) => void = () => {}
  kokoro.download.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectDownload = reject }))
  const user = userEvent.setup()
  render(<App />)
  await waitFor(() => expect(kokoro.setPlaybackRate).toHaveBeenCalled())
  await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
  const dialog = screen.getByRole('dialog', { name: 'Voice setup' })
  await user.click(within(dialog).getByRole('button', { name: 'Download model' }))
  expect(within(dialog).getByRole('status')).toHaveTextContent('Downloading and verifying')
  act(() => rejectDownload(new Error('Network unavailable')))
  expect(await within(dialog).findByRole('status')).toHaveTextContent('Kokoro download failed: Network unavailable')
})

it('shows voice preference storage errors inside the open dialog', async () => {
  const user = userEvent.setup()
  render(<App />)
  await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
  const dialog = screen.getByRole('dialog', { name: 'Voice setup' })
  const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Storage unavailable') })
  try {
    await user.selectOptions(within(dialog).getByLabelText('Kokoro voice'), 'am_michael')
    expect(within(dialog).getByText('Could not save your preferred AI voice. Check your browser storage settings.')).toHaveAttribute('role', 'status')
    await user.click(within(dialog).getByRole('button', { name: 'Close voice setup' }))
    expect(screen.getByText('Could not save your preferred AI voice. Check your browser storage settings.')).toHaveAttribute('role', 'status')
  } finally {
    setItem.mockRestore()
  }
})

it.each(['kokoro', 'fallback'])('plays the ESV reference with %s before fetching narration', async (engine) => {
  const playAudio = vi.fn(async () => undefined)
  vi.stubGlobal('Audio', class {
    playbackRate = 1
    volume = 1
    play = playAudio
    pause = vi.fn()
  })
  const fetchAudio = vi.fn(async () => ({
    ok: true,
    blob: async () => new Blob(['narration'], { type: 'audio/mpeg' }),
  }))
  vi.stubGlobal('fetch', fetchAudio)
  const user = userEvent.setup()
  render(<App />)
  await waitFor(() => expect(kokoro.setPlaybackRate).toHaveBeenCalled())
  await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
  await user.selectOptions(screen.getByLabelText('Voice engine'), 'kokoro')
  await closeVoiceSetup(user)
  await openTreasures(user)
  await user.click(screen.getByRole('button', { name: 'Listen' }))

  expect(kokoro.play).toHaveBeenCalledOnce()
  expect(kokoro.play.mock.calls[0][0]).toBe('John chapter 3 verse 16')
  expect(fetchAudio).not.toHaveBeenCalled()
  const callbacks = kokoro.play.mock.calls[0][2] as KokoroPlaybackCallbacks
  if (engine === 'fallback') {
    act(() => callbacks.onError(new Error('Unavailable')))
    expect(fetchAudio).not.toHaveBeenCalled()
    const utterance = vi.mocked(window.speechSynthesis.speak).mock.calls[0][0]
    expect(utterance.text).toBe('John chapter 3 verse 16')
    act(() => utterance.onend?.(new Event('end') as SpeechSynthesisEvent))
  } else {
    act(() => {
      onStatus?.({ mode: 'ended', sequence: 0, total: 1, ready: 0, inFlight: false, buffering: false, ttfaMs: null })
      callbacks.onEnded()
    })
    expect(screen.getByRole('button', { name: 'Stop listening' })).toBeInTheDocument()
  }
  await waitFor(() => expect(playAudio).toHaveBeenCalledOnce())
  expect(fetchAudio).toHaveBeenCalledOnce()
  expect(fetchAudio).toHaveBeenCalledWith(expect.stringContaining('reference=John+3%3A16'))
})

it.each(['af_heart', 'am_michael'])('combines the reference and text for a manual verse with %s', async (voice) => {
  window.localStorage.setItem('scripture-memory.scriptures.v1', JSON.stringify([{
    id: 'verse-1',
    reference: 'John 3:16',
    translation: 'NASB',
    text: 'Example verse.',
    folderId: null,
    tags: [],
    audioId: null,
    isManual: true,
    practiceCount: 0,
    rememberedCount: 0,
    lastPracticedAt: null,
  }]))
  const user = userEvent.setup()
  render(<App />)
  await waitFor(() => expect(kokoro.setPlaybackRate).toHaveBeenCalled())
  await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
  await user.selectOptions(screen.getByLabelText('Voice engine'), 'kokoro')
  await user.selectOptions(screen.getByLabelText('Kokoro voice'), voice)
  await closeVoiceSetup(user)
  await openTreasures(user)
  await user.click(screen.getByRole('button', { name: 'Listen' }))
  expect(kokoro.play).toHaveBeenCalledWith('Example verse.', voice, expect.any(Object), 'John chapter 3 verse 16')
})

it('follows collection verses when Kokoro audio starts and prepares the next verse', async () => {
  kokoro.activeVersion.mockResolvedValue('kokoro-20261209-v1')
  const collection = studyCollections.find((item) => item.id === 'psalm-38')
  if (!collection?.passage) throw new Error('Expected the Psalm collection.')
  const passage = collection.passage
  const user = userEvent.setup()
  render(<App />)
  await waitFor(() => expect(kokoro.setPlaybackRate).toHaveBeenCalled())
  await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
  await user.selectOptions(screen.getByLabelText('Voice engine'), 'kokoro')
  await user.click(screen.getByRole('button', { name: 'Prepare local voice' }))
  await screen.findByText('AI voice is ready')
  await closeVoiceSetup(user)
  await user.click(screen.getByRole('link', { name: 'Study Verses' }))
  await user.click(screen.getByRole('button', { name: 'Play A Heart That Cries Out for Mercy' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Verse Player' }))
  const reading = dialog.getByRole('region', { name: 'A Heart That Cries Out for Mercy passage' })
  expect(kokoro.play).toHaveBeenLastCalledWith(passage.verses[0].text, 'af_heart', expect.any(Object), undefined)
  expect(reading.querySelector('[aria-current="true"]')).toBeNull()
  act(() => onStatus?.({ mode: 'playing', sequence: 0, total: 1, ready: 0, inFlight: true, buffering: false, ttfaMs: null }))
  expect(dialog.getByRole('button', { name: 'Play Psalm 38:1' })).toHaveAttribute('aria-current', 'true')
  await waitFor(() => expect(kokoro.prepareUpcoming).toHaveBeenCalledWith(passage.verses[1].text, 'af_heart', undefined))

  await user.click(dialog.getByRole('button', { name: 'Play Psalm 38:12' }))
  expect(kokoro.play).toHaveBeenLastCalledWith(passage.verses[11].text.replace(/\[[a-z]\]/gi, ''), 'af_heart', expect.any(Object), undefined)
})

it('previews a manually entered verse with the selected AI voice and stops it when edited or closed', async () => {
  kokoro.activeVersion.mockResolvedValue('test-version')
  const user = userEvent.setup()
  render(<App />)
  await waitFor(() => expect(kokoro.setPlaybackRate).toHaveBeenCalled())
  await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
  await user.selectOptions(screen.getByLabelText('Voice engine'), 'kokoro')
  await user.selectOptions(screen.getByLabelText('Kokoro voice'), 'am_michael')
  await user.click(screen.getByRole('button', { name: 'Prepare local voice' }))
  await waitFor(() => expect(kokoro.prepare).toHaveBeenCalled())
  await closeVoiceSetup(user)
  await openTreasures(user)
  await user.click(screen.getByRole('button', { name: 'Add a verse' }))
  await user.click(screen.getByRole('button', { name: /Enter manually/ }))
  await user.type(screen.getByLabelText('Translation'), 'NASB')
  await user.type(screen.getByLabelText('Reference'), 'Romans 12:12')
  await user.type(screen.getByLabelText('Verse text'), 'Be joyful in hope.')
  kokoro.stop.mockClear()
  await user.click(screen.getByRole('button', { name: 'Listen with voice' }))
  expect(kokoro.play).toHaveBeenLastCalledWith('Be joyful in hope.', 'am_michael', expect.any(Object), 'Romans chapter 12 verse 12')
  const callbacks = kokoro.play.mock.calls[kokoro.play.mock.calls.length - 1][2] as KokoroPlaybackCallbacks
  await user.type(screen.getByLabelText('Verse text'), ' Again.')
  expect(kokoro.stop).toHaveBeenCalledOnce()
  act(() => callbacks.onEnded())
  expect(screen.getByRole('button', { name: 'Listen with voice' })).toBeEnabled()

  await user.click(screen.getByRole('button', { name: 'Listen with voice' }))
  await user.click(screen.getByRole('button', { name: 'Close add verse dialog' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add a verse' })).not.toBeInTheDocument())
  expect(kokoro.stop).toHaveBeenCalledTimes(2)
})

it('falls back to device speech when AI preview cannot play', async () => {
  kokoro.play.mockImplementationOnce((_text: string, _voice: string, callbacks: KokoroPlaybackCallbacks) => {
    callbacks.onError(new Error('Voice not prepared'))
  })
  const user = userEvent.setup()
  render(<App />)
  await waitFor(() => expect(kokoro.setPlaybackRate).toHaveBeenCalled())
  await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
  await user.selectOptions(screen.getByLabelText('Voice engine'), 'kokoro')
  await closeVoiceSetup(user)
  await openTreasures(user)
  await user.click(screen.getByRole('button', { name: 'Add a verse' }))
  await user.click(screen.getByRole('button', { name: /Enter manually/ }))
  await user.type(screen.getByLabelText('Reference'), 'John 3:16')
  await user.type(screen.getByLabelText('Verse text'), 'Example verse.')
  await user.click(screen.getByRole('button', { name: 'Listen with voice' }))

  const calls = vi.mocked(window.speechSynthesis.speak).mock.calls
  const utterance = calls[calls.length - 1]?.[0]
  expect(utterance?.text).toBe('John chapter 3 verse 16. Example verse.')
  expect(screen.getByRole('alert')).toHaveTextContent('Voice not prepared')
  expect(screen.getByRole('button', { name: 'Stop voice preview' })).toBeInTheDocument()
})

it('keeps ESV audio for Bible-picker previews when AI voice is selected', async () => {
  const playAudio = vi.fn(async () => undefined)
  vi.stubGlobal('Audio', class {
    play = playAudio
    pause = vi.fn()
  })
  const fetchAudio = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('resource=audio')) {
      return { ok: true, blob: async () => new Blob(['narration'], { type: 'audio/mpeg' }) }
    }
    return { ok: true, json: async () => ({ data: { id: '01001001', reference: 'Genesis 1:1', content: 'Example verse.' } }) }
  })
  vi.stubGlobal('fetch', fetchAudio)
  const user = userEvent.setup()
  render(<App />)
  await waitFor(() => expect(kokoro.setPlaybackRate).toHaveBeenCalled())
  await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
  await user.selectOptions(screen.getByLabelText('Voice engine'), 'kokoro')
  await closeVoiceSetup(user)
  await openTreasures(user)
  await user.click(screen.getByRole('button', { name: 'Add a verse' }))
  await user.click(await screen.findByRole('button', { name: 'Genesis' }))
  await user.click(await screen.findByRole('button', { name: 'Chapter 1' }))
  await user.click(await screen.findByRole('button', { name: 'Verse 1' }))
  await user.click(await screen.findByRole('button', { name: 'Listen to ESV audio' }))

  await waitFor(() => expect(playAudio).toHaveBeenCalledOnce())
  expect(fetchAudio).toHaveBeenCalledWith(expect.stringContaining('resource=audio'))
  expect(kokoro.play).not.toHaveBeenCalled()
})

it('combines the reference and text for a weekly verse', async () => {
  const verse = weeklySchedule.find(item => item.year === 2027 && item.week === 1 && item.audience === 'Adults & Youth')
  if (!verse) throw new Error('Expected the first 2027 adult verse.')
  const user = userEvent.setup()
  render(<App />)
  await waitFor(() => expect(kokoro.setPlaybackRate).toHaveBeenCalled())
  await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
  await user.selectOptions(screen.getByLabelText('Voice engine'), 'kokoro')
  await closeVoiceSetup(user)
  await user.click(screen.getByRole('link', { name: 'Study Verses' }))
  await user.click(screen.getByRole('button', { name: 'View 2027 Weekly Verses' }))
  await user.click(screen.getByRole('button', { name: `Play ${verse.reference}, week 1, Adults & Youth` }))
  expect(kokoro.play).toHaveBeenCalledWith(verse.text, 'af_heart', expect.any(Object), 'Deuteronomy chapter 30 verse 11')
})

it('applies player volume to Kokoro before and during playback', async () => {
  const user = userEvent.setup()
  render(<App />)
  await waitFor(() => expect(kokoro.setVolume).toHaveBeenCalledWith(1))
  await openTreasures(user)
  const dock = screen.getByRole('region', { name: 'Verse playlist player' })
  fireEvent.change(within(dock).getByLabelText('Playback volume'), { target: { value: '0.4' } })
  expect(kokoro.setVolume).toHaveBeenLastCalledWith(0.4)
  await user.click(within(dock).getByRole('button', { name: /Open player for/ }))
  const player = screen.getByRole('dialog', { name: 'Verse Player' })
  expect(within(player).getByLabelText('Playback volume')).toHaveValue('0.4')
  fireEvent.change(within(player).getByLabelText('Playback volume'), { target: { value: '0.7' } })
  expect(kokoro.setVolume).toHaveBeenLastCalledWith(0.7)
})

it('explains when the browser rejects a playback volume change', async () => {
  const user = userEvent.setup()
  render(<App />)
  await waitFor(() => expect(kokoro.setVolume).toHaveBeenCalled())
  await openTreasures(user)
  kokoro.setVolume.mockReturnValueOnce(false)
  fireEvent.change(screen.getByLabelText('Playback volume'), { target: { value: '0.5' } })
  expect(screen.getByText('This browser cannot adjust playback volume. Use your device volume controls.')).toBeInTheDocument()
})

it('shows AI preparation in the player only while Kokoro playback is waiting', async () => {
  const user = userEvent.setup()
  render(<App />)
  await waitFor(() => expect(kokoro.setPlaybackRate).toHaveBeenCalled())
  await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
  await user.selectOptions(screen.getByLabelText('Voice engine'), 'kokoro')
  await closeVoiceSetup(user)
  await openTreasures(user)
  const dock = screen.getByRole('region', { name: 'Verse playlist player' })
  act(() => onStatus?.({ mode: 'idle', sequence: 0, total: 1, ready: 0, inFlight: true, buffering: false, ttfaMs: null }))
  expect(within(dock).queryByText('Preparing verse audio…')).not.toBeInTheDocument()
  await user.click(within(dock).getByRole('button', { name: 'Play verses' }))
  act(() => onStatus?.({ mode: 'playing', sequence: 0, total: 1, ready: 0, inFlight: true, buffering: true, ttfaMs: null }))
  expect(within(dock).getAllByText('Preparing verse audio…').length).toBeGreaterThan(0)
  await user.click(within(dock).getByRole('button', { name: /Open player for/ }))
  const player = screen.getByRole('dialog', { name: 'Verse Player' })
  expect(within(player).getByText('Preparing verse audio…')).toBeInTheDocument()
  await user.click(within(player).getByRole('button', { name: 'Player settings' }))
  const settings = screen.getByRole('dialog', { name: 'Player Settings' })
  expect(within(settings).getByText('Preparing verse audio…')).toBeInTheDocument()
  await user.click(within(settings).getByRole('button', { name: 'Close player settings' }))
  act(() => onStatus?.({ mode: 'playing', sequence: 0, total: 1, ready: 0, inFlight: false, buffering: false, ttfaMs: 100 }))
  expect(within(player).queryByText('Preparing verse audio…')).not.toBeInTheDocument()
  act(() => onStatus?.({ mode: 'playing', sequence: 1, total: 2, ready: 0, inFlight: true, buffering: true, ttfaMs: 100 }))
  expect(within(player).getByText('Preparing verse audio…')).toBeInTheDocument()
  const callbacks = kokoro.play.mock.calls[0][2] as KokoroPlaybackCallbacks
  act(() => callbacks.onError(new Error('Unavailable')))
  expect(within(player).queryByText('Preparing verse audio…')).not.toBeInTheDocument()
  expect(within(player).getByText(/Using your device voice instead/)).toBeInTheDocument()
})

it('prepares the selected manual and weekly verses only after the model is ready', async () => {
  kokoro.activeVersion.mockResolvedValue('test-version')
  window.localStorage.setItem('scripture-memory.scriptures.v1', JSON.stringify([{
    id: 'verse-1',
    reference: 'John 3:16',
    translation: 'NASB',
    text: 'Example verse.',
    folderId: null,
    tags: [],
    audioId: null,
    isManual: true,
    practiceCount: 0,
    rememberedCount: 0,
    lastPracticedAt: null,
  }]))
  const user = userEvent.setup()
  render(<App />)
  await waitFor(() => expect(kokoro.setPlaybackRate).toHaveBeenCalled())
  await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
  await user.selectOptions(screen.getByLabelText('Voice engine'), 'kokoro')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Prepare local voice' })).toBeEnabled())
  expect(kokoro.prewarm).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Prepare local voice' }))
  await waitFor(() => expect(kokoro.prepare).toHaveBeenCalledOnce())
  await closeVoiceSetup(user)
  await openTreasures(user)
  await waitFor(() => expect(kokoro.prewarm).toHaveBeenCalledWith('Example verse.', 'af_heart', 'John chapter 3 verse 16'))

  const verse = weeklySchedule.find(item => item.year === 2027 && item.week === 1 && item.audience === 'Adults & Youth')
  if (!verse) throw new Error('Expected the first 2027 adult verse.')
  await closeVoiceSetup(user)
  await user.click(screen.getByRole('link', { name: 'Study Verses' }))
  await user.click(screen.getByRole('button', { name: 'View 2027 Weekly Verses' }))
  await waitFor(() => expect(kokoro.prewarm).toHaveBeenCalledWith(verse.text, 'af_heart', 'Deuteronomy chapter 30 verse 11'))
  expect(kokoro.cancelPrewarm).toHaveBeenCalled()
})

it('keeps preparing the selected verse in settings after changing voices', async () => {
  kokoro.activeVersion.mockResolvedValue('test-version')
  window.localStorage.setItem('scripture-memory.scriptures.v1', JSON.stringify([{
    id: 'one', reference: 'John 3:16', text: 'Example verse.', translation: 'NASB',
    isManual: true, folderId: null, tags: [], audioId: null,
    practiceCount: 0, rememberedCount: 0, lastPracticedAt: null,
  }]))
  const user = userEvent.setup()
  render(<App />)
  await waitFor(() => expect(kokoro.setPlaybackRate).toHaveBeenCalled())
  await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
  await user.selectOptions(screen.getByLabelText('Voice engine'), 'kokoro')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Prepare local voice' })).toBeEnabled())
  await user.click(screen.getByRole('button', { name: 'Prepare local voice' }))
  await closeVoiceSetup(user)
  await openTreasures(user)
  await waitFor(() => expect(kokoro.prewarm).toHaveBeenCalledWith('Example verse.', 'af_heart', 'John chapter 3 verse 16'))
  kokoro.prewarm.mockClear()
  kokoro.cancelPrewarm.mockClear()
  await closeVoiceSetup(user)
  await user.click(screen.getByRole('link', { name: 'Settings' }))
  expect(kokoro.cancelPrewarm).not.toHaveBeenCalled()
  expect(kokoro.prewarm).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
  await user.selectOptions(screen.getByLabelText('Kokoro voice'), 'am_michael')
  await waitFor(() => expect(kokoro.prewarm).toHaveBeenCalledWith('Example verse.', 'am_michael', 'John chapter 3 verse 16'))
  kokoro.prewarm.mockClear()
  kokoro.cancelPrewarm.mockClear()
  await closeVoiceSetup(user)
  await openTreasures(user)
  expect(kokoro.cancelPrewarm).not.toHaveBeenCalled()
  expect(kokoro.prewarm).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Play verses' }))
  expect(kokoro.play).toHaveBeenCalledWith('Example verse.', 'am_michael', expect.any(Object), 'John chapter 3 verse 16')
})

it.each(['manual skip', 'automatic advance'])('prepares the next playlist verse for %s', async (advance) => {
  kokoro.activeVersion.mockResolvedValue('test-version')
  window.localStorage.setItem('scripture-memory.scriptures.v1', JSON.stringify([
    { id: 'one', reference: 'John 3:16', text: 'First verse.', translation: 'NASB', isManual: true },
    { id: 'two', reference: 'John 3:17', text: 'Next verse.', translation: 'NASB', isManual: true },
  ].map(verse => ({
    folderId: null, tags: [], audioId: null, practiceCount: 0, rememberedCount: 0, lastPracticedAt: null, ...verse,
  }))))
  const user = userEvent.setup()
  render(<App />)
  await waitFor(() => expect(kokoro.setPlaybackRate).toHaveBeenCalled())
  await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
  await user.selectOptions(screen.getByLabelText('Voice engine'), 'kokoro')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Prepare local voice' })).toBeEnabled())
  await user.click(screen.getByRole('button', { name: 'Prepare local voice' }))
  await closeVoiceSetup(user)
  await openTreasures(user)
  await user.click(screen.getByRole('button', { name: 'Play verses' }))
  await waitFor(() => expect(kokoro.prepareUpcoming).toHaveBeenCalledWith('Next verse.', 'af_heart', 'John chapter 3 verse 17'))
  kokoro.stop.mockClear()
  if (advance === 'manual skip') {
    await user.click(screen.getByRole('button', { name: 'Next verse' }))
  } else {
    const callbacks = kokoro.play.mock.calls[0][2] as KokoroPlaybackCallbacks
    act(() => callbacks.onEnded())
  }
  expect(kokoro.stop).not.toHaveBeenCalled()
  expect(kokoro.play).toHaveBeenLastCalledWith('Next verse.', 'af_heart', expect.any(Object), 'John chapter 3 verse 17')
})

it.each([
  { translation: 'ESV', isManual: false, audioId: null },
  { translation: 'NASB', isManual: true, audioId: 'recording-1' },
])('does not prewarm text when narration or a recording will be used', async (verse) => {
  kokoro.activeVersion.mockResolvedValue('test-version')
  window.localStorage.setItem('scripture-memory.scriptures.v1', JSON.stringify([{
    id: 'verse-1',
    reference: 'John 3:16',
    text: 'Example verse.',
    folderId: null,
    tags: [],
    practiceCount: 0,
    rememberedCount: 0,
    lastPracticedAt: null,
    ...verse,
  }]))
  const user = userEvent.setup()
  render(<App />)
  await waitFor(() => expect(kokoro.setPlaybackRate).toHaveBeenCalled())
  await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
  await user.selectOptions(screen.getByLabelText('Voice engine'), 'kokoro')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Prepare local voice' })).toBeEnabled())
  await user.click(screen.getByRole('button', { name: 'Prepare local voice' }))
  await closeVoiceSetup(user)
  await openTreasures(user)
  expect(kokoro.prewarm).not.toHaveBeenCalled()
})

it('stops Kokoro when the user stops the spoken reference', async () => {
  const user = userEvent.setup()
  render(<App />)
  await waitFor(() => expect(kokoro.setPlaybackRate).toHaveBeenCalled())
  await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
  await user.selectOptions(screen.getByLabelText('Voice engine'), 'kokoro')
  await closeVoiceSetup(user)
  await openTreasures(user)
  await user.click(screen.getByRole('button', { name: 'Listen' }))
  const callbacks = kokoro.play.mock.calls[0][2] as KokoroPlaybackCallbacks
  await user.click(screen.getByRole('button', { name: 'Stop listening' }))
  expect(kokoro.stop).toHaveBeenCalledOnce()
  const fetchAudio = vi.fn()
  vi.stubGlobal('fetch', fetchAudio)
  act(() => callbacks.onEnded())
  expect(fetchAudio).not.toHaveBeenCalled()
})

it.each(['success', 'failure'])('handles Kokoro %s when device speech is unavailable', async (outcome) => {
  const playAudio = vi.fn(async () => undefined)
  vi.stubGlobal('Audio', class {
    playbackRate = 1
    volume = 1
    play = playAudio
    pause = vi.fn()
  })
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true,
    blob: async () => new Blob(['narration'], { type: 'audio/mpeg' }),
  })))
  Reflect.deleteProperty(window, 'speechSynthesis')
  const user = userEvent.setup()
  render(<App />)
  await waitFor(() => expect(kokoro.setPlaybackRate).toHaveBeenCalled())
  await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
  await user.selectOptions(screen.getByLabelText('Voice engine'), 'kokoro')
  await closeVoiceSetup(user)
  await openTreasures(user)
  await user.click(screen.getByRole('button', { name: 'Listen' }))
  expect(kokoro.play.mock.calls[0][0]).toBe('John chapter 3 verse 16')
  const callbacks = kokoro.play.mock.calls[0][2] as KokoroPlaybackCallbacks
  if (outcome === 'success') {
    act(() => callbacks.onEnded())
  } else {
    act(() => callbacks.onError(new Error('Unavailable')))
    expect(screen.getByText('Kokoro could not play this verse (Unavailable). Device speech is unavailable. Playing ESV audio without the reference.')).toBeInTheDocument()
  }
  await waitFor(() => expect(playAudio).toHaveBeenCalledOnce())
})
