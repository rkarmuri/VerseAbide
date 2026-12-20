import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import App from './App'
import WeeklyAlbum from './WeeklyAlbum'
import { WeeklyCardAttribution } from './WeeklyAttribution'
import { readVerseAudio, saveVerseAudio } from './audioStorage'
import { LEGACY_AUDIO_DATABASE, legacyPreferenceKey } from './legacyStorage'
import { readPracticeRecording, readPracticeRecalls, savePracticeRecording } from './practiceStorage'
import * as localBible from './localBible'
import weeklySchedule from './weeklySchedule.json'
import { countTranslationVerses } from './translationLimits'
import { studyCollections } from './studyCollections'

const SCRIPTURES_KEY = 'scripture-memory.scriptures.v1'
const FOLDERS_KEY = 'scripture-memory.folders.v1'
const VOICE_KEY = 'scripture-memory.voice.v1'
const THEME_KEY = 'verseabide.theme.v1'

type TestScripture = {
  id: string
  reference: string
  translation: string
  text: string
  folderId: string | null
  tags: string[]
  audioId: string | null
  isManual?: boolean
  copyright?: string
  practiceCount: number
  rememberedCount: number
  lastPracticedAt: string | null
  lastRememberedAt?: string
}

type MockUtterance = {
  text: string
  rate: number
  volume: number
  lang: string
  voice: SpeechSynthesisVoice | null
  onstart: (() => void) | null
  onend: (() => void) | null
  onerror: ((event: { error: string }) => void) | null
}

class TestUtterance implements MockUtterance {
  rate = 1
  volume = 1
  lang = ''
  voice: SpeechSynthesisVoice | null = null
  onstart: (() => void) | null = null
  onend: (() => void) | null = null
  onerror: ((event: { error: string }) => void) | null = null

  constructor(public text: string) {}
}

type MockAudioElement = {
  playbackRate: number
  volume: number
  currentTime: number
  duration: number
  onended: (() => void) | null
  onerror: (() => void) | null
  ontimeupdate: (() => void) | null
  ondurationchange: (() => void) | null
  play: ReturnType<typeof vi.fn>
  pause: ReturnType<typeof vi.fn>
}

function setupAudioPlayback(
  playImplementation: () => Promise<void> = async () => undefined,
) {
  const instances: Array<MockAudioElement & { src: string }> = []
  let urlIndex = 0
  class TestAudio {
    playbackRate = 1
    volume = 1
    currentTime = 0
    duration = Number.NaN
    onended: (() => void) | null = null
    onerror: (() => void) | null = null
    ontimeupdate: (() => void) | null = null
    ondurationchange: (() => void) | null = null
    play = vi.fn(playImplementation)
    pause = vi.fn()
    private source = ''

    // Playback unlocks the shared element with a silent clip, so only count plays of real audio.
    get src() { return this.source }
    set src(value: string) {
      this.source = value
      if (!value.startsWith('data:')) this.play.mockClear()
    }

    constructor(src = '') {
      this.src = src
      instances.push(this)
    }
  }
  const url = {
    createObjectURL: vi.fn(() => `blob:verseabide-${++urlIndex}`),
    revokeObjectURL: vi.fn(),
  }
  vi.stubGlobal('Audio', TestAudio)
  vi.stubGlobal('URL', url)

  return { instances, url }
}

function makeScripture(
  overrides: Partial<TestScripture> = {},
): TestScripture {
  return {
    id: 'verse-1',
    reference: 'Psalm 23:1',
    translation: 'ESV',
    text: 'The Lord is my shepherd.',
    folderId: null,
    tags: [],
    audioId: null,
    isManual: true,
    practiceCount: 0,
    rememberedCount: 0,
    lastPracticedAt: null,
    ...overrides,
  }
}

function makeVoice(
  name: string,
  lang: string,
  voiceURI = `${name}-${lang}`,
): SpeechSynthesisVoice {
  return {
    default: false,
    lang,
    localService: true,
    name,
    voiceURI,
  }
}

function seedLibrary(
  scriptures: TestScripture[] = [],
  folders: Array<{ id: string; name: string; description?: string; icon?: string; verseOrder?: string[] }> = [],
) {
  window.localStorage.setItem(SCRIPTURES_KEY, JSON.stringify(scriptures))
  window.localStorage.setItem(FOLDERS_KEY, JSON.stringify(folders))
}

function readStoredScriptures(): TestScripture[] {
  return JSON.parse(window.localStorage.getItem(SCRIPTURES_KEY) ?? '[]')
}

function readBlobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsText(blob)
  })
}

function setupMatchMedia(initiallyDark = false) {
  const listeners = new Set<() => void>()
  const mediaQuery = {
    matches: initiallyDark,
    media: '(prefers-color-scheme: dark)',
    onchange: null,
    addEventListener: vi.fn((_type: string, listener: () => void) => {
      listeners.add(listener)
    }),
    removeEventListener: vi.fn((_type: string, listener: () => void) => {
      listeners.delete(listener)
    }),
  } as unknown as MediaQueryList

  vi.stubGlobal('matchMedia', vi.fn((query: string) => query === '(prefers-color-scheme: dark)' ? mediaQuery : {
    ...mediaQuery,
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))

  return {
    mediaQuery,
    setDark(matches: boolean) {
      ;(mediaQuery as unknown as { matches: boolean }).matches = matches
      listeners.forEach((listener) => listener())
    },
    listenerCount: () => listeners.size,
  }
}

function useMobileViewport() {
  const matchMedia = window.matchMedia
  vi.stubGlobal('matchMedia', (query: string) => ({
    ...matchMedia(query),
    matches: query === '(max-width: 760px)',
  }))
}

function setupSpeech(initialVoices: SpeechSynthesisVoice[] = []) {
  let voices = initialVoices
  const voicesChangedListeners = new Set<() => void>()
  const synthesis = {
    getVoices: vi.fn(() => voices),
    addEventListener: vi.fn((type: string, listener: () => void) => {
      if (type === 'voiceschanged') voicesChangedListeners.add(listener)
    }),
    removeEventListener: vi.fn((type: string, listener: () => void) => {
      if (type === 'voiceschanged') voicesChangedListeners.delete(listener)
    }),
    cancel: vi.fn(),
    speak: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
  }

  vi.stubGlobal('speechSynthesis', synthesis)
  vi.stubGlobal('SpeechSynthesisUtterance', TestUtterance)

  return {
    synthesis,
    setVoices(nextVoices: SpeechSynthesisVoice[]) {
      voices = nextVoices
      voicesChangedListeners.forEach((listener) => listener())
    },
    listenerCount: () => voicesChangedListeners.size,
  }
}

function lastUtterance(
  synthesis: ReturnType<typeof setupSpeech>['synthesis'],
): MockUtterance {
  const calls = synthesis.speak.mock.calls
  return calls[calls.length - 1]?.[0] as unknown as MockUtterance
}

function renderApp(path?: string) {
  window.history.replaceState(null, '', path ?? '/my-verses')
  const view = render(<App />)
  let hasSavedLibrary = false
  try {
    hasSavedLibrary = [
      window.localStorage.getItem(SCRIPTURES_KEY),
      window.localStorage.getItem(FOLDERS_KEY),
    ].some((value) => value !== null && value !== '[]')
  } catch {
    // Storage error cases should remain on the initial library screen.
  }
  if ((path === undefined || path === '/my-verses') && hasSavedLibrary) {
    fireEvent.click(screen.getByRole('button', { name: 'Browse all topics' }))
    fireEvent.click(screen.getByRole('button', { name: /^Favorites/ }))
    fireEvent.click(screen.getAllByRole('button', { name: /^All verses/ })[0])
  }
  return view
}

async function openManualAddForm(user: ReturnType<typeof userEvent.setup>) {
  const addButton =
    screen.queryByRole('button', { name: 'Add your first verse' }) ??
    screen.getByRole('button', { name: 'Add a verse' })
  await user.click(addButton)
  expect(
    await screen.findByRole('dialog', { name: 'Add a verse' }),
  ).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /Enter manually/ }))
}

async function reviewManualVerse(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Next' }))
}

async function chooseBibleBook(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await screen.findByRole('button', { name }))
}

async function chooseBibleChapter(user: ReturnType<typeof userEvent.setup>, chapter: string) {
  await user.click(await screen.findByRole('button', { name: `Chapter ${chapter}` }))
}

async function chooseBibleVerse(user: ReturnType<typeof userEvent.setup>, verse: string) {
  await user.click(await screen.findByRole('button', { name: `Verse ${verse}` }))
}

async function openPlayer(user: ReturnType<typeof userEvent.setup>) {
  const dock = screen.getByRole('region', { name: 'Verse playlist player' })
  await user.click(within(dock).getByRole('button', { name: /Open player for/ }))
  return screen.getByRole('dialog', { name: 'Verse Player' })
}

function mockReferenceProvider() {
  const chapters: Record<string, { reference: string; verse: number }> = {
    'JHN.15': { reference: 'John 15', verse: 2 },
    'ROM.8': { reference: 'Romans 8', verse: 28 },
    '1CO.13': { reference: '1 Corinthians 13', verse: 4 },
  }
  vi.spyOn(localBible, 'fetchBibleChapter').mockImplementation(async (_id, chapterId) => {
    const current = chapters[chapterId]
    if (!current) throw new Error('Chapter unavailable.')
    return { chapter: {
      id: chapterId, number: chapterId.split('.')[1], reference: current.reference,
      content: `<p><span class="v" data-number="${current.verse}">${current.verse}</span>Example verse.</p>`,
      previous: null, next: null,
    }, fumsToken: null }
  })
}

describe('VerseAbide application', () => {
  let user: ReturnType<typeof userEvent.setup>
  let system: ReturnType<typeof setupMatchMedia>
  let speech: ReturnType<typeof setupSpeech>

  beforeEach(async () => {
    window.history.replaceState(null, '', '/')
    window.localStorage.clear()
    window.localStorage.setItem(SCRIPTURES_KEY, '[]')
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ data: [] }),
      })),
    )
    await new Promise<void>((resolve, reject) => {
      const request = window.indexedDB.deleteDatabase(LEGACY_AUDIO_DATABASE)
      request.onsuccess = () => resolve()
      request.onerror = () => reject(request.error)
      request.onblocked = () => reject(new Error('Audio database reset was blocked.'))
    })
    let id = 0
    vi.stubGlobal('crypto', { randomUUID: () => `generated-${++id}` })
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    system = setupMatchMedia()
    speech = setupSpeech([
      makeVoice('English US', 'en-US', 'voice-us'),
      makeVoice('English UK', 'en-GB', 'voice-uk'),
      makeVoice('French', 'fr-FR', 'voice-fr'),
    ])
    user = userEvent.setup()
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    window.localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
  })

  it('speaks the reference before saved ESV narration and on each repeat', async () => {
    const audio = setupAudioPlayback()
    window.localStorage.setItem('verseabide.playback-speed.v1', '1.5')
    const fetch = vi.fn(async (input: string) => {
      if (!input.includes('/api/esv?')) throw new Error('Unexpected request')
      return { ok: true, blob: async () => new Blob(['narration'], { type: 'audio/mpeg' }) }
    })
    vi.stubGlobal('fetch', fetch)
    seedLibrary([makeScripture({ reference: 'John 3:16', isManual: false })])
    renderApp()
    const player = screen.getByRole('region', { name: 'Verse playlist player' })
    await user.selectOptions(within(player).getByLabelText('Plays per verse'), '2')
    await user.click(within(player).getByRole('button', { name: 'Play verses' }))
    expect(lastUtterance(speech.synthesis).text).toBe('John chapter 3 verse 16')
    expect(lastUtterance(speech.synthesis).rate).toBe(1.5)
    expect(fetch).not.toHaveBeenCalled()
    act(() => lastUtterance(speech.synthesis).onend?.())
    await waitFor(() => expect(audio.instances[0]?.src).toMatch(/^blob:/))
    await waitFor(() => expect(audio.instances[0]?.play).toHaveBeenCalled())
    expect(audio.instances[0].playbackRate).toBe(1.5)
    expect(fetch.mock.calls[0][0]).toContain('resource=audio')
    await user.click(within(player).getByRole('button', { name: 'Pause playlist' }))
    expect(audio.instances[0].pause).toHaveBeenCalled()
    await user.click(within(player).getByRole('button', { name: 'Resume playlist' }))
    expect(audio.instances[0].play).toHaveBeenCalledTimes(2)
    act(() => audio.instances[0].onended?.())
    expect(audio.url.revokeObjectURL).toHaveBeenCalledWith('blob:verseabide-1')
    expect(speech.synthesis.speak).toHaveBeenCalledTimes(2)
    expect(lastUtterance(speech.synthesis).text).toBe('John chapter 3 verse 16')
    act(() => lastUtterance(speech.synthesis).onend?.())
    await waitFor(() => expect(audio.instances[0].src).toBe('blob:verseabide-2'))
    expect(audio.instances[0].play).toHaveBeenCalledOnce()
    expect(fetch).toHaveBeenCalledTimes(1)
    act(() => audio.instances[0].onended?.())
    expect(within(player).getByText('Ready')).toBeInTheDocument()
    expect(audio.url.revokeObjectURL).toHaveBeenCalledWith('blob:verseabide-2')
  })

  it('does not fetch ESV audio after the reference is stopped', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    seedLibrary([makeScripture({ reference: 'John 3:16', isManual: false })])
    renderApp()

    await user.click(screen.getByRole('button', { name: 'Listen' }))
    const utterance = lastUtterance(speech.synthesis)
    await user.click(screen.getByRole('button', { name: 'Stop listening' }))
    act(() => utterance.onend?.())

    expect(fetch).not.toHaveBeenCalled()
  })

  it('does not start ESV audio if the user stops while it is loading', async () => {
    const audio = setupAudioPlayback()
    let resolveAudio: (response: { ok: boolean; blob: () => Promise<Blob> }) => void = () => {}
    vi.stubGlobal('fetch', vi.fn(() => new Promise((resolve) => { resolveAudio = resolve })))
    seedLibrary([makeScripture({ reference: 'John 3:16', isManual: false })])
    renderApp()

    await user.click(screen.getByRole('button', { name: 'Listen' }))
    act(() => lastUtterance(speech.synthesis).onend?.())
    await user.click(screen.getByRole('button', { name: 'Stop listening' }))
    await act(async () => resolveAudio({ ok: true, blob: async () => new Blob(['narration'], { type: 'audio/mpeg' }) }))

    expect(audio.instances.filter((instance) => instance.src.startsWith('blob:'))).toHaveLength(0)
  })

  it('keeps ESV audio paused when the playlist is paused at the handoff', async () => {
    const audio = setupAudioPlayback()
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      blob: async () => new Blob(['narration'], { type: 'audio/mpeg' }),
    })))
    seedLibrary([makeScripture({ reference: 'John 3:16', isManual: false })])
    renderApp()
    const player = screen.getByRole('region', { name: 'Verse playlist player' })

    await user.click(within(player).getByRole('button', { name: 'Play verses' }))
    await user.click(within(player).getByRole('button', { name: 'Pause playlist' }))
    act(() => lastUtterance(speech.synthesis).onend?.())
    await waitFor(() => expect(audio.instances[0]?.src).toMatch(/^blob:/))
    expect(audio.instances[0].play).not.toHaveBeenCalled()
    await user.click(within(player).getByRole('button', { name: 'Resume playlist' }))
    expect(audio.instances[0].play).toHaveBeenCalledOnce()
  })

  it('advances to the next playlist verse after ESV narration finishes', async () => {
    const audio = setupAudioPlayback()
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      blob: async () => new Blob(['narration'], { type: 'audio/mpeg' }),
    })))
    seedLibrary([
      makeScripture({ reference: 'John 3:16', isManual: false }),
      makeScripture({ id: 'verse-2', reference: 'Psalm 23:1', translation: 'KJV', isManual: true }),
    ])
    renderApp()
    const player = screen.getByRole('region', { name: 'Verse playlist player' })

    await user.click(within(player).getByRole('button', { name: 'Play verses' }))
    act(() => lastUtterance(speech.synthesis).onend?.())
    await waitFor(() => expect(audio.instances[0]?.src).toMatch(/^blob:/))
    await waitFor(() => expect(audio.instances[0]?.play).toHaveBeenCalledOnce())
    act(() => audio.instances[0].onended?.())
    expect(lastUtterance(speech.synthesis).text).toContain('Psalm chapter 23 verse 1')
  })

  it('plays ESV audio with a notice when device speech is unavailable', async () => {
    const audio = setupAudioPlayback()
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      blob: async () => new Blob(['narration'], { type: 'audio/mpeg' }),
    })))
    Reflect.deleteProperty(window, 'speechSynthesis')
    seedLibrary([makeScripture({ reference: 'John 3:16', isManual: false })])
    renderApp()

    await user.click(screen.getByRole('button', { name: 'Listen' }))
    await waitFor(() => expect(audio.instances[0]?.src).toMatch(/^blob:/))
    await waitFor(() => expect(audio.instances[0]?.play).toHaveBeenCalledOnce())
    expect(screen.getByText('Device speech is unavailable. Playing ESV audio without the reference.')).toBeInTheDocument()
  })

  it('persists playback speed and applies it to device speech', async () => {
    seedLibrary([makeScripture({ translation: 'KJV', isManual: true })])
    renderApp('/settings')

    await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
    await user.selectOptions(screen.getByLabelText('Playback speed'), '1.25')
    expect(window.localStorage.getItem('verseabide.playback-speed.v1')).toBe('1.25')

    cleanup()
    renderApp('/my-verses')
    await user.click(screen.getByRole('button', { name: 'Listen' }))

    expect(speech.synthesis.speak).toHaveBeenCalledOnce()
    expect(speech.synthesis.speak.mock.calls[0][0].rate).toBe(1.25)
  })

  it.each([0.5, 2])('persists and applies the %s× playback speed', async (speed) => {
    seedLibrary([makeScripture({ translation: 'KJV', isManual: true })])
    renderApp('/settings')
    await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
    await user.selectOptions(screen.getByLabelText('Playback speed'), String(speed))
    cleanup()
    renderApp('/my-verses')
    await user.click(screen.getByRole('button', { name: 'Listen' }))
    expect(lastUtterance(speech.synthesis).rate).toBe(speed)
  })

  it('uses existing appearance and speed preferences until a new preference is saved', async () => {
    window.localStorage.setItem(legacyPreferenceKey('theme.v1'), 'dark')
    window.localStorage.setItem(legacyPreferenceKey('playback-speed.v1'), '1.5')
    renderApp('/settings')

    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
    await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
    expect(screen.getByLabelText('Playback speed')).toHaveValue('1.5')
    await user.selectOptions(screen.getByLabelText('Playback speed'), '0.75')
    cleanup()
    renderApp('/settings')
    await user.click(screen.getByRole('button', { name: 'Open voice setup' }))
    expect(screen.getByLabelText('Playback speed')).toHaveValue('0.75')
  })

  it('renders the home dashboard and uses system appearance by default', async () => {
    window.localStorage.removeItem(SCRIPTURES_KEY)
    renderApp('/')

    expect(
      screen.getByRole('heading', { name: 'Welcome to VerseAbide' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'VerseAbide logo' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Go to My Treasures' })).toHaveAttribute('href', '/my-verses')
    expect(
      screen.getByRole('heading', { name: 'Three truths for a life with God’s Word' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Explore the app' })).not.toBeInTheDocument()
    const aiGuide = screen.getByRole('complementary', { name: 'About the optional AI voice' })
    expect(within(aiGuide).getByRole('link', { name: 'Open AI voice settings' })).toHaveAttribute('href', '/settings')
    expect(aiGuide).toHaveTextContent('download the model once')
    expect(aiGuide).toHaveTextContent('AI may mispronounce words')
    expect(aiGuide).toHaveTextContent('ESV audio and uploaded recordings')
    expect(screen.queryByText('A daily rhythm with Scripture')).not.toBeInTheDocument()
    expect(screen.queryByText('Find your place')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'More than remembering words. Living by them.' })).toBeInTheDocument()
    for (const reference of ['Colossians 3:16', 'John 15:7', 'Psalm 119:11']) {
      expect(screen.getByRole('heading', { name: reference })).toBeInTheDocument()
      expect(within(screen.getByRole('region', { name: 'Welcome to VerseAbide' })).queryByText(reference, { exact: false })).not.toBeInTheDocument()
    }
    expect(screen.queryByRole('complementary', { name: 'Your scripture library' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Verse playlist player' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'My Treasures', level: 1 })).not.toBeInTheDocument()
    expect(screen.queryByText('No tags added.')).not.toBeInTheDocument()
    expect(
      screen.getByText(`© ${new Date().getFullYear()} VerseAbide. All rights reserved.`),
    ).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Quick appearance' })).not.toBeInTheDocument()
    expect(document.documentElement).toHaveAttribute('data-theme', 'light')

    act(() => system.setDark(true))
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')

    await user.click(screen.getByRole('link', { name: 'Settings' }))
    const settingsAppearance = screen.getByRole('group', { name: 'Appearance mode' })
    await user.click(within(settingsAppearance).getByRole('button', { name: 'Light' }))
    expect(document.documentElement).toHaveAttribute('data-theme', 'light')
    expect(window.localStorage.getItem(THEME_KEY)).toBe('light')
    expect(system.listenerCount()).toBe(0)

    act(() => system.setDark(false))
    expect(within(settingsAppearance).getByRole('button', { name: 'Light' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(within(settingsAppearance).getByRole('button', { name: 'System' }))
    expect(document.documentElement).toHaveAttribute('data-theme', 'light')
    expect(window.localStorage.getItem(THEME_KEY)).toBe('system')
    act(() => system.setDark(true))
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
    expect(within(settingsAppearance).getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('shows the welcome page when no verses remain, even with an old collection marker', () => {
    window.localStorage.setItem('verseabide.collection-started.v1', 'true')
    renderApp('/')

    expect(screen.getByRole('heading', { name: 'Three truths for a life with God’s Word' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Welcome to VerseAbide' })).toBeInTheDocument()
    expect(screen.queryByRole('complementary', { name: 'Your scripture library' })).not.toBeInTheDocument()
  })

  it('keeps Home independent from the personal library and opens the empty library', async () => {
    renderApp('/')
    expect(screen.getByRole('heading', { name: 'Three truths for a life with God’s Word' })).toBeInTheDocument()
    await user.click(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('link', { name: 'My Treasures' }))
    expect(window.location.pathname).toBe('/my-verses')
    expect(screen.getByRole('heading', { name: 'My Treasures' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Add your first verse' }))
    expect(screen.getByRole('dialog', { name: 'Add a verse' })).toBeInTheDocument()
  })

  it('shows empty topic collections and opens them as playlists without adding verses', async () => {
    renderApp('/my-verses')
    expect(screen.getByRole('heading', { name: 'Explore Scripture by Topic' })).toBeInTheDocument()
    for (const topic of ['Love', 'Faith', 'Hope', 'Forgiveness', 'Prayer', 'Anxiety', 'Favorites']) {
      expect(screen.getByRole('button', { name: new RegExp(topic) })).toBeInTheDocument()
    }

    const browseAll = screen.getByRole('button', { name: /Browse all topics/ })
    const treasuresPage = screen.getByRole('region', { name: 'My Treasures' })
    const visibleFolders = treasuresPage.querySelectorAll('.treasures-topic-card:not(.is-favorites-topic)')
    expect(visibleFolders).toHaveLength(6)
    expect(visibleFolders[0]).toHaveTextContent('Love')
    expect(within(treasuresPage).queryByRole('button', { name: /Wisdom/ })).not.toBeInTheDocument()
    expect(browseAll).toHaveClass('treasures-browse-all')
    expect(within(treasuresPage).queryByText('YOUR WORDS. YOUR PACE.')).not.toBeInTheDocument()
    expect(within(treasuresPage).queryByText('BUILD YOUR COLLECTION')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Love/ }).compareDocumentPosition(browseAll) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await user.click(browseAll)
    expect(screen.getByRole('heading', { name: 'All folders' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Wisdom/ })).toBeInTheDocument()
    expect(treasuresPage.querySelectorAll('.treasures-topic-card:not(.is-favorites-topic)')).toHaveLength(7)
    expect(screen.queryByRole('group', { name: 'Browse library' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^All verses/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Playlists' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'My Treasures' }))
    expect(screen.getByRole('heading', { name: 'Explore Scripture by Topic' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Faith/ }))
    expect(screen.getByRole('heading', { name: 'Faith' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Play all' })).toBeDisabled()
    expect(screen.getByText(/ready for verses/i)).toBeInTheDocument()
    expect(readStoredScriptures()).toEqual([])

    await user.click(screen.getByRole('button', { name: /My Treasures/ }))
    await user.click(screen.getByRole('button', { name: /Favorites/ }))
    expect(screen.getByRole('heading', { name: 'Favorites', level: 1 })).toBeInTheDocument()
    expect(screen.getByText(/No favorites yet/)).toBeInTheDocument()
    expect(readStoredScriptures()).toEqual([])
  })

  it('shows four topic folders on mobile until all topics are browsed', async () => {
    useMobileViewport()
    renderApp('/my-verses')
    const treasuresPage = screen.getByRole('region', { name: 'My Treasures' })
    const visibleFolders = treasuresPage.querySelectorAll('.treasures-topic-card:not(.is-favorites-topic)')
    expect(visibleFolders).toHaveLength(4)
    expect(visibleFolders[0]).toHaveTextContent('Love')
    expect(screen.queryByRole('button', { name: /Anxiety/ })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Browse all topics/ }))
    expect(treasuresPage.querySelectorAll('.treasures-topic-card:not(.is-favorites-topic)')).toHaveLength(7)
    expect(screen.getByRole('button', { name: /Anxiety/ })).toBeInTheDocument()
  })

  it('creates a folder from the topic library and keeps it accessible after reload', async () => {
    const app = renderApp('/my-verses')
    expect(screen.getByRole('heading', { name: 'Explore Scripture by Topic' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Favorites/ })).toBeInTheDocument()
    const create = screen.getByRole('button', { name: 'Create folder' })
    await user.click(create)
    await user.click(within(screen.getByRole('dialog', { name: 'Create New Folder' })).getByRole('button', { name: 'Cancel' }))
    expect(create).toHaveFocus()
    await user.click(create)
    await user.type(screen.getByLabelText('Folder Name'), 'Prayer')
    await user.click(within(screen.getByRole('dialog', { name: 'Create New Folder' })).getByRole('button', { name: 'Create Folder' }))
    expect(screen.getByRole('complementary', { name: 'Your scripture library' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Prayer 0' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add a verse' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Verse playlist player' })).not.toBeInTheDocument()
    app.unmount()
    renderApp('/my-verses')
    expect(screen.getByRole('button', { name: 'Prayer 0' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Create Your First Folder' })).not.toBeInTheDocument()
  })

  it.each([
    ['Study Verses', '/verses', 'Explore Study Verses'],
    ['My Treasures', '/my-verses', 'Go to My Treasures'],
    ['Practice', '/practice', 'Go to Practice'],
    ['Reference', '/reference', 'Open Reference'],
  ])('opens %s from the dashboard', async (title, path, action) => {
    renderApp('/')
    const explore = screen.getByRole('region', { name: 'Explore VerseAbide' })
    await user.click(within(explore).getByRole('button', { name: `Show ${title}` }))
    await user.click(within(explore).getByRole('link', { name: action }))
    expect(window.location.pathname).toBe(path)
  })

  it('describes the upcoming read-and-listen collections on the homepage', () => {
    renderApp('/')
    const explore = screen.getByRole('region', { name: 'Explore VerseAbide' })
    fireEvent.click(within(explore).getByRole('button', { name: 'Show Study Verses' }))
    expect(within(explore).getByText(/Read-and-listen collections are coming soon/)).toBeInTheDocument()
  })

  it('navigates the homepage carousel without a pause button', async () => {
    renderApp('/')
    const region = screen.getByRole('region', { name: 'Explore VerseAbide' })
    const carousel = within(region)
    expect(region).not.toContainElement(screen.getByRole('heading', { name: 'Welcome to VerseAbide' }))
    expect(carousel.getByRole('heading', { name: 'My Treasures' })).toBeVisible()
    expect(carousel.queryByRole('heading', { name: 'Explore the app' })).not.toBeInTheDocument()
    expect(region.querySelectorAll('.home-carousel-slide .home-carousel-icon')).toHaveLength(4)
    expect(carousel.getByRole('group', { name: 'Choose a feature' }).closest('.home-carousel-slide')).toBeInTheDocument()
    await user.click(carousel.getByRole('button', { name: 'Next feature' }))
    expect(carousel.getByRole('heading', { name: 'Study Verses' })).toBeVisible()
    await user.click(carousel.getByRole('button', { name: 'Previous feature' }))
    expect(carousel.getByRole('heading', { name: 'My Treasures' })).toBeVisible()
    expect(carousel.queryByRole('button', { name: /pause carousel|resume carousel/i })).not.toBeInTheDocument()
  })

  it('continues rotating the homepage carousel while hovered', () => {
    vi.useFakeTimers()
    try {
      renderApp('/')
      const region = screen.getByRole('region', { name: 'Explore VerseAbide' })
      fireEvent.mouseEnter(region)
      act(() => vi.advanceTimersByTime(7000))
      expect(within(region).getByRole('heading', { name: 'Study Verses' })).toBeVisible()
      act(() => vi.advanceTimersByTime(7000))
      expect(within(region).getByRole('heading', { name: 'Practice' })).toBeVisible()
    } finally {
      vi.useRealTimers()
    }
  })

  it('explains Reference and links to other translation resources', () => {
    renderApp('/')
    const explore = within(screen.getByRole('complementary', { name: 'Read verses in context' }))
    expect(explore.getByText(/In the audio player, choose/)).toHaveTextContent('Go to reference')
    expect(explore.getByText(/To reduce API calls/)).toHaveTextContent('WEB (default), ASV, KJV, and BSB')
    for (const [name, url] of [
      ['YouVersion', 'https://www.bible.com/'],
      ['Bible Gateway', 'https://www.biblegateway.com/'],
      ['Olive Tree', 'https://www.olivetree.com/'],
      ['Bible Hub', 'https://biblehub.com/'],
    ]) {
      expect(explore.getByRole('link', { name })).toHaveAttribute('href', url)
    }
  })

  it('plays each foundation verse in the player without expanding cards or fetching', async () => {
    const fetch = vi.fn().mockRejectedValue(new Error('Offline'))
    const fums = vi.fn()
    vi.stubGlobal('fetch', fetch)
    vi.stubGlobal('fums', fums)
    renderApp('/')
    const verses = [
      ['Colossians 3:16', 'Let the word of Christ richly dwell within you, with all wisdom teaching and admonishing one another with psalms and hymns and spiritual songs, singing with thankfulness in your hearts to God.'],
      ['John 15:7', 'If you abide in Me, and My words abide in you, ask whatever you wish, and it will be done for you.'],
      ['Psalm 119:11', 'Your word I have treasured in my heart, That I may not sin against You.'],
    ]
    for (const [reference, text] of verses) {
      const article = screen.getByRole('heading', { name: reference }).closest('article')
      if (!article) throw new Error('Foundation card is missing.')
      const card = within(article)
      await user.click(card.getByRole('button', { name: `Play ${reference} (NASB)` }))
      expect(lastUtterance(speech.synthesis).text.replace(/\s+/g, ' ')).toContain(text)
      expect(within(screen.getByRole('region', { name: 'Verse playlist player' })).getByText(reference)).toBeVisible()
      expect(card.queryByText(text)).not.toBeInTheDocument()
    }
    act(() => lastUtterance(speech.synthesis).onend?.())
    const dock = screen.getByRole('region', { name: 'Verse playlist player' })
    await user.click(within(dock).getByRole('button', { name: 'Play verses' }))
    expect(lastUtterance(speech.synthesis).text).toContain('Your word I have treasured')
    await user.click(within(dock).getByRole('button', { name: 'Open player for Psalm 119:11' }))
    const player = screen.getByRole('dialog', { name: 'Verse Player' })
    expect(within(player).getByText(/NASB 1995 Scripture text/)).toBeVisible()
    expect(within(player).queryByRole('button', { name: 'Add to Favorites' })).not.toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
    expect(fums).not.toHaveBeenCalled()
  })

  it('pauses and resumes foundation verses from their cards and follows the player state', async () => {
    renderApp('/')
    await user.click(screen.getByRole('button', { name: 'Play Colossians 3:16 (NASB)' }))
    const pause = screen.getByRole('button', { name: 'Pause Colossians 3:16 (NASB)' })
    expect(pause).toHaveTextContent('Pause verse')
    await user.click(pause)
    expect(speech.synthesis.pause).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Play Colossians 3:16 (NASB)' })).toHaveTextContent('Read verse')
    await user.click(screen.getByRole('button', { name: 'Play Colossians 3:16 (NASB)' }))
    expect(speech.synthesis.resume).toHaveBeenCalledOnce()
    expect(speech.synthesis.speak).toHaveBeenCalledOnce()
    await user.click(screen.getByRole('button', { name: 'Play John 15:7 (NASB)' }))
    expect(screen.getByRole('button', { name: 'Play Colossians 3:16 (NASB)' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Pause John 15:7 (NASB)' })).toBeVisible()
    const dock = screen.getByRole('region', { name: 'Verse playlist player' })
    await user.click(within(dock).getByRole('button', { name: 'Pause playlist' }))
    expect(screen.getByRole('button', { name: 'Play John 15:7 (NASB)' })).toBeVisible()
    await user.click(within(dock).getByRole('button', { name: 'Resume playlist' }))
    expect(screen.getByRole('button', { name: 'Pause John 15:7 (NASB)' })).toBeVisible()
    act(() => lastUtterance(speech.synthesis).onend?.())
    expect(screen.getByRole('button', { name: 'Play John 15:7 (NASB)' })).toBeVisible()
  })

  it('shows the retained weekly album and collection cards', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    renderApp('/verses')
    for (const year of [2023, 2024, 2025, 2026]) {
      expect(screen.queryByRole('button', { name: new RegExp(`(?:View|Open).*${year}`) })).not.toBeInTheDocument()
    }
    expect(screen.queryByText('Explore the collection')).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Weekly Verse Albums' })).not.toBeInTheDocument()
    const collections = within(screen.getByRole('region', { name: 'Curated Passages for Deeper Study' }))
    expect(collections.getByText('More collections are coming soon.')).toBeVisible()
    const cards = [
      ['The Word Became Flesh', 'John 1:1–18 · NASB 1995'],
      ['Known, Loved, and Never Alone', 'Psalm 139 · NASB 1995'],
      ['Life in the Spirit, Hope in Christ', 'Romans 8 · NASB 1995'],
      ['Seek His Kingdom. Trust His Care.', 'Matthew 6:16–34 · NASB 1995'],
      ['A Heart That Cries Out for Mercy', 'Psalm 38 · NASB 1995'],
    ]
    const icons = new Set<string>()
    for (const [title, reference] of cards) {
      const card = collections.getByRole('heading', { name: title }).closest('.study-collection-card')
      expect(card).toBeVisible()
      expect(card).toHaveTextContent(reference)
      const button = collections.getByRole('button', { name: `Play ${title}` })
      expect(button).toBeEnabled()
      const icon = card?.querySelector('svg path')?.getAttribute('d')
      expect(icon).toBeTruthy()
      if (icon) icons.add(icon)
    }
    expect(icons.size).toBe(cards.length)
    expect(collections.getAllByRole('button')).toHaveLength(cards.length)
    expect(screen.queryByText('Growing Together in His Word')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'View 2027 Weekly Verses' }))
    expect(screen.getByRole('button', { name: 'Play all' })).toBeEnabled()
    expect(screen.getByRole('heading', { name: '2027 Weekly Verses' })).toBeVisible()
    expect(screen.getByText('52 weeks · 3 levels')).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Deuteronomy 30:11, NASB' })).toBeVisible()
    const firstVerse = screen.getByRole('heading', { name: 'Deuteronomy 30:11, NASB' }).closest('li')!
    expect(firstVerse).toHaveTextContent('All rights reserved.')
    expect(within(firstVerse).getByText('NASB 1995 ...')).toBeInTheDocument()
    expect(within(firstVerse).getByRole('link', { name: 'The Lockman Foundation' })).toHaveAttribute('href', 'https://www.lockman.org/')
    expect(screen.getAllByRole('listitem')).toHaveLength(79)
    expect(screen.getByRole('heading', { name: 'Deuteronomy 30:11, NASB' })).toBeVisible()
    expect(screen.getByRole('heading', { name: '1 Peter 5:5, NASB' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Adults & Youth' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(52)
    await user.click(screen.getByRole('button', { name: 'Young Children' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(4)
    expect(screen.getByRole('heading', { name: 'Acts 2:19, NASB' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Acts 2:22, NASB' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Preschool Children' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(23)
    expect(screen.getByRole('heading', { name: 'Matthew 18:12, NASB' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Matthew 28:18, NASB' })).toBeVisible()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('plays collections in passage order, follows the active verse, and ends with Amen', async () => {
    renderApp('/verses')
    const collection = studyCollections.find((item) => item.id === 'john-1')
    if (!collection?.passage) throw new Error('Expected the John collection.')
    await user.click(screen.getByRole('button', { name: 'Play The Word Became Flesh' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Verse Player' }))
    const reading = dialog.getByRole('region', { name: 'The Word Became Flesh passage' })
    const readingCard = reading.closest('.collection-reading')
    expect(readingCard).toContainElement(dialog.getByRole('button', { name: 'Full screen' }))
    await user.click(dialog.getByRole('button', { name: 'Full screen' }))
    expect(screen.getByRole('dialog', { name: 'Verse Player' })).toHaveClass('is-maximized')
    expect(dialog.getByRole('button', { name: 'Exit full screen' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(dialog.getByRole('button', { name: 'Exit full screen' }))
    expect(screen.getByRole('dialog', { name: 'Verse Player' })).not.toHaveClass('is-maximized')
    expect(dialog.getByRole('button', { name: 'Full screen' })).toHaveAttribute('aria-pressed', 'false')
    expect(reading.querySelector('[aria-current="true"]')).toBeNull()
    act(() => lastUtterance(speech.synthesis).onstart?.())
    expect(reading.querySelector('[aria-current="true"]')).toHaveTextContent(collection.passage.verses[0].text)
    expect(lastUtterance(speech.synthesis).text).toBe(collection.passage.verses[0].text)
    expect(dialog.getByRole('button', { name: 'Shuffle verses' })).toBeDisabled()
    expect(dialog.getByText(/NASB 1995 Scripture text/)).toBeVisible()

    act(() => lastUtterance(speech.synthesis).onend?.())
    act(() => lastUtterance(speech.synthesis).onstart?.())
    expect(reading.querySelector('[aria-current="true"]')).toHaveTextContent(collection.passage.verses[1].text)
    expect(lastUtterance(speech.synthesis).text).toBe(collection.passage.verses[1].text)

    fireEvent.wheel(reading, { deltaY: 100 })
    const followPlayback = dialog.getByRole('button', { name: 'Follow playback' })
    expect(followPlayback).toBeVisible()
    expect(readingCard).toContainElement(followPlayback)
    expect(followPlayback).toHaveTextContent(/^$/)
    expect(followPlayback.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    reading.scrollTop = 100
    fireEvent.click(dialog.getByRole('button', { name: 'Next verse' }))
    expect(reading.scrollTop).toBe(100)
    await user.click(followPlayback)
    expect(dialog.queryByRole('button', { name: 'Follow playback' })).not.toBeInTheDocument()

    for (let index = 2; index < collection.passage.verses.length; index += 1) {
      fireEvent.click(dialog.getByRole('button', { name: 'Next verse' }))
    }
    act(() => lastUtterance(speech.synthesis).onstart?.())
    expect(reading.querySelector('[aria-current="true"]')).toHaveTextContent('Amen')
    expect(lastUtterance(speech.synthesis).text).toBe('Amen')
    act(() => lastUtterance(speech.synthesis).onend?.())
    expect(dialog.getByRole('button', { name: 'Play verses' })).toBeEnabled()
    await user.click(dialog.getByRole('button', { name: 'Play verses' }))
    act(() => lastUtterance(speech.synthesis).onstart?.())
    expect(reading.querySelector('[aria-current="true"]')).toHaveTextContent(collection.passage.verses[0].text)
  })

  it('starts a selected collection verse and continues from there', async () => {
    renderApp('/verses')
    const collection = studyCollections.find((item) => item.id === 'john-1')
    if (!collection?.passage) throw new Error('Expected the John collection.')
    await user.click(screen.getByRole('button', { name: 'Play The Word Became Flesh' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Verse Player' }))
    await user.click(dialog.getByRole('button', { name: 'Pause playlist' }))
    Object.defineProperty(speech.synthesis, 'paused', { value: true, configurable: true })
    await user.click(dialog.getByRole('button', { name: 'Play John 1:6' }))
    expect(speech.synthesis.resume).toHaveBeenCalledOnce()
    expect(lastUtterance(speech.synthesis).text).toBe(collection.passage.verses[5].text)
    act(() => lastUtterance(speech.synthesis).onstart?.())
    expect(dialog.getByRole('button', { name: 'Play John 1:6' })).toHaveAttribute('aria-current', 'true')
    act(() => lastUtterance(speech.synthesis).onend?.())
    expect(lastUtterance(speech.synthesis).text).toBe(collection.passage.verses[6].text)
  })

  it('opens a passage-only mobile modal without interrupting playback', async () => {
    useMobileViewport()
    renderApp('/verses')
    await user.click(screen.getByRole('button', { name: 'Play The Word Became Flesh' }))
    const player = within(screen.getByRole('dialog', { name: 'Verse Player' }))
    const inlineReading = player.getByRole('region', { name: 'The Word Became Flesh passage' })
    fireEvent.wheel(inlineReading, { deltaY: 100 })
    inlineReading.scrollTop = 100
    const cancellations = vi.mocked(speech.synthesis.cancel).mock.calls.length
    await user.click(player.getByRole('button', { name: 'Full screen' }))
    const modal = within(screen.getByRole('dialog', { name: 'The Word Became Flesh full-screen passage' }))
    expect(speech.synthesis.cancel).toHaveBeenCalledTimes(cancellations)
    expect(modal.queryByRole('button', { name: 'Pause playlist' })).not.toBeInTheDocument()
    const reading = modal.getByRole('region', { name: 'The Word Became Flesh passage' })
    const follow = modal.getByRole('button', { name: 'Follow playback' })
    expect(reading.scrollTop).toBe(100)
    expect(follow).toHaveAttribute('aria-pressed', 'false')
    await user.click(follow)
    expect(follow).toHaveAttribute('aria-pressed', 'true')
    fireEvent.wheel(reading, { deltaY: 100 })
    expect(follow).toHaveAttribute('aria-pressed', 'false')
    await user.click(follow)
    expect(follow).toHaveAttribute('aria-pressed', 'true')
    await user.click(modal.getByRole('button', { name: 'Play John 1:6' }))
    act(() => lastUtterance(speech.synthesis).onstart?.())
    expect(modal.getByRole('button', { name: 'Play John 1:6' })).toHaveAttribute('aria-current', 'true')
    fireEvent.wheel(reading, { deltaY: 100 })
    reading.scrollTop = 130
    const cancellationsBeforeClose = vi.mocked(speech.synthesis.cancel).mock.calls.length
    await user.click(modal.getByRole('button', { name: 'Exit full screen' }))
    expect(screen.queryByRole('dialog', { name: 'The Word Became Flesh full-screen passage' })).not.toBeInTheDocument()
    expect(player.getByRole('region', { name: 'The Word Became Flesh passage' }).scrollTop).toBe(130)
    expect(player.getByRole('button', { name: 'Full screen' })).toHaveFocus()
    expect(player.getByRole('button', { name: 'Pause playlist' })).toBeVisible()
    expect(speech.synthesis.cancel).toHaveBeenCalledTimes(cancellationsBeforeClose)

    await user.click(player.getByRole('button', { name: 'Full screen' }))
    fireEvent(screen.getByRole('dialog', { name: 'The Word Became Flesh full-screen passage' }), new Event('cancel', { bubbles: true, cancelable: true }))
    expect(screen.queryByRole('dialog', { name: 'The Word Became Flesh full-screen passage' })).not.toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Verse Player' })).toBeInTheDocument()
  })

  it('plays the supplied Psalm 139 collection through its final verse and Amen', async () => {
    renderApp('/verses')
    const collection = studyCollections.find((item) => item.id === 'psalm-139')
    if (!collection?.passage) throw new Error('Expected the Psalm 139 collection.')
    await user.click(screen.getByRole('button', { name: 'Play Known, Loved, and Never Alone' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Verse Player' }))
    const reading = within(dialog.getByRole('region', { name: 'Known, Loved, and Never Alone passage' }))
    expect(reading.getAllByRole('button')).toHaveLength(24)
    expect(reading.getByText(collection.passage.heading!)).toBeVisible()
    expect(reading.getByText(collection.passage.superscription!)).toBeVisible()
    expect(dialog.getByText(/NASB 1995 Scripture text/)).toBeVisible()

    await user.click(reading.getByRole('button', { name: 'Play Psalm 139:11' }))
    expect(lastUtterance(speech.synthesis).text).toBe(collection.passage.verses[10].text.replace('[g]', ''))
    await user.click(reading.getByRole('button', { name: 'Play Psalm 139:24' }))
    expect(lastUtterance(speech.synthesis).text).toBe(collection.passage.verses[23].text)
    act(() => lastUtterance(speech.synthesis).onend?.())
    expect(lastUtterance(speech.synthesis).text).toBe('Amen')
  })

  it('plays the supplied Romans 8 collection through its final verse and Amen', async () => {
    renderApp('/verses')
    const collection = studyCollections.find((item) => item.id === 'romans-8')
    if (!collection?.passage) throw new Error('Expected the Romans 8 collection.')
    await user.click(screen.getByRole('button', { name: 'Play Life in the Spirit, Hope in Christ' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Verse Player' }))
    const reading = within(dialog.getByRole('region', { name: 'Life in the Spirit, Hope in Christ passage' }))
    expect(collection.passage.verses.map((verse) => verse.number)).toEqual(Array.from({ length: 39 }, (_, index) => index + 1))
    expect(reading.getAllByRole('button')).toHaveLength(39)
    expect(reading.getByText('Deliverance from Bondage')).toBeVisible()
    expect(dialog.getByText(/NASB 1995 Scripture text/)).toBeVisible()
    await user.click(reading.getByRole('button', { name: 'Play Romans 8:38' }))
    expect(lastUtterance(speech.synthesis).text).toBe(collection.passage.verses[37].text)
    act(() => lastUtterance(speech.synthesis).onend?.())
    expect(lastUtterance(speech.synthesis).text).toBe(collection.passage.verses[38].text)
    act(() => lastUtterance(speech.synthesis).onend?.())
    expect(lastUtterance(speech.synthesis).text).toBe('Amen')
  })

  it('pauses and resumes the current collection from its card', async () => {
    renderApp('/verses')
    await user.click(screen.getByRole('button', { name: 'Play Seek His Kingdom. Trust His Care.' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Verse Player' }))
    await user.click(dialog.getByRole('button', { name: 'Close player' }))
    await user.click(screen.getByRole('button', { name: 'Pause Seek His Kingdom. Trust His Care.' }))
    expect(speech.synthesis.pause).toHaveBeenCalledOnce()
    await user.click(screen.getByRole('button', { name: 'Play Seek His Kingdom. Trust His Care.' }))
    expect(speech.synthesis.resume).toHaveBeenCalledOnce()
  })

  it('searches and sorts the weekly schedule without changing level filters', async () => {
    renderApp('/verses')
    await user.click(screen.getByRole('button', { name: 'View 2027 Weekly Verses' }))
    await user.click(screen.getByRole('button', { name: 'Young Children' }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sort by' }), 'week-descending')
    const list = screen.getByRole('list')
    expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent('Week 4')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sort by' }), 'command-first')
    expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent('Command')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sort by' }), 'promise-first')
    expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent('Promise')
    await user.type(screen.getByRole('searchbox', { name: 'Search verses' }), 'Acts 2:20')
    expect(within(list).getAllByRole('listitem')).toHaveLength(1)
    expect(within(list).getByRole('heading', { name: 'Acts 2:20, NASB' })).toBeVisible()
    await user.clear(screen.getByRole('searchbox', { name: 'Search verses' }))
    await user.type(screen.getByRole('searchbox', { name: 'Search verses' }), 'not-a-verse')
    expect(screen.getByText('No verses match your search and filter.')).toBeVisible()
  })

  it('filters by type or level with synchronized controls and plays the filtered queue', async () => {
    const verses = [
      { ...weeklySchedule[0], id: 'promise-1', reference: 'Promise one', audience: 'Adults & Youth', type: 'Promise', week: 1 },
      { ...weeklySchedule[0], id: 'command', reference: 'Command one', audience: 'Young Children', type: 'Command', week: 2 },
      { ...weeklySchedule[0], id: 'promise-2', reference: 'Promise two', audience: 'Young Children', type: 'Promise', week: 3 },
    ]
    const onPlay = vi.fn()
    const onPrewarm = vi.fn()
    render(<WeeklyAlbum year={2026} verses={verses} onBack={vi.fn()} onPlay={onPlay} onPrewarm={onPrewarm}
      onTogglePlayback={vi.fn()} activeAlbumYear={null} isPaused={false} playingId={null} isPlaying={false}
      canPlay isShuffle={false} isLoop={false} onToggleShuffle={vi.fn()} onToggleLoop={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: 'Young Children' }))
    await user.click(screen.getByRole('button', { name: 'Promises' }))
    expect(screen.getByRole('combobox', { name: 'Filter verses', hidden: true })).toHaveValue('Promises')
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(screen.queryByRole('heading', { name: 'Command one' })).not.toBeInTheDocument()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sort by' }), 'week-descending')
    await user.click(screen.getByRole('button', { name: 'Play Promise two, week 3, Young Children' }))
    expect(onPlay).toHaveBeenLastCalledWith(verses[2], [verses[2], verses[0]])

    fireEvent.change(screen.getByRole('combobox', { name: 'Filter verses', hidden: true }), { target: { value: 'Commands' } })
    expect(screen.getByRole('button', { name: 'Commands' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(screen.getByRole('heading', { name: 'Command one' })).toBeVisible()
    await user.type(screen.getByRole('searchbox', { name: 'Search verses' }), 'Promise')
    expect(screen.getByText('No verses match your search and filter.')).toBeVisible()
    expect(onPrewarm).toHaveBeenLastCalledWith(null)
    await user.click(screen.getByRole('button', { name: 'Play all' }))
    expect(onPlay).toHaveBeenLastCalledWith(verses[0], verses, true)
  })

  it('searches the supplied weekly verse text', async () => {
    const first = weeklySchedule.find((verse) => verse.year === 2027 && verse.week === 1 && verse.audience === 'Adults & Youth')
    if (!first) throw new Error('Expected the first 2027 adult verse in the schedule.')
    renderApp('/verses')
    await user.click(screen.getByRole('button', { name: 'View 2027 Weekly Verses' }))
    await user.type(screen.getByRole('searchbox', { name: 'Search verses' }), first.text.slice(0, 25))
    expect(screen.getByRole('heading', { name: first.reference })).toBeVisible()
    expect(screen.getByText(first.text)).toBeVisible()
  })

  it('lets weekly cards expand and collapse the abbreviated copyright notice', () => {
    const { rerender } = render(<WeeklyCardAttribution reference="John 3:16, NASB" />)
    const toggle = screen.getByText('NASB 1995 ...')
    const notice = toggle.parentElement?.querySelector('small')
    expect(notice).toBeInTheDocument()
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(notice).toHaveClass('is-expanded')
    expect(notice).toHaveTextContent('All rights reserved.')
    expect(within(notice!).getByRole('link', { name: 'The Lockman Foundation' })).toHaveAttribute('href', 'https://www.lockman.org/')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(notice).not.toHaveClass('is-expanded')
    rerender(<WeeklyCardAttribution reference="John 3:16, WEB" />)
    expect(screen.queryByText('NASB 1995 ...')).not.toBeInTheDocument()
  })

  it('plays and pauses the featured weekly card without queuing other verses', async () => {
    renderApp('/verses')
    const card = screen.getByRole('article')
    const reference = within(card).getByRole('heading', { level: 2 }).textContent
    const excerpt = card.querySelector('.weekly-card-excerpt')?.textContent
    const verse = weeklySchedule.find((item) => item.reference === reference && item.text === excerpt)
    if (!verse) throw new Error('Expected the featured verse in the weekly schedule.')
    const label = `${verse.reference}, week ${verse.week}, ${verse.audience}`
    await user.click(within(card).getByRole('button', { name: `Play ${label}` }))
    expect(lastUtterance(speech.synthesis).text).toContain(verse.text)
    expect(readStoredScriptures()).toEqual([])
    await user.click(within(card).getByRole('button', { name: `Pause ${label}` }))
    expect(speech.synthesis.pause).toHaveBeenCalled()
    await user.click(within(card).getByRole('button', { name: `Play ${label}` }))
    expect(speech.synthesis.resume).toHaveBeenCalled()
    const calls = speech.synthesis.speak.mock.calls.length
    act(() => lastUtterance(speech.synthesis).onend?.())
    expect(speech.synthesis.speak).toHaveBeenCalledTimes(calls)
    expect(within(card).getByRole('button', { name: `Play ${label}` })).toBeInTheDocument()
  })

  it('plays weekly excerpts in the persistent player without saving them to the library', async () => {
    const first = weeklySchedule.find((verse) => verse.year === 2027 && verse.week === 1 && verse.audience === 'Adults & Youth')
    if (!first) throw new Error('Expected the first 2027 adult verse in the schedule.')
    renderApp('/verses')
    await user.click(screen.getByRole('button', { name: 'View 2027 Weekly Verses' }))
    await user.click(screen.getByRole('button', { name: `Play ${first.reference}, week 1, Adults & Youth` }))
    expect(lastUtterance(speech.synthesis).text).toBe(`Deuteronomy chapter 30 verse 11. ${first.text}`)
    expect(lastUtterance(speech.synthesis).voice).toBeNull()
    const dock = screen.getByRole('region', { name: 'Verse playlist player' })
    expect(dock).toBeVisible()
    expect(within(dock).getByText('Adults & Youth · Jan 3, 2027')).toBeVisible()
    expect(readStoredScriptures()).toEqual([])
    await user.click(screen.getByRole('button', { name: `Pause ${first.reference}, week 1, Adults & Youth` }))
    expect(speech.synthesis.pause).toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: `Play ${first.reference}, week 1, Adults & Youth` }))
    expect(speech.synthesis.resume).toHaveBeenCalled()
    await user.click(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('link', { name: 'My Treasures' }))
    expect(screen.getByRole('heading', { name: 'My Treasures' })).toBeVisible()
    expect(screen.getByText('Playing 2027 Weekly Verses')).toBeInTheDocument()
    await user.click(within(screen.getByRole('region', { name: 'Verse playlist player' })).getByRole('button', { name: 'Next verse' }))
    expect(lastUtterance(speech.synthesis).text).toContain('Acts chapter 2 verse 19')
    expect(within(dock).getByText('Young Children · Jan 3, 2027')).toBeVisible()
    const expanded = await openPlayer(user)
    expect(within(expanded).getByText('Young Children · Jan 3, 2027')).toBeVisible()
    expect(expanded).toHaveTextContent('All rights reserved.')
    expect(within(expanded).getByRole('link', { name: 'The Lockman Foundation' })).toHaveAttribute('href', 'https://www.lockman.org/')
    expect(readStoredScriptures()).toEqual([])
  })

  it('listens to a chosen practice verse through the shared player without changing the library', async () => {
    const savedVerse = makeScripture()
    seedLibrary([savedVerse])
    renderApp('/practice')
    await user.click(screen.getByRole('button', { name: /From My Treasures/ }))
    await user.click(screen.getByRole('checkbox', { name: /Psalm 23:1/ }))
    await user.click(screen.getByRole('button', { name: 'Practice 1 verse' }))
    await user.click(screen.getByRole('button', { name: /Listen to verse/ }))
    expect(lastUtterance(speech.synthesis).text).toBe('Psalm chapter 23 verse 1. The Lord is my shepherd.')
    expect(screen.getByRole('region', { name: 'Verse playlist player' })).toBeVisible()
    expect(readStoredScriptures()).toEqual([savedVerse])
  })

  it('shares album shuffle and loop settings with the player and loops the current queue', async () => {
    renderApp('/verses')
    await user.click(screen.getByRole('button', { name: 'View 2027 Weekly Verses' }))
    await user.click(screen.getByRole('button', { name: 'Shuffle album' }))
    await user.click(screen.getByRole('button', { name: 'Loop album' }))
    expect(screen.getByRole('button', { name: 'Shuffle album' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Loop album' })).toHaveAttribute('aria-pressed', 'true')
    await user.type(screen.getByRole('searchbox', { name: 'Search verses' }), 'Acts 2:19')
    await user.click(screen.getByRole('button', { name: 'Play Acts 2:19, NASB, week 1, Young Children' }))
    const dock = screen.getByRole('region', { name: 'Verse playlist player' })
    expect(within(dock).getByRole('button', { name: 'Shuffle verses' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(dock).getByRole('button', { name: 'Repeat playlist' })).toHaveAttribute('aria-pressed', 'true')
    const calls = speech.synthesis.speak.mock.calls.length
    act(() => lastUtterance(speech.synthesis).onend?.())
    expect(speech.synthesis.speak).toHaveBeenCalledTimes(calls + 1)
    expect(lastUtterance(speech.synthesis).text).toContain('Acts chapter 2 verse 19.')
    await user.click(within(dock).getByRole('button', { name: 'Repeat playlist' }))
    expect(screen.getByRole('button', { name: 'Loop album' })).toHaveAttribute('aria-pressed', 'false')
    act(() => lastUtterance(speech.synthesis).onend?.())
    expect(within(dock).getByText('Ready')).toBeInTheDocument()
  })

  it('reshuffles the weekly queue when shuffle is enabled during playback', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    renderApp('/verses')
    await user.click(screen.getByRole('button', { name: 'View 2027 Weekly Verses' }))
    await user.click(screen.getByRole('button', { name: 'Young Children' }))
    await user.click(screen.getByRole('button', { name: 'Play Acts 2:19, NASB, week 1, Young Children' }))
    await user.click(screen.getByRole('button', { name: 'Shuffle album' }))
    const dock = screen.getByRole('region', { name: 'Verse playlist player' })
    await user.click(within(dock).getByRole('button', { name: 'Next verse' }))
    expect(lastUtterance(speech.synthesis).text).toContain('Acts chapter 2 verse 21.')
    expect(within(dock).getByText('Young Children · Jan 17, 2027')).toBeVisible()
  })

  it('plays all verses in an album even when a level and search are active', async () => {
    const first = weeklySchedule.find((verse) => verse.year === 2027 && verse.week === 1 && verse.audience === 'Adults & Youth')
    if (!first) throw new Error('Expected the first 2027 adult verse in the schedule.')
    renderApp('/verses')
    await user.click(screen.getByRole('button', { name: 'View 2027 Weekly Verses' }))
    await user.click(screen.getByRole('button', { name: 'Young Children' }))
    await user.type(screen.getByRole('searchbox', { name: 'Search verses' }), 'not-a-verse')
    await user.click(screen.getByRole('button', { name: 'Play all' }))
    expect(lastUtterance(speech.synthesis).text).toBe(`Deuteronomy chapter 30 verse 11. ${first.text}`)
    expect(lastUtterance(speech.synthesis).voice).toBeNull()
    const player = screen.getByRole('region', { name: 'Verse playlist player' })
    expect(within(player).getByText('Now playing')).toBeVisible()
    const calls = speech.synthesis.speak.mock.calls.length
    await user.click(screen.getByRole('button', { name: 'Stop playing' }))
    expect(speech.synthesis.pause).toHaveBeenCalled()
    expect(within(player).getByText('Playback paused')).toBeVisible()
    expect(within(player).queryByText('Now playing')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Resume playing' }))
    expect(speech.synthesis.resume).toHaveBeenCalled()
    expect(speech.synthesis.speak).toHaveBeenCalledTimes(calls)
    expect(within(player).getByText('Verse 1 of 79')).toBeInTheDocument()
    await user.click(within(player).getByRole('button', { name: 'Next verse' }))
    expect(lastUtterance(speech.synthesis).text).toContain('Acts chapter 2 verse 19.')
    await user.click(within(player).getByRole('button', { name: 'Pause playlist' }))
    expect(screen.getByRole('button', { name: 'Resume playing' })).toBeVisible()
    await user.click(within(player).getByRole('button', { name: 'Resume playlist' }))
    expect(screen.getByRole('button', { name: 'Stop playing' })).toBeVisible()
    expect(within(player).getByText('Verse 2 of 79')).toBeInTheDocument()
    expect(readStoredScriptures()).toEqual([])
  })

  it('keeps full-album controls separate from individual queues', async () => {
    renderApp('/verses')
    await user.click(screen.getByRole('button', { name: 'View 2027 Weekly Verses' }))
    await user.click(screen.getByRole('button', { name: 'Play all' }))
    await user.click(screen.getByRole('button', { name: /Study Verses/ }))
    await user.click(screen.getByRole('button', { name: 'View 2027 Weekly Verses' }))
    expect(screen.getByRole('button', { name: 'Stop playing' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Play Acts 2:19, NASB, week 1, Young Children' }))
    expect(screen.getByRole('button', { name: 'Play all' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Play all' }))
    expect(screen.getByRole('button', { name: 'Stop playing' })).toBeVisible()
    act(() => {
      for (let index = 0; index < 79; index += 1) lastUtterance(speech.synthesis).onend?.()
    })
    expect(screen.getByRole('button', { name: 'Play all' })).toBeVisible()
    expect(within(screen.getByRole('region', { name: 'Verse playlist player' })).getByText('Ready to play')).toBeVisible()
  })

  it.each([
    ['/', 'Welcome to VerseAbide', 'Home'],
    ['/verses', 'Church Scripture Memory', 'Study Verses'],
    ['/my-verses', 'My Treasures', 'My Treasures'],
    ['/practice', 'Practice & Recall', 'Practice'],
    ['/reference', 'Reference', 'Reference'],
  ])('opens %s directly', (path, heading, label) => {
    renderApp(path)
    expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument()
    expect(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('link', { name: label })).toHaveAttribute('aria-current', 'page')
  })

  it('supports direct destinations and browser back and forward', async () => {
    seedLibrary([makeScripture()])
    renderApp('/reference')
    const navigation = screen.getByRole('navigation', { name: 'Main navigation' })
    const indicator = navigation.querySelector('.mobile-nav-indicator')
    expect(indicator).toHaveStyle({ transform: 'translateX(400%)' })
    expect(within(navigation).getByRole('link', { name: 'Reference' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('heading', { name: 'Reference' })).toBeInTheDocument()
    await user.click(within(navigation).getByRole('link', { name: 'Study Verses' }))
    expect(window.location.pathname).toBe('/verses')
    expect(indicator).toHaveStyle({ transform: 'translateX(100%)' })
    expect(screen.getByRole('heading', { name: 'Church Scripture Memory' })).toBeInTheDocument()
    await user.click(within(navigation).getByRole('link', { name: 'Practice' }))
    expect(screen.getByRole('heading', { name: 'Practice & Recall' })).toBeInTheDocument()
    act(() => window.history.back())
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Church Scripture Memory' })).toBeInTheDocument())
    expect(indicator).toHaveStyle({ transform: 'translateX(100%)' })
    act(() => window.history.forward())
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Practice & Recall' })).toBeInTheDocument())
    expect(indicator).toHaveStyle({ transform: 'translateX(300%)' })
    await user.click(within(navigation).getByRole('link', { name: 'Home' }))
    expect(screen.getByRole('heading', { name: 'Three truths for a life with God’s Word' })).toBeInTheDocument()
    expect(screen.queryByRole('complementary', { name: 'Your scripture library' })).not.toBeInTheDocument()
    await user.click(within(navigation).getByRole('link', { name: 'My Treasures' }))
    expect(screen.getByRole('heading', { name: 'My Treasures', level: 1 })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Browse all topics/ }))
    expect(screen.getByRole('heading', { name: 'All folders' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Psalm 23:1' })).not.toBeInTheDocument()
  })

  it.each([
    ['Home', 'Welcome to VerseAbide'],
    ['Study Verses', 'Church Scripture Memory'],
    ['My Treasures', 'My Treasures'],
    ['Practice', 'Practice & Recall'],
    ['Settings', 'Settings'],
  ])('opens %s at the top when leaving Reference', async (destination, heading) => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1)
    renderApp('/reference')
    await user.click(screen.getByRole('link', { name: new RegExp(`^${destination}$`) }))
    expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument()
    expect(scrollTo).toHaveBeenCalledOnce()
    expect(scrollTo).toHaveBeenCalledWith(0, 0)
  })

  it('still opens the destination at the top on mobile', async () => {
    useMobileViewport()
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    renderApp('/reference')
    await user.click(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('link', { name: 'Practice' }))
    expect(screen.getByRole('heading', { name: 'Practice & Recall' })).toBeInTheDocument()
    expect(scrollTo).toHaveBeenCalledWith(0, 0)
  })

  it('restores the browser scroll restoration setting after the mobile app unmounts', () => {
    useMobileViewport()
    const previous = window.history.scrollRestoration
    window.history.scrollRestoration = 'auto'
    try {
      const app = renderApp('/')
      expect(window.history.scrollRestoration).toBe('manual')
      app.unmount()
      expect(window.history.scrollRestoration).toBe('auto')
    } finally {
      window.history.scrollRestoration = previous
    }
  })

  it('resets the page position when navigating between non-Reference pages on mobile', async () => {
    useMobileViewport()
    let scrollY = 0
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => scrollY)
    vi.mocked(window.scrollTo).mockImplementation((x, y) => {
      if (typeof x === 'number' && typeof y === 'number') scrollY = y
    })
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1)
    renderApp('/')
    const navigation = within(screen.getByRole('navigation', { name: 'Main navigation' }))
    scrollY = 600
    await user.click(navigation.getByRole('link', { name: 'Study Verses' }))
    expect(scrollY).toBe(0)
    scrollY = 500
    await user.click(navigation.getByRole('link', { name: 'Practice' }))
    expect(scrollY).toBe(0)
    scrollY = 400
    act(() => window.history.back())
    await waitFor(() => expect(window.location.pathname).toBe('/verses'))
    expect(scrollY).toBe(0)
  })

  it('opens Reference at the top on mobile instead of restoring its previous page position', async () => {
    useMobileViewport()
    mockReferenceProvider()
    let scrollY = 0
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => scrollY)
    vi.mocked(window.scrollTo).mockImplementation((x, y) => {
      if (typeof x === 'number' && typeof y === 'number') scrollY = y
    })
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1)
    renderApp('/reference')
    await screen.findByRole('heading', { name: 'John 15' })
    scrollY = 850
    await user.click(screen.getByRole('link', { name: 'Home' }))
    expect(scrollY).toBe(0)
    scrollY = 300
    act(() => window.history.back())
    await waitFor(() => expect(screen.getByRole('heading', { name: 'John 15' })).toBeInTheDocument())
    expect(scrollY).toBe(0)
  })

  it('scrolls to the top when browser history leaves Reference', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    let frame: FrameRequestCallback | undefined
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frame = callback
      return 1
    })
    renderApp('/my-verses')
    await user.click(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('link', { name: 'Reference' }))
    expect(scrollTo).not.toHaveBeenCalled()
    act(() => window.history.back())
    await waitFor(() => expect(screen.getByRole('heading', { name: 'My Treasures' })).toBeInTheDocument())
    expect(scrollTo).toHaveBeenCalledWith(0, 0)
    scrollTo.mockClear()
    act(() => frame?.(0))
    expect(scrollTo).toHaveBeenCalledWith(0, 0)
  })

  it('resumes Reference when navigating back and still resets the destination when leaving', async () => {
    mockReferenceProvider()
    let scrollY = 0
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => scrollY)
    vi.mocked(window.scrollTo).mockImplementation((x, y) => {
      if (typeof x === 'number' && typeof y === 'number') scrollY = y
    })
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1)
    renderApp('/reference')
    await screen.findByRole('heading', { name: 'John 15' })
    scrollY = 850
    await user.click(screen.getByRole('link', { name: 'Home' }))
    expect(scrollY).toBe(0)
    expect(screen.queryByRole('heading', { name: 'John 15' })).not.toBeInTheDocument()
    scrollY = 300
    act(() => window.history.back())
    await waitFor(() => expect(screen.getByRole('heading', { name: 'John 15' })).toBeInTheDocument())
    expect(scrollY).toBe(850)
    expect(localBible.fetchBibleChapter).toHaveBeenCalledTimes(1)
    act(() => window.history.forward())
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Welcome to VerseAbide' })).toBeInTheDocument())
    expect(scrollY).toBe(0)
    expect(screen.queryByText('Made for slow mornings and steady hearts.')).not.toBeInTheDocument()
  })

  it('opens the current passage in Reference without stopping playback', async () => {
    mockReferenceProvider()
    seedLibrary([
      makeScripture({ reference: 'John 15:2', translation: 'NASB' }),
      makeScripture({ id: 'verse-2', reference: 'Romans 8:28', translation: 'NLT' }),
    ])
    renderApp('/my-verses')
    await user.click(screen.getByRole('button', { name: 'Play verses' }))
    const cancellations = speech.synthesis.cancel.mock.calls.length
    const dialog = await openPlayer(user)
    await user.click(within(dialog).getByRole('button', { name: 'Go to reference' }))
    expect(window.location.pathname).toBe('/reference')
    expect(await screen.findByRole('heading', { name: 'John 15' })).toBeInTheDocument()
    expect(screen.getByText('John 15 · WEB')).toBeInTheDocument()
    expect(screen.getByText('NASB is not available in Reference. Showing WEB instead.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Highlight verse 2:/ })).toHaveAttribute('data-reference-target', 'true')
    expect(speech.synthesis.cancel).toHaveBeenCalledTimes(cancellations)
    expect(screen.getByRole('button', { name: 'Pause playlist' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'My Treasures' }))
    await user.click(screen.getByRole('button', { name: 'Next verse' }))
    const afterNext = speech.synthesis.cancel.mock.calls.length
    const nextDialog = await openPlayer(user)
    await user.click(within(nextDialog).getByRole('button', { name: 'Go to reference' }))
    expect(await screen.findByRole('heading', { name: 'Romans 8' })).toBeInTheDocument()
    expect(screen.getByText('Romans 8 · WEB')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Highlight verse 28:/ })).toHaveAttribute('data-reference-target', 'true')
    expect(speech.synthesis.cancel).toHaveBeenCalledTimes(afterNext)
    await user.click(screen.getByRole('link', { name: 'Home' }))
    await user.click(screen.getByRole('link', { name: 'Reference' }))
    expect(screen.getByRole('heading', { name: 'Romans 8' })).toBeInTheDocument()
    expect(screen.getByText('Romans 8 · WEB')).toBeInTheDocument()
  })

  it('preserves direct verse navigation to Reference on mobile', async () => {
    useMobileViewport()
    mockReferenceProvider()
    seedLibrary([makeScripture({ reference: 'John 15:2', translation: 'NASB' })])
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    renderApp()
    const dialog = await openPlayer(user)
    scrollTo.mockClear()
    await user.click(within(dialog).getByRole('button', { name: 'Go to reference' }))
    expect(await screen.findByRole('button', { name: /^Highlight verse 2:/ })).toHaveAttribute('data-reference-target', 'true')
    expect(scrollTo).not.toHaveBeenCalled()
  })

  it('opens the full verse for excerpt labels and explains an unsupported translation', async () => {
    mockReferenceProvider()
    seedLibrary([makeScripture({ reference: '1 Corinthians 13:4 (b)', translation: 'ESV' })])
    renderApp('/my-verses')
    const dialog = await openPlayer(user)
    await user.click(within(dialog).getByRole('button', { name: 'Go to reference' }))
    expect(await screen.findByRole('heading', { name: '1 Corinthians 13' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Highlight verse 4:/ })).toHaveAttribute('data-reference-target', 'true')
    expect(screen.getByText('ESV is not available in Reference. Showing WEB instead.')).toBeInTheDocument()
  })

  it('returns from Reference using browser history', async () => {
    seedLibrary([makeScripture()])
    renderApp('/my-verses')
    await user.click(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('link', { name: 'Reference' }))
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument()
    window.history.back()
    await waitFor(() => expect(window.location.pathname).toBe('/my-verses'))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'My Treasures', level: 1 })).toBeInTheDocument())
  })

  it('uses the shared appearance preference from reader settings', async () => {
    renderApp('/reference')
    await user.click(screen.getByRole('button', { name: 'Reader settings' }))
    await user.selectOptions(screen.getByLabelText('Select theme'), 'dark')
    await waitFor(() => expect(document.documentElement).toHaveAttribute('data-theme', 'dark'))
    expect(window.localStorage.getItem(THEME_KEY)).toBe('dark')
  })

  it('explains when a custom player reference cannot be opened', async () => {
    seedLibrary([makeScripture({ reference: 'My personal note', translation: 'Custom' })])
    renderApp('/my-verses')
    const dialog = await openPlayer(user)
    await user.click(within(dialog).getByRole('button', { name: 'Go to reference' }))
    expect(window.location.pathname).toBe('/my-verses')
    expect(within(dialog).getByText(/could not be recognized/)).toBeInTheDocument()
  })

  it('opens settings from a destination and returns without adding a history entry', async () => {
    renderApp('/reference')
    expect(screen.getByText('The whole Bible to read, explore, and study.')).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Settings' }))
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', '/reference')
    await user.click(screen.getByRole('link', { name: 'Back' }))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Reference' })).toBeInTheDocument())
    act(() => window.history.forward())
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument())
  })

  it('returns home when settings is opened directly', async () => {
    renderApp('/settings')
    expect(screen.queryByRole('heading', { name: 'Page not found' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', '/')
    await user.click(screen.getByRole('link', { name: 'Back' }))
    expect(screen.getByRole('heading', { name: 'Welcome to VerseAbide' })).toBeInTheDocument()
  })

  it('opens playback controls directly from settings and returns focus', async () => {
    seedLibrary([makeScripture()])
    renderApp()
    await user.click(screen.getByRole('link', { name: 'Settings' }))
    const opener = screen.getByRole('button', { name: 'Open playback and audio settings' })
    await user.click(opener)
    const dialog = screen.getByRole('dialog', { name: 'Player Settings' })
    expect(screen.queryByRole('dialog', { name: 'Verse Player', hidden: true })).not.toBeInTheDocument()
    expect(within(dialog).getByRole('slider', { name: /Playback Speed/ })).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Go to reference' })).not.toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Player Settings' })).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
    expect(screen.queryByRole('heading', { name: 'Practice & Recordings' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Practice & Recordings' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Recording Storage/ })).not.toBeInTheDocument()
  })

  it('opens and saves playback controls without a verse in the library', async () => {
    renderApp('/settings')
    const opener = screen.getByRole('button', { name: 'Open playback and audio settings' })
    await user.click(opener)
    const dialog = screen.getByRole('dialog', { name: 'Player Settings' })
    fireEvent.change(within(dialog).getByRole('slider', { name: /Playback Speed/ }), { target: { value: '1.5' } })
    expect(window.localStorage.getItem('verseabide.playback-speed.v1')).toBe('1.5')
    await user.click(within(dialog).getByRole('button', { name: 'Close player settings' }))
    expect(opener).toHaveFocus()
  })

  it('opens the About guide and returns focus when it is dismissed', async () => {
    renderApp('/settings')
    const opener = screen.getByRole('button', { name: /About VerseAbide/ })
    await user.click(opener)
    const dialog = screen.getByRole('dialog', { name: 'About VerseAbide' })
    expect(within(dialog).getByRole('heading', { name: 'How to use VerseAbide' })).toBeInTheDocument()
    expect(within(dialog).getByText(/2027 weekly collection/)).toBeInTheDocument()
    expect(within(dialog).getByText(/review translation usage and restrictions/)).toBeInTheDocument()
    expect(within(dialog).getByText(/Practice recordings expire after 30 days/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('dialog', { name: 'About VerseAbide' })).not.toBeInTheDocument()
    expect(opener).toHaveFocus()

    await user.click(opener)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'About VerseAbide' })).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
  })

  it('shows estimated browser and folder storage and restores focus', async () => {
    seedLibrary(
      [makeScripture({ id: 'folder-verse', folderId: 'faith' })],
      [{ id: 'faith', name: 'Faith' }],
    )
    vi.stubGlobal('navigator', {
      userAgent: navigator.userAgent,
      platform: navigator.platform,
      maxTouchPoints: navigator.maxTouchPoints,
      storage: { estimate: vi.fn().mockResolvedValue({ usage: 2048, quota: 8192 }) },
    })
    vi.stubGlobal('caches', {
      keys: vi.fn().mockResolvedValue(['verseabide-kokoro-bundle-v1']),
      open: vi.fn().mockResolvedValue({
        keys: vi.fn().mockResolvedValue(['model']),
        match: vi.fn().mockResolvedValue(new Response('model data')),
      }),
    })
    renderApp('/settings')
    await user.click(screen.getByRole('button', { name: 'Data & Sync' }))
    expect(screen.queryByRole('heading', { name: 'Stored on this device' })).not.toBeInTheDocument()
    const opener = screen.getByRole('button', { name: 'View storage usage' })
    expect(opener).toHaveTextContent('Storage usage')
    expect(opener.querySelector('.settings-chevron')).toBeInTheDocument()
    await user.click(opener)
    const dialog = screen.getByRole('dialog', { name: 'Storage usage' })
    expect(await within(dialog).findByText('2.0 KiB used')).toBeInTheDocument()
    expect(within(dialog).getByText('Estimated browser quota: 8.0 KiB.')).toBeInTheDocument()
    expect(within(dialog).getByRole('progressbar', { name: 'Browser storage usage' })).toHaveAttribute('aria-valuenow', '2048')
    expect(await within(dialog).findByText('10 B of cached response data')).toBeInTheDocument()
    expect(within(dialog).getByRole('progressbar', { name: 'AI cache share of browser estimate' })).toHaveAttribute('aria-valuenow', '10')
    expect(within(dialog).getByText(/Data is stored in this browser on this device and does not sync/)).toBeInTheDocument()
    expect(await within(dialog).findByText('Faith')).toBeInTheDocument()
    expect(within(dialog).getByRole('progressbar', { name: 'Faith share of estimated library storage' })).toBeInTheDocument()
    expect(within(dialog).getByText('Weekly verses')).toBeInTheDocument()
    expect(within(dialog).getByText('Collections')).toBeInTheDocument()
    expect(within(dialog).getByText(/1 verse · Data/)).toBeInTheDocument()
    expect(within(dialog).getByText(/may not add up to the site estimate/)).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Storage usage' })).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
  })

  it('reports an unavailable browser storage estimate', async () => {
    vi.stubGlobal('navigator', {
      userAgent: navigator.userAgent,
      platform: navigator.platform,
      maxTouchPoints: navigator.maxTouchPoints,
      storage: { estimate: vi.fn().mockRejectedValue(new Error('Estimate failed')) },
    })
    renderApp('/settings')
    await user.click(screen.getByRole('button', { name: 'View storage usage' }))
    expect(await screen.findByText('Estimate failed')).toBeInTheDocument()
  })

  it('shows translation usage, partial counts, and restores focus after dismissal', async () => {
    seedLibrary([
      makeScripture({ id: 'esv-1', reference: 'John 3:16-17' }),
      makeScripture({ id: 'esv-2', reference: 'John 3:17', translation: ' esv ' }),
      makeScripture({ id: 'esv-3', reference: 'not a reference' }),
      makeScripture({ id: 'nasb-1', reference: 'John 3:16', translation: 'NASB' }),
      makeScripture({ id: 'nasb-2', reference: 'John 3:16', translation: 'NASB' }),
    ])
    renderApp('/settings')
    await user.click(screen.getByRole('button', { name: 'Translation Usage' }))
    const opener = screen.getByRole('button', { name: 'View translation usage' })
    expect(opener).toHaveTextContent('Translation usage')
    expect(opener.querySelector('.settings-chevron')).toBeInTheDocument()
    await user.click(opener)
    const dialog = screen.getByRole('dialog', { name: 'Translation usage' })
    expect(within(dialog).getByRole('progressbar', { name: 'ESV verse usage' })).toHaveAttribute('aria-valuetext', 'At least 3 of 500 verses')
    expect(within(dialog).getByRole('progressbar', { name: 'NASB verse usage' })).toHaveAttribute('aria-valuenow', String(countTranslationVerses([]).NASB.count + 1))
    expect(within(dialog).getByText(/Could not count: not a reference/)).toBeInTheDocument()
    expect(within(dialog).getByText(/outside the ESV gauge and storage check/)).toBeInTheDocument()
    expect(within(dialog).getAllByText(/Playback and recording are disabled/)).toHaveLength(3)

    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog', { name: 'Translation usage' })).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
    await user.click(opener)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Translation usage' })).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
  })

  it('retains the library search when leaving and returning', async () => {
    seedLibrary([makeScripture(), makeScripture({ id: 'verse-2', reference: 'John 3:16' })])
    renderApp('/my-verses')
    await user.type(screen.getByRole('searchbox', { name: 'Search verses, folders, and tags' }), 'John')
    const navigation = screen.getByRole('navigation', { name: 'Main navigation' })
    await user.click(within(navigation).getByRole('link', { name: 'Home' }))
    await user.click(within(navigation).getByRole('link', { name: 'My Treasures' }))
    expect(screen.getByRole('searchbox', { name: 'Search verses, folders, and tags' })).toHaveValue('John')
    expect(screen.getByRole('heading', { name: 'John 3:16' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Psalm 23:1' })).not.toBeInTheDocument()
  })

  it('keeps the player and its spoken queue active while navigating', async () => {
    seedLibrary([
      makeScripture(),
      makeScripture({ id: 'verse-2', reference: 'John 3:16' }),
    ])
    renderApp('/my-verses')
    const dock = screen.getByRole('region', { name: 'Verse playlist player' })
    await user.click(within(dock).getByRole('button', { name: 'Play verses' }))
    const cancels = speech.synthesis.cancel.mock.calls.length
    const navigation = screen.getByRole('navigation', { name: 'Main navigation' })
    await user.click(within(navigation).getByRole('link', { name: 'Study Verses' }))
    expect(screen.getByRole('region', { name: 'Verse playlist player' })).toBe(dock)
    expect(speech.synthesis.cancel).toHaveBeenCalledTimes(cancels)
    expect(within(dock).getByRole('button', { name: 'Pause playlist' })).toBeInTheDocument()
    await user.click(within(navigation).getByRole('link', { name: 'Home' }))
    expect(screen.getByRole('region', { name: 'Verse playlist player' })).toBe(dock)
    expect(speech.synthesis.cancel).toHaveBeenCalledTimes(cancels)
    await user.click(within(navigation).getByRole('link', { name: 'Reference' }))
    await user.click(screen.getByRole('link', { name: 'Settings' }))
    expect(screen.getByRole('region', { name: 'Verse playlist player' })).toBe(dock)
    expect(speech.synthesis.cancel).toHaveBeenCalledTimes(cancels)
    act(() => lastUtterance(speech.synthesis).onend?.())
    expect(lastUtterance(speech.synthesis).text).toContain('John chapter 3 verse 16')
    expect(within(dock).getByText('John 3:16')).toBeInTheDocument()
  })

  it('does not pause or recreate uploaded audio when navigating', async () => {
    seedLibrary([makeScripture({ audioId: 'verse-1' })])
    await saveVerseAudio('verse-1', new Blob(['recording'], { type: 'audio/mpeg' }))
    const audio = setupAudioPlayback()
    renderApp('/my-verses')
    const dock = screen.getByRole('region', { name: 'Verse playlist player' })
    await user.click(within(dock).getByRole('button', { name: 'Play verses' }))
    act(() => lastUtterance(speech.synthesis).onend?.())
    await waitFor(() => expect(audio.instances[0]?.src).toMatch(/^blob:/))
    await user.click(screen.getByRole('link', { name: 'Settings' }))
    expect(screen.getByRole('region', { name: 'Verse playlist player' })).toBe(dock)
    expect(audio.instances).toHaveLength(1)
    expect(audio.instances[0].pause).not.toHaveBeenCalled()
    expect(audio.url.revokeObjectURL).not.toHaveBeenCalled()
  })

  it('opens the add-verse modal from the library and closes it on Escape', async () => {
    seedLibrary([makeScripture()])
    renderApp()

    await user.click(screen.getByRole('button', { name: 'Add a verse' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add a verse' })
    fireEvent(dialog, new Event('cancel', { bubbles: false, cancelable: true }))

    expect(screen.queryByRole('dialog', { name: 'Add a verse' })).not.toBeInTheDocument()
  })

  it.each([
    ['malformed JSON', '{'],
    ['a non-array value', '{"verse":"invalid"}'],
    ['an invalid verse entry', '[{}]'],
  ])('reports unreadable saved scripture data for %s', (_description, value) => {
    window.localStorage.setItem(SCRIPTURES_KEY, value)
    renderApp()

    expect(
      screen.getByText(
        'Saved verses could not be read. Add a verse to start a fresh library.',
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'My Treasures' })).toBeInTheDocument()
  })

  it('reports unreadable saved folders and continues with an empty folder list', () => {
    seedLibrary([makeScripture()])
    window.localStorage.setItem(FOLDERS_KEY, '[{"id":1,"name":"Invalid"}]')
    renderApp()

    expect(
      screen.getByText(
        'Saved folders could not be read. You can create new folders to continue.',
      ),
    ).toBeInTheDocument()
    expect(screen.getByText('Create folder')).toBeInTheDocument()
  })

  it('reports malformed folder JSON and continues with an empty folder list', () => {
    seedLibrary([makeScripture()])
    window.localStorage.setItem(FOLDERS_KEY, '{')
    renderApp()

    expect(
      screen.getByText(
        'Saved folders could not be read. You can create new folders to continue.',
      ),
    ).toBeInTheDocument()
    expect(screen.getByText('Create folder')).toBeInTheDocument()
  })

  it('normalizes optional fields from older or malformed saved verse records', () => {
    window.localStorage.setItem(
      SCRIPTURES_KEY,
      JSON.stringify([
        {
          ...makeScripture(),
          audioId: 12,
          folderId: 12,
          tags: [null, 'kept'],
        },
      ]),
    )
    renderApp()

    expect(screen.getByRole('heading', { name: 'Psalm 23:1' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: '#kept' })).toHaveLength(2)
    expect(screen.queryByText('YOUR RECORDING')).not.toBeInTheDocument()
  })

  it('reports unavailable local storage while starting with an empty library', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('Storage disabled')
    })
    renderApp()

    expect(screen.getByRole('status')).toHaveTextContent(
      'Local storage is unavailable. Your verses will not persist after closing this page.',
    )
    expect(screen.getByRole('heading', { name: 'My Treasures' })).toBeInTheDocument()
  })

  it.each([
    [VOICE_KEY, 'Your preferred voice could not be loaded from browser storage.'],
    [THEME_KEY, 'Your appearance preference could not be loaded from browser storage.'],
  ])('reports a failed preference read for %s', (key, message) => {
    const originalGetItem = Storage.prototype.getItem
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (
      this: Storage,
      storedKey,
    ) {
      if (storedKey === key) throw new Error('Storage disabled')
      return originalGetItem.call(this, storedKey)
    })
    renderApp()

    expect(screen.getByRole('status')).toHaveTextContent(message)
  })

  it('falls back to system appearance for an unsupported saved theme', () => {
    window.localStorage.setItem(THEME_KEY, 'sepia')
    renderApp('/settings')

    expect(within(screen.getByRole('group', { name: 'Appearance mode' })).getByRole('button', { name: 'System' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('reports a storage write failure when saving a new verse', async () => {
    renderApp()
    await openManualAddForm(user)
    await user.click(screen.getByRole('button', { name: /Choose from Bible/ }))
    await user.click(screen.getByRole('button', { name: /Enter manually/ }))
    await user.type(screen.getByLabelText('Reference'), 'Luke 1:37')
    await user.type(screen.getByLabelText('Translation'), 'ESV')
    await user.type(screen.getByLabelText('Verse text'), 'Nothing is impossible.')
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Storage disabled')
    })
    await reviewManualVerse(user)
    await user.click(screen.getByRole('button', { name: 'Save verse' }))

    expect(
      screen.getAllByRole('status').find((status) =>
        status.textContent?.includes('Could not save your library.'),
      ),
    ).toHaveTextContent('Could not save your library. Check your browser storage settings.')
    expect(screen.getByRole('heading', { name: 'Luke 1:37' })).toBeInTheDocument()
  })

  it('warns at 490 distinct NKJV verses and blocks additions above 500', async () => {
    seedLibrary([makeScripture({ reference: 'Genesis 1:1-19:31', translation: 'NKJV' })])
    let view = renderApp('/my-verses')
    expect(screen.queryByText(/NKJV: 489 of 500/)).not.toBeInTheDocument()
    view.unmount()
    seedLibrary([
      makeScripture({ reference: 'Genesis 1:1-19:32', translation: 'NKJV' }),
      makeScripture({ id: 'second', reference: 'Genesis 20:1-10', translation: 'NKJV' }),
    ])
    view = renderApp('/my-verses')
    expect(screen.getByText(/NKJV: 500 of 500 distinct verses/)).toBeInTheDocument()
    await openManualAddForm(user)
    await user.type(screen.getByLabelText('Reference'), 'Genesis 20:11')
    await user.type(screen.getByLabelText('Translation'), 'NKJV')
    await user.type(screen.getByLabelText('Verse text'), 'Sample text')
    await reviewManualVerse(user)
    await user.click(screen.getByRole('button', { name: 'Save verse' }))
    expect(screen.getByText(/The NKJV limit is 500 distinct verses/)).toBeInTheDocument()
    expect(readStoredScriptures()).toHaveLength(2)
    view.unmount()
  })

  it.each(['NLT', 'NKJV', 'TLB'])('blocks %s playback', async (translation) => {
    seedLibrary([makeScripture({ reference: 'John 3:16', translation })])
    renderApp('/my-verses')
    await user.click(screen.getByRole('button', { name: 'Play verses' }))
    expect(speech.synthesis.speak).not.toHaveBeenCalled()
    expect(screen.getByText(`${translation} playback and recording are unavailable until permission is confirmed.`)).toBeInTheDocument()
  })

  it('loads saved verses and folders and filters the library by text, folder, and tag', async () => {
    const folders = [
      { id: 'marriage', name: 'Marriage preparation' },
      { id: 'humility', name: 'Humility' },
    ]
    seedLibrary(
      [
        makeScripture({
          id: 'john',
          reference: 'John 4:8',
          text: 'God is love.',
          folderId: 'marriage',
          tags: ['marriage preparation'],
        }),
        makeScripture({
          id: 'philippians',
          reference: 'Philippians 2:3',
          text: 'In humility value others.',
          folderId: 'humility',
          tags: ['humility'],
        }),
        makeScripture({
          id: 'psalm',
          reference: 'Psalm 23:1',
          text: 'The Lord is my shepherd.',
          tags: ['comfort'],
        }),
      ],
      folders,
    )
    renderApp()

    expect(screen.getByRole('heading', { name: 'John 4:8' })).toBeInTheDocument()
    expect(screen.queryByText('A GENTLER WAY TO LEARN')).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Keep the words close.' })).not.toBeInTheDocument()
    expect(screen.getByText('0 practice sessions')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Marriage preparation 1' })).toBeInTheDocument()

    const search = screen.getByRole('searchbox', {
      name: 'Search verses, folders, and tags',
    })
    await user.type(search, 'humility')
    expect(screen.getByRole('heading', { name: 'Philippians 2:3' })).toBeInTheDocument()
    expect(within(screen.getByRole('complementary', { name: 'Your scripture library' })).queryByRole('button', { name: /John 4:8/ })).not.toBeInTheDocument()

    await user.clear(search)
    const marriageTag = screen.getAllByRole('button', {
      name: '#marriage preparation',
    })[0]
    await user.click(marriageTag)
    expect(screen.getByRole('heading', { name: 'John 4:8' })).toBeInTheDocument()
    expect(marriageTag).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: /^All verses 3/ }))
    expect(screen.getByRole('heading', { name: 'John 4:8' })).toBeInTheDocument()
    expect(
      screen.getAllByRole('button', { name: '#marriage preparation' })[0],
    ).toHaveAttribute('aria-pressed', 'false')
  })

  it('shows a persistent player for saved verses and opens folders as selectable playlists', async () => {
    seedLibrary(
      [
        makeScripture({
          id: 'first',
          reference: 'First 1:1',
          text: 'First verse in the collection.',
          folderId: 'prayer',
        }),
        makeScripture({
          id: 'second',
          reference: 'Second 2:2',
          text: 'Second verse in the collection.',
          folderId: 'prayer',
        }),
      ],
      [{ id: 'prayer', name: 'Prayer' }],
    )
    renderApp()

    const player = screen.getByRole('region', { name: 'Verse playlist player' })
    expect(within(player).getByText('First 1:1', { selector: '.playlist-title' })).toBeInTheDocument()
    expect(within(player).getByRole('button', { name: 'Play verses' })).toBeInTheDocument()
    expect(within(player).queryByText('First verse in the collection.')).not.toBeInTheDocument()
    expect(within(player).getByRole('combobox', { name: 'Plays per verse' })).toBeInTheDocument()
    expect(within(player).getByRole('combobox', { name: 'Player voice' })).toBeInTheDocument()
    expect(within(player).queryByRole('button', { name: 'Open expanded player' })).not.toBeInTheDocument()
    expect(within(player).getByRole('slider', { name: 'Playback volume' })).toBeEnabled()
    expect(within(player).getByRole('button', { name: 'Shuffle verses' })).toBeInTheDocument()
    expect(within(player).getByRole('button', { name: 'Repeat playlist' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Prayer 2' }))
    expect(screen.getByRole('heading', { name: 'First 1:1' })).toBeInTheDocument()
    expect(screen.getByText('Ready to play Prayer')).toBeInTheDocument()
    expect(player.querySelector('.bottom-player-source')).not.toBeInTheDocument()
    expect(player.querySelector('.bottom-player-mobile-details')).toHaveTextContent('· ESV')
    expect(within(player).getByRole('button', { name: 'Play folder' })).toBeInTheDocument()

    const secondTrack = within(screen.getByRole('region', { name: 'Verse list' })).getByText('Second 2:2').closest<HTMLElement>('.verse-list-entry')!
    await user.click(within(secondTrack).getByRole('button', { name: 'Play verse' }))
    expect(within(player).getByText('Second 2:2', { selector: '.playlist-title' })).toBeInTheDocument()
    expect(lastUtterance(speech.synthesis).text).toContain('Second verse in the collection.')
    expect(within(player).getByRole('button', { name: 'Pause playlist' })).toBeInTheDocument()
    await user.click(within(player).getByRole('button', { name: 'Next verse' }))
    await user.click(within(player).getByRole('button', { name: 'Previous verse' }))
    expect(within(secondTrack).getByRole('button', { name: 'Pause verse' })).toBeInTheDocument()
    const expanded = await openPlayer(user)
    expect(within(expanded).getByText('Prayer')).toBeInTheDocument()
    expect(within(expanded).getByText('Second verse in the collection.')).toBeInTheDocument()
    expect(within(expanded).getByLabelText('Plays per verse')).toBeInTheDocument()
    expect(within(expanded).getByLabelText(/Voice/)).toBeInTheDocument()
    expect(within(expanded).getByRole('button', { name: 'Shuffle verses' })).toBeInTheDocument()
    expect(within(expanded).getByRole('button', { name: 'Repeat playlist' })).toBeInTheDocument()
  })

  it('supports empty search results and restores the collection with Show all verses', async () => {
    seedLibrary([makeScripture()])
    renderApp()

    await user.type(screen.getByRole('searchbox'), 'not found')
    expect(screen.getByText('No verses match this view.')).toBeInTheDocument()
    expect(screen.getByText('NO VERSES HERE YET')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Show all verses' }))

    expect(screen.getByRole('heading', { name: 'Psalm 23:1' })).toBeInTheDocument()
  })

  it('plays and pauses a verse directly from the library list', async () => {
    seedLibrary([makeScripture(), makeScripture({ id: 'two', reference: 'John 3:16', text: 'For God so loved the world.' })])
    renderApp()
    const list = within(screen.getByRole('region', { name: 'Verse list' }))
    const play = list.getByRole('button', { name: 'Play verse', description: 'John 3:16' })
    play.focus()
    await user.tab()
    expect(list.getByRole('button', { name: /John 3:16/ })).toHaveFocus()
    await user.click(list.getByRole('button', { name: 'Play verse', description: 'John 3:16' }))
    expect(screen.getByRole('heading', { name: 'John 3:16' })).toBeInTheDocument()
    expect(lastUtterance(speech.synthesis).text).toContain('For God so loved the world.')
    await user.click(list.getByRole('button', { name: 'Pause verse', description: 'John 3:16' }))
    expect(within(screen.getByRole('region', { name: 'Verse playlist player' })).getByRole('button', { name: 'Resume playlist' })).toBeInTheDocument()
  })

  it('switches between list and grid without losing the selection or search', async () => {
    seedLibrary([makeScripture(), makeScripture({ id: 'two', reference: 'John 3:16', text: 'For God so loved the world.' })])
    renderApp()
    const layout = within(screen.getByRole('group', { name: 'Verse list layout' }))
    const list = screen.getByRole('region', { name: 'Verse list' })
    await user.click(within(list).getByRole('button', { name: /John 3:16/ }))
    await user.click(layout.getByRole('button', { name: 'Grid view' }))
    expect(list).toHaveClass('is-grid')
    expect(layout.getByRole('button', { name: 'Grid view' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('heading', { name: 'John 3:16' })).toBeInTheDocument()
    await user.type(screen.getByRole('searchbox', { name: 'Search verses, folders, and tags' }), 'John')
    expect(within(list).queryByRole('button', { name: /Psalm 23:1/ })).not.toBeInTheDocument()
    await user.click(layout.getByRole('button', { name: 'List view' }))
    expect(list).not.toHaveClass('is-grid')
    expect(screen.getByRole('searchbox', { name: 'Search verses, folders, and tags' })).toHaveValue('John')
  })

  it('uses verse-list options for the targeted verse and preserves confirmation and attribution', async () => {
    seedLibrary([
      makeScripture(),
      makeScripture({ id: 'two', reference: 'John 3:16', text: 'Original.', isManual: true, folderId: 'faith', copyright: 'Copyright notice' }),
    ], [{ id: 'faith', name: 'Faith' }, { id: 'hope', name: 'Hope' }])
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    renderApp()
    const list = within(screen.getByRole('region', { name: 'Verse list' }))
    const options = () => list.getByRole('button', { name: 'Verse options', description: 'John 3:16' })
    await user.click(options())
    expect(screen.getByRole('dialog', { name: 'Options for John 3:16' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Copy verse / reference' }))
    await user.click(screen.getByRole('button', { name: 'Copy verse and reference' }))
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Copyright notice'))
    await user.click(options())
    await user.click(screen.getByRole('button', { name: 'Edit verse' }))
    await user.clear(screen.getByLabelText('Verse text'))
    await user.type(screen.getByLabelText('Verse text'), 'Updated text.')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(readStoredScriptures().find((verse) => verse.id === 'two')?.text).toBe('Updated text.')
    await user.click(options())
    await user.click(screen.getByRole('button', { name: 'Move to another folder' }))
    await user.click(screen.getByRole('radio', { name: 'Hope' }))
    await user.click(screen.getByRole('button', { name: 'Move Here' }))
    expect(readStoredScriptures().find((verse) => verse.id === 'two')?.folderId).toBe('hope')
    await user.click(options())
    await user.click(screen.getByRole('button', { name: 'Delete verse' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete verse?' })
    expect(dialog).toHaveTextContent('John 3:16')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(options()).toHaveFocus()
    expect(readStoredScriptures()).toHaveLength(2)
    await user.click(options())
    await user.keyboard('{Escape}')
    expect(options()).toHaveFocus()
    expect(options()).toHaveAttribute('aria-expanded', 'false')
  })

  it('searches default and saved folders and creates a default only after confirming the move', async () => {
    seedLibrary([makeScripture()], [{ id: 'faith', name: 'faith', icon: 'star' }, { id: 'custom', name: 'Custom', icon: 'prayer' }, { id: 'old', name: 'Old folder' }])
    renderApp()
    const list = within(screen.getByRole('region', { name: 'Verse list' }))
    await user.click(list.getByRole('button', { name: 'Verse options', description: 'Psalm 23:1' }))
    await user.click(screen.getByRole('button', { name: 'Move to another folder' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Move Psalm 23:1' }))
    expect(dialog.getAllByRole('radio', { name: /^faith$/i })).toHaveLength(1)
    expect(dialog.getByRole('radio', { name: 'Love' })).toBeInTheDocument()
    expect(dialog.getByRole('radio', { name: 'faith' }).closest('label')?.querySelector('svg')).toHaveAttribute('data-icon', 'book')
    expect(dialog.getByRole('radio', { name: 'Love' }).closest('label')?.querySelector('svg')).toHaveAttribute('data-icon', 'heart')
    expect(dialog.getByRole('radio', { name: 'Custom' }).closest('label')?.querySelector('svg')).toHaveAttribute('data-icon', 'prayer')
    expect(dialog.getByRole('radio', { name: 'Old folder' }).closest('label')?.querySelector('svg')).toHaveAttribute('data-icon', 'folder')
    expect(dialog.getByRole('button', { name: 'Move Here' })).toBeDisabled()
    await user.type(dialog.getByRole('searchbox', { name: 'Find a folder' }), 'love')
    expect(dialog.queryByRole('radio', { name: 'Hope' })).not.toBeInTheDocument()
    await user.click(dialog.getByRole('radio', { name: 'Love' }))
    expect(JSON.parse(window.localStorage.getItem(FOLDERS_KEY) ?? '[]')).toHaveLength(3)
    expect(readStoredScriptures()[0].folderId).toBeNull()
    const timers = vi.spyOn(window, 'setTimeout')
    await user.click(dialog.getByRole('button', { name: 'Move Here' }))
    const storedFolders = JSON.parse(window.localStorage.getItem(FOLDERS_KEY) ?? '[]') as Array<{ id: string; name: string }>
    expect(storedFolders).toHaveLength(4)
    expect(readStoredScriptures()[0].folderId).toBe(storedFolders.find((folder) => folder.name === 'Love')?.id)
    expect(screen.getByText('Psalm 23:1 moved to Love.')).toBeVisible()
    const expiry = timers.mock.calls.find((call) => call[1] === 3000)?.[0]
    if (typeof expiry !== 'function') throw new Error('Move acknowledgement timer was not scheduled.')
    act(() => expiry())
    expect(screen.queryByText('Psalm 23:1 moved to Love.')).not.toBeInTheDocument()
  })

  it('offers reference-only copying, cancellation, and reports clipboard errors', async () => {
    seedLibrary([makeScripture()])
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    renderApp()
    const list = within(screen.getByRole('region', { name: 'Verse list' }))
    const opener = list.getByRole('button', { name: 'Verse options', description: 'Psalm 23:1' })
    await user.click(opener)
    await user.click(screen.getByRole('button', { name: 'Copy verse / reference' }))
    let dialog = within(screen.getByRole('dialog', { name: 'Copy Psalm 23:1' }))
    expect(dialog.getByRole('button', { name: 'Copy verse and reference' })).toHaveFocus()
    expect(writeText).not.toHaveBeenCalled()
    await user.click(dialog.getByRole('button', { name: 'Cancel' }))
    expect(writeText).not.toHaveBeenCalled()
    expect(opener).toHaveFocus()

    await user.click(opener)
    await user.click(screen.getByRole('button', { name: 'Copy verse / reference' }))
    dialog = within(screen.getByRole('dialog', { name: 'Copy Psalm 23:1' }))
    const timers = vi.spyOn(window, 'setTimeout')
    await user.click(dialog.getByRole('button', { name: 'Copy reference only' }))
    expect(writeText).toHaveBeenCalledWith('Psalm 23:1')
    expect(screen.getByText('Copied Psalm 23:1.')).toBeVisible()
    const expiry = timers.mock.calls.find((call) => call[1] === 3000)?.[0]
    if (typeof expiry !== 'function') throw new Error('Copy acknowledgement timer was not scheduled.')
    act(() => expiry())
    expect(screen.queryByText('Copied Psalm 23:1.')).not.toBeInTheDocument()

    writeText.mockRejectedValueOnce(new Error('Clipboard denied'))
    await user.click(opener)
    await user.click(screen.getByRole('button', { name: 'Copy verse / reference' }))
    await user.click(screen.getByRole('button', { name: 'Copy reference only' }))
    expect(await screen.findByText('Copying is not available in this browser.')).toBeVisible()
  })

  it('lets a selected move destination be deselected by clicking or using the keyboard', async () => {
    seedLibrary([makeScripture()])
    renderApp()
    const list = within(screen.getByRole('region', { name: 'Verse list' }))
    await user.click(list.getByRole('button', { name: 'Verse options', description: 'Psalm 23:1' }))
    await user.click(screen.getByRole('button', { name: 'Move to another folder' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Move Psalm 23:1' }))
    const love = dialog.getByRole('radio', { name: 'Love' })
    const hope = dialog.getByRole('radio', { name: 'Hope' })
    const move = dialog.getByRole('button', { name: 'Move Here' })
    await user.click(love)
    expect(love).toBeChecked()
    expect(move).toBeEnabled()
    await user.click(love)
    expect(love).not.toBeChecked()
    expect(move).toBeDisabled()
    await user.click(love)
    await user.click(hope)
    expect(love).not.toBeChecked()
    expect(hope).toBeChecked()
    await user.keyboard(' ')
    expect(hope).not.toBeChecked()
    expect(move).toBeDisabled()
    expect(readStoredScriptures()[0].folderId).toBeNull()
  })

  it.each([FOLDERS_KEY, SCRIPTURES_KEY])('reports a failed move when %s cannot be saved', async (failedKey) => {
    seedLibrary([makeScripture()], [])
    renderApp()
    const list = within(screen.getByRole('region', { name: 'Verse list' }))
    await user.click(list.getByRole('button', { name: 'Verse options', description: 'Psalm 23:1' }))
    await user.click(screen.getByRole('button', { name: 'Move to another folder' }))
    await user.click(screen.getByRole('radio', { name: 'Love' }))
    const setItem = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, value) => {
      if (key === failedKey) throw new Error('Storage disabled')
      return setItem.call(window.localStorage, key, value)
    })
    await user.click(screen.getByRole('button', { name: 'Move Here' }))
    expect(screen.getByText('Move failed. Check your browser storage settings.')).toBeVisible()
    expect(screen.queryByText('Psalm 23:1 moved to Love.')).not.toBeInTheDocument()
    expect(readStoredScriptures()[0].folderId).toBeNull()
  })

  it('shares volume between both players and applies device-voice changes to the next utterance', async () => {
    seedLibrary([
      makeScripture({ id: 'speech', reference: 'First 1:1' }),
      makeScripture({ id: 'recorded', reference: 'Second 2:2', audioId: 'recorded' }),
    ])
    renderApp()
    const dock = screen.getByRole('region', { name: 'Verse playlist player' })
    const volume = within(dock).getByLabelText('Playback volume')
    await user.click(within(dock).getByRole('button', { name: 'Play verses' }))
    expect(lastUtterance(speech.synthesis).volume).toBe(1)
    fireEvent.change(volume, { target: { value: '0.5' } })
    expect(lastUtterance(speech.synthesis).volume).toBe(1)
    await user.click(within(dock).getByRole('button', { name: 'Next verse' }))
    expect(lastUtterance(speech.synthesis).volume).toBe(0.5)
    const player = await openPlayer(user)
    const expandedVolume = within(player).getByLabelText('Playback volume')
    expect(expandedVolume).toHaveValue('0.5')
    fireEvent.change(expandedVolume, { target: { value: '0.25' } })
    await user.click(within(player).getByRole('button', { name: 'Previous verse' }))
    expect(lastUtterance(speech.synthesis).volume).toBe(0.25)
  })

  it('does not render volume controls on phones, including landscape layouts', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')
    seedLibrary([makeScripture()])
    renderApp()
    const dock = screen.getByRole('region', { name: 'Verse playlist player' })
    expect(within(dock).queryByLabelText('Playback volume')).not.toBeInTheDocument()
    const player = await openPlayer(user)
    expect(within(player).queryByLabelText('Playback volume')).not.toBeInTheDocument()
  })

  it('renders volume controls on a tablet using the narrow layout', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)')
    useMobileViewport()
    seedLibrary([makeScripture()])
    renderApp()
    const dock = screen.getByRole('region', { name: 'Verse playlist player' })
    expect(within(dock).getByLabelText('Playback volume')).toBeInTheDocument()
    const player = await openPlayer(user)
    expect(within(player).getByLabelText('Playback volume')).toBeInTheDocument()
  })

  it('keeps playback options in the expanded player and playback continues after closing', async () => {
    seedLibrary([makeScripture()])
    renderApp()
    expect(screen.queryByText('Playback settings')).not.toBeInTheDocument()
    const dock = screen.getByRole('region', { name: 'Verse playlist player' })
    await user.selectOptions(within(dock).getByLabelText('Plays per verse'), '3')
    const player = await openPlayer(user)
    expect(within(player).getByText('No folder')).toBeInTheDocument()
    expect(within(player).getByRole('heading', { name: 'Up Next (0)' })).toBeVisible()
    expect(within(player).getByText('No upcoming verses.')).toBeVisible()
    expect(within(player).getByLabelText('Plays per verse')).toHaveValue('3')
    await user.selectOptions(screen.getByLabelText(/Voice/), 'voice-us')
    await user.selectOptions(screen.getByLabelText('Plays per verse'), '2')
    await user.click(screen.getByRole('button', { name: 'Shuffle verses' }))
    await user.click(screen.getByRole('button', { name: 'Repeat playlist' }))
    await user.click(within(player).getByRole('button', { name: 'Play verses' }))
    expect(lastUtterance(speech.synthesis).voice?.voiceURI).toBe('voice-us')
    await user.click(within(player).getByRole('button', { name: 'Pause playlist' }))
    expect(within(player).getByRole('button', { name: 'Resume playlist' })).toBeInTheDocument()
    await user.click(within(player).getByRole('button', { name: 'Resume playlist' }))
    await user.click(within(player).getByRole('button', { name: 'Close player' }))
    expect(within(dock).getByRole('button', { name: 'Pause playlist' })).toBeInTheDocument()
    expect(within(dock).getByLabelText('Plays per verse')).toHaveValue('2')
    const reopened = await openPlayer(user)
    expect(within(reopened).getByLabelText('Plays per verse')).toHaveValue('2')
    expect(within(reopened).getByRole('button', { name: 'Shuffle verses' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(reopened).getByRole('button', { name: 'Repeat playlist' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('opens player settings and shares speed, voice and repeat settings with playback', async () => {
    seedLibrary([makeScripture({ translation: 'KJV', isManual: true })])
    renderApp('/my-verses')
    const player = await openPlayer(user)
    const trigger = within(player).getByRole('button', { name: 'Player settings' })
    await user.click(trigger)
    const settings = screen.getByRole('dialog', { name: 'Player Settings' })
    await user.selectOptions(within(settings).getByRole('combobox', { name: 'Player settings voice' }), 'voice-us')
    await user.selectOptions(within(settings).getByRole('combobox', { name: 'Player settings plays per verse' }), '3')
    fireEvent.change(within(settings).getByRole('slider', { name: /Playback Speed/ }), { target: { value: '2' } })
    expect(window.localStorage.getItem('verseabide.playback-speed.v1')).toBe('2')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Player Settings' })).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    expect(within(player).getByLabelText('Plays per verse')).toHaveValue('3')
    await user.click(within(player).getByRole('button', { name: 'Play verses' }))
    expect(lastUtterance(speech.synthesis).rate).toBe(2)
    expect(lastUtterance(speech.synthesis).voice?.voiceURI).toBe('voice-us')
  })

  it('keeps player settings open until the closing animation finishes', async () => {
    seedLibrary([makeScripture()])
    renderApp('/my-verses')
    const player = await openPlayer(user)
    const trigger = within(player).getByRole('button', { name: 'Player settings' })
    await user.click(trigger)
    const settings = screen.getByRole('dialog', { name: 'Player Settings' })
    const animation = { cancel: vi.fn(), onfinish: null as (() => void) | null }
    const animate = vi.fn(() => animation)
    Object.defineProperty(settings, 'animate', { value: animate, configurable: true })
    await user.click(within(settings).getByRole('button', { name: 'Close player settings' }))
    expect(settings).toBeInTheDocument()
    expect(animate).toHaveBeenCalledOnce()
    act(() => animation.onfinish?.())
    expect(settings).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  it('finishes closing mobile player settings before opening voice setup', async () => {
    useMobileViewport()
    seedLibrary([makeScripture()])
    renderApp('/my-verses')
    const player = await openPlayer(user)
    await user.click(within(player).getByRole('button', { name: 'Player settings' }))
    const settings = screen.getByRole('dialog', { name: 'Player Settings' })
    const animation = { cancel: vi.fn(), onfinish: null as (() => void) | null }
    const animate = vi.fn(() => animation)
    Object.defineProperty(settings, 'animate', { value: animate, configurable: true })
    await user.click(within(settings).getByRole('button', { name: /AI voice setup/ }))
    expect(window.location.pathname).toBe('/my-verses')
    expect(animate).toHaveBeenCalledWith(expect.any(Array), expect.objectContaining({ duration: 280 }))
    act(() => animation.onfinish?.())
    expect(window.location.pathname).toBe('/settings')
    expect(screen.getByRole('dialog', { name: 'Voice setup' })).toBeInTheDocument()
  })

  it('closes player settings immediately with reduced motion', async () => {
    const matchMedia = window.matchMedia
    vi.stubGlobal('matchMedia', (query: string) => ({
      ...matchMedia(query),
      matches: query === '(prefers-reduced-motion: reduce)',
    }))
    seedLibrary([makeScripture()])
    renderApp('/my-verses')
    const player = await openPlayer(user)
    await user.click(within(player).getByRole('button', { name: 'Player settings' }))
    const settings = screen.getByRole('dialog', { name: 'Player Settings' })
    const animate = vi.fn()
    Object.defineProperty(settings, 'animate', { value: animate, configurable: true })
    await user.keyboard('{Escape}')
    expect(settings).not.toBeInTheDocument()
    expect(animate).not.toHaveBeenCalled()
  })

  it('persists saved and weekly favorites and plays them as one queue', async () => {
    const weekly = weeklySchedule.find((item) => item.year === 2027 && item.week === 1 && item.audience === 'Adults & Youth')
    if (!weekly) throw new Error('Expected the first weekly verse.')
    seedLibrary([makeScripture({ reference: 'Psalm 23:1', translation: 'KJV', isManual: true })])
    renderApp('/my-verses')
    let player = await openPlayer(user)
    await user.click(within(player).getByRole('button', { name: 'Add to Favorites' }))
    expect(within(player).getByRole('button', { name: 'Remove from Favorites' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(within(player).getByRole('button', { name: 'Remove from Favorites' }))
    expect(within(player).getByRole('button', { name: 'Add to Favorites' })).toHaveAttribute('aria-pressed', 'false')
    await user.click(within(player).getByRole('button', { name: 'Add to Favorites' }))
    await user.click(within(player).getByRole('button', { name: 'Close player' }))
    await user.click(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('link', { name: 'Study Verses' }))
    await user.click(screen.getByRole('button', { name: 'View 2027 Weekly Verses' }))
    await user.click(screen.getByRole('button', { name: `Play ${weekly.reference}, week 1, Adults & Youth` }))
    player = await openPlayer(user)
    await user.click(within(player).getByRole('button', { name: 'Player settings' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Player Settings' })).getByRole('button', { name: 'Add to Favorites' }))
    expect(readStoredScriptures()).toHaveLength(1)
    cleanup()
    renderApp('/my-verses')
    await user.click(screen.getByRole('button', { name: 'Favorites 2' }))
    const favorites = screen.getByRole('region', { name: 'Favorites' })
    expect(within(favorites).getByText(weekly.text)).toBeVisible()
    expect(within(favorites).getByText(/NASB 1995 Scripture text/)).toHaveTextContent('All rights reserved.')
    await user.click(within(favorites).getByRole('button', { name: 'Play Psalm 23:1' }))
    expect(lastUtterance(speech.synthesis).text).toContain('Psalm chapter 23 verse 1')
    const dock = screen.getByRole('region', { name: 'Verse playlist player' })
    await user.click(within(dock).getByRole('button', { name: 'Shuffle verses' }))
    await user.click(within(dock).getByRole('button', { name: 'Shuffle verses' }))
    act(() => lastUtterance(speech.synthesis).onend?.())
    expect(lastUtterance(speech.synthesis).text).toContain(weekly.text)
    await user.click(within(favorites).getByRole('button', { name: 'Remove Deuteronomy 30:11 from favorites' }))
    expect(within(favorites).queryByText(weekly.text)).not.toBeInTheDocument()
    cleanup()
    renderApp('/my-verses')
    await user.click(screen.getByRole('button', { name: /^Favorites/ }))
    expect(screen.queryByText(weekly.text)).not.toBeInTheDocument()
  })

  it('can play a weekly favorite after reload without a saved library', async () => {
    const weekly = weeklySchedule.find((item) => item.year === 2027 && item.week === 1 && item.audience === 'Adults & Youth')
    if (!weekly) throw new Error('Expected the first weekly verse.')
    window.localStorage.setItem('verseabide.favorites.v1', JSON.stringify([`weekly:${weekly.id}`]))
    renderApp('/my-verses')
    await user.click(screen.getByRole('button', { name: /Browse all topics/ }))
    await user.click(screen.getByRole('button', { name: /^Favorites/ }))
    const favorites = screen.getByRole('region', { name: 'Favorites' })
    await user.click(within(favorites).getByRole('button', { name: 'Play Deuteronomy 30:11' }))
    expect(lastUtterance(speech.synthesis).text).toContain(weekly.text)
    expect(readStoredScriptures()).toEqual([])
    await user.click(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('link', { name: 'Practice' }))
    await user.click(screen.getByRole('button', { name: /From Favorites/ }))
    expect(screen.getByRole('checkbox', { name: /Deuteronomy 30:11/ })).toBeInTheDocument()
  })

  it('offers the default Favorites playlist in an empty library', async () => {
    renderApp('/my-verses')
    await user.click(screen.getByRole('button', { name: /Browse all topics/ }))
    await user.click(screen.getByRole('button', { name: /^Favorites/ }))
    expect(within(screen.getByRole('region', { name: 'Favorites' })).getByText(/No favorites yet/)).toBeVisible()
  })

  it('opens the current reference from player settings without stopping playback', async () => {
    mockReferenceProvider()
    seedLibrary([makeScripture({ reference: 'John 15:2', translation: 'KJV', isManual: true })])
    renderApp('/my-verses')
    await user.click(screen.getByRole('button', { name: 'Play verses' }))
    const cancellations = speech.synthesis.cancel.mock.calls.length
    const player = await openPlayer(user)
    await user.click(within(player).getByRole('button', { name: 'Player settings' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Player Settings' })).getByRole('button', { name: 'Go to reference' }))
    expect(await screen.findByRole('heading', { name: 'John 15' })).toBeVisible()
    expect(speech.synthesis.cancel).toHaveBeenCalledTimes(cancellations)
  })

  it('reports a favorites storage failure inside player settings', async () => {
    seedLibrary([makeScripture()])
    renderApp('/my-verses')
    const player = await openPlayer(user)
    await user.click(within(player).getByRole('button', { name: 'Player settings' }))
    const settings = screen.getByRole('dialog', { name: 'Player Settings' })
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Storage unavailable') })
    try {
      await user.click(within(settings).getByRole('button', { name: 'Add to Favorites' }))
      expect(within(settings).getByText(/Could not save your favorites/)).toBeVisible()
      expect(within(settings).getByRole('button', { name: 'Add to Favorites' })).toHaveAttribute('aria-pressed', 'false')
    } finally {
      setItem.mockRestore()
    }
  })

  it('selects and refreshes voices in the laptop player and shares the selection', async () => {
    seedLibrary([makeScripture()])
    renderApp()
    const dock = screen.getByRole('region', { name: 'Verse playlist player' })
    const voice = within(dock).getByRole('combobox', { name: 'Player voice' })
    speech.synthesis.getVoices.mockReturnValue([makeVoice('English India', 'en_IN', 'voice-india')])
    await user.click(voice)
    await user.selectOptions(voice, 'voice-india')
    expect(window.localStorage.getItem(VOICE_KEY)).toBe('voice-india')
    await user.click(within(dock).getByRole('button', { name: 'Play verses' }))
    expect(lastUtterance(speech.synthesis).voice?.voiceURI).toBe('voice-india')
    const expanded = await openPlayer(user)
    expect(within(expanded).getByLabelText(/Voice/)).toHaveValue('voice-india')
    await user.selectOptions(within(expanded).getByLabelText(/Voice/), '')
    await user.click(within(expanded).getByRole('button', { name: 'Close player' }))
    expect(within(dock).getByRole('combobox', { name: 'Player voice' })).toHaveValue('')
  })

  it('can refresh an initially empty voice list from the laptop player', async () => {
    speech.synthesis.getVoices.mockReturnValue([])
    seedLibrary([makeScripture()])
    renderApp()
    const dock = screen.getByRole('region', { name: 'Verse playlist player' })
    speech.synthesis.getVoices.mockReturnValue([makeVoice('English India', 'en_IN', 'voice-india')])
    await user.click(within(dock).getByRole('button', { name: 'Refresh voices' }))
    expect(within(dock).getByRole('option', { name: 'English India (en_IN)' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('updates the expanded verse and folder as the playlist advances', async () => {
    seedLibrary(
      [
        makeScripture({ id: 'one', reference: 'First 1:1', folderId: 'prayer', text: 'First text.' }),
        makeScripture({ id: 'two', reference: 'Second 2:2', text: 'Second text.' }),
      ],
      [{ id: 'prayer', name: 'Prayer' }],
    )
    renderApp()
    const expanded = await openPlayer(user)
    expect(within(expanded).getByText('Prayer')).toBeInTheDocument()
    expect(within(expanded).getByText('First text.')).toBeInTheDocument()
    expect(speech.synthesis.speak).not.toHaveBeenCalled()
    await user.click(within(expanded).getByRole('button', { name: 'Play verses' }))
    await user.click(within(expanded).getByRole('button', { name: 'Next verse' }))
    expect(within(expanded).getByText('No folder')).toBeInTheDocument()
    expect(within(expanded).getByText('Second text.')).toBeInTheDocument()
    expect(within(expanded).getByRole('heading', { name: 'Second 2:2' })).toBeInTheDocument()
    fireEvent(expanded, new Event('cancel', { bubbles: false, cancelable: true }))
    expect(screen.queryByRole('dialog', { name: 'Verse Player' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pause playlist' })).toBeInTheDocument()
  })

  it('reorders the upcoming library queue before playback without changing saved folder order', async () => {
    seedLibrary(
      [
        makeScripture({ id: 'one', reference: 'First 1:1', folderId: 'prayer' }),
        makeScripture({ id: 'two', reference: 'Second 2:2', folderId: 'prayer' }),
        makeScripture({ id: 'three', reference: 'Third 3:3', folderId: 'prayer' }),
      ],
      [{ id: 'prayer', name: 'Prayer' }],
    )
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Prayer 3' }))
    const expanded = await openPlayer(user)
    const queue = within(expanded).getByRole('list', { name: 'Upcoming verses' })
    expect(within(expanded).getByRole('heading', { name: 'Up Next (2)' })).toBeVisible()
    expect(within(queue).getAllByRole('listitem')[0].querySelector('.player-queue-number')).toHaveTextContent('2')
    const handle = within(queue).getByRole('button', { name: 'Reorder upcoming Third 3:3' })
    handle.focus()
    await user.keyboard('{ArrowUp}')
    expect(within(queue).getAllByRole('listitem').map((item) => item.querySelector('strong')?.textContent)).toEqual(['Third 3:3', 'Second 2:2'])
    expect(handle).toHaveFocus()
    expect(JSON.parse(window.localStorage.getItem(FOLDERS_KEY) ?? '[]')[0].verseOrder).toBeUndefined()
    await user.click(within(expanded).getByRole('button', { name: 'Play folder' }))
    await user.click(within(expanded).getByRole('button', { name: 'Next verse' }))
    expect(within(expanded).getByRole('heading', { name: 'Third 3:3' })).toBeVisible()
    expect(within(expanded).getByRole('heading', { name: 'Up Next (1)' })).toBeVisible()
    expect(within(expanded).getByRole('listitem').querySelector('.player-queue-number')).toHaveTextContent('3')
  })

  it('drags the upcoming queue without restarting playback and advances in the new order', async () => {
    seedLibrary([
      makeScripture({ id: 'one', reference: 'First 1:1' }),
      makeScripture({ id: 'two', reference: 'Second 2:2' }),
      makeScripture({ id: 'three', reference: 'Third 3:3' }),
      makeScripture({ id: 'four', reference: 'Fourth 4:4' }),
    ])
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Play verses' }))
    const expanded = await openPlayer(user)
    const list = within(expanded).getByRole('list', { name: 'Upcoming verses' })
    vi.stubGlobal('PointerEvent', class extends MouseEvent {
      pointerId: number
      constructor(type: string, init: PointerEventInit) {
        super(type, init)
        this.pointerId = init.pointerId ?? 0
      }
    })
    vi.spyOn(list, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 300))
    for (const row of within(list).getAllByRole('listitem')) {
      const top = () => Array.from(list.children).indexOf(row) * 60
      Object.defineProperty(row, 'offsetTop', { get: top })
      Object.defineProperty(row, 'offsetHeight', { value: 56 })
      vi.spyOn(row, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, top(), 200, 56))
    }
    const calls = speech.synthesis.speak.mock.calls.length
    fireEvent.pointerDown(within(list).getByRole('button', { name: 'Reorder upcoming Second 2:2' }), { button: 0, pointerId: 1, clientY: 10 })
    fireEvent.pointerMove(list, { pointerId: 1, clientY: 175 })
    fireEvent.pointerCancel(list, { pointerId: 1 })
    expect(within(list).getAllByRole('listitem').map((item) => item.querySelector('strong')?.textContent)).toEqual(['Second 2:2', 'Third 3:3', 'Fourth 4:4'])
    fireEvent.pointerDown(within(list).getByRole('button', { name: 'Reorder upcoming Second 2:2' }), { button: 0, pointerId: 2, clientY: 10 })
    fireEvent.pointerMove(list, { pointerId: 2, clientY: 175 })
    fireEvent.pointerUp(list, { pointerId: 2 })
    expect(within(list).getAllByRole('listitem').map((item) => item.querySelector('strong')?.textContent)).toEqual(['Third 3:3', 'Fourth 4:4', 'Second 2:2'])
    expect(speech.synthesis.speak).toHaveBeenCalledTimes(calls)
    await user.click(within(expanded).getByRole('button', { name: 'Next verse' }))
    expect(within(expanded).getByRole('heading', { name: 'Third 3:3' })).toBeVisible()
  })

  it('shows weekly metadata and reorders the active album queue', async () => {
    renderApp('/verses')
    await user.click(screen.getByRole('button', { name: 'View 2027 Weekly Verses' }))
    await user.click(screen.getByRole('button', { name: 'Play all' }))
    const expanded = await openPlayer(user)
    const list = within(expanded).getByRole('list', { name: 'Upcoming verses' })
    expect(within(expanded).getByRole('heading', { name: 'Up Next (78)' })).toBeVisible()
    expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent('Week 1 · Jan 3, 2027 · Young Children')
    within(list).getByRole('button', { name: 'Reorder upcoming Matthew 18:12' }).focus()
    await user.keyboard('{ArrowUp}')
    await user.click(within(expanded).getByRole('button', { name: 'Next verse' }))
    expect(within(expanded).getByRole('heading', { name: 'Matthew 18:12' })).toBeVisible()
    expect(readStoredScriptures()).toEqual([])
  })

  it('queues the verses after the played album verse, then the earlier ones', async () => {
    renderApp('/verses')
    await user.click(screen.getByRole('button', { name: 'View 2027 Weekly Verses' }))
    await user.click(screen.getByRole('button', { name: 'Play Psalm 66:18, NASB, week 2, Adults & Youth' }))
    const expanded = await openPlayer(user)
    const upcoming = within(within(expanded).getByRole('list', { name: 'Upcoming verses' })).getAllByRole('listitem')
    expect(within(expanded).getByRole('heading', { name: 'Up Next (78)' })).toBeVisible()
    expect(upcoming[0]).toHaveTextContent('Acts 2:20')
    expect(upcoming[upcoming.length - 1]).toHaveTextContent('Matthew 18:12')
  })

  it('opens the player from the dock without opening it from playback controls', async () => {
    seedLibrary([makeScripture()])
    renderApp()
    const dock = screen.getByRole('region', { name: 'Verse playlist player' })
    await user.click(within(dock).getByRole('button', { name: 'Play verses' }))
    expect(screen.queryByRole('dialog', { name: 'Verse Player' })).not.toBeInTheDocument()
    await user.click(dock)
    expect(screen.getByRole('dialog', { name: 'Verse Player' })).toBeInTheDocument()
  })

  it('expands, restores, and minimizes the player without interrupting playback', async () => {
    seedLibrary([makeScripture()])
    renderApp()
    const dock = screen.getByRole('region', { name: 'Verse playlist player' })
    await user.click(within(dock).getByRole('button', { name: 'Play verses' }))
    const expanded = await openPlayer(user)
    const calls = speech.synthesis.speak.mock.calls.length
    fireEvent.click(within(expanded).getByLabelText('Expand player'))
    expect(expanded).toHaveClass('is-maximized')
    fireEvent.click(within(expanded).getByLabelText('Restore player size'))
    expect(expanded).not.toHaveClass('is-maximized')
    fireEvent.click(within(expanded).getByLabelText('Expand player'))
    fireEvent.click(within(expanded).getByLabelText('Minimize player'))
    expect(screen.queryByRole('dialog', { name: 'Verse Player' })).not.toBeInTheDocument()
    expect(within(dock).getByRole('button', { name: 'Pause playlist' })).toBeInTheDocument()
    expect(speech.synthesis.speak).toHaveBeenCalledTimes(calls)
    expect(await openPlayer(user)).not.toHaveClass('is-maximized')
  })

  it('matches the mobile browser chrome to the player and restores it on close', async () => {
    const matchMedia = window.matchMedia
    vi.stubGlobal('matchMedia', (query: string) => ({
      ...matchMedia(query),
      matches: query === '(max-width: 760px)',
    }))
    const themeColor = document.createElement('meta')
    themeColor.name = 'theme-color'
    themeColor.content = '#edf3e9'
    document.head.append(themeColor)
    try {
      seedLibrary([makeScripture()])
      renderApp()
      const player = await openPlayer(user)
      expect(themeColor.content).toBe('#19291d')
      await user.click(within(player).getByRole('button', { name: 'Close player' }))
      expect(themeColor.content).toBe('#edf3e9')
    } finally {
      themeColor.remove()
    }
  })

  it('keeps the verse hidden in the expanded player during recall practice', async () => {
    seedLibrary([makeScripture()])
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Practice recall' }))
    const expanded = await openPlayer(user)
    expect(within(expanded).getByText('Take a breath. Say the verse from memory.')).toBeInTheDocument()
    expect(within(expanded).queryByText('The Lord is my shepherd.')).not.toBeInTheDocument()
    await user.click(within(expanded).getByRole('button', { name: 'Close player' }))
    await user.click(screen.getByRole('button', { name: 'Reveal verse' }))
    const reopened = await openPlayer(user)
    expect(within(reopened).getByText('The Lord is my shepherd.')).toBeInTheDocument()
  })

  it('adds a verse with normalized tags and closes the modal after saving', async () => {
    seedLibrary([], [{ id: 'marriage', name: 'Marriage preparation' }])
    renderApp()
    expect(screen.getByRole('complementary', { name: 'Your scripture library' })).toBeInTheDocument()
    await openManualAddForm(user)

    const addDialog = screen.getByRole('dialog', { name: 'Add a verse' })
    expect(within(addDialog).getByLabelText('Reference')).toBeInTheDocument()
    expect(screen.getByLabelText(/Tags/)).toHaveAttribute(
      'placeholder',
      'E.g: humility, grace etc.',
    )
    await user.type(screen.getByLabelText('Reference'), '  1 Corinthians 13:4  ')
    await user.type(screen.getByLabelText('Translation'), '  NLT ')
    await user.type(screen.getByLabelText('Verse text'), '  Love is patient.  ')
    await user.selectOptions(screen.getByLabelText('Folder'), 'marriage')
    await user.type(
      screen.getByLabelText(/Tags/),
      ' humility, #marriage preparation, HUMILITY, , #humility ',
    )
    await reviewManualVerse(user)
    expect(screen.getByText('1 Corinthians 13:4 — NLT')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Back to entry' }))
    expect(screen.getByLabelText('Translation')).toHaveValue('  NLT ')
    expect(screen.getByLabelText('Verse text')).toHaveValue('  Love is patient.  ')
    await reviewManualVerse(user)
    await user.click(screen.getByRole('button', { name: 'Save verse' }))

    expect(screen.getByRole('complementary', { name: 'Your scripture library' })).toBeInTheDocument()
    expect(screen.getByText('Verses in Marriage preparation')).toBeInTheDocument()
    expect(
      screen.getByText('Love is patient. (NLT)', { selector: '.verse-text' }),
    ).toBeInTheDocument()
    expect(
      screen.getByText('1 Corinthians 13:4', { selector: '.bottom-player-track .playlist-title' }),
    ).toBeInTheDocument()
    const tagFilters = screen.getByLabelText('Filter by tag')
    expect(tagFilters.closest('.library-sidebar')).toBeInTheDocument()
    expect(within(tagFilters).getByRole('button', { name: '#humility' })).toBeInTheDocument()
    expect(within(tagFilters).getByRole('button', { name: '#marriage preparation' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Add a verse' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Add a verse' }))
    expect(await screen.findByRole('dialog', { name: 'Add a verse' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Enter manually/ }))
    expect(screen.getByLabelText('Reference')).toHaveValue('')

    const [saved] = readStoredScriptures()
    expect(saved).toMatchObject({
      reference: '1 Corinthians 13:4',
      translation: 'NLT',
      text: 'Love is patient.',
      folderId: 'marriage',
      tags: ['humility', 'marriage preparation'],
      audioId: null,
      practiceCount: 0,
      rememberedCount: 0,
    })
  })

  it('selects and saves an ESV verse from the Crossway proxy', async () => {
    const fetchBible = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost')
      if (url.pathname === '/api/esv') {
        expect(url.searchParams.get('reference')).toBe('3 John 1:15')
        return { ok: true, json: async () => ({ data: { id: '64001015', reference: '3 John 15', content: 'Example verse.' } }) }
      }
      return { ok: true, json: async () => ({ data: [] }) }
    })
    vi.stubGlobal('fetch', fetchBible)
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Add your first verse' }))
    const steps = within(screen.getByRole('navigation', { name: 'Verse selection steps' }))
    expect(steps.getByRole('button', { name: 'Book' })).toHaveAttribute('aria-current', 'step')
    for (const name of ['Chapter', 'Verse']) {
      expect(steps.getByRole('button', { name })).toBeDisabled()
    }
    expect(screen.getByText(/ESV is the only translation available here with Bible audio/)).toHaveTextContent('For other translations, choose Enter manually.')
    expect(screen.getByRole('button', { name: 'Genesis' })).toBeInTheDocument()
    expect(screen.queryByRole('searchbox', { name: 'Search translations' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'New Testament' }))
    expect(screen.queryByRole('button', { name: 'Genesis' })).not.toBeInTheDocument()
    await user.type(screen.getByRole('searchbox', { name: 'Search books' }), '3 John')
    expect(screen.getByRole('button', { name: '3 John' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'John' })).not.toBeInTheDocument()
    await chooseBibleBook(user, '3 John')
    await chooseBibleChapter(user, '1')
    await chooseBibleVerse(user, '15')
    expect(await screen.findByText('3 John 15 — ESV')).toBeInTheDocument()
    const preview = within(screen.getByRole('dialog', { name: 'Add a verse' }))
    expect(preview.getByText(/ESV® Bible © 2001 Crossway/)).toBeInTheDocument()
    expect(preview.getByRole('link', { name: 'ESV.org' })).toHaveAttribute('href', 'https://www.esv.org/')
    for (const name of ['ESV.org', 'Copyright']) {
      expect(preview.getByRole('link', { name })).toHaveAttribute('target', '_blank')
      expect(preview.getByRole('link', { name })).toHaveAttribute('rel', 'noopener noreferrer')
    }
    await user.click(screen.getByRole('button', { name: 'Save verse' }))
    expect(readStoredScriptures()[0]).toMatchObject({ reference: '3 John 15', translation: 'ESV', text: 'Example verse.' })
    const study = within(screen.getByRole('region', { name: 'Verse study' }))
    expect(study.getByText(/ESV® Bible © 2001 Crossway/)).toBeInTheDocument()
    expect(study.getByRole('link', { name: 'Copyright' })).toHaveAttribute('href', '/copyright.html')
    expect(within(screen.getByRole('contentinfo')).queryByRole('link', { name: 'ESV.org' })).not.toBeInTheDocument()
    const player = await openPlayer(user)
    expect(within(player).getByText(/ESV® Bible © 2001 Crossway/)).toBeInTheDocument()
    expect(within(player).getByRole('link', { name: 'ESV.org' })).toHaveAttribute('href', 'https://www.esv.org/')
  })

  it('uses the local ESV picker without API.Bible requests and retains its selection when navigating back', async () => {
    const fetch = vi.fn(async () => { throw new Error('Unexpected request') })
    vi.stubGlobal('fetch', fetch)
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Add your first verse' }))
    expect(screen.getByRole('heading', { name: 'Select a Book' })).toBeInTheDocument()
    for (const code of ['NASB', 'NKJV', 'NLT']) {
      expect(screen.queryByRole('button', { name: new RegExp(`^${code} `) })).not.toBeInTheDocument()
    }
    await chooseBibleBook(user, 'Genesis')
    await chooseBibleChapter(user, '1')
    expect(await screen.findByRole('button', { name: 'Verse 1' })).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByRole('button', { name: 'Chapter 1' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByRole('button', { name: 'Genesis' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('preserves previously saved API.Bible text and copyright without fetching it again', () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    seedLibrary([makeScripture({
      translation: 'NASB', isManual: false, text: 'Saved text.', copyright: 'Saved copyright notice.',
    })])
    renderApp()
    expect(within(screen.getByRole('region', { name: 'Verse study' })).getByText('Saved text.')).toBeInTheDocument()
    expect(screen.getByText('Scripture text provided by API.Bible. Saved copyright notice.')).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('clears a pending ESV verse without restoring its late response', async () => {
    let resolveVerse!: (response: { ok: boolean; json: () => Promise<unknown> }) => void
    const pending = new Promise<{ ok: boolean; json: () => Promise<unknown> }>((resolve) => { resolveVerse = resolve })
    vi.stubGlobal('fetch', vi.fn(() => pending))
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Add your first verse' }))
    await chooseBibleBook(user, 'Genesis')
    await chooseBibleChapter(user, '1')
    await chooseBibleVerse(user, '1')
    expect(screen.getByRole('status')).toHaveTextContent('Loading verse text')
    await user.click(screen.getByRole('button', { name: 'Start over' }))
    expect(screen.getByRole('heading', { name: 'Select a Book' })).toBeInTheDocument()
    await act(async () => {
      resolveVerse({ ok: true, json: async () => ({ data: { id: '01001001', reference: 'Genesis 1:1', content: 'Example verse.' } }) })
      await pending
    })
    expect(screen.queryByRole('heading', { name: 'Review & Save' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save verse' })).not.toBeInTheDocument()
  })

  it('shows listening controls only from verse selection onward', async () => {
    const audio = setupAudioPlayback()
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/esv?') && url.includes('resource=audio')) {
        return { ok: true, blob: async () => new Blob(['narration'], { type: 'audio/mpeg' }) }
      }
      return url.includes('/api/esv?')
        ? { ok: true, json: async () => ({ data: { id: '01001001', reference: 'Genesis 1:1', content: 'Example verse.' } }) }
        : { ok: true, json: async () => ({ data: [] }) }
    }))
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Add your first verse' }))
    expect(screen.queryByText('Listen before adding')).not.toBeInTheDocument()
    expect(screen.queryByText('Listen before adding')).not.toBeInTheDocument()
    await chooseBibleBook(user, 'Genesis')
    expect(screen.queryByText('Listen before adding')).not.toBeInTheDocument()
    await chooseBibleChapter(user, '1')
    expect(screen.getByText('Listen before adding')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Listen to ESV audio' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Change chapter: ESV, Genesis 1' })).not.toBeInTheDocument()
    await user.click(screen.getByText('Genesis 1', { selector: '.chapter-mobile-context strong' }))
    expect(screen.getByRole('heading', { name: 'Select a Verse' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Go back to chapters' }))
    expect(screen.getByRole('button', { name: 'Chapter 1' })).toHaveAttribute('aria-pressed', 'true')
    await chooseBibleChapter(user, '1')
    await chooseBibleVerse(user, '1')
    expect(await screen.findByRole('heading', { name: 'Review & Save' })).toBeInTheDocument()
    expect(within(screen.getByRole('navigation', { name: 'Verse selection steps' })).getByRole('button', { name: 'Verse' })).toHaveAttribute('aria-current', 'step')
    expect(screen.getByRole('button', { name: 'Listen to ESV audio' })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Listen to ESV audio' }))
    await waitFor(() => expect(audio.instances[0]?.src).toMatch(/^blob:/))
    await waitFor(() => expect(audio.instances[0]?.play).toHaveBeenCalled())
    await user.click(screen.getByRole('button', { name: 'Go back to verses' }))
    expect(audio.instances[0].pause).toHaveBeenCalled()
    expect(audio.url.revokeObjectURL).toHaveBeenCalledWith('blob:verseabide-1')
    expect(screen.getByRole('button', { name: 'Verse 1' })).toHaveAttribute('aria-pressed', 'true')
    await chooseBibleVerse(user, '1')
    expect(await screen.findByRole('heading', { name: 'Review & Save' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Back to verses' }))
    expect(screen.getByText('Listen before adding')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.queryByText('Listen before adding')).not.toBeInTheDocument()
  })

  it('shows ESV attribution in the study section, not beneath the library verse list', async () => {
    seedLibrary([
      makeScripture({ id: 'nasb', reference: 'John 3:16', translation: 'NASB', folderId: 'study' }),
      makeScripture({ id: 'esv', reference: 'John 3:17', translation: 'esv', folderId: 'study' }),
    ], [{ id: 'study', name: 'Study' }])
    renderApp()
    const study = within(screen.getByRole('region', { name: 'Verse study' }))
    expect(study.queryByText(/ESV® Bible © 2001 Crossway/)).not.toBeInTheDocument()
    const library = within(screen.getByRole('complementary', { name: 'Your scripture library' }))
    expect(library.queryByText(/ESV® Bible © 2001 Crossway/)).not.toBeInTheDocument()
    await user.click(library.getByRole('button', { name: /John 3:17/ }))
    expect(study.getByText(/ESV® Bible © 2001 Crossway/)).toBeInTheDocument()
    expect(library.queryByText(/ESV® Bible © 2001 Crossway/)).not.toBeInTheDocument()
    await user.click(library.getByRole('button', { name: 'Study 2' }))
    await user.click(library.getByRole('button', { name: /John 3:17/ }))
    expect(study.getByRole('link', { name: 'ESV.org' })).toHaveAttribute('href', 'https://www.esv.org/')
  })

  it('retains a selected book when navigating back and clears the chapter when changing books', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost')
      return url.pathname === '/api/esv'
        ? { ok: true, json: async () => ({ data: { id: '01016001', reference: 'Genesis 16:1', content: 'Example verse.' } }) }
        : { ok: true, json: async () => ({ data: [] }) }
    }))
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Add your first verse' }))
    expect(screen.getByRole('heading', { name: 'Old Testament (39)' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'New Testament (27)' })).toBeInTheDocument()
    const search = screen.getByRole('searchbox', { name: 'Search books' })
    await user.type(search, 'not a book')
    expect(screen.getByText('No books match this selection.')).toBeInTheDocument()
    await user.clear(search)
    await user.click(screen.getByRole('button', { name: 'Old Testament' }))
    expect(screen.queryByRole('button', { name: 'Matthew' })).not.toBeInTheDocument()
    await chooseBibleBook(user, 'Genesis')
    expect(screen.getByText('ESV — English Standard Version')).toBeInTheDocument()
    expect(screen.getByText('50 chapters')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Chapter 16' }))
    expect(await screen.findByText('16 verses')).toBeInTheDocument()
    await chooseBibleVerse(user, '1')
    await screen.findByText('Genesis 16:1 — ESV')
    await user.click(screen.getByRole('button', { name: 'Back to verses' }))
    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByRole('button', { name: 'Chapter 16' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'Chapter 17' }))
    expect(await screen.findByRole('button', { name: 'Verse 1' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByRole('button', { name: 'Save verse' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Back' }))
    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByRole('button', { name: 'Genesis' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'Genesis' }))
    expect(screen.getByRole('button', { name: 'Chapter 17' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'Book' }))
    expect(screen.getByRole('button', { name: 'Genesis' })).toHaveAttribute('aria-pressed', 'true')
    await chooseBibleBook(user, 'Exodus')
    expect(await screen.findByRole('button', { name: 'Chapter 1' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument()
  })

  it('switches book views, expands search results, and retains the view when navigating back', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ data: [] }) })))
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Add your first verse' }))

    expect(await screen.findByRole('button', { name: 'Genesis' })).toHaveTextContent('Gen')
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Select a Book' })).toHaveFocus())
    expect(screen.getByRole('button', { name: '1 Samuel' })).toHaveTextContent('1Sa')
    expect(screen.getByRole('button', { name: 'New Testament (27)' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: 'John' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'New Testament (27)' }))
    expect(screen.queryByRole('button', { name: 'John' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'List' }))
    expect(screen.getByRole('button', { name: 'Genesis' })).toHaveTextContent('Genesis')
    expect(screen.getByRole('button', { name: '1 Samuel' })).toHaveTextContent('1 Samuel')
    await chooseBibleBook(user, '1 Samuel')
    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '1 Samuel' })).toHaveAttribute('aria-pressed', 'true')

    await user.type(screen.getByRole('searchbox', { name: 'Search books' }), '3Jn')
    expect(screen.getByRole('button', { name: 'New Testament (27)' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: '3 John' })).toHaveTextContent('3 John')
    await user.click(screen.getByRole('button', { name: 'Grid' }))
    expect(screen.getByRole('button', { name: '3 John' })).toHaveTextContent('3Jn')
    await user.click(screen.getByRole('button', { name: 'New Testament (27)' }))
    expect(screen.queryByRole('button', { name: '3 John' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'New Testament' }))
    expect(screen.getByRole('button', { name: '3 John' })).toBeInTheDocument()
  })

  it('shows chapter context without making it a navigation control', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ data: [] }) })))
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Add your first verse' }))
    await chooseBibleBook(user, 'Genesis')
    await screen.findByRole('button', { name: 'Chapter 1' })
    expect(screen.queryByRole('button', { name: 'Change book: ESV, Genesis' })).not.toBeInTheDocument()
    expect(screen.getByText('Genesis', { selector: '.chapter-mobile-context strong' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Go back to books' }))
    expect(screen.getByRole('button', { name: 'Genesis' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('expands both testaments after starting over', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ data: [] }) })))
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Add your first verse' }))
    await user.click(screen.getByRole('button', { name: 'New Testament (27)' }))
    expect(screen.getByRole('button', { name: 'New Testament (27)' })).toHaveAttribute('aria-expanded', 'false')
    await user.click(screen.getByRole('button', { name: 'Start over' }))
    expect(screen.getByRole('button', { name: 'Old Testament (39)' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: 'New Testament (27)' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: 'John' })).toBeInTheDocument()
  })

  it('shows ESV attribution for manually entered ESV text', async () => {
    renderApp()
    await openManualAddForm(user)
    await user.type(screen.getByLabelText('Reference'), 'John 3:16')
    await user.type(screen.getByLabelText('Translation'), 'esv')
    await user.type(screen.getByLabelText('Verse text'), 'Example text.')
    const dialog = within(screen.getByRole('dialog', { name: 'Add a verse' }))
    expect(dialog.getByText(/ESV® Bible © 2001 Crossway/)).toBeInTheDocument()
    expect(dialog.getByRole('link', { name: 'ESV.org' })).toHaveAttribute('href', 'https://www.esv.org/')
    await reviewManualVerse(user)
    expect(dialog.getByText(/ESV® Bible © 2001 Crossway/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Back to entry' }))
    await user.clear(screen.getByLabelText('Translation'))
    await user.type(screen.getByLabelText('Translation'), 'NASB')
    expect(dialog.queryByText(/ESV® Bible © 2001 Crossway/)).not.toBeInTheDocument()
  })

  it('shows linked NET attribution during manual entry, playback and copying', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    renderApp()
    await openManualAddForm(user)
    await user.type(screen.getByLabelText('Reference'), 'John 3:16')
    await user.type(screen.getByLabelText('Translation'), 'net')
    await user.type(screen.getByLabelText('Verse text'), 'Example text.')
    expect(screen.getByText(/include a spoken credit to Biblical Studies Press/)).toBeInTheDocument()
    await reviewManualVerse(user)
    const dialog = within(screen.getByRole('dialog', { name: 'Add a verse' }))
    expect(dialog.getByRole('link', { name: '(NET)' })).toHaveAttribute('href', 'https://netbible.com/')
    expect(dialog.getByText(/NET Bible, copyright/)).toHaveTextContent('1996, 2019')
    await user.click(screen.getByRole('button', { name: 'Save verse' }))
    const study = within(screen.getByRole('region', { name: 'Verse study' }))
    expect(study.getByRole('link', { name: '(NET)' })).toHaveAttribute('href', 'https://netbible.com/')
    const player = await openPlayer(user)
    expect(within(player).getByRole('link', { name: 'NET' })).toHaveAttribute('href', 'https://netbible.com/')
    expect(within(player).getByText(/NET Bible, copyright/)).toBeInTheDocument()
    await user.click(within(player).getByRole('button', { name: 'Close player' }))
    const list = within(screen.getByRole('region', { name: 'Verse list' }))
    expect(list.getByRole('link', { name: '(NET)' })).toHaveAttribute('href', 'https://netbible.com/')
    await user.click(list.getByRole('button', { name: 'Verse options' }))
    await user.click(screen.getByRole('button', { name: 'Copy verse / reference' }))
    await user.click(screen.getByRole('button', { name: 'Copy verse and reference' }))
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('“Example text.” (NET) — John 3:16'))
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('https://netbible.com/'))
  })

  it.each(['NIV', 'NET'])('shows a manual %s translation only below the player verse text', async (translation) => {
    seedLibrary([makeScripture({ translation, isManual: true })])
    renderApp()
    const player = await openPlayer(user)
    const card = player.querySelector<HTMLElement>('.expanded-verse-card')
    if (!card) throw new Error('The player card is missing.')
    expect(card.querySelector('.expanded-verse-text')).toHaveTextContent(/^The Lord is my shepherd\.$/)
    expect(card.querySelector('.expanded-translation')).toHaveTextContent(translation)
    expect(card).not.toHaveTextContent(`(${translation})`)
    if (translation === 'NET') {
      expect(within(card).getByRole('link', { name: 'NET' })).toHaveAttribute('href', 'https://netbible.com/')
    }
  })

  it('links the Lockman Foundation in manual AMP notices', () => {
    seedLibrary([makeScripture({ translation: 'AMP', isManual: true })])
    renderApp()
    const study = within(screen.getByRole('region', { name: 'Verse study' }))
    expect(study.getByText(/Amplified Bible, copyright/)).toHaveTextContent('2015')
    expect(study.getByRole('link', { name: 'www.Lockman.org' })).toHaveAttribute('href', 'https://www.lockman.org/')
    expect(study.getByText(/The Lord is my shepherd/)).toHaveTextContent('(AMP)')
  })

  it('blocks new ESV saves when an existing ESV reference cannot be counted', async () => {
    seedLibrary([makeScripture({ reference: 'Not a reference', translation: 'ESV' })])
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost')
      return url.pathname === '/api/esv'
        ? { ok: true, json: async () => ({ data: { id: '43003016', reference: 'John 3:16', content: 'Example verse.' } }) }
        : { ok: true, json: async () => ({ data: [] }) }
    }))
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Add a verse' }))
    await chooseBibleBook(user, 'John')
    await chooseBibleChapter(user, '3')
    await chooseBibleVerse(user, '16')
    await screen.findByText('John 3:16 — ESV')
    await user.click(screen.getByRole('button', { name: 'Save verse' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot count the ESV reference')
    expect(readStoredScriptures()).toHaveLength(1)
  })

  it('shows ESV lookup failures without enabling save', async () => {
    let attempts = 0
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost')
      if (url.pathname !== '/api/esv') return { ok: true, json: async () => ({ data: [] }) }
      attempts += 1
      return attempts === 1
        ? { ok: false, json: async () => ({ message: 'This verse is not available individually in the ESV.' }) }
        : { ok: true, json: async () => ({ data: { id: '40017020', reference: 'Matthew 17:20', content: 'Example verse.' } }) }
    }))
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Add your first verse' }))
    await chooseBibleBook(user, 'Matthew')
    await chooseBibleChapter(user, '17')
    await chooseBibleVerse(user, '20')
    expect(await screen.findByRole('alert')).toHaveTextContent('not available individually')
    expect(screen.queryByRole('button', { name: 'Save verse' })).not.toBeInTheDocument()
    await chooseBibleVerse(user, '20')
    expect(await screen.findByText('Matthew 17:20 — ESV')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save verse' })).toBeEnabled()
    expect(attempts).toBe(2)
  })

  it('does not navigate on a late verse response after going back', async () => {
    let resolveVerse!: (response: { ok: boolean; json: () => Promise<unknown> }) => void
    const verseResponse = new Promise<{ ok: boolean; json: () => Promise<unknown> }>((resolve) => {
      resolveVerse = resolve
    })
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost')
      return url.pathname === '/api/esv'
        ? verseResponse
        : Promise.resolve({ ok: true, json: async () => ({ data: [] }) })
    }))
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Add your first verse' }))
    await chooseBibleBook(user, 'Genesis')
    await chooseBibleChapter(user, '1')
    await chooseBibleVerse(user, '1')
    expect(screen.getByRole('status')).toHaveTextContent('Loading verse text')
    await user.click(screen.getByRole('button', { name: 'Back' }))
    await act(async () => {
      resolveVerse({ ok: true, json: async () => ({ data: { id: '01001001', reference: 'Genesis 1:1', content: 'Example verse.' } }) })
      await verseResponse
    })
    expect(screen.getByRole('heading', { name: 'Select a Chapter' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Review & Save' })).not.toBeInTheDocument()
    await chooseBibleChapter(user, '1')
    await chooseBibleVerse(user, '1')
    expect(await screen.findByRole('heading', { name: 'Review & Save' })).toBeInTheDocument()
  })

  it('formats previously saved NKJV references while leaving other references unchanged', () => {
    seedLibrary([
      makeScripture({ id: 'one', reference: 'I John 1:1', translation: 'NKJV' }),
      makeScripture({ id: 'two', reference: 'II Corinthians 1:1', translation: 'nkjv' }),
      makeScripture({ id: 'three', reference: 'III John 1:1', translation: 'NKJV' }),
      makeScripture({ id: 'four', reference: 'I John 1:1', translation: 'NASB' }),
      makeScripture({ id: 'other', reference: 'I AM 1:1', translation: 'NKJV' }),
    ])
    renderApp()
    const list = within(screen.getByRole('region', { name: 'Verse list' }))
    for (const name of ['1 John 1:1', '2 Corinthians 1:1', '3 John 1:1', 'I John 1:1', 'I AM 1:1']) {
      expect(list.getByRole('button', { name: new RegExp(name) })).toBeInTheDocument()
    }
    expect(screen.getByRole('button', { name: 'Open player for 1 John 1:1' })).toBeInTheDocument()
    expect(readStoredScriptures()[0].reference).toBe('I John 1:1')
  })

  it('normalizes manually entered NKJV references for preview and saving', async () => {
    renderApp()
    await openManualAddForm(user)
    await user.type(screen.getByLabelText('Reference'), 'II Timothy 1:7')
    await user.type(screen.getByLabelText('Translation'), 'NKJV')
    await user.type(screen.getByLabelText('Verse text'), 'Example text.')
    await user.click(screen.getByRole('button', { name: 'Listen with voice' }))
    expect(speech.synthesis.speak).not.toHaveBeenCalled()
    expect(screen.getByText('NKJV playback and recording are unavailable until permission is confirmed.')).toBeInTheDocument()
    await reviewManualVerse(user)
    await user.click(screen.getByRole('button', { name: 'Save verse' }))
    expect(readStoredScriptures()[0].reference).toBe('2 Timothy 1:7')
  })

  it('presents the Bible picker and manual entry as two selectable source cards', async () => {
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Add your first verse' }))

    const bibleOption = screen.getByRole('button', { name: /Choose from Bible/ })
    const manualOption = screen.getByRole('button', { name: /Enter manually/ })
    expect(bibleOption).toHaveAttribute('aria-pressed', 'true')
    expect(manualOption).toHaveAttribute('aria-pressed', 'false')

    await user.click(manualOption)
    expect(bibleOption).toHaveAttribute('aria-pressed', 'false')
    expect(manualOption).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '1. Enter Verse' })).toHaveAttribute('aria-current', 'step')
    expect(screen.getByRole('button', { name: '2. Review & Save' })).toBeDisabled()
    await user.type(screen.getByLabelText('Translation'), 'My translation')
    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(bibleOption).toHaveAttribute('aria-pressed', 'true')
    await user.click(manualOption)
    expect(screen.getByLabelText('Translation')).toHaveValue('My translation')
  })

  it.each(['(max-width: 760px)', '(pointer: coarse)'])('avoids focusing manual inputs for %s when entering or returning to the form', async (mobileQuery) => {
    const matchMedia = window.matchMedia
    vi.stubGlobal('matchMedia', (query: string) => ({
      ...matchMedia(query),
      matches: query === mobileQuery,
    }))
    renderApp()
    await openManualAddForm(user)
    const translation = screen.getByLabelText('Translation')
    expect(translation).not.toHaveFocus()
    await user.type(translation, 'NASB')
    await user.type(screen.getByLabelText('Reference'), 'John 3:16')
    await user.type(screen.getByLabelText('Verse text'), 'Example text.')

    await reviewManualVerse(user)
    await user.click(screen.getByRole('button', { name: 'Back to entry' }))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Enter Manually' })).toHaveFocus())
    expect(screen.getByLabelText('Translation')).not.toHaveFocus()

    await reviewManualVerse(user)
    await user.click(screen.getByRole('button', { name: '1. Enter Verse' }))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Enter Manually' })).toHaveFocus())
    expect(screen.getByLabelText('Translation')).not.toHaveFocus()
  })

  it('keeps desktop focus on the translation field for manual entry', async () => {
    renderApp()
    await openManualAddForm(user)
    expect(screen.getByLabelText('Translation')).toHaveFocus()
    await user.type(screen.getByLabelText('Translation'), 'NASB')
    await user.type(screen.getByLabelText('Reference'), 'John 3:16')
    await user.type(screen.getByLabelText('Verse text'), 'Example text.')
    await reviewManualVerse(user)
    await user.click(screen.getByRole('button', { name: 'Back to entry' }))
    await waitFor(() => expect(screen.getByLabelText('Translation')).toHaveFocus())
  })

  it('stores a local recording and plays it after speaking the verse reference', async () => {
    renderApp()
    await openManualAddForm(user)
    await user.type(screen.getByLabelText('Reference'), 'Romans 12:12')
    await user.type(screen.getByLabelText('Translation'), 'NIV')
    await user.type(screen.getByLabelText('Verse text'), 'Be joyful in hope.')
    const file = new File(['recorded verse'], 'romans-12-12.m4a', {
      type: 'audio/mp4',
    })
    await user.upload(screen.getByLabelText(/Verse audio/), file)
    await reviewManualVerse(user)
    await user.click(screen.getByRole('button', { name: 'Save verse' }))

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Romans 12:12' })).toBeInTheDocument(),
    )
    const [savedVerse] = readStoredScriptures()
    expect(savedVerse.audioId).toBe(savedVerse.id)
    expect(screen.getByText('YOUR RECORDING')).toBeInTheDocument()
    const audioId = savedVerse.audioId
    if (!audioId) throw new Error('The saved verse has no audio ID.')
    const storedRecording = await readVerseAudio(audioId)
    if (!storedRecording) throw new Error('The audio recording was not saved.')
    expect(await readBlobText(storedRecording)).toBe('recorded verse')

    const audio = setupAudioPlayback()
    await user.click(screen.getByRole('button', { name: 'Listen' }))
    const referenceUtterance = lastUtterance(speech.synthesis)
    expect(referenceUtterance.text).toBe('Romans chapter 12 verse 12')
    expect(screen.getByRole('slider', { name: 'Playback volume' })).toBeEnabled()
    expect(screen.queryByLabelText('Recording playback time')).not.toBeInTheDocument()

    act(() => {
      referenceUtterance.onend?.()
    })
    await waitFor(() => expect(audio.instances[0]?.src).toMatch(/^blob:/))
    expect(audio.instances[0].play).toHaveBeenCalledOnce()
    act(() => {
      audio.instances[0].duration = 34
      audio.instances[0].currentTime = 12.5
      audio.instances[0].ondurationchange?.()
      audio.instances[0].ontimeupdate?.()
    })
    expect(screen.getByText('0:12 / 0:34')).toBeInTheDocument()
    const volume = screen.getByRole('slider', { name: 'Playback volume' })
    expect(volume).toBeEnabled()
    fireEvent.change(volume, { target: { value: '0.5' } })
    expect(audio.instances[0].volume).toBe(0.5)
    expect(audio.instances[0].currentTime).toBe(12.5)
    expect(audio.instances[0].play).toHaveBeenCalledOnce()

    await user.click(screen.getByRole('button', { name: 'Stop listening' }))
    expect(volume).toBeEnabled()
    expect(audio.instances[0].pause).toHaveBeenCalled()
    expect(audio.url.revokeObjectURL).toHaveBeenCalledWith('blob:verseabide-1')

    await user.selectOptions(screen.getByLabelText('Plays per verse'), '2')
    await user.click(screen.getByRole('button', { name: 'Play verses' }))
    act(() => lastUtterance(speech.synthesis).onend?.())
    await waitFor(() => expect(audio.instances[0].src).toBe('blob:verseabide-2'))
    expect(audio.instances).toHaveLength(1)
    expect(audio.instances[0].volume).toBe(0.5)
    await user.click(screen.getByRole('button', { name: 'Pause playlist' }))
    expect(audio.instances[0].pause).toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Resume playlist' }))
    expect(audio.instances[0].play).toHaveBeenCalledTimes(2)

    const callsBeforeRepeat = speech.synthesis.speak.mock.calls.length
    act(() => audio.instances[0].onended?.())
    expect(speech.synthesis.speak).toHaveBeenCalledTimes(callsBeforeRepeat + 1)
    expect(lastUtterance(speech.synthesis).text).toBe('Romans chapter 12 verse 12')
    act(() => lastUtterance(speech.synthesis).onend?.())
    await waitFor(() => expect(audio.instances[0].src).toBe('blob:verseabide-3'))
    act(() => audio.instances[0].onended?.())
    await waitFor(() => expect(screen.getByText('Ready')).toBeInTheDocument())
    expect(audio.url.revokeObjectURL).toHaveBeenLastCalledWith('blob:verseabide-3')
  })

  it('rejects non-audio and oversized files without attaching them', async () => {
    renderApp()
    await openManualAddForm(user)
    const audioInput = screen.getByLabelText(/Verse audio/)

    fireEvent.change(audioInput, {
      target: { files: [new File(['text'], 'not-audio.txt', { type: 'text/plain' })] },
    })
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Choose an audio file to attach to this verse.',
    )

    const oversizedFile = new File(
      [new Uint8Array(25 * 1024 * 1024 + 1)],
      'too-large.wav',
      { type: 'audio/wav' },
    )
    fireEvent.change(audioInput, { target: { files: [oversizedFile] } })
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Audio files must be 25 MB or smaller.',
    )
    expect(readStoredScriptures()).toHaveLength(0)
  })

  it('lets users remove an attached file or cancel adding the verse', async () => {
    renderApp()
    await openManualAddForm(user)
    await user.upload(
      screen.getByLabelText(/Verse audio/),
      new File(['recording'], 'verse.mp3', { type: 'audio/mpeg' }),
    )
    expect(screen.getByText('verse.mp3')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Remove audio' }))
    expect(screen.queryByText('verse.mp3')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog', { name: 'Add a verse' })).not.toBeInTheDocument()
  })

  it('clears every selection and stops an uploaded recording preview', async () => {
    const audio = setupAudioPlayback()
    seedLibrary([], [{ id: 'prayer', name: 'Prayer' }])
    renderApp()
    await openManualAddForm(user)
    await user.type(screen.getByLabelText('Reference'), 'Romans 12:12')
    await user.type(screen.getByLabelText('Translation'), 'NIV')
    await user.type(screen.getByLabelText('Verse text'), 'Be joyful in hope.')
    await user.selectOptions(screen.getByLabelText('Folder'), 'prayer')
    await user.type(screen.getByLabelText(/Tags/), 'hope')
    await user.selectOptions(screen.getByLabelText(/Voice for listening/), 'voice-us')
    const audioInput = screen.getByLabelText(/Verse audio/) as HTMLInputElement
    expect(screen.getByText('Listen before adding')).toBeInTheDocument()
    expect(screen.getByText(/Add your own recording \(MP3, WAV, M4A, OGG\) up to 25 MB/)).toBeInTheDocument()
    const audioPreview = screen.getByRole('button', { name: 'Preview uploaded recording' })
    expect(audioPreview).toBeDisabled()
    const file = new File(['recording'], 'verse.mp3', { type: 'audio/mpeg' })
    await user.upload(audioInput, file)
    expect(audioPreview).toBeEnabled()
    await user.click(audioPreview)
    await waitFor(() => expect(audio.instances[0].play).toHaveBeenCalledOnce())
    expect(audioPreview).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Stop recording preview' })).toBeInTheDocument()

    expect(screen.getByRole('button', { name: 'Start over' })).toHaveAccessibleDescription('Clears the verse, folder, tags, voice, and audio.')
    await user.click(screen.getByRole('button', { name: 'Start over' }))

    expect(audio.instances[0].pause).toHaveBeenCalledOnce()
    expect(audio.url.revokeObjectURL).toHaveBeenCalledWith('blob:verseabide-1')
    expect(audioInput.files).toHaveLength(0)
    expect(screen.queryByText('verse.mp3')).not.toBeInTheDocument()
    expect(audioPreview).toBeDisabled()
    expect(audioPreview).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByRole('button', { name: 'Listen to recording' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Folder')).toHaveValue('')
    expect(screen.getByLabelText(/Tags/)).toHaveValue('')
    expect(screen.getByLabelText(/Voice for listening/)).toHaveValue('')
    expect(window.localStorage.getItem(VOICE_KEY)).toBeNull()
    expect(screen.getByText('Selection cleared. Please choose your intended selection.')).toHaveAttribute('role', 'status')
    expect(screen.getByRole('button', { name: /Choose from Bible/ })).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Select a Book' })).toHaveFocus())

    await user.click(screen.getByRole('button', { name: /Enter manually/ }))
    expect(screen.getByLabelText('Reference')).toHaveValue('')
    expect(screen.getByLabelText('Translation')).toHaveValue('')
    expect(screen.getByLabelText('Verse text')).toHaveValue('')
    expect(screen.queryByText('Selection cleared. Please choose your intended selection.')).not.toBeInTheDocument()
    await user.upload(audioInput, file)
    expect(audioInput.files).toHaveLength(1)
  })

  it('previews the verse with the selected speech voice before saving', async () => {
    renderApp()
    await openManualAddForm(user)
    await user.type(screen.getByLabelText('Reference'), 'Romans 12:12')
    await user.type(screen.getByLabelText('Verse text'), 'Be joyful in hope.')
    await user.selectOptions(
      screen.getByLabelText(/Voice for listening/),
      'voice-us',
    )

    await user.click(screen.getByRole('button', { name: 'Listen with voice' }))

    expect(lastUtterance(speech.synthesis).text).toBe(
      'Romans chapter 12 verse 12. Be joyful in hope.',
    )
    expect(lastUtterance(speech.synthesis).voice?.voiceURI).toBe('voice-us')
    expect(
      screen.getByRole('button', { name: 'Stop voice preview' }),
    ).toBeInTheDocument()
    act(() => lastUtterance(speech.synthesis).onend?.())
    expect(screen.getByRole('button', { name: 'Listen with voice' })).toBeInTheDocument()
  })

  it('stops recording preview when returning to book selection', async () => {
    const audio = setupAudioPlayback()
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Add your first verse' }))
    await chooseBibleBook(user, 'Genesis')
    await user.upload(
      screen.getByLabelText('Verse audio'),
      new File(['recording'], 'verse.mp3', { type: 'audio/mpeg' }),
    )
    await user.click(screen.getByRole('button', { name: 'Preview uploaded recording' }))
    await waitFor(() => expect(audio.instances[0].play).toHaveBeenCalledOnce())
    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(audio.instances[0].pause).toHaveBeenCalledOnce()
    expect(audio.url.revokeObjectURL).toHaveBeenCalledWith('blob:verseabide-1')
  })

  it('keeps a manual draft and stops recording preview when returning to Bible selection', async () => {
    const audio = setupAudioPlayback()
    renderApp()
    await openManualAddForm(user)
    await user.type(screen.getByLabelText('Translation'), 'TPT')
    await user.upload(
      screen.getByLabelText('Verse audio'),
      new File(['recording'], 'verse.mp3', { type: 'audio/mpeg' }),
    )
    await user.click(screen.getByRole('button', { name: 'Preview uploaded recording' }))
    await waitFor(() => expect(audio.instances[0].play).toHaveBeenCalledOnce())
    await user.click(screen.getByRole('button', { name: 'Go back to Bible selection' }))
    expect(audio.instances[0].pause).toHaveBeenCalledOnce()
    expect(audio.url.revokeObjectURL).toHaveBeenCalledWith('blob:verseabide-1')
    await user.click(screen.getByRole('button', { name: /Enter manually/ }))
    expect(screen.getByLabelText('Translation')).toHaveValue('TPT')
    expect(screen.getByText('verse.mp3')).toBeInTheDocument()
  })

  it('previews an uploaded recording and releases its temporary URL when stopped', async () => {
    const audio = setupAudioPlayback()
    renderApp()
    await openManualAddForm(user)
    await user.upload(
      screen.getByLabelText(/Verse audio/),
      new File(['recording'], 'verse.mp3', { type: 'audio/mpeg' }),
    )

    await user.click(screen.getByRole('button', { name: 'Preview uploaded recording' }))
    await waitFor(() => expect(audio.instances[0].play).toHaveBeenCalledOnce())
    expect(audio.instances[0].src).toBe('blob:verseabide-1')

    await user.click(screen.getByRole('button', { name: 'Preview uploaded recording' }))
    expect(screen.getByRole('button', { name: 'Preview uploaded recording' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: 'Listen to recording' })).toBeInTheDocument()
    expect(audio.instances[0].pause).toHaveBeenCalledOnce()
    expect(audio.url.revokeObjectURL).toHaveBeenCalledWith('blob:verseabide-1')
  })

  it('keeps the add form open and reports an IndexedDB save failure', async () => {
    renderApp()
    await openManualAddForm(user)
    await user.type(screen.getByLabelText('Reference'), 'Luke 1:37')
    await user.type(screen.getByLabelText('Translation'), 'ESV')
    await user.type(screen.getByLabelText('Verse text'), 'Nothing is impossible.')
    await user.upload(
      screen.getByLabelText(/Verse audio/),
      new File(['recording'], 'verse.mp3', { type: 'audio/mpeg' }),
    )
    vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new Error('IndexedDB unavailable')
    })
    await reviewManualVerse(user)
    await user.click(screen.getByRole('button', { name: 'Save verse' }))

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(
        'The audio recording could not be saved on this device. Check available storage and try again.',
      ),
    )
    await user.click(screen.getByRole('button', { name: 'Back to entry' }))
    expect(screen.getByLabelText('Reference')).toHaveValue('Luke 1:37')
    expect(readStoredScriptures()).toHaveLength(0)
  })

  it('reports a missing local recording instead of falling back to text-to-speech', async () => {
    seedLibrary([makeScripture({ audioId: 'missing-audio' })])
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Listen' }))

    act(() => lastUtterance(speech.synthesis).onend?.())
    await waitFor(() =>
      expect(
        screen.getByText('The uploaded recording is no longer available on this device.'),
      ).toBeInTheDocument(),
    )
  })

  it('reports when a saved recording cannot be loaded from browser storage', async () => {
    seedLibrary([makeScripture({ audioId: 'unreadable-audio' })])
    vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new Error('IndexedDB unavailable')
    })
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Listen' }))

    act(() => lastUtterance(speech.synthesis).onend?.())
    await waitFor(() =>
      expect(
        screen.getByText('The uploaded recording could not be loaded from this device.'),
      ).toBeInTheDocument(),
    )
  })

  it('reports recording playback errors and stops the playlist', async () => {
    seedLibrary([makeScripture({ audioId: 'verse-1' })])
    await saveVerseAudio('verse-1', new Blob(['recording'], { type: 'audio/mpeg' }))
    const audio = setupAudioPlayback(() =>
      Promise.reject(new Error('Playback failed')),
    )
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Play verses' }))

    act(() => lastUtterance(speech.synthesis).onend?.())
    await waitFor(() =>
      expect(
        screen.getByText('The uploaded recording could not be played. Try another audio file.'),
      ).toBeInTheDocument(),
    )
    expect(audio.url.revokeObjectURL).toHaveBeenCalledWith('blob:verseabide-1')
    expect(screen.getByText('Ready')).toBeInTheDocument()
  })

  it('surfaces playback errors from the browser audio element', async () => {
    seedLibrary([makeScripture({ audioId: 'verse-1' })])
    await saveVerseAudio('verse-1', new Blob(['recording'], { type: 'audio/mpeg' }))
    const audio = setupAudioPlayback()
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Listen' }))

    act(() => lastUtterance(speech.synthesis).onend?.())
    await waitFor(() => expect(audio.instances[0]?.src).toMatch(/^blob:/))
    act(() => audio.instances[0].onerror?.())

    expect(
      screen.getByText('The uploaded recording could not be played. Try another audio file.'),
    ).toBeInTheDocument()
    expect(audio.url.revokeObjectURL).toHaveBeenCalledWith('blob:verseabide-1')
  })

  it('reports a recording resume failure without leaving the playlist active', async () => {
    seedLibrary([makeScripture({ audioId: 'verse-1' })])
    await saveVerseAudio('verse-1', new Blob(['recording'], { type: 'audio/mpeg' }))
    const audio = setupAudioPlayback()
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Play verses' }))
    act(() => lastUtterance(speech.synthesis).onend?.())
    await waitFor(() => expect(audio.instances[0]?.src).toMatch(/^blob:/))

    await user.click(screen.getByRole('button', { name: 'Pause playlist' }))
    audio.instances[0].play.mockRejectedValueOnce(new Error('Playback failed'))
    await user.click(screen.getByRole('button', { name: 'Resume playlist' }))

    await waitFor(() =>
      expect(
        screen.getByText('The uploaded recording could not be played. Try another audio file.'),
      ).toBeInTheDocument(),
    )
    expect(screen.getByText('Ready')).toBeInTheDocument()
  })

  it('deletes an attached recording when its verse is removed', async () => {
    seedLibrary([makeScripture({ audioId: 'verse-1' })])
    await saveVerseAudio('verse-1', new Blob(['recording'], { type: 'audio/mpeg' }))
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Remove Psalm 23:1' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete verse?' })
    expect(dialog).toHaveTextContent('its uploaded audio recording')
    await user.click(within(dialog).getByRole('button', { name: 'Delete verse' }))
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'My Treasures' })).toBeInTheDocument(),
    )
    expect(window.location.pathname).toBe('/my-verses')
    expect(screen.getByRole('button', { name: 'Add your first verse' })).toBeInTheDocument()
    expect(screen.queryByRole('complementary', { name: 'Your scripture library' })).not.toBeInTheDocument()
    await expect(readVerseAudio('verse-1')).resolves.toBeNull()
  })

  it('reports a recording cleanup failure while still removing the verse', async () => {
    seedLibrary([makeScripture({ audioId: 'verse-1' })])
    vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new Error('IndexedDB unavailable')
    })
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Remove Psalm 23:1' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Delete verse?' })).getByRole('button', { name: 'Delete verse' }))

    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'The verse was removed, but its audio recording or practice history could not be deleted from this device.',
      ),
    )
    expect(readStoredScriptures()).toHaveLength(0)
  })

  it('deletes recordings alongside verses when a folder is removed', async () => {
    seedLibrary(
      [makeScripture({ audioId: 'verse-1', folderId: 'recorded' })],
      [{ id: 'recorded', name: 'Recorded verses' }],
    )
    await saveVerseAudio('verse-1', new Blob(['recording'], { type: 'audio/mpeg' }))
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Options for Recorded verses folder' }))
    await user.click(
      screen.getByRole('button', { name: 'Delete Recorded verses folder' }),
    )
    expect(screen.getByRole('dialog', { name: 'Delete playlist?' })).toHaveTextContent(
      'Delete "Recorded verses"? Its 1 saved verse, attached audio recordings, and practice history will also be permanently deleted. This cannot be undone.',
    )
    await user.click(within(screen.getByRole('dialog', { name: 'Delete playlist?' })).getByRole('button', { name: 'Delete playlist' }))
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Options for Recorded verses folder' }),
      ).not.toBeInTheDocument(),
    )
    await expect(readVerseAudio('verse-1')).resolves.toBeNull()
  })

  it('reports recording cleanup failures while still deleting a folder', async () => {
    seedLibrary(
      [makeScripture({ audioId: 'verse-1', folderId: 'recorded' })],
      [{ id: 'recorded', name: 'Recorded verses' }],
    )
    vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new Error('IndexedDB unavailable')
    })
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Options for Recorded verses folder' }))
    await user.click(
      screen.getByRole('button', { name: 'Delete Recorded verses folder' }),
    )
    await user.click(within(screen.getByRole('dialog', { name: 'Delete playlist?' })).getByRole('button', { name: 'Delete playlist' }))

    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'The folder and verses were removed, but some audio recordings or practice history could not be deleted from this device.',
      ),
    )
    expect(readStoredScriptures()).toHaveLength(0)
    expect(JSON.parse(window.localStorage.getItem(FOLDERS_KEY) ?? '[]')).toEqual([])
  })

  it('shows add-form validation errors when submitted without required verse fields', async () => {
    renderApp()
    await openManualAddForm(user)
    fireEvent.submit(document.querySelector('.add-form') as HTMLFormElement)

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Add a reference, translation, and verse text.',
    )
    expect(readStoredScriptures()).toHaveLength(0)
  })

  it('creates folders, rejects duplicate names without changing case, and cancels creation', async () => {
    seedLibrary([makeScripture()])
    renderApp()
    const header = screen.getByRole('complementary', { name: 'Your scripture library' }).querySelector<HTMLElement>('.library-header')
    if (!header) throw new Error('Library header is missing.')
    const createFolderButton = within(header).getByRole('button', { name: 'Create folder' })
    expect(within(header).getByRole('button', { name: 'Add a verse' })).toHaveTextContent('Add verse')
    await user.click(createFolderButton)
    const dialog = screen.getByRole('dialog', { name: 'Create New Folder' })
    expect(within(dialog).getByLabelText('Folder Name')).toHaveFocus()
    await user.type(within(dialog).getByLabelText('Folder Name'), '  Marriage preparation  ')
    await user.click(within(dialog).getByRole('button', { name: 'Create Folder' }))

    expect(screen.getByRole('button', { name: 'Marriage preparation 0' })).toBeInTheDocument()
    expect(window.localStorage.getItem(FOLDERS_KEY)).toContain('Marriage preparation')

    await user.click(screen.getByRole('button', { name: 'Create folder' }))
    await user.type(screen.getByLabelText('Folder Name'), 'marriage preparation')
    await user.click(within(screen.getByRole('dialog', { name: 'Create New Folder' })).getByRole('button', { name: 'Create Folder' }))
    expect(screen.getByRole('alert')).toHaveTextContent(
      'A folder with that name already exists.',
    )

    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByLabelText('Folder Name')).not.toBeInTheDocument()
    expect(createFolderButton).toHaveFocus()
    await user.click(createFolderButton)
    fireEvent(screen.getByRole('dialog', { name: 'Create New Folder' }), new Event('cancel', { cancelable: true }))
    expect(createFolderButton).toHaveFocus()
    expect(screen.queryByLabelText('Folder Name')).not.toBeInTheDocument()
  })

  it('creates a folder with an optional description that persists and appears in its playlist', async () => {
    useMobileViewport()
    seedLibrary([makeScripture()])
    const app = renderApp()
    await user.click(screen.getByRole('button', { name: 'Create folder' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Create New Folder' }))
    await user.type(dialog.getByLabelText('Folder Name'), 'Humility')
    await user.type(dialog.getByLabelText('Description (optional)'), '  Verses on humility  ')
    await user.click(dialog.getByRole('button', { name: 'Create Folder' }))
    expect(JSON.parse(window.localStorage.getItem(FOLDERS_KEY) ?? '[]')[0]).toMatchObject({
      name: 'Humility',
      description: 'Verses on humility',
    })
    expect(screen.getByText('Verses on humility', { selector: '.treasure-album-description' })).toBeInTheDocument()
    expect(within(screen.getByRole('navigation', { name: 'Filter by folder' })).queryByText('Verses on humility')).not.toBeInTheDocument()

    app.unmount()
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Humility 0' }))
    expect(screen.getByText('Verses on humility', { selector: '.treasure-album-description' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Options for Humility folder' }))
    await user.click(screen.getByRole('button', { name: 'Rename' }))
    expect(screen.getByLabelText('Description (optional)')).toHaveValue('Verses on humility')
  })

  it('ignores a blank folder submission and clears the error when opening folder creation', async () => {
    seedLibrary([makeScripture()])
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Create folder' }))
    fireEvent.submit(document.querySelector('.folder-form') as HTMLFormElement)
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a folder name.')
    expect(screen.queryByRole('button', { name: /folder 0/i })).not.toBeInTheDocument()
  })

  it('saves the chosen folder icon and shows it on the folder and playlist after reload and rename', async () => {
    useMobileViewport()
    seedLibrary([makeScripture()])
    const app = renderApp()
    await user.click(screen.getByRole('button', { name: 'Create folder' }))
    const dialog = screen.getByRole('dialog', { name: 'Create New Folder' })
    await user.type(within(dialog).getByLabelText('Folder Name'), 'Prayer')
    await user.click(within(dialog).getByRole('button', { name: 'Faith' }))
    expect(within(dialog).queryByRole('button', { name: 'Heart icon' })).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Prayer icon' }))
    expect(within(dialog).getByRole('button', { name: 'Prayer icon' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(within(dialog).getByRole('button', { name: 'All' }))
    expect(within(dialog).getByRole('button', { name: 'Prayer icon' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(dialog).getByRole('button', { name: 'Home icon' })).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Create Folder' }))

    expect(JSON.parse(window.localStorage.getItem(FOLDERS_KEY) ?? '[]')).toEqual([
      { id: 'generated-1', name: 'Prayer', icon: 'prayer' },
    ])
    expect(screen.getByRole('button', { name: 'Prayer 0' }).querySelector('svg')).toHaveAttribute('data-icon', 'prayer')
    await user.click(screen.getByRole('button', { name: 'Options for Prayer folder' }))
    await user.click(screen.getByRole('button', { name: 'Rename' }))
    await user.clear(screen.getByLabelText('Folder name'))
    await user.type(screen.getByLabelText('Folder name'), 'Daily prayer')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    app.unmount()
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Daily prayer 0' }))
    expect(screen.getByRole('button', { name: 'Daily prayer 0' }).querySelector('svg')).toHaveAttribute('data-icon', 'prayer')
  })

  it('shows the default folder icon for previously saved folders', async () => {
    useMobileViewport()
    seedLibrary([makeScripture()], [{ id: 'old', name: 'Existing' }])
    renderApp()
    const folder = screen.getByRole('button', { name: 'Existing 0' })
    expect(folder.querySelector('svg')).toHaveAttribute('data-icon', 'folder')
    await user.click(folder)
  })

  it('offers new biblical icons and saves the Holy Spirit dove across reloads', async () => {
    useMobileViewport()
    seedLibrary([makeScripture()])
    const app = renderApp()
    await user.click(screen.getByRole('button', { name: 'Create folder' }))
    const dialog = screen.getByRole('dialog', { name: 'Create New Folder' })
    await user.click(within(dialog).getByRole('button', { name: 'All' }))
    const icons = within(within(dialog).getByRole('group', { name: 'Choose an Icon' })).getAllByRole('button')
    const names = icons.map((button) => button.getAttribute('aria-label'))
    expect(new Set(names).size).toBeGreaterThanOrEqual(25)
    expect(within(dialog).queryByRole('button', { name: 'Dove icon' })).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Lamb icon' })).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Faith' }))
    for (const name of ['Harp', 'Stone tablets', 'Shepherd’s staff', 'Ark', 'Bread', 'Holy Spirit dove']) {
      const icon = within(dialog).getByRole('button', { name: `${name} icon` })
      await user.click(icon)
      expect(icon).toHaveAttribute('aria-pressed', 'true')
    }
    await user.type(within(dialog).getByLabelText('Folder Name'), 'Faith')
    await user.click(within(dialog).getByRole('button', { name: 'Create Folder' }))
    app.unmount()
    renderApp()
    const folder = screen.getByRole('button', { name: 'Faith 0' })
    expect(folder.querySelector('svg')).toHaveAttribute('data-icon', 'pigeon')
    await user.click(folder)
  })

  it('saves the harp while preserving old folder icons', async () => {
    seedLibrary([makeScripture()], [
      { id: 'old-dove', name: 'Peace', icon: 'dove' },
      { id: 'old-lamb', name: 'Mercy', icon: 'lamb' },
    ])
    const app = renderApp()
    await user.click(screen.getByRole('button', { name: 'Create folder' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Create New Folder' }))
    await user.type(dialog.getByLabelText('Folder Name'), 'Grace')
    await user.click(dialog.getByRole('button', { name: 'Harp icon' }))
    await user.click(dialog.getByRole('button', { name: 'Create Folder' }))
    app.unmount()
    renderApp()
    expect(screen.getByRole('button', { name: 'Grace 0' }).querySelector('svg')).toHaveAttribute('data-icon', 'harp')
    expect(screen.getByRole('button', { name: 'Peace 0' }).querySelector('svg')).toHaveAttribute('data-icon', 'dove')
    expect(screen.getByRole('button', { name: 'Mercy 0' }).querySelector('svg')).toHaveAttribute('data-icon', 'lamb')
  })

  it('organizes a verse into a folder and updates its tags', async () => {
    seedLibrary(
      [makeScripture({ tags: ['old tag'] })],
      [{ id: 'prayer', name: 'Prayer' }],
    )
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Organize' }))

    const dialog = screen.getByRole('dialog', { name: 'Organize verse' })
    expect(dialog).toHaveTextContent('Psalm 23:1')
    expect(within(dialog).getByLabelText('Folder')).toHaveFocus()
    expect(screen.getByLabelText(/Tags/)).toHaveAttribute(
      'placeholder',
      'humility, grace, mercy, goodness, and kindness',
    )
    await user.selectOptions(screen.getByLabelText('Folder'), 'prayer')
    await user.clear(screen.getByLabelText(/Tags/))
    await user.type(screen.getByLabelText(/Tags/), '#new, NEW, quiet')
    await user.click(screen.getByRole('button', { name: 'Save organization' }))

    expect(screen.queryByRole('dialog', { name: 'Organize verse' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Organize' })).toHaveFocus()
    expect(screen.getByText('Prayer', { selector: '.verse-folder-badge' })).toBeInTheDocument()
    expect(document.querySelector('.tag-chip')).toHaveTextContent('#new')
    expect(document.querySelectorAll('.tag-chip')[1]).toHaveTextContent('#quiet')
    expect(readStoredScriptures()[0]).toMatchObject({
      folderId: 'prayer',
      tags: ['new', 'quiet'],
    })
    expect(screen.getByRole('button', { name: 'Organize' })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
  })

  it('cancels organization edits without persisting them', async () => {
    seedLibrary([makeScripture({ tags: ['original'] })])
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Organize' }))
    await user.clear(screen.getByLabelText(/Tags/))
    await user.type(screen.getByLabelText(/Tags/), 'changed')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(document.querySelector('.tag-chip')).toHaveTextContent('#original')
    expect(document.querySelector('.tag-chip')).not.toHaveTextContent('#changed')
    expect(readStoredScriptures()[0].tags).toEqual(['original'])
  })

  it('closes the organize modal on Escape and returns focus without saving', async () => {
    seedLibrary([makeScripture({ tags: ['original'] })])
    renderApp()
    const button = screen.getByRole('button', { name: 'Organize' })
    await user.click(button)
    const dialog = screen.getByRole('dialog', { name: 'Organize verse' })
    await user.clear(within(dialog).getByLabelText(/Tags/))
    await user.type(within(dialog).getByLabelText(/Tags/), 'changed')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Organize verse' })).not.toBeInTheDocument()
    expect(button).toHaveFocus()
    expect(readStoredScriptures()[0].tags).toEqual(['original'])
  })

  it('organizes the originally opened verse if playback advances', async () => {
    seedLibrary([
      makeScripture({ id: 'one', reference: 'First 1:1' }),
      makeScripture({ id: 'two', reference: 'Second 2:2' }),
    ])
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Play verses' }))
    await user.click(screen.getByRole('button', { name: 'Organize' }))
    act(() => lastUtterance(speech.synthesis).onend?.())
    const dialog = screen.getByRole('dialog', { name: 'Organize verse' })
    expect(dialog).toHaveTextContent('First 1:1')
    await user.type(within(dialog).getByLabelText(/Tags/), 'hope')
    await user.click(within(dialog).getByRole('button', { name: 'Save organization' }))
    expect(readStoredScriptures().map((verse) => verse.tags)).toEqual([['hope'], []])
  })

  it('requires confirmation before removing a verse and selects the next verse afterward', async () => {
    seedLibrary([
      makeScripture({ id: 'first', reference: 'First 1:1' }),
      makeScripture({ id: 'second', reference: 'Second 2:2' }),
    ])
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Remove First 1:1' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete verse?' })
    expect(dialog).toHaveTextContent('Delete First 1:1 from your library?')
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(readStoredScriptures()).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Remove First 1:1' })).toHaveFocus()

    await user.click(screen.getByRole('button', { name: 'Remove First 1:1' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Delete verse?' })).getByRole('button', { name: 'Delete verse' }))
    expect(screen.getByRole('heading', { name: 'Second 2:2' })).toBeInTheDocument()
    expect(readStoredScriptures().map((verse) => verse.id)).toEqual(['second'])
  })

  it('renames a folder without changing its verses and persists the name', async () => {
    useMobileViewport()
    const verses = [
      makeScripture({ id: 'one', reference: 'First 1:1', folderId: 'prayer', practiceCount: 2 }),
      makeScripture({ id: 'two', reference: 'Second 2:2', folderId: 'prayer', tags: ['hope'] }),
      makeScripture({ id: 'outside', reference: 'Outside 3:3' }),
    ]
    seedLibrary(verses, [{ id: 'prayer', name: 'Prayer' }])
    const app = renderApp()
    await user.click(screen.getByRole('button', { name: 'Prayer 2' }))
    await user.click(screen.getByRole('button', { name: 'Play folder' }))
    await user.click(screen.getByRole('button', { name: 'Options for Prayer folder' }))
    await user.click(screen.getByRole('button', { name: 'Rename' }))
    await user.clear(screen.getByLabelText('Folder name'))
    await user.type(screen.getByLabelText('Folder name'), '  Daily prayer  ')
    await user.type(screen.getByLabelText('Description (optional)'), 'A quiet collection')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(screen.getByText('Playing Daily prayer')).toBeInTheDocument()
    expect(screen.getByText('Verses in Daily prayer')).toBeInTheDocument()
    expect(screen.getByText('A quiet collection', { selector: '.treasure-album-description' })).toBeInTheDocument()
    expect(within(screen.getByRole('navigation', { name: 'Filter by folder' })).queryByText('A quiet collection')).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Verse list' }).querySelectorAll('.verse-list-item')).toHaveLength(2)
    expect(readStoredScriptures()).toEqual(verses)
    expect(JSON.parse(window.localStorage.getItem(FOLDERS_KEY) ?? '[]')).toEqual([
      { id: 'prayer', name: 'Daily prayer', description: 'A quiet collection' },
    ])
    app.unmount()
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Daily prayer 2' }))
    expect(screen.getByText('Verses in Daily prayer')).toBeInTheDocument()
    expect(screen.getByText('A quiet collection', { selector: '.treasure-album-description' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Options for Daily prayer folder' }))
    await user.click(screen.getByRole('button', { name: 'Rename' }))
    expect(screen.getByLabelText('Description (optional)')).toHaveValue('A quiet collection')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('region', { name: 'Verse list' }).querySelectorAll('.verse-list-item')).toHaveLength(2)
  })

  it('validates folder renames and allows cancel and escape', async () => {
    seedLibrary([makeScripture()], [
      { id: 'prayer', name: 'Prayer' },
      { id: 'hope', name: 'Hope' },
    ])
    renderApp()
    const options = screen.getByRole('button', { name: 'Options for Prayer folder' })
    await user.click(options)
    await user.click(screen.getByRole('button', { name: 'Rename' }))
    await user.clear(screen.getByLabelText('Folder name'))
    await user.type(screen.getByLabelText('Folder name'), '   ')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a folder name.')
    await user.clear(screen.getByLabelText('Folder name'))
    await user.type(screen.getByLabelText('Folder name'), 'hOpE')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(screen.getByRole('alert')).toHaveTextContent('A folder with that name already exists.')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(options).toHaveFocus()
    expect(options).toHaveAttribute('aria-expanded', 'false')
    await user.click(options)
    await user.keyboard('{Escape}')
    expect(options).toHaveFocus()
    expect(options).toHaveAttribute('aria-expanded', 'false')
    await user.click(options)
    fireEvent.click(screen.getByRole('dialog', { name: 'Prayer options' }))
    expect(options).toHaveAttribute('aria-expanded', 'false')
    expect(JSON.parse(window.localStorage.getItem(FOLDERS_KEY) ?? '[]')[0].name).toBe('Prayer')
    await user.click(options)
    await user.click(screen.getByRole('button', { name: 'Rename' }))
    await user.clear(screen.getByLabelText('Folder name'))
    await user.type(screen.getByLabelText('Folder name'), 'prayer')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(JSON.parse(window.localStorage.getItem(FOLDERS_KEY) ?? '[]')[0].name).toBe('prayer')
  })

  it('reports a storage failure when renaming a folder', async () => {
    seedLibrary([makeScripture({ folderId: 'prayer' })], [{ id: 'prayer', name: 'Prayer' }])
    renderApp()
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage disabled')
    })
    await user.click(screen.getByRole('button', { name: 'Options for Prayer folder' }))
    await user.click(screen.getByRole('button', { name: 'Rename' }))
    await user.clear(screen.getByLabelText('Folder name'))
    await user.type(screen.getByLabelText('Folder name'), 'New name')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(within(screen.getByRole('dialog', { name: 'Edit folder' })).getByRole('alert')).toHaveTextContent(
      'Could not save your folders. Check your browser storage settings.',
    )
    expect(JSON.parse(window.localStorage.getItem(FOLDERS_KEY) ?? '[]')[0].name).toBe('Prayer')
  })

  it('warns before deleting a folder and its verses, and leaves data intact on cancellation', async () => {
    seedLibrary(
      [
        makeScripture({ id: 'in-folder', folderId: 'marriage' }),
        makeScripture({ id: 'outside', reference: 'Outside 1:1' }),
      ],
      [{ id: 'marriage', name: 'Marriage' }],
    )
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Options for Marriage folder' }))
    const deleteButton = screen.getByRole('button', { name: 'Delete Marriage folder' })
    await user.click(deleteButton)
    expect(screen.getByRole('dialog', { name: 'Delete playlist?' })).toHaveTextContent(
      'Delete "Marriage"? Its 1 saved verse, attached audio recordings, and practice history will also be permanently deleted. This cannot be undone.',
    )
    await user.click(within(screen.getByRole('dialog', { name: 'Delete playlist?' })).getByRole('button', { name: 'Cancel' }))
    expect(readStoredScriptures()).toHaveLength(2)

    await user.click(screen.getByRole('button', { name: 'Options for Marriage folder' }))
    await user.click(screen.getByRole('button', { name: 'Delete Marriage folder' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Delete playlist?' })).getByRole('button', { name: 'Delete playlist' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Options for Marriage folder' })).not.toBeInTheDocument())
    expect(readStoredScriptures().map((verse) => verse.id)).toEqual(['outside'])
    expect(screen.getByRole('heading', { name: 'Outside 1:1' })).toBeInTheDocument()
  })

  it('uses plural deletion warnings for multiple verses and handles empty folders', async () => {
    seedLibrary(
      [
        makeScripture({ id: 'one', folderId: 'empty-at-first' }),
        makeScripture({ id: 'two', folderId: 'empty-at-first' }),
        makeScripture({ id: 'outside', reference: 'Outside 1:1' }),
      ],
      [{ id: 'empty-at-first', name: 'Study' }, { id: 'empty', name: 'Unused' }],
    )
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Options for Study folder' }))
    await user.click(screen.getByRole('button', { name: 'Delete Study folder' }))
    expect(screen.getByRole('dialog', { name: 'Delete playlist?' })).toHaveTextContent(
      'Delete "Study"? Its 2 saved verses, attached audio recordings, and practice history will also be permanently deleted. This cannot be undone.',
    )
    await user.click(within(screen.getByRole('dialog', { name: 'Delete playlist?' })).getByRole('button', { name: 'Delete playlist' }))
    await user.click(screen.getByRole('button', { name: 'Options for Unused folder' }))
    await user.click(screen.getByRole('button', { name: 'Delete Unused folder' }))
    expect(screen.getByRole('dialog', { name: 'Delete playlist?' })).toHaveTextContent(
      'Delete the empty folder "Unused"? This cannot be undone.',
    )
    await user.click(within(screen.getByRole('dialog', { name: 'Delete playlist?' })).getByRole('button', { name: 'Delete playlist' }))
    expect(readStoredScriptures().map((verse) => verse.id)).toEqual(['outside'])
    expect(screen.getByRole('heading', { name: 'Outside 1:1' })).toBeInTheDocument()
    expect(JSON.parse(window.localStorage.getItem(FOLDERS_KEY) ?? '[]')).toEqual([])
  })

  it('hides, reveals, hides again, and records remembered practice', async () => {
    seedLibrary([makeScripture()])
    renderApp()

    await user.click(screen.getByRole('button', { name: /Practice recall/ }))
    expect(
      screen.getByText('Take a breath. Say the verse from memory.', {
        selector: '.verse-text',
      }),
    ).toBeInTheDocument()
    expect(screen.getByText('YOUR VERSE IS HIDDEN')).toBeInTheDocument()
    expect(screen.getByText('Practiced 1 time')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Reveal verse/ }))
    expect(
      screen.getByText('The Lord is my shepherd.', { selector: '.verse-text' }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Hide verse' }))
    expect(
      screen.getByText('Take a breath. Say the verse from memory.', {
        selector: '.verse-text',
      }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Reveal verse/ }))
    await user.click(screen.getByRole('button', { name: /I remembered it/ }))

    expect(
      screen.getByText('The Lord is my shepherd.', { selector: '.verse-text' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Practiced 1 time · remembered 1 time')).toBeInTheDocument()
    expect(readStoredScriptures()[0]).toMatchObject({
      practiceCount: 1,
      rememberedCount: 1,
    })
    expect(readStoredScriptures()[0].lastPracticedAt).toEqual(expect.any(String))
    expect(readStoredScriptures()[0].lastRememberedAt).toEqual(expect.any(String))
  })

  it('filters voices to English, persists voice choice, and speaks the reference with the verse', async () => {
    seedLibrary([makeScripture()])
    renderApp()
    const expandedPlayer = await openPlayer(user)
    const voiceSelect = screen.getByLabelText(/Voice/)
    const options = within(voiceSelect).getAllByRole('option')

    expect(options.map((option) => option.textContent)).toEqual([
      'System default',
      'English UK (en-GB)',
      'English US (en-US)',
    ])
    expect(within(voiceSelect).queryByRole('option', { name: /French/ })).not.toBeInTheDocument()

    await user.selectOptions(voiceSelect, 'voice-us')
    expect(window.localStorage.getItem(VOICE_KEY)).toBe('voice-us')
    await user.click(within(expandedPlayer).getByRole('button', { name: 'Close player' }))
    await user.click(screen.getByRole('button', { name: 'Listen' }))
    const utterance = lastUtterance(speech.synthesis)
    expect(utterance.text).toBe('Psalm chapter 23 verse 1. The Lord is my shepherd.')
    expect(utterance.voice?.voiceURI).toBe('voice-us')
    expect(utterance.lang).toBe('en-US')
    expect(screen.getByRole('button', { name: 'Stop listening' })).toBeInTheDocument()

    utterance.onend?.()
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Listen' })).toBeInTheDocument(),
    )
  })

  it('only formats the reference for speech, not the displayed verse text', async () => {
    seedLibrary([makeScripture({ reference: 'John 3:16-18', text: 'Meet at 10:30.' })])
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Listen' }))

    expect(lastUtterance(speech.synthesis).text).toBe('John chapter 3 verse 16 through 18. Meet at 10:30.')
    expect(screen.getByRole('heading', { name: 'John 3:16-18' })).toBeInTheDocument()
  })

  it('lets users choose the default listening voice while adding a verse', async () => {
    renderApp()
    await openManualAddForm(user)
    await user.selectOptions(screen.getByLabelText(/Voice for listening/), 'voice-us')

    expect(window.localStorage.getItem(VOICE_KEY)).toBe('voice-us')
    await user.type(screen.getByLabelText('Reference'), 'Romans 12:12')
    await user.type(screen.getByLabelText('Translation'), 'NIV')
    await user.type(screen.getByLabelText('Verse text'), 'Be joyful in hope.')
    await reviewManualVerse(user)
    await user.click(screen.getByRole('button', { name: 'Save verse' }))

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Romans 12:12' })).toBeInTheDocument(),
    )
    await user.click(screen.getByRole('button', { name: 'Listen' }))
    expect(lastUtterance(speech.synthesis).voice?.voiceURI).toBe('voice-us')
  })

  it('updates voice options when browser voices change and supports system default', async () => {
    seedLibrary([makeScripture()])
    renderApp()
    await openPlayer(user)
    expect(screen.getByText('Voices available on this device')).toBeInTheDocument()
    expect(speech.listenerCount()).toBe(1)

    speech.setVoices([makeVoice('Italian', 'it-IT'), makeVoice('English', 'en')])
    await waitFor(() =>
      expect(screen.getByRole('option', { name: 'English (en)' })).toBeInTheDocument(),
    )
    expect(screen.queryByRole('option', { name: /Italian/ })).not.toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText(/Voice/), '')
    expect(window.localStorage.getItem(VOICE_KEY)).toBeNull()
    cleanup()
    expect(speech.synthesis.removeEventListener).toHaveBeenCalledWith(
      'voiceschanged',
      expect.any(Function),
    )
  })

  it('loads no available voices and falls back to system voice when the saved voice is missing', async () => {
    seedLibrary([makeScripture()])
    window.localStorage.setItem(VOICE_KEY, 'missing-voice')
    speech.setVoices([])
    renderApp()
    const expandedPlayer = await openPlayer(user)

    expect(screen.getByText(/No English voices found/)).toBeInTheDocument()
    expect(screen.getByLabelText(/Voice/)).toHaveValue('')
    await user.click(within(expandedPlayer).getByRole('button', { name: 'Close player' }))
    await user.click(screen.getByRole('button', { name: 'Listen' }))
    expect(lastUtterance(speech.synthesis).voice).toBeNull()
  })

  it('refreshes late-loading Android-style English voices in the player', async () => {
    speech.synthesis.getVoices.mockReturnValue([])
    seedLibrary([makeScripture()])
    renderApp()
    const player = await openPlayer(user)
    expect(within(player).getByText(/No English voices found/)).toBeVisible()

    speech.synthesis.getVoices.mockReturnValue([
      makeVoice('English India', 'en_IN', 'android-voice'),
      makeVoice('French', 'fr_FR'),
    ])
    await user.click(within(player).getByRole('button', { name: 'Refresh voices' }))
    const voice = within(player).getByLabelText(/Voice/)
    expect(within(voice).getByRole('option', { name: 'English India (en_IN)' })).toBeInTheDocument()
    expect(within(voice).queryByRole('option', { name: /French/ })).not.toBeInTheDocument()
    await user.selectOptions(voice, 'android-voice')
    await user.click(within(player).getByRole('button', { name: 'Play verses' }))
    expect(lastUtterance(speech.synthesis).lang).toBe('en-IN')
    expect(lastUtterance(speech.synthesis).voice?.voiceURI).toBe('android-voice')
  })

  it('refreshes voices on focus without a voiceschanged event', async () => {
    speech.synthesis.getVoices.mockReturnValue([])
    renderApp()
    await openManualAddForm(user)
    speech.synthesis.getVoices.mockReturnValue([makeVoice('English UK', 'en_GB')])
    await user.click(screen.getByLabelText(/Voice for listening/))
    expect(screen.getByRole('option', { name: 'English UK (en_GB)' })).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText(/Voice for listening/), 'English UK-en_GB')
    await user.type(screen.getByLabelText('Reference'), 'Romans 12:12')
    await user.type(screen.getByLabelText('Verse text'), 'Be joyful in hope.')
    await user.click(screen.getByRole('button', { name: 'Listen with voice' }))
    expect(lastUtterance(speech.synthesis).voice?.voiceURI).toBe('English UK-en_GB')
    expect(lastUtterance(speech.synthesis).lang).toBe('en-GB')
  })

  it('refreshes voices when returning to the app from device settings', async () => {
    speech.synthesis.getVoices.mockReturnValue([])
    seedLibrary([makeScripture()])
    renderApp()
    const player = await openPlayer(user)
    speech.synthesis.getVoices.mockReturnValue([makeVoice('English India', 'en_IN')])
    fireEvent(document, new Event('visibilitychange'))
    expect(within(player).getByRole('option', { name: 'English India (en_IN)' })).toBeInTheDocument()
  })

  it('handles non-cancel speech errors', async () => {
    seedLibrary([makeScripture()])
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Listen' }))
    const utterance = lastUtterance(speech.synthesis)
    act(() => utterance.onerror?.({ error: 'network' }))
    expect(screen.getByText('The verse could not be played. Try again.')).toBeInTheDocument()
  })

  it('plays each verse the selected number of times before advancing and looping', async () => {
    seedLibrary([
      makeScripture({ id: 'one', reference: 'First 1:1' }),
      makeScripture({ id: 'two', reference: 'Second 2:2' }),
    ])
    renderApp()
    const dock = screen.getByRole('region', { name: 'Verse playlist player' })
    expect(within(dock).getByLabelText('Plays per verse')).toHaveValue('1')
    expect(within(within(dock).getByLabelText('Plays per verse')).getAllByRole('option')).toHaveLength(4)
    await user.selectOptions(within(dock).getByLabelText('Plays per verse'), '4')
    await user.click(within(dock).getByRole('button', { name: 'Repeat playlist' }))
    await user.click(within(dock).getByRole('button', { name: 'Play verses' }))
    for (const reference of ['First 1:1', 'Second 2:2', 'First 1:1']) {
      for (let play = 0; play < 4; play += 1) {
        expect(lastUtterance(speech.synthesis).text).toContain(reference)
        act(() => lastUtterance(speech.synthesis).onend?.())
      }
    }
    expect(lastUtterance(speech.synthesis).text).toContain('Second 2:2')
  })

  it('repeats a standalone listen and stops without restarting it', async () => {
    seedLibrary([makeScripture()])
    renderApp()
    await user.selectOptions(screen.getByLabelText('Plays per verse'), '3')
    await user.click(screen.getByRole('button', { name: 'Listen' }))
    act(() => lastUtterance(speech.synthesis).onend?.())
    const second = lastUtterance(speech.synthesis)
    expect(speech.synthesis.speak).toHaveBeenCalledTimes(2)
    await user.click(screen.getByRole('button', { name: 'Stop listening' }))
    act(() => second.onend?.())
    expect(speech.synthesis.speak).toHaveBeenCalledTimes(2)
  })

  it('resets the play count when skipping and applies changes during playback', async () => {
    seedLibrary([
      makeScripture({ id: 'one', reference: 'First 1:1' }),
      makeScripture({ id: 'two', reference: 'Second 2:2' }),
    ])
    renderApp()
    const dock = screen.getByRole('region', { name: 'Verse playlist player' })
    await user.selectOptions(within(dock).getByLabelText('Plays per verse'), '3')
    await user.click(within(dock).getByRole('button', { name: 'Play verses' }))
    act(() => lastUtterance(speech.synthesis).onend?.())
    await user.click(within(dock).getByRole('button', { name: 'Next verse' }))
    expect(lastUtterance(speech.synthesis).text).toContain('Second 2:2')
    act(() => lastUtterance(speech.synthesis).onend?.())
    expect(lastUtterance(speech.synthesis).text).toContain('Second 2:2')
    await user.selectOptions(within(dock).getByLabelText('Plays per verse'), '2')
    act(() => lastUtterance(speech.synthesis).onend?.())
    expect(within(dock).getByText('Ready')).toBeInTheDocument()
  })

  it('swipes the player card through the current queue without disrupting vertical gestures', async () => {
    seedLibrary([
      makeScripture({ id: 'one', reference: 'First 1:1', translation: 'NET' }),
      makeScripture({ id: 'two', reference: 'Second 2:2' }),
    ])
    renderApp()
    const player = await openPlayer(user)
    const card = player.querySelector<HTMLElement>('.expanded-verse-card')
    if (!card) throw new Error('The player card is missing.')
    const swipe = (startX: number, startY: number, endX: number, endY: number) => {
      fireEvent.touchStart(card, { touches: [{ clientX: startX, clientY: startY }] })
      fireEvent.touchEnd(card, { touches: [], changedTouches: [{ clientX: endX, clientY: endY }] })
    }

    await user.click(within(player).getByRole('button', { name: 'Play verses' }))
    const first = lastUtterance(speech.synthesis)
    swipe(100, 100, 200, 100)
    swipe(200, 100, 180, 100)
    swipe(200, 100, 140, 180)
    fireEvent.touchStart(card, { touches: [{ clientX: 200, clientY: 100 }] })
    fireEvent.touchCancel(card)
    fireEvent.touchEnd(card, { touches: [], changedTouches: [{ clientX: 100, clientY: 100 }] })
    fireEvent.touchStart(card, { touches: [{ clientX: 200, clientY: 100 }] })
    fireEvent.touchMove(card, { touches: [{ clientX: 200, clientY: 100 }, { clientX: 220, clientY: 100 }] })
    fireEvent.touchEnd(card, { touches: [], changedTouches: [{ clientX: 100, clientY: 100 }] })
    const link = within(card).getByRole('link', { name: 'NET' })
    fireEvent.touchStart(link, { touches: [{ clientX: 200, clientY: 100 }] })
    fireEvent.touchEnd(link, { touches: [], changedTouches: [{ clientX: 100, clientY: 100 }] })
    expect(lastUtterance(speech.synthesis)).toBe(first)

    swipe(200, 100, 100, 100)
    expect(lastUtterance(speech.synthesis).text).toContain('Second 2:2')
    const second = lastUtterance(speech.synthesis)
    swipe(200, 100, 100, 100)
    expect(lastUtterance(speech.synthesis)).toBe(second)
    swipe(100, 100, 200, 100)
    expect(lastUtterance(speech.synthesis).text).toContain('First 1:1')
    await user.click(within(player).getByRole('button', { name: 'Repeat playlist' }))
    swipe(100, 100, 200, 100)
    expect(lastUtterance(speech.synthesis).text).toContain('Second 2:2')
  })

  it('swipes through a My Treasures playlist before playback and follows a reordered queue', async () => {
    seedLibrary(
      [
        makeScripture({ id: 'one', reference: 'First 1:1', folderId: 'prayer' }),
        makeScripture({ id: 'two', reference: 'Second 2:2', folderId: 'prayer' }),
        makeScripture({ id: 'three', reference: 'Third 3:3', folderId: 'prayer' }),
        makeScripture({ id: 'other', reference: 'Other 4:4' }),
      ],
      [{ id: 'prayer', name: 'Prayer' }],
    )
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Prayer 3' }))
    const player = await openPlayer(user)
    const card = player.querySelector<HTMLElement>('.expanded-verse-card')
    if (!card) throw new Error('The player card is missing.')
    expect(within(player).queryByText('Swipe the card to change verses')).not.toBeInTheDocument()
    const queue = within(player).getByRole('list', { name: 'Upcoming verses' })
    within(queue).getByRole('button', { name: 'Reorder upcoming Third 3:3' }).focus()
    await user.keyboard('{ArrowUp}')
    fireEvent.touchStart(card, { touches: [{ clientX: 200, clientY: 100 }] })
    fireEvent.touchMove(card, { touches: [{ clientX: 140, clientY: 102 }] })
    expect(card.style.transform).toBe('translateX(-60px)')
    fireEvent.touchEnd(card, { touches: [], changedTouches: [{ clientX: 100, clientY: 102 }] })
    expect(lastUtterance(speech.synthesis).text).toContain('Third 3:3')
    expect(within(player).getByRole('heading', { name: 'Up Next (1)' })).toBeVisible()
    expect(within(player).getByRole('listitem')).toHaveTextContent('Second 2:2')
    fireEvent.touchStart(card, { touches: [{ clientX: 200, clientY: 100 }] })
    fireEvent.touchEnd(card, { touches: [], changedTouches: [{ clientX: 100, clientY: 100 }] })
    expect(lastUtterance(speech.synthesis).text).toContain('Second 2:2')
    fireEvent.touchStart(card, { touches: [{ clientX: 100, clientY: 100 }] })
    fireEvent.touchEnd(card, { touches: [], changedTouches: [{ clientX: 200, clientY: 100 }] })
    expect(lastUtterance(speech.synthesis).text).toContain('Third 3:3')
  })

  it('starts the displayed My Treasures queue when swiping before playback', async () => {
    seedLibrary([
      makeScripture({ id: 'one', reference: 'First 1:1', folderId: 'prayer' }),
      makeScripture({ id: 'two', reference: 'Second 2:2', folderId: 'prayer' }),
    ], [{ id: 'prayer', name: 'Prayer' }])
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Prayer 2' }))
    const player = await openPlayer(user)
    const card = player.querySelector<HTMLElement>('.expanded-verse-card')
    if (!card) throw new Error('The player card is missing.')
    fireEvent.touchStart(card, { touches: [{ clientX: 200, clientY: 100 }] })
    fireEvent.touchEnd(card, { touches: [], changedTouches: [{ clientX: 100, clientY: 100 }] })
    expect(lastUtterance(speech.synthesis).text).toContain('Second 2:2')
    expect(within(player).getByText('Verse 2 of 2')).toBeInTheDocument()
    expect(within(player).getByRole('button', { name: 'Pause playlist' })).toBeEnabled()
  })

  it('reports unsupported audio when swiping to a spoken verse before playback', async () => {
    seedLibrary([
      makeScripture({ id: 'one', reference: 'First 1:1' }),
      makeScripture({ id: 'two', reference: 'Second 2:2' }),
    ])
    Reflect.deleteProperty(window, 'speechSynthesis')
    renderApp()
    const player = await openPlayer(user)
    const card = player.querySelector<HTMLElement>('.expanded-verse-card')
    if (!card) throw new Error('The player card is missing.')
    fireEvent.touchStart(card, { touches: [{ clientX: 200, clientY: 100 }] })
    fireEvent.touchEnd(card, { touches: [], changedTouches: [{ clientX: 100, clientY: 100 }] })
    expect(within(player).getByText('Audio playback is not supported in this browser.')).toBeInTheDocument()
    expect(within(player).getByText('Ready')).toBeInTheDocument()
  })

  it('animates the swipe and ignores a pending transition if playback changes', async () => {
    seedLibrary([
      makeScripture({ id: 'one', reference: 'First 1:1' }),
      makeScripture({ id: 'two', reference: 'Second 2:2' }),
      makeScripture({ id: 'three', reference: 'Third 3:3' }),
    ])
    renderApp()
    const player = await openPlayer(user)
    const card = player.querySelector<HTMLElement>('.expanded-verse-card')
    if (!card) throw new Error('The player card is missing.')
    const animations: Array<{ onfinish: (() => void) | null; cancel: ReturnType<typeof vi.fn> }> = []
    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, 300))
    Object.defineProperty(card, 'animate', { value: vi.fn(() => {
      const animation = { onfinish: null, cancel: vi.fn() }
      animations.push(animation)
      return animation
    }) })
    const swipe = () => {
      fireEvent.touchStart(card, { touches: [{ clientX: 200, clientY: 100 }] })
      fireEvent.touchMove(card, { touches: [{ clientX: 140, clientY: 100 }] })
      fireEvent.touchEnd(card, { touches: [], changedTouches: [{ clientX: 100, clientY: 100 }] })
    }
    swipe()
    expect(speech.synthesis.speak).not.toHaveBeenCalled()
    act(() => animations[0].onfinish?.())
    expect(lastUtterance(speech.synthesis).text).toContain('Second 2:2')
    expect(animations).toHaveLength(2)
    act(() => animations[1].onfinish?.())
    swipe()
    await user.click(within(player).getByRole('button', { name: 'Previous verse' }))
    const calls = speech.synthesis.speak.mock.calls.length
    act(() => animations[2].onfinish?.())
    expect(speech.synthesis.speak).toHaveBeenCalledTimes(calls)
    expect(lastUtterance(speech.synthesis).text).toContain('First 1:1')
  })

  it.each(['canceled', 'interrupted'])(
    'does not show an audio error for the %s speech event',
    async (error) => {
      seedLibrary([makeScripture()])
      renderApp()
      await user.click(screen.getByRole('button', { name: 'Listen' }))
      lastUtterance(speech.synthesis).onerror?.({ error })
      expect(screen.queryByText('The verse could not be played. Try again.')).not.toBeInTheDocument()
    },
  )

  it('shows a clear message when speech synthesis is unavailable', async () => {
    seedLibrary([makeScripture()])
    Reflect.deleteProperty(window, 'speechSynthesis')
    renderApp()
    const expandedPlayer = await openPlayer(user)

    expect(screen.getByLabelText(/Voice/)).toBeDisabled()
    await user.click(within(expandedPlayer).getByRole('button', { name: 'Close player' }))
    await user.click(screen.getByRole('button', { name: 'Listen' }))
    expect(
      screen.getByText('Audio playback is not supported in this browser.'),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Play verses' }))
    expect(
      screen.getAllByText('Audio playback is not supported in this browser.'),
    ).toHaveLength(1)
  })

  it('plays, pauses, resumes, advances, and stops a playlist at its boundary', async () => {
    seedLibrary([
      makeScripture({ id: 'one', reference: 'First 1:1' }),
      makeScripture({ id: 'two', reference: 'Second 2:2', text: 'Second verse.' }),
    ])
    renderApp()
    expect(screen.getByRole('button', { name: 'Previous verse' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Next verse' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Play verses' }))
    expect(screen.getByText('Playing All verses')).toBeInTheDocument()
    expect(screen.getByText('Verse 1 of 2')).toBeInTheDocument()
    expect(lastUtterance(speech.synthesis).text).toBe('First 1:1. The Lord is my shepherd.')
    expect(screen.getByRole('button', { name: 'Next verse' })).toBeEnabled()

    await user.click(screen.getByRole('button', { name: 'Pause playlist' }))
    expect(speech.synthesis.pause).toHaveBeenCalled()
    expect(screen.getByText('Paused')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Resume playlist' }))
    expect(speech.synthesis.resume).toHaveBeenCalled()
    expect(screen.getByText('Verse 1 of 2')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Next verse' }))
    expect(screen.getByText('Verse 2 of 2')).toBeInTheDocument()
    expect(lastUtterance(speech.synthesis).text).toBe('Second 2:2. Second verse.')
    expect(screen.getByRole('button', { name: 'Next verse' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Previous verse' }))
    expect(screen.getByText('Verse 1 of 2')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Stop playlist' }))
    expect(screen.getByText('Ready')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Play verses' })).toBeInTheDocument()
  })

  it('automatically advances when narration finishes and stops at the last verse', async () => {
    seedLibrary([
      makeScripture({ id: 'one', reference: 'First 1:1' }),
      makeScripture({ id: 'two', reference: 'Second 2:2' }),
    ])
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Play verses' }))

    lastUtterance(speech.synthesis).onend?.()
    await waitFor(() => expect(screen.getByText('Verse 2 of 2')).toBeInTheDocument())
    expect(lastUtterance(speech.synthesis).text).toBe('Second 2:2. The Lord is my shepherd.')

    lastUtterance(speech.synthesis).onend?.()
    await waitFor(() => expect(screen.getByText('Ready')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Play verses' })).toBeInTheDocument()
  })

  it('loops playlist playback and wraps previous/next navigation', async () => {
    seedLibrary([
      makeScripture({ id: 'one', reference: 'First 1:1' }),
      makeScripture({ id: 'two', reference: 'Second 2:2' }),
    ])
    renderApp()
    await openPlayer(user)
    await user.click(screen.getByRole('button', { name: 'Repeat playlist' }))
    expect(screen.getByRole('button', { name: 'Repeat playlist' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await user.click(screen.getByRole('button', { name: 'Play verses' }))
    expect(screen.getByRole('button', { name: 'Previous verse' })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Previous verse' }))
    expect(screen.getByText('Verse 2 of 2')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Next verse' }))
    expect(screen.getByText('Verse 1 of 2')).toBeInTheDocument()
  })

  it('supports folder playback and reflects the selected folder in the playlist source', async () => {
    seedLibrary(
      [
        makeScripture({ id: 'one', folderId: 'folder' }),
        makeScripture({ id: 'two', reference: 'Second 2:2', folderId: 'folder' }),
        makeScripture({ id: 'three', reference: 'Third 3:3' }),
      ],
      [{ id: 'folder', name: 'Prayer' }],
    )
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Prayer 2' }))
    expect(screen.getByRole('button', { name: 'Play folder' })).toBeInTheDocument()
    expect(screen.getByText('Ready to play Prayer')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Play folder' }))
    expect(screen.getByText('Playing Prayer')).toBeInTheDocument()
    expect(screen.getByText('Verse 1 of 2')).toBeInTheDocument()
  })

  it('plays filtered search results with the correct source label', async () => {
    seedLibrary([
      makeScripture({ id: 'one', reference: 'First 1:1', text: 'Chosen text' }),
      makeScripture({ id: 'two', reference: 'Second 2:2', text: 'Other text' }),
    ])
    renderApp()
    await user.type(screen.getByRole('searchbox'), 'Chosen')
    expect(screen.getByText('Ready to play this collection')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Play verses' }))
    expect(screen.getByText('Playing Search results')).toBeInTheDocument()
    expect(screen.getByText('Verse 1 of 1')).toBeInTheDocument()
  })

  it('toggles shuffle and keeps the active verse in place while reshuffling a playlist', async () => {
    seedLibrary([
      makeScripture({ id: 'one', reference: 'First 1:1' }),
      makeScripture({ id: 'two', reference: 'Second 2:2' }),
      makeScripture({ id: 'three', reference: 'Third 3:3' }),
    ])
    vi.spyOn(Math, 'random').mockReturnValue(0)
    renderApp()
    await openPlayer(user)

    await user.click(screen.getByRole('button', { name: 'Shuffle verses' }))
    expect(screen.getByRole('button', { name: 'Shuffle verses' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await user.click(screen.getByRole('button', { name: 'Play verses' }))
    expect(screen.getByText('Verse 1 of 3')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Next verse' }))
    const currentReference = screen.getByText(/Verse 2 of 3/)
    expect(currentReference).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Shuffle verses' }))
    expect(screen.getByRole('button', { name: 'Shuffle verses' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    expect(screen.getByText(/Verse 1 of 3|Verse 2 of 3|Verse 3 of 3/)).toBeInTheDocument()
  })

  it('stops active narration when selecting a different verse', async () => {
    seedLibrary([
      makeScripture({ id: 'one', reference: 'First 1:1' }),
      makeScripture({ id: 'two', reference: 'Second 2:2' }),
    ])
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Listen' }))
    await user.click(screen.getByRole('button', { name: /Second 2:2/ }))
    expect(speech.synthesis.cancel).toHaveBeenCalled()
    expect(screen.getByRole('heading', { name: 'Second 2:2' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Listen' })).toBeInTheDocument()
  })

  it('ignores stale speech callbacks after switching verses and stops a failed playlist', async () => {
    seedLibrary([
      makeScripture({ id: 'one', reference: 'First 1:1' }),
      makeScripture({ id: 'two', reference: 'Second 2:2' }),
    ])
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Play verses' }))
    const oldUtterance = lastUtterance(speech.synthesis)
    await user.click(screen.getByRole('button', { name: /Second 2:2/ }))
    act(() => {
      oldUtterance.onend?.()
      oldUtterance.onerror?.({ error: 'network' })
    })
    expect(screen.getByRole('heading', { name: 'Second 2:2' })).toBeInTheDocument()
    expect(screen.queryByText('The verse could not be played. Try again.')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Play verses' }))
    act(() => lastUtterance(speech.synthesis).onerror?.({ error: 'network' }))
    expect(screen.getByText('The verse could not be played. Try again.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Play verses' })).toBeInTheDocument()
  })

  it('plays a tag collection and clears the tag when selected again', async () => {
    seedLibrary([
      makeScripture({ id: 'one', tags: ['hope'] }),
      makeScripture({ id: 'two', reference: 'Second 2:2', tags: ['hope'] }),
      makeScripture({ id: 'three', reference: 'Third 3:3', tags: ['faith'] }),
    ])
    renderApp()
    const tag = screen.getAllByRole('button', { name: '#hope' })[0]
    await user.click(tag)
    expect(screen.getByText('Verses tagged #hope')).toBeInTheDocument()
    expect(screen.getByText('Ready to play #hope')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Play verses' }))
    expect(screen.getByText('Playing #hope')).toBeInTheDocument()
    expect(screen.getByText('Verse 1 of 2')).toBeInTheDocument()
    await user.click(tag)
    expect(tag).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: /^All verses 3/ })).toHaveAttribute('aria-pressed', 'true')
  })

  it('shows matching counts in folders and clears the active folder when deleted', async () => {
    seedLibrary(
      [
        makeScripture({ id: 'one', reference: 'First 1:1', folderId: 'prayer' }),
        makeScripture({ id: 'two', reference: 'Second 2:2' }),
      ],
      [{ id: 'prayer', name: 'Prayer' }],
    )
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Prayer 1' }))
    await user.type(screen.getByRole('searchbox'), 'First')
    expect(within(screen.getByRole('region', { name: 'Verse list' })).getByRole('button', { name: /First 1:1/ })).toBeInTheDocument()
    await user.clear(screen.getByRole('searchbox'))
    await user.click(screen.getByRole('button', { name: 'Options for Prayer folder' }))
    await user.click(screen.getByRole('button', { name: 'Delete Prayer folder' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Delete playlist?' })).getByRole('button', { name: 'Delete playlist' }))
    expect(await screen.findByRole('heading', { name: 'Second 2:2' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^All verses 1/ })).toHaveAttribute('aria-pressed', 'true')
  })

  it('shows only the selected folder verses in the verse list', async () => {
    seedLibrary(
      [
        makeScripture({ id: 'one', reference: 'First 1:1', folderId: 'prayer' }),
        makeScripture({ id: 'two', reference: 'Second 2:2', folderId: 'prayer' }),
        makeScripture({ id: 'other', reference: 'Other 3:3' }),
      ],
      [{ id: 'prayer', name: 'Prayer' }, { id: 'empty', name: 'Empty' }],
    )
    renderApp()
    const list = screen.getByRole('region', { name: 'Verse list' })
    const study = within(screen.getByRole('region', { name: 'Verse study' }))
    await user.click(screen.getByRole('button', { name: 'Prayer 2' }))
    expect(list.closest('.library-content')).toHaveClass('is-folder-selected')
    expect(screen.getByText('Verses in Prayer')).toBeInTheDocument()
    expect(study.getByRole('heading', { name: 'First 1:1' })).toBeInTheDocument()
    expect(study.queryByRole('heading', { name: /Playlist/ })).not.toBeInTheDocument()
    expect(within(list).getByRole('button', { name: /First 1:1/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Grid view' }))
    await user.click(within(list).getByRole('button', { name: /Second 2:2/ }))
    expect(study.getByRole('heading', { name: 'Second 2:2' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open player for Second 2:2' })).toBeInTheDocument()
    expect(within(list).queryByRole('button', { name: /Other 3:3/ })).not.toBeInTheDocument()
    await user.type(screen.getByRole('searchbox'), 'Second')
    expect(within(list).queryByRole('button', { name: /First 1:1/ })).not.toBeInTheDocument()
    expect(study.getByRole('heading', { name: 'Second 2:2' })).toBeInTheDocument()
    await user.clear(screen.getByRole('searchbox'))
    await user.type(screen.getByRole('searchbox'), 'No match')
    expect(within(list).getByText('No verses match this view.')).toBeInTheDocument()
    expect(study.queryByRole('heading', { name: 'Second 2:2' })).not.toBeInTheDocument()
    await user.clear(screen.getByRole('searchbox'))

    await user.click(screen.getByRole('button', { name: 'Empty 0' }))
    expect(screen.getByText('Verses in Empty')).toBeInTheDocument()
    expect(within(list).getByText('This playlist is ready for verses. Add them whenever you are ready.')).toBeInTheDocument()
    expect(study.getByRole('heading', { name: 'Make this space yours.' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^All verses 3/ }))
    expect(list.closest('.library-content')).not.toHaveClass('is-folder-selected')
    expect(within(list).getByRole('button', { name: /Other 3:3/ })).toBeInTheDocument()
  })

  it('reorders a filtered desktop folder with the keyboard without moving hidden verses', async () => {
    seedLibrary([
      makeScripture({ id: 'one', reference: 'First 1:1', text: 'hope one', folderId: 'prayer' }),
      makeScripture({ id: 'two', reference: 'Second 2:2', text: 'faith', folderId: 'prayer' }),
      makeScripture({ id: 'three', reference: 'Third 3:3', text: 'hope three', folderId: 'prayer' }),
    ], [{ id: 'prayer', name: 'Prayer' }])
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Prayer 3' }))
    expect(screen.queryByRole('button', { name: 'Manage folder & reorder' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Grid view' }))
    await user.type(screen.getByRole('searchbox'), 'hope')
    await user.click(screen.getByRole('button', { name: 'Reorder' }))
    expect(screen.getByRole('button', { name: 'Grid view' })).toBeDisabled()
    const handle = screen.getByRole('button', { name: 'Reorder Third 3:3' })
    handle.focus()
    await user.keyboard('{ArrowUp}')
    expect(handle).toHaveFocus()
    expect(screen.getByText('Third 3:3 moved to position 1 of 2.')).toHaveAttribute('role', 'status')
    expect(JSON.parse(window.localStorage.getItem(FOLDERS_KEY) ?? '[]')[0].verseOrder).toEqual(['three', 'two', 'one'])
    await user.click(screen.getByRole('button', { name: 'Done reordering' }))
    expect(screen.getByRole('region', { name: 'Verse list' })).toHaveClass('is-grid')
    await user.clear(screen.getByRole('searchbox'))
    expect([...screen.getByRole('region', { name: 'Verse list' }).querySelectorAll('.list-reference')].map((item) => item.textContent))
      .toEqual(['Third 3:3', 'Second 2:2', 'First 1:1'])
    await user.click(screen.getByRole('button', { name: 'Prayer 3' }))
    await user.click(screen.getByRole('button', { name: 'Play all' }))
    expect(lastUtterance(speech.synthesis).text).toContain('hope three')
  })

  it('reorders the desktop folder list by dragging and cancels an interrupted drag', async () => {
    vi.stubGlobal('PointerEvent', class extends MouseEvent {
      pointerId: number
      constructor(type: string, init: PointerEventInit) {
        super(type, init)
        this.pointerId = init.pointerId ?? 0
      }
    })
    seedLibrary([
      makeScripture({ id: 'one', reference: 'First 1:1', folderId: 'prayer' }),
      makeScripture({ id: 'two', reference: 'Second 2:2', folderId: 'prayer' }),
      makeScripture({ id: 'three', reference: 'Third 3:3', folderId: 'prayer' }),
    ], [{ id: 'prayer', name: 'Prayer' }])
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Prayer 3' }))
    await user.click(screen.getByRole('button', { name: 'Reorder' }))
    const list = screen.getByRole('region', { name: 'Verse list' })
    const rows = [...list.querySelectorAll<HTMLElement>('[data-track-id]')]
    vi.spyOn(list, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 300))
    for (const row of rows) {
      const top = () => [...list.children].indexOf(row) * 100
      Object.defineProperty(row, 'offsetTop', { get: top })
      Object.defineProperty(row, 'offsetHeight', { value: 80 })
      vi.spyOn(row, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, top(), 200, 80))
    }
    const handle = screen.getByRole('button', { name: 'Reorder First 1:1' })
    fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientY: 10 })
    fireEvent.pointerMove(list, { pointerId: 1, clientY: 260 })
    fireEvent.pointerCancel(list, { pointerId: 1 })
    expect(JSON.parse(window.localStorage.getItem(FOLDERS_KEY) ?? '[]')[0].verseOrder).toBeUndefined()
    fireEvent.pointerDown(handle, { button: 0, pointerId: 2, clientY: 10 })
    fireEvent.pointerMove(list, { pointerId: 2, clientY: 260 })
    fireEvent.pointerUp(list, { pointerId: 2 })
    expect(JSON.parse(window.localStorage.getItem(FOLDERS_KEY) ?? '[]')[0].verseOrder).toEqual(['two', 'three', 'one'])
  })

  it('confirms bulk deletion and removes selected audio and practice history only', async () => {
    await saveVerseAudio('bulk-audio', new Blob(['uploaded'], { type: 'audio/mpeg' }))
    await savePracticeRecording('treasures', 'bulk-one', new Blob(['practice']), 1)
    await savePracticeRecording('treasures', 'bulk-two', new Blob(['practice']), 1)
    seedLibrary([
      makeScripture({ id: 'bulk-one', reference: 'First 1:1', audioId: 'bulk-audio', folderId: 'prayer' }),
      makeScripture({ id: 'bulk-two', reference: 'Second 2:2', folderId: 'prayer' }),
      makeScripture({ id: 'bulk-keep', reference: 'Keep 3:3', folderId: 'prayer' }),
    ], [{ id: 'prayer', name: 'Prayer' }])
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Prayer 3' }))
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    expect(screen.getByRole('button', { name: 'Delete selected (0)' })).toBeDisabled()
    await user.click(screen.getByRole('checkbox', { name: 'Select First 1:1' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select Second 2:2' }))
    await user.click(screen.getByRole('button', { name: 'Delete selected (2)' }))
    let dialog = within(screen.getByRole('dialog', { name: 'Delete selected verses?' }))
    expect(dialog.getByText(/permanently delete 2 selected verses/i)).toBeInTheDocument()
    await user.click(dialog.getByRole('button', { name: 'Cancel' }))
    expect(readStoredScriptures()).toHaveLength(3)
    await user.click(screen.getByRole('button', { name: 'Delete selected (2)' }))
    dialog = within(screen.getByRole('dialog', { name: 'Delete selected verses?' }))
    await user.click(dialog.getByRole('button', { name: 'Delete selected verses' }))
    await waitFor(() => expect(readStoredScriptures().map((verse) => verse.id)).toEqual(['bulk-keep']))
    expect(await readVerseAudio('bulk-audio')).toBeNull()
    expect(await readPracticeRecording('treasures', 'bulk-one')).toBeNull()
    expect(await readPracticeRecording('treasures', 'bulk-two')).toBeNull()
    expect((await readPracticeRecalls()).some((recall) => ['bulk-one', 'bulk-two'].includes(recall.verseId))).toBe(false)
    expect(screen.getByRole('button', { name: 'Prayer 1' })).toBeInTheDocument()
  })

  it('limits bulk selection to search results and reports persistence failures', async () => {
    seedLibrary([
      makeScripture({ id: 'one', reference: 'First 1:1', folderId: 'prayer' }),
      makeScripture({ id: 'two', reference: 'Second 2:2', folderId: 'prayer' }),
    ], [{ id: 'prayer', name: 'Prayer' }])
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Prayer 2' }))
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select all' }))
    expect(screen.getByRole('button', { name: 'Delete selected (2)' })).toBeEnabled()
    await user.type(screen.getByRole('searchbox'), 'First')
    expect(screen.getByRole('button', { name: 'Delete selected (0)' })).toBeDisabled()
    await user.click(screen.getByRole('checkbox', { name: 'Select all' }))
    await user.click(screen.getByRole('button', { name: 'Delete selected (1)' }))
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('storage disabled') })
    await user.click(within(screen.getByRole('dialog', { name: 'Delete selected verses?' })).getByRole('button', { name: 'Delete selected verses' }))
    expect(await screen.findByText('Could not save your library. Check your browser storage settings.')).toBeInTheDocument()
    expect(readStoredScriptures()).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Prayer 1' })).toBeInTheDocument()
  })

  it('reports failed recording cleanup after bulk deletion', async () => {
    seedLibrary([
      makeScripture({ id: 'one', reference: 'First 1:1', audioId: 'audio-one', folderId: 'prayer' }),
      makeScripture({ id: 'two', reference: 'Second 2:2', folderId: 'prayer' }),
    ], [{ id: 'prayer', name: 'Prayer' }])
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Prayer 2' }))
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select First 1:1' }))
    await user.click(screen.getByRole('button', { name: 'Delete selected (1)' }))
    vi.spyOn(indexedDB, 'open').mockImplementation(() => { throw new Error('IndexedDB unavailable') })
    await user.click(within(screen.getByRole('dialog', { name: 'Delete selected verses?' })).getByRole('button', { name: 'Delete selected verses' }))
    expect(await screen.findByText('The verses were removed, but some audio recordings or practice history could not be deleted from this device.')).toBeInTheDocument()
    expect(readStoredScriptures().map((verse) => verse.id)).toEqual(['two'])
  })

  it('shows mobile folder playlists with verse previews and folder controls', async () => {
    const matchMedia = window.matchMedia
    vi.stubGlobal('matchMedia', (query: string) => ({
      ...matchMedia(query),
      matches: query === '(max-width: 760px)',
    }))
    seedLibrary([
      makeScripture({ id: 'one', reference: 'First 1:1', folderId: 'prayer' }),
      makeScripture({ id: 'two', reference: 'Second 2:2', folderId: 'prayer' }),
    ], [{ id: 'prayer', name: 'Prayer' }])
    renderApp()
    const browse = within(screen.getByRole('group', { name: 'Browse library' }))
    expect(browse.getByRole('button', { name: 'All verses (2)' })).toHaveAttribute('aria-pressed', 'true')
    const list = within(screen.getByRole('region', { name: 'Verse list' }))
    await user.click(list.getByText('Second 2:2'))
    expect(list.getByText('Second 2:2').closest('button')).toBeNull()
    await user.click(browse.getByRole('button', { name: 'Playlists' }))
    expect(browse.getByRole('button', { name: 'Playlists' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'Prayer 2' }))
    expect(screen.getByRole('heading', { name: 'Prayer' })).toBeInTheDocument()
    expect(screen.getByText('Verses in Prayer')).toBeInTheDocument()
    const second = list.getByText('Second 2:2')
    expect(second.closest('button')).toBeNull()
    expect(list.getAllByText(/The Lord is my shepherd/)).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Manage folder & reorder' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reorder' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Edit' })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: /My Treasures/ }))
    expect(screen.getByRole('heading', { name: 'Explore Scripture by Topic' })).toBeInTheDocument()
  })

  it('opens topic, Favorites, and custom playlists at the top on mobile', async () => {
    useMobileViewport()
    seedLibrary([], [{ id: 'custom', name: 'My Collection' }])
    let scrollY = 0
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => scrollY)
    vi.mocked(window.scrollTo).mockImplementation((x, y) => {
      if (typeof x === 'number' && typeof y === 'number') scrollY = y
    })
    window.history.replaceState(null, '', '/my-verses')
    render(<App />)

    scrollY = 600
    await user.click(screen.getByRole('button', { name: /^Faith/ }))
    expect(screen.getByRole('heading', { name: 'Faith' })).toBeInTheDocument()
    expect(scrollY).toBe(0)
    scrollY = 400
    await user.type(screen.getByRole('searchbox', { name: 'Search verses, folders, and tags' }), 'word')
    expect(scrollY).toBe(400)

    await user.click(screen.getByRole('button', { name: 'My Treasures' }))
    scrollY = 600
    await user.click(screen.getByRole('button', { name: /^Favorites/ }))
    expect(screen.getByRole('heading', { name: 'Favorites', level: 1 })).toBeInTheDocument()
    expect(scrollY).toBe(0)

    await user.click(screen.getByRole('button', { name: 'My Treasures' }))
    await user.click(screen.getByRole('button', { name: 'Browse all topics' }))
    scrollY = 600
    await user.click(screen.getByRole('button', { name: /^My Collection/ }))
    expect(screen.getByRole('heading', { name: 'My Collection' })).toBeInTheDocument()
    expect(scrollY).toBe(0)
  })

  it('bulk deletes only selected mobile folder verses after confirmation', async () => {
    useMobileViewport()
    seedLibrary([
      makeScripture({ id: 'one', reference: 'First 1:1', folderId: 'prayer' }),
      makeScripture({ id: 'two', reference: 'Second 2:2', folderId: 'prayer' }),
    ], [{ id: 'prayer', name: 'Prayer' }])
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Prayer 2' }))
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select First 1:1' }))
    await user.click(within(screen.getByRole('group', { name: 'Browse library' })).getByRole('button', { name: 'Playlists' }))
    await user.click(screen.getByRole('button', { name: 'Prayer 2' }))
    expect(screen.queryByRole('checkbox', { name: 'Select First 1:1' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select First 1:1' }))
    await user.click(screen.getByRole('button', { name: 'Delete selected (1)' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Delete selected verses?' }))
    expect(dialog.getByText(/permanently delete 1 selected verse/i)).toBeInTheDocument()
    await user.click(dialog.getByRole('button', { name: 'Delete selected verses' }))
    await waitFor(() => expect(readStoredScriptures().map((verse) => verse.id)).toEqual(['two']))
    expect(screen.getByRole('button', { name: 'Prayer 1' })).toBeInTheDocument()
  })

  it('searches folders instead of verses in the mobile Playlists tab', async () => {
    useMobileViewport()
    seedLibrary([
      makeScripture({ id: 'one', reference: 'First 1:1', folderId: 'prayer' }),
      makeScripture({ id: 'two', reference: 'Second 2:2', folderId: 'faith' }),
    ], [{ id: 'prayer', name: 'Prayer' }, { id: 'faith', name: 'Faith' }])
    renderApp()
    expect(screen.getByPlaceholderText('Find a verse...')).toBeInTheDocument()

    await user.click(within(screen.getByRole('group', { name: 'Browse library' })).getByRole('button', { name: 'Playlists' }))
    expect(screen.queryByPlaceholderText('Find a verse...')).not.toBeInTheDocument()
    await user.type(screen.getByRole('searchbox', { name: 'Search folders' }), 'fai')
    expect(screen.getByRole('button', { name: 'Faith 1' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Prayer 1' })).not.toBeInTheDocument()

    await user.clear(screen.getByRole('searchbox', { name: 'Search folders' }))
    await user.type(screen.getByRole('searchbox', { name: 'Search folders' }), 'zzz')
    expect(screen.getByText('No folders match.')).toBeInTheDocument()
  })

  it('keeps All verses available when creating a mobile playlist', async () => {
    const matchMedia = window.matchMedia
    vi.stubGlobal('matchMedia', (query: string) => ({
      ...matchMedia(query),
      matches: query === '(max-width: 760px)',
    }))
    seedLibrary([makeScripture()])
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Create folder' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Create New Folder' }))
    await user.type(dialog.getByLabelText('Folder Name'), 'New folder')
    await user.click(dialog.getByRole('button', { name: 'Create Folder' }))
    const browse = within(screen.getByRole('group', { name: 'Browse library' }))
    expect(browse.getByRole('button', { name: 'All verses (1)' })).toBeInTheDocument()
    expect(browse.getByRole('button', { name: 'Playlists' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Verses in New folder')).toBeInTheDocument()
    await user.click(browse.getByRole('button', { name: 'All verses (1)' }))
    expect(within(screen.getByRole('region', { name: 'Verse list' })).getByText('Psalm 23:1')).toBeInTheDocument()
  })

  it('keeps the All verses tab separate when filtering by a mobile tag', async () => {
    const matchMedia = window.matchMedia
    vi.stubGlobal('matchMedia', (query: string) => ({
      ...matchMedia(query),
      matches: query === '(max-width: 760px)',
    }))
    seedLibrary([
      makeScripture({ tags: ['hope'] }),
      makeScripture({ id: 'other', reference: 'Other 1:1' }),
    ])
    renderApp()
    const list = within(screen.getByRole('region', { name: 'Verse list' }))
    const browse = within(screen.getByRole('group', { name: 'Browse library' }))
    await user.click(browse.getByRole('button', { name: 'Playlists' }))
    await user.click(within(screen.getByLabelText('Filter by tag')).getByRole('button', { name: '#hope' }))
    expect(browse.getByRole('button', { name: 'Playlists' })).toHaveAttribute('aria-pressed', 'true')
    expect(list.queryByText('Other 1:1')).not.toBeInTheDocument()
    await user.click(browse.getByRole('button', { name: 'All verses (2)' }))
    expect(list.getByText('Other 1:1')).toBeInTheDocument()
  })

  it('offers playback and verse options in the mobile list', async () => {
    const matchMedia = window.matchMedia
    vi.stubGlobal('matchMedia', (query: string) => ({
      ...matchMedia(query),
      matches: query === '(max-width: 760px)',
    }))
    seedLibrary([makeScripture({ isManual: true })])
    renderApp()
    const list = within(screen.getByRole('region', { name: 'Verse list' }))
    await user.click(list.getByRole('button', { name: 'Verse options' }))
    expect(screen.getByRole('button', { name: 'Edit verse' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await user.click(list.getByRole('button', { name: 'Play verse' }))
    expect(lastUtterance(speech.synthesis).text).toContain('The Lord is my shepherd.')
    expect(list.getByRole('button', { name: 'Pause verse' })).toBeInTheDocument()
  })

  it('updates verse selection controls when the viewport changes', async () => {
    const matchMedia = window.matchMedia
    let mobile = false
    let onChange: (() => void) | undefined
    const mobileQuery = {
      ...matchMedia('(max-width: 760px)'),
      get matches() { return mobile },
      addEventListener: (_type: string, listener: () => void) => { onChange = listener },
      removeEventListener: () => { onChange = undefined },
    }
    vi.stubGlobal('matchMedia', (query: string) =>
      query === '(max-width: 760px)' ? mobileQuery : matchMedia(query),
    )
    seedLibrary([makeScripture()])
    renderApp()
    const list = within(screen.getByRole('region', { name: 'Verse list' }))
    expect(list.getByRole('button', { name: /Psalm 23:1/ })).toBeInTheDocument()
    act(() => { mobile = true; onChange?.() })
    expect(list.getByText('Psalm 23:1').closest('button')).toBeNull()
    act(() => { mobile = false; onChange?.() })
    await user.click(list.getByRole('button', { name: /Psalm 23:1/ }))
    expect(within(screen.getByRole('region', { name: 'Verse study' })).getByRole('heading', { name: 'Psalm 23:1' })).toBeInTheDocument()
  })

  it('filters the verse list by tag across folders and returns to all verses', async () => {
    seedLibrary(
      [
        makeScripture({ id: 'one', reference: 'First 1:1', folderId: 'prayer', tags: ['Hope'] }),
        makeScripture({ id: 'two', reference: 'Second 2:2', tags: ['hope'] }),
        makeScripture({ id: 'other', reference: 'Other 3:3', folderId: 'prayer', tags: ['faith'] }),
      ],
      [{ id: 'prayer', name: 'Prayer' }],
    )
    renderApp()
    const folders = screen.getByRole('navigation', { name: 'Filter by folder' })
    const list = screen.getByRole('region', { name: 'Verse list' })
    await user.click(within(folders).getByRole('button', { name: 'Prayer 2' }))
    const tag = within(screen.getByLabelText('Filter by tag')).getByRole('button', { name: '#hope' })
    await user.click(tag)
    expect(tag).toHaveAttribute('aria-pressed', 'true')
    expect(within(list).getByRole('button', { name: /First 1:1/ })).toBeInTheDocument()
    expect(within(list).getByRole('button', { name: /Second 2:2/ })).toBeInTheDocument()
    expect(within(list).queryByRole('button', { name: /Other 3:3/ })).not.toBeInTheDocument()
    await user.click(tag)
    expect(within(list).getByRole('button', { name: /Other 3:3/ })).toBeInTheDocument()
    expect(within(folders).getByRole('button', { name: /^All verses 3/ })).toHaveAttribute('aria-pressed', 'true')
  })

  it('shows an empty tag message in the library sidebar when no tags exist', () => {
    seedLibrary([makeScripture({ tags: [] })])
    renderApp()
    const emptyTags = screen.getByText('No tags added.')
    expect(emptyTags.closest('.library-sidebar')).toBeInTheDocument()
  })

  it('selects a verse for practice on desktop', async () => {
    seedLibrary([
      makeScripture({ id: 'one', reference: 'First 1:1' }),
      makeScripture({ id: 'two', reference: 'Second 2:2' }),
    ], [{ id: 'prayer', name: 'Prayer' }])
    renderApp()
    const list = screen.getByRole('region', { name: 'Verse list' })
    const second = within(list).getByRole('button', { name: /Second 2:2/ })
    await user.click(second)
    const study = screen.getByRole('region', { name: 'Verse study' })
    expect(within(study).getByRole('heading', { name: 'Second 2:2' })).toBeInTheDocument()
    await user.click(within(study).getByRole('button', { name: 'Practice recall' }))
    expect(within(study).getByText('Take a breath. Say the verse from memory.')).toBeInTheDocument()
    await user.click(within(study).getByRole('button', { name: 'Reveal verse' }))
    await user.click(screen.getByRole('button', { name: 'Prayer 0' }))
    expect(within(study).getByRole('heading', { name: 'Make this space yours.' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^All verses 2/ }))
    expect(within(study).getByRole('heading', { name: 'Second 2:2' })).toBeInTheDocument()
  })

  it('keeps the player open until its closing animation finishes', async () => {
    const matchMedia = window.matchMedia
    vi.stubGlobal('matchMedia', (query: string) => ({
      ...matchMedia(query),
      matches: query === '(max-width: 760px)',
    }))
    seedLibrary([makeScripture()])
    renderApp()
    const animations: { cancel: ReturnType<typeof vi.fn>; onfinish: (() => void) | null }[] = []
    const animate = () => {
      const animation = { cancel: vi.fn(), onfinish: null as (() => void) | null }
      animations.push(animation)
      return animation
    }
    const player = await openPlayer(user)
    Object.defineProperty(player, 'animate', { value: animate, configurable: true })
    await user.click(within(player).getByRole('button', { name: 'Close player' }))
    expect(player).toBeInTheDocument()
    act(() => animations[0].onfinish?.())
    expect(player).not.toBeInTheDocument()
  })

  it('closes the player without animation when reduced motion is enabled', async () => {
    const matchMedia = window.matchMedia
    vi.stubGlobal('matchMedia', (query: string) => ({
      ...matchMedia(query),
      matches: query === '(max-width: 760px)' || query === '(prefers-reduced-motion: reduce)',
    }))
    seedLibrary([makeScripture()])
    renderApp()
    const animate = vi.fn()
    const player = await openPlayer(user)
    Object.defineProperty(player, 'animate', { value: animate, configurable: true })
    await user.click(within(player).getByRole('button', { name: 'Close player' }))
    expect(player).not.toBeInTheDocument()
    expect(animate).not.toHaveBeenCalled()
  })

  it('drags the mobile player open and closed without interrupting playback', async () => {
    const matchMedia = window.matchMedia
    vi.stubGlobal('matchMedia', (query: string) => ({
      ...matchMedia(query),
      matches: query === '(max-width: 760px)',
    }))
    vi.stubGlobal('PointerEvent', class extends MouseEvent {
      pointerId: number
      pointerType: string
      isPrimary: boolean

      constructor(type: string, init: PointerEventInit) {
        super(type, init)
        this.pointerId = init.pointerId ?? 0
        this.pointerType = init.pointerType ?? ''
        this.isPrimary = init.isPrimary ?? true
      }
    })
    seedLibrary([makeScripture()])
    renderApp()
    const dock = screen.getByRole('region', { name: 'Verse playlist player' })
    await user.click(within(dock).getByRole('button', { name: 'Play verses' }))
    const cancels = speech.synthesis.cancel.mock.calls.length
    const track = within(dock).getByRole('button', { name: /Open player for/ })

    fireEvent.pointerDown(track, { pointerId: 1, pointerType: 'touch', clientX: 50, clientY: 700 })
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 50, clientY: 680 })
    const player = screen.getByRole('dialog', { name: 'Verse Player' })
    const initialOffset = player.style.transform
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 50, clientY: 580 })
    expect(player.style.transform).not.toBe(initialOffset)
    fireEvent.pointerUp(window, { pointerId: 1, clientY: 580 })
    expect(player).toHaveStyle({ transform: 'translateY(0)' })

    const header = player.querySelector('.expanded-player-header')!
    fireEvent.pointerDown(header, { pointerId: 2, pointerType: 'touch', clientX: 100, clientY: 50 })
    fireEvent.pointerMove(window, { pointerId: 2, clientX: 100, clientY: 80 })
    expect(player).toHaveStyle({ transform: 'translateY(30px)' })
    fireEvent.pointerCancel(window, { pointerId: 2 })
    expect(player).toHaveStyle({ transform: 'translateY(0)' })

    fireEvent.pointerDown(header, { pointerId: 3, pointerType: 'touch', clientX: 100, clientY: 50 })
    fireEvent.pointerMove(window, { pointerId: 3, clientX: 100, clientY: 160 })
    fireEvent.pointerUp(window, { pointerId: 3 })
    expect(screen.queryByRole('dialog', { name: 'Verse Player' })).not.toBeInTheDocument()
    expect(speech.synthesis.cancel).toHaveBeenCalledTimes(cancels)
    expect(within(dock).getByRole('button', { name: 'Pause playlist' })).toBeInTheDocument()

    fireEvent.pointerDown(track, { pointerId: 4, pointerType: 'touch', clientX: 50, clientY: 700 })
    fireEvent.pointerMove(window, { pointerId: 4, clientX: 50, clientY: 680 })
    fireEvent.pointerUp(window, { pointerId: 4 })
    expect(screen.queryByRole('dialog', { name: 'Verse Player' })).not.toBeInTheDocument()
    expect(speech.synthesis.cancel).toHaveBeenCalledTimes(cancels)
  })

  it('updates only the selected verse when organizing and practicing', async () => {
    seedLibrary([
      makeScripture({ id: 'one', reference: 'First 1:1', rememberedCount: 1 }),
      makeScripture({ id: 'two', reference: 'Second 2:2' }),
    ])
    renderApp()
    expect(screen.getByText(/remembered 1 time/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Organize' }))
    await user.type(screen.getByLabelText(/Tags/), 'hope')
    await user.click(screen.getByRole('button', { name: 'Save organization' }))
    await user.click(screen.getByRole('button', { name: 'Practice recall' }))
    await user.click(screen.getByRole('button', { name: 'Reveal verse' }))
    await user.click(screen.getByRole('button', { name: /I remembered it/ }))
    expect(readStoredScriptures()).toMatchObject([
      { id: 'one', tags: ['hope'], practiceCount: 1, rememberedCount: 2 },
      { id: 'two', tags: [], practiceCount: 0, rememberedCount: 0 },
    ])
    expect(screen.getByText(/remembered 2 times/)).toBeInTheDocument()
  })

  it('ignores stale voice previews and reports preview playback failures', async () => {
    renderApp()
    await openManualAddForm(user)
    await user.type(screen.getByLabelText('Reference'), 'Romans 12:12')
    await user.type(screen.getByLabelText('Verse text'), 'Be joyful.')
    await user.click(screen.getByRole('button', { name: 'Listen with voice' }))
    const oldUtterance = lastUtterance(speech.synthesis)
    await user.click(screen.getByRole('button', { name: 'Stop voice preview' }))
    act(() => oldUtterance.onend?.())
    expect(screen.getByRole('button', { name: 'Listen with voice' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Listen with voice' }))
    act(() => lastUtterance(speech.synthesis).onerror?.({ error: 'network' }))
    expect(screen.getByRole('alert')).toHaveTextContent('The spoken preview could not be played. Try again.')
  })

  it('reports recording preview errors and releases its audio URL', async () => {
    const audio = setupAudioPlayback(async () => { throw new Error('Playback failed') })
    renderApp()
    await openManualAddForm(user)
    await user.upload(
      screen.getByLabelText(/Verse audio/),
      new File(['recording'], 'verse.mp3', { type: 'audio/mpeg' }),
    )
    await user.click(screen.getByRole('button', { name: 'Listen to recording' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The uploaded recording could not be previewed. Try another file.',
    )
    expect(audio.instances[0].pause).toHaveBeenCalledOnce()
    expect(audio.url.revokeObjectURL).toHaveBeenCalledWith('blob:verseabide-1')
  })

  it('stops a recording preview when the add dialog closes', async () => {
    const audio = setupAudioPlayback()
    renderApp()
    await openManualAddForm(user)
    await user.upload(
      screen.getByLabelText(/Verse audio/),
      new File(['recording'], 'verse.mp3', { type: 'audio/mpeg' }),
    )
    await user.click(screen.getByRole('button', { name: 'Listen to recording' }))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(audio.instances[0].pause).toHaveBeenCalledOnce()
    expect(audio.url.revokeObjectURL).toHaveBeenCalledWith('blob:verseabide-1')
  })

  it('stops a voice preview when the reference or verse text is edited', async () => {
    renderApp()
    await openManualAddForm(user)
    await user.type(screen.getByLabelText('Reference'), 'Romans 12:12')
    await user.type(screen.getByLabelText('Verse text'), 'Be joyful.')
    await user.click(screen.getByRole('button', { name: 'Listen with voice' }))
    const firstUtterance = lastUtterance(speech.synthesis)
    await user.type(screen.getByLabelText('Reference'), 'a')
    act(() => firstUtterance.onerror?.({ error: 'network' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Listen with voice' }))
    await user.type(screen.getByLabelText('Verse text'), '!')
    expect(screen.getByRole('button', { name: 'Listen with voice' })).toBeInTheDocument()
  })

  it('clears an attached file when the file input is cleared', async () => {
    renderApp()
    await openManualAddForm(user)
    const input = screen.getByLabelText(/Verse audio/)
    await user.upload(input, new File(['recording'], 'verse.mp3', { type: 'audio/mpeg' }))
    fireEvent.change(input, { target: { files: [] } })
    expect(screen.queryByText('verse.mp3')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Listen to recording' })).not.toBeInTheDocument()
  })

  it('loads persisted tags, copyright and dark appearance', () => {
    window.localStorage.setItem(SCRIPTURES_KEY, JSON.stringify([{
      ...makeScripture(),
      tags: ['hope', 42, null, 'faith'],
      copyright: 'Copyright notice.',
    }]))
    window.localStorage.setItem(THEME_KEY, 'dark')
    renderApp()
    expect(screen.getByText('Scripture text provided by API.Bible. Copyright notice.')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: '#hope' })).toHaveLength(2)
    expect(screen.getAllByRole('button', { name: '#faith' })).toHaveLength(2)
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
  })

  it.each([
    [SCRIPTURES_KEY, '[null]', 'Saved verses could not be read. Add a verse to start a fresh library.'],
    [FOLDERS_KEY, '[null]', 'Saved folders could not be read. You can create new folders to continue.'],
  ])('reports null entries in %s rather than using invalid data', (key, value, message) => {
    window.localStorage.setItem(key, value)
    renderApp()
    expect(screen.getByText(message)).toBeInTheDocument()
  })

  it('uses the browser dialog API and closes when clicking its backdrop', async () => {
    const showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute('open', '')
    })
    const close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute('open')
    })
    const showModalDescriptor = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal')
    const closeDescriptor = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close')
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: showModal })
    Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: close })
    try {
      renderApp()
      await user.click(screen.getByRole('button', { name: 'Add your first verse' }))
      const dialog = screen.getByRole('dialog', { name: 'Add a verse' })
      expect(showModal).toHaveBeenCalledOnce()
      fireEvent.click(dialog)
      expect(close).toHaveBeenCalledOnce()
      expect(screen.queryByRole('dialog', { name: 'Add a verse' })).not.toBeInTheDocument()
    } finally {
      if (showModalDescriptor) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', showModalDescriptor)
      else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
      if (closeDescriptor) Object.defineProperty(HTMLDialogElement.prototype, 'close', closeDescriptor)
      else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
    }
  })

  it('reports corrupt saved verses and folders instead of silently accepting them', () => {
    window.localStorage.setItem(SCRIPTURES_KEY, '{bad json')
    window.localStorage.setItem(FOLDERS_KEY, JSON.stringify([{ invalid: true }]))
    renderApp()

    expect(
      screen.getByText('Saved verses could not be read. Add a verse to start a fresh library.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'My Treasures' })).toBeInTheDocument()
  })

  it('reports corrupt folder data when scripture data is valid', () => {
    window.localStorage.setItem(SCRIPTURES_KEY, JSON.stringify([makeScripture()]))
    window.localStorage.setItem(FOLDERS_KEY, JSON.stringify([{ id: 2, name: null }]))
    renderApp()

    expect(
      screen.getByText('Saved folders could not be read. You can create new folders to continue.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Psalm 23:1' })).toBeInTheDocument()
  })

  it('reports when browser storage is unavailable during initial loading', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage disabled')
    })
    renderApp()

    expect(
      screen.getByText(
        'Local storage is unavailable. Your verses will not persist after closing this page.',
      ),
    ).toBeInTheDocument()
  })

  it('reports save errors while keeping newly entered verse data available in memory', async () => {
    renderApp()
    const originalSetItem = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, value) => {
      if (key === SCRIPTURES_KEY) throw new Error('quota exceeded')
      return originalSetItem.call(window.localStorage, key, value)
    })
    await openManualAddForm(user)
    await user.type(screen.getByLabelText('Reference'), 'Hebrews 11:1')
    await user.type(screen.getByLabelText('Translation'), 'ESV')
    await user.type(screen.getByLabelText('Verse text'), 'Faith is the assurance.')
    await reviewManualVerse(user)
    await user.click(screen.getByRole('button', { name: 'Save verse' }))

    expect(screen.getByRole('heading', { name: 'Hebrews 11:1' })).toBeInTheDocument()
    expect(
      screen.getByText('Could not save your library. Check your browser storage settings.'),
    ).toBeInTheDocument()
  })

  it('reports folder, voice, and appearance preference save errors', async () => {
    seedLibrary([makeScripture()])
    renderApp()
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage disabled')
    })
    const expandedPlayer = await openPlayer(user)
    await user.selectOptions(screen.getByLabelText(/Voice/), 'voice-us')
    expect(
      screen.getByText('Could not save your preferred voice. Check your browser storage settings.'),
    ).toBeInTheDocument()
    await user.click(within(expandedPlayer).getByRole('button', { name: 'Close player' }))
    await user.click(screen.getByRole('link', { name: 'Settings' }))
    await user.click(screen.getByRole('button', { name: 'Dark' }))
    expect(
      screen.getByText(
        'Could not save your appearance preference. Check your browser storage settings.',
      ),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Back' }))
    await screen.findByRole('button', { name: 'Create folder' })
    await user.click(screen.getByRole('button', { name: 'Create folder' }))
    await user.type(screen.getByLabelText('Folder Name'), 'Prayer')
    await user.click(within(screen.getByRole('dialog', { name: 'Create New Folder' })).getByRole('button', { name: 'Create Folder' }))
    expect(
      screen.getByText('Could not save your folders. Check your browser storage settings.'),
    ).toBeInTheDocument()
    expect(setItem).toHaveBeenCalled()
  })

  it('reports when deleting a folder cannot be persisted', async () => {
    seedLibrary(
      [makeScripture({ folderId: 'folder' })],
      [{ id: 'folder', name: 'Prayer' }],
    )
    renderApp()
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage disabled')
    })
    await user.click(screen.getByRole('button', { name: 'Options for Prayer folder' }))
    await user.click(screen.getByRole('button', { name: 'Delete Prayer folder' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Delete playlist?' })).getByRole('button', { name: 'Delete playlist' }))

    expect(
      await screen.findByText(
        'The folder and verses were removed for now, but could not be saved to browser storage. They may return after reload.',
      ),
    ).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Options for Prayer folder' })).not.toBeInTheDocument())
  })

  describe('folder playlist verses', () => {
    beforeEach(() => {
      useMobileViewport()
    })
    function seedPlaylist() {
      seedLibrary(
        [
          makeScripture({ id: 'a', reference: 'Alpha 1:1', text: 'Alpha text.', translation: 'NASB', copyright: 'NASB copyright', isManual: false, folderId: 'humility' }),
          makeScripture({ id: 'b', reference: 'Beta 2:2', text: 'Beta text.', translation: 'Custom', isManual: true, folderId: 'humility' }),
          makeScripture({ id: 'c', reference: 'Gamma 3:3', text: 'Gamma text.', translation: 'Custom', isManual: true, folderId: 'humility' }),
        ],
        [
          { id: 'humility', name: 'Humility' },
          { id: 'grace', name: 'Grace' },
        ],
      )
    }

    function trackReferences() {
      return Array.from(document.querySelectorAll('.verse-list .list-reference')).map(
        (element) => element.textContent,
      )
    }

    function optionsFor(reference: string) {
      const row = screen.getByText(reference, { selector: '.list-reference' }).closest<HTMLElement>('.verse-list-entry')
      if (!row) throw new Error('Verse row is missing.')
      return within(row).getByRole('button', { name: 'Verse options' })
    }

    it('synchronizes playlist shuffle and repeat with the player and repeats playback', async () => {
      seedPlaylist()
      renderApp()
      await user.click(screen.getByRole('button', { name: 'Humility 3' }))
      const dock = within(screen.getByRole('region', { name: 'Verse playlist player' }))
      await user.click(screen.getByRole('button', { name: 'Shuffle album' }))
      expect(dock.getByRole('button', { name: 'Shuffle verses' })).toHaveAttribute('aria-pressed', 'true')
      await user.click(dock.getByRole('button', { name: 'Shuffle verses' }))
      expect(screen.getByRole('button', { name: 'Shuffle album' })).toHaveAttribute('aria-pressed', 'false')
      await user.click(screen.getByRole('button', { name: 'Repeat album' }))
      expect(dock.getByRole('button', { name: 'Repeat playlist' })).toHaveAttribute('aria-pressed', 'true')
      await user.click(screen.getByRole('button', { name: 'Play all' }))
      for (let i = 0; i < 3; i += 1) {
        act(() => lastUtterance(speech.synthesis).onend?.())
      }
      expect(lastUtterance(speech.synthesis).text).toContain('Alpha text.')
      expect(dock.getByRole('button', { name: 'Pause playlist' })).toBeInTheDocument()
    })

    it('edits the folder name and description in a modal and persists them', async () => {
      seedPlaylist()
      const app = renderApp()
      await user.click(screen.getByRole('button', { name: 'Humility 3' }))
      const nameButton = screen.getByRole('button', { name: 'Options for Humility folder' })
      expect(screen.queryByRole('button', { name: 'Delete playlist' })).not.toBeInTheDocument()
      await user.click(nameButton)
      await user.click(screen.getByRole('button', { name: 'Rename' }))
      let dialog = within(screen.getByRole('dialog', { name: 'Edit folder' }))
      expect(dialog.getByLabelText('Folder name')).toHaveFocus()
      await user.clear(dialog.getByLabelText('Folder name'))
      await user.type(dialog.getByLabelText('Folder name'), 'Not saved')
      await user.type(dialog.getByLabelText('Description (optional)'), 'Not saved')
      await user.click(dialog.getByRole('button', { name: 'Cancel' }))
      expect(nameButton).toHaveFocus()
      expect(screen.getByText('Verses in Humility')).toBeInTheDocument()

      await user.click(nameButton)
      await user.click(screen.getByRole('button', { name: 'Rename' }))
      dialog = within(screen.getByRole('dialog', { name: 'Edit folder' }))
      const name = dialog.getByLabelText('Folder name')
      await user.clear(name)
      await user.type(name, 'Grace')
      await user.click(dialog.getByRole('button', { name: 'Save changes' }))
      expect(dialog.getByRole('alert')).toHaveTextContent('A folder with that name already exists.')
      await user.clear(name)
      await user.type(name, 'Kindness')
      await user.type(dialog.getByLabelText('Description (optional)'), 'Verses about kindness')
      await user.click(dialog.getByRole('button', { name: 'Save changes' }))
      expect(screen.getByText('Verses in Kindness')).toBeInTheDocument()
      expect(screen.getByText('Verses about kindness')).toBeInTheDocument()
      expect(JSON.parse(window.localStorage.getItem(FOLDERS_KEY) ?? '[]')[0]).toMatchObject({
        name: 'Kindness',
        description: 'Verses about kindness',
      })
      expect(readStoredScriptures()).toHaveLength(3)

      app.unmount()
      renderApp()
      await user.click(screen.getByRole('button', { name: 'Kindness 3' }))
      expect(screen.getByText('Verses about kindness')).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Options for Kindness folder' }))
      await user.click(screen.getByRole('button', { name: 'Rename' }))
      expect(screen.getByLabelText('Description (optional)')).toHaveValue('Verses about kindness')
    })

    it('keeps the edit modal open and reports a storage failure', async () => {
      seedPlaylist()
      renderApp()
      await user.click(screen.getByRole('button', { name: 'Humility 3' }))
      await user.click(screen.getByRole('button', { name: 'Options for Humility folder' }))
      await user.click(screen.getByRole('button', { name: 'Rename' }))
      const dialog = within(screen.getByRole('dialog', { name: 'Edit folder' }))
      await user.type(dialog.getByLabelText('Description (optional)'), 'Not persisted')
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('storage disabled')
      })
      await user.click(dialog.getByRole('button', { name: 'Save changes' }))
      expect(dialog.getByRole('alert')).toHaveTextContent('Could not save your folders.')
      await user.click(dialog.getByRole('button', { name: 'Cancel' }))
      expect(screen.queryByText('Not persisted')).not.toBeInTheDocument()
    })

    it('opens the folder rename modal from the selected folder and restores focus', async () => {
      seedPlaylist()
      renderApp()
      await user.click(screen.getByRole('button', { name: 'Humility 3' }))
      const opener = screen.getByRole('button', { name: 'Rename folder' })
      await user.click(opener)
      const dialog = screen.getByRole('dialog', { name: 'Edit folder' })
      expect(within(dialog).getByLabelText('Folder name')).toHaveValue('Humility')
      await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
      expect(opener).toHaveFocus()
    })

    it('offers rename, add verse, and delete from the album overflow menu', async () => {
      seedPlaylist()
      renderApp()
      await user.click(screen.getByRole('button', { name: 'Humility 3' }))
      const options = screen.getByRole('button', { name: 'Album options for Humility folder' })
      await user.click(options)
      const menu = screen.getByRole('dialog', { name: 'Humility options' })
      expect(within(menu).getAllByRole('button').slice(1).map((button) => button.textContent)).toEqual([
        'Rename folder',
        'Add verse',
        'Delete folder',
      ])
      await user.click(within(menu).getByRole('button', { name: 'Rename folder' }))
      expect(screen.getByRole('dialog', { name: 'Edit folder' })).toBeInTheDocument()
    })

    it('waits for the verse options sheet to close before opening an action', async () => {
      seedPlaylist()
      renderApp()
      await user.click(screen.getByRole('button', { name: 'Humility 3' }))
      const opener = optionsFor('Beta 2:2')
      await user.click(opener)
      const sheet = screen.getByRole('dialog', { name: 'Options for Beta 2:2' })
      const animation = { cancel: vi.fn(), onfinish: null as (() => void) | null }
      const animate = vi.fn(() => animation)
      Object.defineProperty(sheet, 'animate', { value: animate, configurable: true })
      await user.click(within(sheet).getByRole('button', { name: 'Edit verse' }))
      expect(sheet).toBeInTheDocument()
      expect(screen.queryByRole('dialog', { name: 'Edit verse' })).not.toBeInTheDocument()
      expect(animate).toHaveBeenCalledWith(
        expect.any(Array),
        expect.objectContaining({ duration: 280 }),
      )
      act(() => animation.onfinish?.())
      expect(sheet).not.toBeInTheDocument()
      const edit = screen.getByRole('dialog', { name: 'Edit verse' })
      await user.click(within(edit).getByRole('button', { name: 'Cancel' }))
      expect(opener).toHaveFocus()
    })

    it('animates the album options sheet closed when its backdrop is clicked', async () => {
      seedPlaylist()
      renderApp()
      await user.click(screen.getByRole('button', { name: 'Humility 3' }))
      const opener = screen.getByRole('button', { name: 'Album options for Humility folder' })
      await user.click(opener)
      const sheet = screen.getByRole('dialog', { name: 'Humility options' })
      const animation = { cancel: vi.fn(), onfinish: null as (() => void) | null }
      Object.defineProperty(sheet, 'animate', { value: vi.fn(() => animation), configurable: true })
      fireEvent.click(sheet)
      expect(sheet).toHaveClass('is-closing')
      expect(sheet).toBeInTheDocument()
      act(() => animation.onfinish?.())
      expect(sheet).not.toBeInTheDocument()
      expect(opener).toHaveFocus()
    })

    it('dismisses the mobile options sheet immediately with reduced motion', async () => {
      const matchMedia = window.matchMedia
      vi.stubGlobal('matchMedia', (query: string) => ({
        ...matchMedia(query),
        matches: query === '(max-width: 760px)' || query === '(prefers-reduced-motion: reduce)',
      }))
      seedPlaylist()
      renderApp()
      await user.click(screen.getByRole('button', { name: 'Humility 3' }))
      const opener = optionsFor('Alpha 1:1')
      await user.click(opener)
      const sheet = screen.getByRole('dialog', { name: 'Options for Alpha 1:1' })
      const animate = vi.fn()
      Object.defineProperty(sheet, 'animate', { value: animate, configurable: true })
      await user.keyboard('{Escape}')
      expect(sheet).not.toBeInTheDocument()
      expect(animate).not.toHaveBeenCalled()
      expect(opener).toHaveFocus()
    })

    it('lists verses and plays a verse from its list control', async () => {
      seedPlaylist()
      renderApp()
      await user.click(screen.getByRole('button', { name: 'Humility 3' }))
      const row = screen.getByText('Beta 2:2', { selector: '.list-reference' }).closest<HTMLElement>('.verse-list-entry')
      if (!row) throw new Error('Verse row is missing.')
      await user.click(within(row).getByRole('button', { name: 'Play verse' }))
      expect(lastUtterance(speech.synthesis).text).toContain('Beta text.')
    })

    it('offers the verse options and only lets manual verses be edited', async () => {
      seedPlaylist()
      renderApp()
      await user.click(screen.getByRole('button', { name: 'Humility 3' }))
      await user.click(optionsFor('Alpha 1:1'))
      const sheet = screen.getByRole('dialog', { name: 'Options for Alpha 1:1' })
      expect(within(sheet).getByRole('heading', { name: 'Alpha 1:1' })).toBeInTheDocument()
      expect(within(sheet).getByText('Verse options')).toBeInTheDocument()
      expect(within(sheet).getByText('Remove this verse from Humility')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Edit verse' })).not.toBeInTheDocument()
      for (const name of ['Move to another folder', 'Remove from this folder', 'Copy verse / reference', 'Delete verse']) {
        expect(screen.getByRole('button', { name })).toBeInTheDocument()
      }
      expect(screen.queryByRole('button', { name: 'Play this verse' })).not.toBeInTheDocument()
      await user.keyboard('{Escape}')

      await user.click(optionsFor('Beta 2:2'))
      expect(screen.getByRole('button', { name: 'Edit verse' })).toBeInTheDocument()
    })

    it('edits a manual verse', async () => {
      seedPlaylist()
      renderApp()
      await user.click(screen.getByRole('button', { name: 'Humility 3' }))
      await user.click(optionsFor('Beta 2:2'))
      await user.click(screen.getByRole('button', { name: 'Edit verse' }))
      const dialog = within(screen.getByRole('dialog', { name: 'Edit verse' }))
      expect(dialog.getByLabelText('Reference')).toHaveFocus()
      const text = dialog.getByLabelText('Verse text')
      await user.clear(text)
      await user.type(text, 'Edited text.')
      await user.click(dialog.getByRole('button', { name: 'Save changes' }))

      expect(screen.queryByRole('dialog', { name: 'Edit verse' })).not.toBeInTheDocument()
      expect(optionsFor('Beta 2:2')).toHaveFocus()
      expect(screen.getByText('Edited text.', { selector: '.list-preview' })).toBeInTheDocument()
      expect(readStoredScriptures().find((verse) => verse.id === 'b')?.text).toBe('Edited text.')
    })

    it('cancels verse edits and keeps the modal open if saving fails', async () => {
      seedPlaylist()
      renderApp()
      await user.click(screen.getByRole('button', { name: 'Humility 3' }))
      const opener = optionsFor('Beta 2:2')
      await user.click(opener)
      await user.click(screen.getByRole('button', { name: 'Edit verse' }))
      let dialog = screen.getByRole('dialog', { name: 'Edit verse' })
      await user.clear(within(dialog).getByLabelText('Verse text'))
      await user.type(within(dialog).getByLabelText('Verse text'), 'Not saved.')
      fireEvent(dialog, new Event('cancel', { cancelable: true }))
      expect(opener).toHaveFocus()
      expect(readStoredScriptures().find((verse) => verse.id === 'b')?.text).toBe('Beta text.')

      await user.click(opener)
      await user.click(screen.getByRole('button', { name: 'Edit verse' }))
      dialog = screen.getByRole('dialog', { name: 'Edit verse' })
      await user.clear(within(dialog).getByLabelText('Verse text'))
      await user.type(within(dialog).getByLabelText('Verse text'), 'Still not saved.')
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('storage disabled') })
      await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
      expect(within(dialog).getByRole('alert')).toHaveTextContent('Could not save your library.')
      expect(screen.getByText('Beta text.', { selector: '.list-preview' })).toBeInTheDocument()
      await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
      expect(opener).toHaveFocus()
    })

    it('reorders verses with the keyboard, keeps All verses unchanged, and plays in the custom order', async () => {
      seedPlaylist()
      renderApp()
      await user.click(screen.getByRole('button', { name: 'Humility 3' }))
      await user.click(screen.getByRole('button', { name: 'Reorder' }))
      expect(trackReferences()).toEqual(['Alpha 1:1', 'Beta 2:2', 'Gamma 3:3'])

      screen.getByRole('button', { name: 'Reorder Gamma 3:3' }).focus()
      await user.keyboard('{ArrowUp}{ArrowUp}')
      expect(trackReferences()).toEqual(['Gamma 3:3', 'Alpha 1:1', 'Beta 2:2'])
      expect(screen.getByRole('button', { name: 'Reorder Gamma 3:3' })).toHaveFocus()
      expect(JSON.parse(window.localStorage.getItem(FOLDERS_KEY) ?? '[]')[0].verseOrder).toEqual(['c', 'a', 'b'])

      await user.click(within(screen.getByRole('navigation', { name: 'Filter by folder' })).getByRole('button', { name: /^All verses/ }))
      await user.click(screen.getByRole('button', { name: 'Humility 3' }))
      await user.click(screen.getByRole('button', { name: 'Play all' }))
      expect(lastUtterance(speech.synthesis).text).toContain('Gamma text.')

      await user.click(within(screen.getByRole('navigation', { name: 'Filter by folder' })).getByRole('button', { name: /^All verses/ }))
      expect([...screen.getByRole('region', { name: 'Verse list' }).querySelectorAll('.verse-list-item')].map((button) => button.querySelector('.list-reference')?.textContent)).toEqual([
        'Alpha 1:1',
        'Beta 2:2',
        'Gamma 3:3',
      ])
    })

    it('reorders verses by dragging the handle', async () => {
      seedPlaylist()
      renderApp()
      await user.click(screen.getByRole('button', { name: 'Humility 3' }))
      await user.click(screen.getByRole('button', { name: 'Reorder' }))
      vi.stubGlobal('PointerEvent', class extends MouseEvent {
        pointerId: number
        constructor(type: string, init: PointerEventInit) {
          super(type, init)
          this.pointerId = init.pointerId ?? 0
        }
      })
      const handle = screen.getByRole('button', { name: 'Reorder Alpha 1:1' })
      const list = screen.getByRole('region', { name: 'Verse list' })
      const rows = [...list.querySelectorAll<HTMLElement>('[data-track-id]')]
      const capture = vi.fn()
      const animate = rows.map(() => vi.fn(() => ({ cancel: vi.fn(), onfinish: null })))
      Object.defineProperty(list, 'setPointerCapture', { value: capture })
      vi.spyOn(list, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 300))
      for (const [index, row] of rows.entries()) {
        const top = () => Array.from(list.children).indexOf(row) * 100
        Object.defineProperty(row, 'offsetTop', { get: top })
        Object.defineProperty(row, 'offsetHeight', { value: 80 })
        Object.defineProperty(row, 'animate', { value: animate[index] })
        vi.spyOn(row, 'getBoundingClientRect').mockImplementation(() => {
          const translate = Number.parseFloat(row.style.transform.match(/translateY\(([-.\d]+)px\)/)?.[1] ?? '0')
          return new DOMRect(0, top() + translate, 200, 80)
        })
      }
      fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientY: 10 })
      expect(capture).toHaveBeenCalledWith(1)
      fireEvent.pointerMove(list, { pointerId: 1, clientY: 260 })
      expect(trackReferences()).toEqual(['Beta 2:2', 'Gamma 3:3', 'Alpha 1:1'])
      expect(rows[0]).toHaveStyle({ transform: 'translateY(50px)' })
      expect(animate[1]).toHaveBeenCalled()
      expect(animate[2]).toHaveBeenCalled()
      fireEvent.pointerUp(list, { pointerId: 1 })
      expect(rows[0].style.transform).toBe('')
      expect(animate[0]).toHaveBeenCalledWith(
        [{ transform: 'translateY(50px)' }, { transform: 'translateY(0)' }],
        expect.objectContaining({ duration: 180 }),
      )
      expect(JSON.parse(window.localStorage.getItem(FOLDERS_KEY) ?? '[]')[0].verseOrder).toEqual(['b', 'c', 'a'])
    })

    it('limits drag auto-scroll to the untransformed end of the playlist', async () => {
      seedPlaylist()
      renderApp()
      await user.click(screen.getByRole('button', { name: 'Humility 3' }))
      await user.click(screen.getByRole('button', { name: 'Reorder' }))
      vi.stubGlobal('PointerEvent', class extends MouseEvent {
        pointerId: number
        constructor(type: string, init: PointerEventInit) {
          super(type, init)
          this.pointerId = init.pointerId ?? 0
        }
      })
      const callbacks: FrameRequestCallback[] = []
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
        callbacks.push(callback)
        return callbacks.length
      })
      const list = screen.getByRole('region', { name: 'Verse list' })
      const rows = [...list.querySelectorAll<HTMLElement>('[data-track-id]')]
      Object.defineProperty(list, 'clientHeight', { value: 200 })
      Object.defineProperty(list, 'scrollHeight', { value: 480 })
      vi.spyOn(list, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 200))
      for (const row of rows) {
        const top = () => Array.from(list.children).indexOf(row) * 100
        Object.defineProperty(row, 'offsetTop', { get: top })
        Object.defineProperty(row, 'offsetHeight', { value: 80 })
        vi.spyOn(row, 'getBoundingClientRect').mockImplementation(
          () => new DOMRect(0, top() - list.scrollTop, 200, 80),
        )
      }
      list.scrollTop = 75
      fireEvent.pointerDown(screen.getByRole('button', { name: 'Reorder Alpha 1:1' }), {
        button: 0, pointerId: 1, clientY: 10,
      })
      fireEvent.pointerMove(list, { pointerId: 1, clientY: 195 })
      act(() => callbacks.shift()?.(0))
      expect(list.scrollTop).toBe(80)
      act(() => callbacks.shift()?.(0))
      expect(list.scrollTop).toBe(80)
      expect(callbacks).toHaveLength(0)
      fireEvent.pointerUp(list, { pointerId: 1 })
    })

    it('scrolls the page while dragging near the mobile player', async () => {
      seedPlaylist()
      vi.stubGlobal('PointerEvent', class extends MouseEvent {
        pointerId: number
        constructor(type: string, init: PointerEventInit) {
          super(type, init)
          this.pointerId = init.pointerId ?? 0
        }
      })
      vi.stubGlobal('scrollY', 0)
      const callbacks: FrameRequestCallback[] = []
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
        callbacks.push(callback)
        return callbacks.length
      })
      const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation((_x, y) => {
        Object.defineProperty(window, 'scrollY', { value: window.scrollY + Number(y), configurable: true, writable: true })
      })
      renderApp()
      await user.click(screen.getByRole('button', { name: 'Humility 3' }))
      await user.click(screen.getByRole('button', { name: 'Reorder' }))
      const list = screen.getByRole('region', { name: 'Verse list' })
      const rows = [...list.querySelectorAll<HTMLElement>('[data-track-id]')]
      vi.spyOn(list, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 300))
      vi.spyOn(screen.getByRole('region', { name: 'Verse playlist player' }), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 600, 300, 100))
      vi.spyOn(screen.getByRole('navigation', { name: 'Main navigation' }), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 700, 300, 64))
      for (const [index, row] of rows.entries()) {
        Object.defineProperty(row, 'offsetTop', { value: index * 100 })
        Object.defineProperty(row, 'offsetHeight', { value: 80 })
        vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, index * 100, 200, 80))
      }
      fireEvent.pointerDown(screen.getByRole('button', { name: 'Reorder Alpha 1:1' }), { button: 0, pointerId: 1, clientY: 10 })
      fireEvent.pointerMove(list, { pointerId: 1, clientY: 590 })
      act(() => callbacks.shift()?.(0))
      expect(scrollBy).toHaveBeenCalledWith(0, expect.any(Number))
      expect(window.scrollY).toBeGreaterThan(0)
      fireEvent.pointerUp(list, { pointerId: 1 })
    })

    it('moves, removes, copies, and deletes verses from the options menu', async () => {
      seedPlaylist()
      const writeText = vi.fn().mockResolvedValue(undefined)
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
      vi.spyOn(window, 'confirm').mockReturnValue(true)
      renderApp()
      await user.click(screen.getByRole('button', { name: 'Humility 3' }))
      await user.click(optionsFor('Alpha 1:1'))
      await user.click(screen.getByRole('button', { name: 'Copy verse / reference' }))
      await user.click(screen.getByRole('button', { name: 'Copy verse and reference' }))
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining('“Alpha text.” — Alpha 1:1 (NASB) NASB copyright'))
      expect(screen.getByText('Copied Alpha 1:1.')).toBeInTheDocument()

      await user.click(optionsFor('Alpha 1:1'))
      await user.click(screen.getByRole('button', { name: 'Move to another folder' }))
      await user.click(screen.getByRole('radio', { name: 'Grace' }))
      await user.click(screen.getByRole('button', { name: 'Move Here' }))
      expect(readStoredScriptures().find((verse) => verse.id === 'a')?.folderId).toBe('grace')

      await user.click(optionsFor('Beta 2:2'))
      await user.click(screen.getByRole('button', { name: 'Remove from this folder' }))
      const removeDialog = screen.getByRole('dialog', { name: 'Remove from folder?' })
      expect(removeDialog).toHaveTextContent('It will remain in All verses.')
      await user.click(within(removeDialog).getByRole('button', { name: 'Cancel' }))
      expect(readStoredScriptures().find((verse) => verse.id === 'b')?.folderId).toBe('humility')
      expect(optionsFor('Beta 2:2')).toHaveFocus()
      await user.click(optionsFor('Beta 2:2'))
      await user.click(screen.getByRole('button', { name: 'Remove from this folder' }))
      await user.click(within(screen.getByRole('dialog', { name: 'Remove from folder?' })).getByRole('button', { name: 'Remove from folder' }))
      expect(readStoredScriptures().find((verse) => verse.id === 'b')?.folderId).toBeNull()

      await user.click(optionsFor('Gamma 3:3'))
      await user.click(screen.getByRole('button', { name: 'Delete verse' }))
      const deleteDialog = screen.getByRole('dialog', { name: 'Delete verse?' })
      fireEvent(deleteDialog, new Event('cancel', { cancelable: true }))
      expect(readStoredScriptures().find((verse) => verse.id === 'c')).toBeDefined()
      await user.click(optionsFor('Gamma 3:3'))
      await user.click(screen.getByRole('button', { name: 'Delete verse' }))
      await user.click(within(screen.getByRole('dialog', { name: 'Delete verse?' })).getByRole('button', { name: 'Delete verse' }))
      expect(readStoredScriptures().map((verse) => verse.id)).not.toContain('c')
      expect(trackReferences()).toEqual([])
    })
  })
})
