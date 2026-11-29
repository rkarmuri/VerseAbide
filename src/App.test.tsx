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
import { readVerseAudio, saveVerseAudio } from './audioStorage'

const SCRIPTURES_KEY = 'scripture-memory.scriptures.v1'
const FOLDERS_KEY = 'scripture-memory.folders.v1'
const VOICE_KEY = 'scripture-memory.voice.v1'
const THEME_KEY = 'versewell.theme.v1'

type TestScripture = {
  id: string
  reference: string
  translation: string
  text: string
  folderId: string | null
  tags: string[]
  audioId: string | null
  practiceCount: number
  rememberedCount: number
  lastPracticedAt: string | null
}

type MockUtterance = {
  text: string
  rate: number
  voice: SpeechSynthesisVoice | null
  onend: (() => void) | null
  onerror: ((event: { error: string }) => void) | null
}

class TestUtterance implements MockUtterance {
  rate = 1
  voice: SpeechSynthesisVoice | null = null
  onend: (() => void) | null = null
  onerror: ((event: { error: string }) => void) | null = null

  constructor(public text: string) {}
}

type MockAudioElement = {
  playbackRate: number
  onended: (() => void) | null
  onerror: (() => void) | null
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
    onended: (() => void) | null = null
    onerror: (() => void) | null = null
    play = vi.fn(playImplementation)
    pause = vi.fn()

    constructor(public src: string) {
      instances.push(this)
    }
  }
  const url = {
    createObjectURL: vi.fn(() => `blob:versewell-${++urlIndex}`),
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
  folders: Array<{ id: string; name: string }> = [],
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

  vi.stubGlobal('matchMedia', vi.fn(() => mediaQuery))

  return {
    mediaQuery,
    setDark(matches: boolean) {
      ;(mediaQuery as unknown as { matches: boolean }).matches = matches
      listeners.forEach((listener) => listener())
    },
    listenerCount: () => listeners.size,
  }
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

function renderApp() {
  return render(<App />)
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

describe('VerseWell application', () => {
  let user: ReturnType<typeof userEvent.setup>
  let system: ReturnType<typeof setupMatchMedia>
  let speech: ReturnType<typeof setupSpeech>

  beforeEach(async () => {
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
      const request = window.indexedDB.deleteDatabase('versewell-audio')
      request.onsuccess = () => resolve()
      request.onerror = () => reject(request.error)
      request.onblocked = () => reject(new Error('Audio database reset was blocked.'))
    })
    let id = 0
    vi.stubGlobal('crypto', { randomUUID: () => `generated-${++id}` })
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

  it('renders the empty welcome without a collection and uses system appearance by default', async () => {
    window.localStorage.removeItem(SCRIPTURES_KEY)
    renderApp()

    expect(
      screen.getByRole('heading', { name: 'Keep the words close.' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'VerseWell logo' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add your first verse' })).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Focused tools for Scripture memorization.' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'How it works' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Listen' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Practice' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Track Progress' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Organize' })).toBeInTheDocument()
    expect(screen.queryByRole('complementary', { name: 'Your scripture library' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Verse playlist player' })).not.toBeInTheDocument()
    expect(screen.queryByText('My library')).not.toBeInTheDocument()
    expect(screen.queryByText('Add tags like humility, grace, mercy, goodness, and kindness to a verse.')).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Start your collection' })).toBeInTheDocument()
    expect(
      screen.getByText(`© ${new Date().getFullYear()} VerseWell. All rights reserved.`),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'System' }),
    ).toHaveAttribute('aria-pressed', 'true')
    expect(document.documentElement).toHaveAttribute('data-theme', 'light')

    system.setDark(true)
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')

    await user.click(screen.getByRole('button', { name: 'Light' }))
    expect(document.documentElement).toHaveAttribute('data-theme', 'light')
    expect(window.localStorage.getItem(THEME_KEY)).toBe('light')
    expect(system.listenerCount()).toBe(0)

    system.setDark(false)
    await user.click(screen.getByRole('button', { name: 'System' }))
    expect(document.documentElement).toHaveAttribute('data-theme', 'light')
    system.setDark(true)
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
  })

  it('shows the welcome page when no verses remain, even with an old collection marker', () => {
    window.localStorage.setItem('versewell.collection-started.v1', 'true')
    renderApp()

    expect(screen.getByRole('region', { name: 'Start your collection' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Focused tools for Scripture memorization.' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'How it works' })).toBeInTheDocument()
    expect(screen.queryByRole('complementary', { name: 'Your scripture library' })).not.toBeInTheDocument()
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
    expect(screen.getByRole('heading', { name: 'Keep the words close.' })).toBeInTheDocument()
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
    expect(screen.getByRole('heading', { name: 'Keep the words close.' })).toBeInTheDocument()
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
    renderApp()

    expect(screen.getByRole('button', { name: 'System' })).toHaveAttribute(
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
    await user.click(screen.getByRole('button', { name: 'Save verse' }))

    expect(
      screen.getAllByRole('status').find((status) =>
        status.textContent?.includes('Could not save your library.'),
      ),
    ).toHaveTextContent('Could not save your library. Check your browser storage settings.')
    expect(screen.getByRole('heading', { name: 'Luke 1:37' })).toBeInTheDocument()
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
    expect(screen.getByRole('button', { name: 'Marriage preparation 1' })).toBeInTheDocument()

    const search = screen.getByRole('searchbox', {
      name: 'Search verses, folders, and tags',
    })
    await user.type(search, 'humility')
    expect(screen.getByRole('heading', { name: 'Philippians 2:3' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /John 4:8/ })).not.toBeInTheDocument()

    await user.clear(search)
    const marriageTag = screen.getAllByRole('button', {
      name: '#marriage preparation',
    })[0]
    await user.click(marriageTag)
    expect(screen.getByRole('heading', { name: 'John 4:8' })).toBeInTheDocument()
    expect(marriageTag).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: 'All verses 3' }))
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

    await user.click(screen.getByRole('button', { name: 'Prayer 2' }))
    expect(screen.getByRole('heading', { name: 'Prayer' })).toBeInTheDocument()
    expect(screen.getByText('Ready to play Prayer')).toBeInTheDocument()
    expect(within(player).getByRole('button', { name: 'Play folder' })).toBeInTheDocument()

    const album = within(screen.getByRole('region', { name: 'Verse study' }))
    const secondTrack = album.getByRole('button', { name: /Second 2:2/ })
    await user.click(secondTrack)
    expect(within(player).getByText('Second 2:2', { selector: '.playlist-title' })).toBeInTheDocument()
    expect(within(player).getByText('Ready to play Prayer')).toBeInTheDocument()
    expect(within(player).getByRole('button', { name: 'Play folder' })).toBeInTheDocument()
    expect(secondTrack).toHaveClass('is-selected')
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

  it('adds a verse with normalized tags and closes the modal after saving', async () => {
    seedLibrary([], [{ id: 'marriage', name: 'Marriage preparation' }])
    renderApp()
    expect(screen.queryByRole('complementary', { name: 'Your scripture library' })).not.toBeInTheDocument()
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
    await user.click(screen.getByRole('button', { name: 'Save verse' }))

    expect(screen.getByRole('complementary', { name: 'Your scripture library' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Marriage preparation' })).toBeInTheDocument()
    expect(
      screen.getByText('Love is patient.', { selector: '.album-track-preview' }),
    ).toBeInTheDocument()
    expect(
      screen.getByText('1 Corinthians 13:4', { selector: '.bottom-player-track .playlist-title' }),
    ).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: '#humility' })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: '#marriage preparation' })).toHaveLength(1)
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

  it('lets users select an API.Bible verse and keeps its copyright attribution', async () => {
    const bibleResponse = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost')
      const resource = url.searchParams.get('resource')
      const dataByResource: Record<string, unknown> = {
        bibles: [
          {
            id: 'nasb-id',
            abbreviation: 'NASB',
            abbreviationLocal: 'NASB',
            name: 'New American Standard Bible',
            nameLocal: 'New American Standard Bible',
          },
        ],
        books: [
          { id: 'GEN', name: 'Genesis', nameLong: 'The Book of Genesis' },
          {
            id: '1KI',
            name: '1 Kings',
            nameLong: 'The First Book of the Kings',
          },
          { id: '1SA', name: '', nameLong: 'The First Book of Samuel' },
        ],
        chapters: [
          { id: 'GEN.intro.0', number: 'intro', reference: 'Genesis' },
          { id: 'GEN.extra', number: 'extra', reference: '' },
          { id: 'GEN.1', number: '1', reference: 'Genesis 1' },
        ],
        verses: [
          { id: 'GEN.1.1', reference: 'Genesis 1:1' },
          { id: 'GEN.1.intro', reference: 'Introduction' },
        ],
        verse: {
          id: 'GEN.1.1',
          reference: 'Genesis 1:1',
          content: 'In the beginning God created the heavens and the earth.',
          copyright: 'NASB copyright notice.',
        },
      }
      const body =
        resource === 'verse'
          ? {
              data: dataByResource.verse,
              meta: { fumsToken: 'test-fums-token' },
            }
          : { data: dataByResource[resource ?? ''] ?? [] }
      return {
        ok: true,
        json: async () => body,
      }
    })
    const fums = vi.fn()
    vi.stubGlobal('fetch', bibleResponse)
    vi.stubGlobal('fums', fums)
    renderApp()

    await user.click(screen.getByRole('button', { name: 'Add your first verse' }))
    await user.selectOptions(
      await screen.findByRole('combobox', { name: 'Translation' }),
      'nasb-id',
    )
    expect(screen.getByRole('option', { name: '1 Kings' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'The First Book of Samuel' })).toBeInTheDocument()
    expect(
      screen.queryByRole('option', { name: 'The First Book of the Kings' }),
    ).not.toBeInTheDocument()
    await user.selectOptions(
      await screen.findByRole('combobox', { name: 'Book' }),
      'GEN',
    )
    const chapterSelect = await screen.findByRole('combobox', { name: 'Chapter' })
    expect(within(chapterSelect).getByRole('option', { name: '1' })).toBeInTheDocument()
    expect(within(chapterSelect).getByRole('option', { name: 'Genesis' })).toBeInTheDocument()
    expect(within(chapterSelect).getByRole('option', { name: 'Chapter extra' })).toBeInTheDocument()
    await user.selectOptions(chapterSelect, 'GEN.1')
    const verseSelect = await screen.findByRole('combobox', { name: 'Verse' })
    expect(within(verseSelect).getByRole('option', { name: '1' })).toBeInTheDocument()
    expect(within(verseSelect).getByRole('option', { name: 'Introduction' })).toBeInTheDocument()
    await user.selectOptions(verseSelect, 'GEN.1.1')

    expect(
      await screen.findByText(
        'In the beginning God created the heavens and the earth.',
      ),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Listen with voice' }))
    expect(lastUtterance(speech.synthesis).text).toBe(
      'Genesis 1:1. In the beginning God created the heavens and the earth.',
    )
    act(() => lastUtterance(speech.synthesis).onend?.())
    await user.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(screen.getByRole('combobox', { name: 'Translation' })).toHaveValue('')
    expect(screen.queryByText('In the beginning God created the heavens and the earth.')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save verse' })).toBeDisabled()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Translation' }), 'nasb-id')
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Book' }), 'GEN')
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Chapter' }), 'GEN.1')
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Verse' }), 'GEN.1.1')
    await screen.findByText('In the beginning God created the heavens and the earth.')
    await user.click(screen.getByRole('button', { name: 'Save verse' }))

    expect(screen.getByRole('heading', { name: 'Genesis 1:1' })).toBeInTheDocument()
    expect(screen.getByText('Scripture text provided by API.Bible. NASB copyright notice.')).toBeInTheDocument()
    expect(fums).toHaveBeenCalledWith('trackView', 'test-fums-token')
    expect(readStoredScriptures()[0]).toMatchObject({
      reference: 'Genesis 1:1',
      translation: 'NASB',
      text: 'In the beginning God created the heavens and the earth.',
      copyright: 'NASB copyright notice.',
    })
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
  })

  it('lets users retry when API.Bible translations initially fail to load', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockRejectedValueOnce(new Error('API.Bible is temporarily unavailable.'))
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            data: [
              {
                id: 'nasb-id',
                abbreviation: 'NASB',
                abbreviationLocal: 'NASB',
                name: 'New American Standard Bible',
                nameLocal: 'New American Standard Bible',
              },
            ],
          }),
        }),
    )
    renderApp()

    await user.click(screen.getByRole('button', { name: 'Add your first verse' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'API.Bible is temporarily unavailable.',
    )
    await user.click(screen.getByRole('button', { name: 'Try again' }))

    expect(
      await screen.findByRole('option', {
        name: 'NASB — New American Standard Bible',
      }),
    ).toBeInTheDocument()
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

    fireEvent.change(screen.getByLabelText(/Playback speed/), {
      target: { value: '1.5' },
    })
    const audio = setupAudioPlayback()
    await user.click(screen.getByRole('button', { name: 'Listen' }))
    const referenceUtterance = lastUtterance(speech.synthesis)
    expect(referenceUtterance.text).toBe('Romans 12:12')

    act(() => referenceUtterance.onend?.())
    await waitFor(() => expect(audio.instances).toHaveLength(1))
    expect(audio.instances[0].playbackRate).toBe(1.5)
    expect(audio.instances[0].play).toHaveBeenCalledOnce()

    await user.click(screen.getByRole('button', { name: 'Stop listening' }))
    expect(audio.instances[0].pause).toHaveBeenCalled()
    expect(audio.url.revokeObjectURL).toHaveBeenCalledWith('blob:versewell-1')

    await user.click(screen.getByRole('button', { name: 'Play verses' }))
    act(() => lastUtterance(speech.synthesis).onend?.())
    await waitFor(() => expect(audio.instances).toHaveLength(2))
    await user.click(screen.getByRole('button', { name: 'Pause playlist' }))
    expect(audio.instances[1].pause).toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Resume playlist' }))
    expect(audio.instances[1].play).toHaveBeenCalledTimes(2)

    act(() => audio.instances[1].onended?.())
    await waitFor(() => expect(screen.getByText('Ready')).toBeInTheDocument())
    expect(audio.url.revokeObjectURL).toHaveBeenLastCalledWith('blob:versewell-2')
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
    const previewHeading = screen.getByText('Listen before adding')
    expect(screen.getByLabelText(/Voice for listening/).compareDocumentPosition(previewHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(audioInput.compareDocumentPosition(previewHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText(/audio files such as MP3, WAV, M4A, OGG/)).toBeInTheDocument()
    const file = new File(['recording'], 'verse.mp3', { type: 'audio/mpeg' })
    await user.upload(audioInput, file)
    await user.click(screen.getByRole('button', { name: 'Listen to recording' }))
    await waitFor(() => expect(audio.instances[0].play).toHaveBeenCalledOnce())

    await user.click(screen.getByRole('button', { name: 'Clear selection' }))

    expect(audio.instances[0].pause).toHaveBeenCalledOnce()
    expect(audio.url.revokeObjectURL).toHaveBeenCalledWith('blob:versewell-1')
    expect(audioInput.files).toHaveLength(0)
    expect(screen.queryByText('verse.mp3')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Listen to recording' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Folder')).toHaveValue('')
    expect(screen.getByLabelText(/Tags/)).toHaveValue('')
    expect(screen.getByLabelText(/Voice for listening/)).toHaveValue('')
    expect(window.localStorage.getItem(VOICE_KEY)).toBeNull()
    expect(screen.getByText('Selection cleared. Please choose your intended selection.')).toHaveAttribute('role', 'status')
    expect(screen.getByRole('button', { name: /Choose from Bible/ })).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: /Enter manually/ }))
    expect(screen.getByLabelText('Reference')).toHaveValue('')
    expect(screen.getByLabelText('Translation')).toHaveValue('')
    expect(screen.getByLabelText('Verse text')).toHaveValue('')
    expect(screen.queryByText('Selection cleared. Please choose your intended selection.')).not.toBeInTheDocument()
    await user.upload(audioInput, file)
    expect(audioInput.files).toHaveLength(1)
  })

  it('clears a pending Bible selection without restoring its late response', async () => {
    let resolveBooks!: (value: { ok: boolean; json: () => Promise<unknown> }) => void
    const booksResponse = new Promise<{ ok: boolean; json: () => Promise<unknown> }>(
      (resolve) => { resolveBooks = resolve },
    )
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
      const resource = new URL(String(input), 'http://localhost').searchParams.get('resource')
      if (resource === 'books') return booksResponse
      return Promise.resolve({
        ok: true,
        json: async () => ({
          data: [{
            id: 'nasb-id',
            abbreviation: 'NASB',
            abbreviationLocal: 'NASB',
            name: 'New American Standard Bible',
            nameLocal: 'New American Standard Bible',
          }],
        }),
      })
    }))
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Add your first verse' }))
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Translation' }), 'nasb-id')
    expect(screen.getByRole('combobox', { name: 'Book' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(screen.getByRole('combobox', { name: 'Translation' })).toHaveValue('')
    expect(screen.getByRole('dialog', { name: 'Add a verse' }).querySelector('form')).toHaveAttribute('aria-busy', 'false')
    await act(async () => {
      resolveBooks({ ok: true, json: async () => ({ data: [{ id: 'GEN', name: 'Genesis' }] }) })
      await booksResponse
    })
    expect(screen.queryByRole('option', { name: 'Genesis' })).not.toBeInTheDocument()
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
      'Romans 12:12. Be joyful in hope.',
    )
    expect(lastUtterance(speech.synthesis).voice?.voiceURI).toBe('voice-us')
    expect(
      screen.getByRole('button', { name: 'Stop voice preview' }),
    ).toBeInTheDocument()
    act(() => lastUtterance(speech.synthesis).onend?.())
    expect(screen.getByRole('button', { name: 'Listen with voice' })).toBeInTheDocument()
  })

  it('previews an uploaded recording and releases its temporary URL when stopped', async () => {
    const audio = setupAudioPlayback()
    renderApp()
    await openManualAddForm(user)
    await user.upload(
      screen.getByLabelText(/Verse audio/),
      new File(['recording'], 'verse.mp3', { type: 'audio/mpeg' }),
    )

    await user.click(screen.getByRole('button', { name: 'Listen to recording' }))
    await waitFor(() => expect(audio.instances[0].play).toHaveBeenCalledOnce())
    expect(audio.instances[0].src).toBe('blob:versewell-1')

    await user.click(screen.getByRole('button', { name: 'Stop recording preview' }))
    expect(audio.instances[0].pause).toHaveBeenCalledOnce()
    expect(audio.url.revokeObjectURL).toHaveBeenCalledWith('blob:versewell-1')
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
    await user.click(screen.getByRole('button', { name: 'Save verse' }))

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(
        'The audio recording could not be saved on this device. Check available storage and try again.',
      ),
    )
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
    expect(audio.url.revokeObjectURL).toHaveBeenCalledWith('blob:versewell-1')
    expect(screen.getByText('Ready')).toBeInTheDocument()
  })

  it('surfaces playback errors from the browser audio element', async () => {
    seedLibrary([makeScripture({ audioId: 'verse-1' })])
    await saveVerseAudio('verse-1', new Blob(['recording'], { type: 'audio/mpeg' }))
    const audio = setupAudioPlayback()
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Listen' }))

    act(() => lastUtterance(speech.synthesis).onend?.())
    await waitFor(() => expect(audio.instances).toHaveLength(1))
    act(() => audio.instances[0].onerror?.())

    expect(
      screen.getByText('The uploaded recording could not be played. Try another audio file.'),
    ).toBeInTheDocument()
    expect(audio.url.revokeObjectURL).toHaveBeenCalledWith('blob:versewell-1')
  })

  it('reports a recording resume failure without leaving the playlist active', async () => {
    seedLibrary([makeScripture({ audioId: 'verse-1' })])
    await saveVerseAudio('verse-1', new Blob(['recording'], { type: 'audio/mpeg' }))
    const audio = setupAudioPlayback()
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Play verses' }))
    act(() => lastUtterance(speech.synthesis).onend?.())
    await waitFor(() => expect(audio.instances).toHaveLength(1))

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
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    await user.click(screen.getByRole('button', { name: 'Remove Psalm 23:1' }))
    expect(window.confirm).toHaveBeenCalledWith(
      'Remove Psalm 23:1 and its uploaded audio recording from your library?',
    )
    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: 'Keep the words close.' }),
      ).toBeInTheDocument(),
    )
    expect(screen.getByRole('heading', { name: 'Focused tools for Scripture memorization.' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'How it works' })).toBeInTheDocument()
    expect(screen.queryByRole('complementary', { name: 'Your scripture library' })).not.toBeInTheDocument()
    await expect(readVerseAudio('verse-1')).resolves.toBeNull()
  })

  it('reports a recording cleanup failure while still removing the verse', async () => {
    seedLibrary([makeScripture({ audioId: 'verse-1' })])
    vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new Error('IndexedDB unavailable')
    })
    renderApp()
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    await user.click(screen.getByRole('button', { name: 'Remove Psalm 23:1' }))

    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'The verse was removed, but its audio recording could not be deleted from this device.',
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
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    await user.click(
      screen.getByRole('button', { name: 'Delete Recorded verses folder' }),
    )
    expect(window.confirm).toHaveBeenCalledWith(
      'Delete "Recorded verses"? Its 1 saved verse, attached audio recordings, and practice history will also be permanently deleted. This cannot be undone.',
    )
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Delete Recorded verses folder' }),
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
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    await user.click(
      screen.getByRole('button', { name: 'Delete Recorded verses folder' }),
    )

    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'The folder and verses were removed, but some audio recordings could not be deleted from this device.',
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
    await user.click(screen.getByRole('button', { name: 'Create folder' }))
    await user.type(screen.getByLabelText('Folder name'), '  Marriage preparation  ')
    await user.click(screen.getByRole('button', { name: 'Create' }))

    expect(screen.getByRole('button', { name: 'Marriage preparation 0' })).toBeInTheDocument()
    expect(window.localStorage.getItem(FOLDERS_KEY)).toContain('Marriage preparation')

    await user.click(screen.getByRole('button', { name: 'Create folder' }))
    await user.type(screen.getByLabelText('Folder name'), 'marriage preparation')
    await user.click(screen.getByRole('button', { name: 'Create' }))
    expect(screen.getByRole('alert')).toHaveTextContent(
      'A folder with that name already exists.',
    )

    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByLabelText('Folder name')).not.toBeInTheDocument()
  })

  it('ignores a blank folder submission and clears the error when opening folder creation', async () => {
    seedLibrary([makeScripture()])
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Create folder' }))
    fireEvent.submit(document.querySelector('.folder-form') as HTMLFormElement)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /folder 0/i })).not.toBeInTheDocument()
  })

  it('organizes a verse into a folder and updates its tags', async () => {
    seedLibrary(
      [makeScripture({ tags: ['old tag'] })],
      [{ id: 'prayer', name: 'Prayer' }],
    )
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Organize' }))

    expect(screen.getByLabelText(/Tags/)).toHaveAttribute(
      'placeholder',
      'humility, grace, mercy, goodness, and kindness',
    )
    await user.selectOptions(screen.getByLabelText('Folder'), 'prayer')
    await user.clear(screen.getByLabelText(/Tags/))
    await user.type(screen.getByLabelText(/Tags/), '#new, NEW, quiet')
    await user.click(screen.getByRole('button', { name: 'Save organization' }))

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

  it('requires confirmation before removing a verse and selects the next verse afterward', async () => {
    seedLibrary([
      makeScripture({ id: 'first', reference: 'First 1:1' }),
      makeScripture({ id: 'second', reference: 'Second 2:2' }),
    ])
    renderApp()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await user.click(screen.getByRole('button', { name: 'Remove First 1:1' }))
    expect(confirm).toHaveBeenCalledWith('Remove First 1:1 from your library?')
    expect(readStoredScriptures()).toHaveLength(2)

    confirm.mockReturnValue(true)
    await user.click(screen.getByRole('button', { name: 'Remove First 1:1' }))
    expect(screen.getByRole('heading', { name: 'Second 2:2' })).toBeInTheDocument()
    expect(readStoredScriptures().map((verse) => verse.id)).toEqual(['second'])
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
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const deleteButton = screen.getByRole('button', { name: 'Delete Marriage folder' })
    await user.click(deleteButton)
    expect(confirm).toHaveBeenCalledWith(
      'Delete "Marriage"? Its 1 saved verse, attached audio recordings, and practice history will also be permanently deleted. This cannot be undone.',
    )
    expect(readStoredScriptures()).toHaveLength(2)

    confirm.mockReturnValue(true)
    await user.click(screen.getByRole('button', { name: 'Delete Marriage folder' }))
    expect(screen.queryByRole('button', { name: 'Delete Marriage folder' })).not.toBeInTheDocument()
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
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    await user.click(screen.getByRole('button', { name: 'Delete Study folder' }))
    expect(confirm).toHaveBeenCalledWith(
      'Delete "Study"? Its 2 saved verses, attached audio recordings, and practice history will also be permanently deleted. This cannot be undone.',
    )
    await user.click(screen.getByRole('button', { name: 'Delete Unused folder' }))
    expect(confirm).toHaveBeenLastCalledWith(
      'Delete the empty folder "Unused"? This cannot be undone.',
    )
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
  })

  it('filters voices to English, persists voice choice, and speaks the reference with the verse', async () => {
    seedLibrary([makeScripture()])
    renderApp()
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
    await user.click(screen.getByRole('button', { name: 'Listen' }))
    const utterance = lastUtterance(speech.synthesis)
    expect(utterance.text).toBe('Psalm 23:1. The Lord is my shepherd.')
    expect(utterance.voice?.voiceURI).toBe('voice-us')
    expect(screen.getByRole('button', { name: 'Stop listening' })).toBeInTheDocument()

    utterance.onend?.()
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Listen' })).toBeInTheDocument(),
    )
  })

  it('lets users choose the default listening voice while adding a verse', async () => {
    renderApp()
    await openManualAddForm(user)
    await user.selectOptions(screen.getByLabelText(/Voice for listening/), 'voice-us')

    expect(window.localStorage.getItem(VOICE_KEY)).toBe('voice-us')
    await user.type(screen.getByLabelText('Reference'), 'Romans 12:12')
    await user.type(screen.getByLabelText('Translation'), 'NIV')
    await user.type(screen.getByLabelText('Verse text'), 'Be joyful in hope.')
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

    expect(screen.getByText('Add voices in your device or browser settings')).toBeInTheDocument()
    expect(screen.getByLabelText(/Voice/)).toHaveValue('')
    await user.click(screen.getByRole('button', { name: 'Listen' }))
    expect(lastUtterance(speech.synthesis).voice).toBeNull()
  })

  it('adjusts speech speed and handles non-cancel speech errors', async () => {
    seedLibrary([makeScripture()])
    renderApp()
    const speed = screen.getByLabelText(/Playback speed/)
    fireEvent.change(speed, { target: { value: '1.5' } })
    expect(screen.getByText('1.5x')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Listen' }))
    const utterance = lastUtterance(speech.synthesis)
    expect(utterance.rate).toBe(1.5)
    act(() => utterance.onerror?.({ error: 'network' }))
    expect(screen.getByText('The verse could not be played. Try again.')).toBeInTheDocument()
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

    expect(screen.getByLabelText(/Voice/)).toBeDisabled()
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
    expect(screen.getByText('Ready to play #hope')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Play verses' }))
    expect(screen.getByText('Playing #hope')).toBeInTheDocument()
    expect(screen.getByText('Verse 1 of 2')).toBeInTheDocument()
    await user.click(tag)
    expect(tag).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: 'All verses 3' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('shows matching counts in folders and clears the active folder when deleted', async () => {
    seedLibrary(
      [
        makeScripture({ id: 'one', reference: 'First 1:1', folderId: 'prayer' }),
        makeScripture({ id: 'two', reference: 'Second 2:2' }),
      ],
      [{ id: 'prayer', name: 'Prayer' }],
    )
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Prayer 1' }))
    await user.type(screen.getByRole('searchbox'), 'First')
    expect(screen.getByText('1 verse matching your search')).toBeInTheDocument()
    await user.clear(screen.getByRole('searchbox'))
    await user.click(screen.getByRole('button', { name: 'Delete Prayer folder' }))
    expect(await screen.findByRole('heading', { name: 'Second 2:2' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'All verses 1' })).toHaveAttribute('aria-pressed', 'true')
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
    expect(audio.url.revokeObjectURL).toHaveBeenCalledWith('blob:versewell-1')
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
    expect(audio.url.revokeObjectURL).toHaveBeenCalledWith('blob:versewell-1')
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
    expect(screen.queryByText('My library')).not.toBeInTheDocument()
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
    await user.selectOptions(screen.getByLabelText(/Voice/), 'voice-us')
    expect(
      screen.getByText('Could not save your preferred voice. Check your browser storage settings.'),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Dark' }))
    expect(
      screen.getByText(
        'Could not save your appearance preference. Check your browser storage settings.',
      ),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Create folder' }))
    await user.type(screen.getByLabelText('Folder name'), 'Prayer')
    await user.click(screen.getByRole('button', { name: 'Create' }))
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
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage disabled')
    })
    await user.click(screen.getByRole('button', { name: 'Delete Prayer folder' }))

    expect(
      screen.getByText(
        'The folder and verses were removed for now, but could not be saved to browser storage. They may return after reload.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete Prayer folder' })).not.toBeInTheDocument()
  })
})
