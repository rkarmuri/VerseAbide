import { FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import {
  deleteVerseAudio,
  readVerseAudio,
  saveVerseAudio,
} from './audioStorage'
import {
  fetchAvailableBibles,
  fetchBibleBooks,
  fetchBibleChapters,
  fetchBibleVerse,
  fetchBibleVerses,
  trackBibleView,
  type ApiBibleBook,
  type ApiBibleChapter,
  type ApiBibleVerse,
  type ApiBibleVerseText,
} from './apiBible'
import versewellIcon from './assets/VerseWell Favicon.png'
import './App.css'

function bibleChapterLabel(chapter: ApiBibleChapter) {
  return /^\d+$/.test(chapter.number)
    ? chapter.number
    : chapter.reference || `Chapter ${chapter.number}`
}

function bibleVerseLabel(verse: ApiBibleVerse) {
  const separator = verse.reference.lastIndexOf(':')
  return separator >= 0
    ? verse.reference.slice(separator + 1).trim()
    : verse.reference
}

type Scripture = {
  id: string
  reference: string
  translation: string
  text: string
  folderId: string | null
  tags: string[]
  audioId: string | null
  copyright?: string
  practiceCount: number
  rememberedCount: number
  lastPracticedAt: string | null
}

type ScriptureFolder = {
  id: string
  name: string
}

type PlaylistState = {
  scriptureIds: string[]
  index: number
  source: string
  isPlaying: boolean
  isPaused: boolean
  isShuffle: boolean
  isLoop: boolean
}

type ThemeMode = 'system' | 'light' | 'dark'

const SCRIPTURES_KEY = 'scripture-memory.scriptures.v1'
const FOLDERS_KEY = 'scripture-memory.folders.v1'
const VOICE_KEY = 'scripture-memory.voice.v1'
const THEME_KEY = 'versewell.theme.v1'
const MAX_AUDIO_FILE_SIZE = 25 * 1024 * 1024

function parseScripture(value: unknown): Scripture | null {
  if (!value || typeof value !== 'object') return null

  const scripture = value as Record<string, unknown>
  if (
    typeof scripture.id !== 'string' ||
    typeof scripture.reference !== 'string' ||
    typeof scripture.translation !== 'string' ||
    typeof scripture.text !== 'string' ||
    typeof scripture.practiceCount !== 'number' ||
    typeof scripture.rememberedCount !== 'number' ||
    (typeof scripture.lastPracticedAt !== 'string' &&
      scripture.lastPracticedAt !== null)
  ) {
    return null
  }

  return {
    id: scripture.id,
    reference: scripture.reference,
    translation: scripture.translation,
    text: scripture.text,
    folderId: typeof scripture.folderId === 'string' ? scripture.folderId : null,
    tags: Array.isArray(scripture.tags)
      ? scripture.tags.filter((tag): tag is string => typeof tag === 'string')
      : [],
    audioId: typeof scripture.audioId === 'string' ? scripture.audioId : null,
    copyright:
      typeof scripture.copyright === 'string' ? scripture.copyright : undefined,
    practiceCount: scripture.practiceCount,
    rememberedCount: scripture.rememberedCount,
    lastPracticedAt: scripture.lastPracticedAt,
  }
}

function isScriptureFolder(value: unknown): value is ScriptureFolder {
  if (!value || typeof value !== 'object') return false

  const folder = value as Record<string, unknown>
  return typeof folder.id === 'string' && typeof folder.name === 'string'
}

function readScriptures(): { scriptures: Scripture[]; error: string | null } {
  let saved: string | null
  try {
    saved = window.localStorage.getItem(SCRIPTURES_KEY)
  } catch {
    return {
      scriptures: [],
      error: 'Local storage is unavailable. Your verses will not persist after closing this page.',
    }
  }
  if (!saved) return { scriptures: [], error: null }

  let parsed: unknown
  try {
    parsed = JSON.parse(saved)
  } catch {
    return {
      scriptures: [],
      error: 'Saved verses could not be read. Add a verse to start a fresh library.',
    }
  }
  if (!Array.isArray(parsed)) {
    return {
      scriptures: [],
      error: 'Saved verses could not be read. Add a verse to start a fresh library.',
    }
  }

  const scriptures: Scripture[] = []
  for (const value of parsed) {
    const scripture = parseScripture(value)
    if (!scripture) {
      return {
        scriptures: [],
        error: 'Saved verses could not be read. Add a verse to start a fresh library.',
      }
    }
    scriptures.push(scripture)
  }

  return { scriptures, error: null }
}

function readFolders(): { folders: ScriptureFolder[]; error: string | null } {
  let saved: string | null
  try {
    saved = window.localStorage.getItem(FOLDERS_KEY)
  } catch {
    return {
      folders: [],
      error: 'Local storage is unavailable. Your folders will not persist after closing this page.',
    }
  }
  if (!saved) return { folders: [], error: null }

  let parsed: unknown
  try {
    parsed = JSON.parse(saved)
  } catch {
    return {
      folders: [],
      error: 'Saved folders could not be read. You can create new folders to continue.',
    }
  }
  if (!Array.isArray(parsed) || !parsed.every(isScriptureFolder)) {
    return {
      folders: [],
      error: 'Saved folders could not be read. You can create new folders to continue.',
    }
  }

  return { folders: parsed, error: null }
}

function readVoicePreference(): { voiceURI: string; error: string | null } {
  try {
    return {
      voiceURI: window.localStorage.getItem(VOICE_KEY) ?? '',
      error: null,
    }
  } catch {
    return {
      voiceURI: '',
      error: 'Your preferred voice could not be loaded from browser storage.',
    }
  }
}

function readThemePreference(): { mode: ThemeMode; error: string | null } {
  try {
    const saved = window.localStorage.getItem(THEME_KEY)
    return {
      mode: saved === 'light' || saved === 'dark' ? saved : 'system',
      error: null,
    }
  } catch {
    return {
      mode: 'system',
      error: 'Your appearance preference could not be loaded from browser storage.',
    }
  }
}

function isEnglishVoice(voice: SpeechSynthesisVoice): boolean {
  return /^en(?:-|$)/i.test(voice.lang)
}

type VoiceSelectorProps = {
  id: string
  label: string
  hint: string
  availableVoices: SpeechSynthesisVoice[]
  selectedVoiceURI: string
  disabled: boolean
  onChange: (voiceURI: string) => void
}

function VoiceSelector({
  id,
  label,
  hint,
  availableVoices,
  selectedVoiceURI,
  disabled,
  onChange,
}: VoiceSelectorProps) {
  return (
    <div className="voice-control">
      <label htmlFor={id}>
        {label} <span className="field-hint">{hint}</span>
      </label>
      <select
        id={id}
        value={
          availableVoices.some((voice) => voice.voiceURI === selectedVoiceURI)
            ? selectedVoiceURI
            : ''
        }
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">System default</option>
        {availableVoices.map((voice) => (
          <option key={voice.voiceURI} value={voice.voiceURI}>
            {voice.name} ({voice.lang})
          </option>
        ))}
      </select>
      <span className="audio-help">
        {availableVoices.length > 0
          ? 'Voices available on this device'
          : disabled
            ? 'Spoken playback is not supported in this browser'
            : 'Add voices in your device or browser settings'}
      </span>
    </div>
  )
}

function parseTags(value: string): string[] {
  const tags = new Map<string, string>()
  value
    .split(',')
    .map((tag) => tag.trim().replace(/^#/, ''))
    .filter(Boolean)
    .forEach((tag) => {
      const key = tag.toLocaleLowerCase()
      if (!tags.has(key)) tags.set(key, tag)
    })
  return [...tags.values()]
}

function formatRate(rate: number): string {
  return `${Number.isInteger(rate) ? rate : rate.toFixed(2).replace(/0$/, '')}x`
}

function shuffle<T>(items: T[]): T[] {
  const shuffled = [...items]
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1))
    const item = shuffled[index]
    shuffled[index] = shuffled[swapIndex]
    shuffled[swapIndex] = item
  }
  return shuffled
}

function App() {
  const [initialData] = useState(() => {
    const scriptureData = readScriptures()
    const folderData = readFolders()
    const voicePreference = readVoicePreference()
    const themePreference = readThemePreference()
    return {
      scriptures: scriptureData.scriptures,
      folders: folderData.folders,
      voiceURI: voicePreference.voiceURI,
      themeMode: themePreference.mode,
      error:
        scriptureData.error ??
        folderData.error ??
        voicePreference.error ??
        themePreference.error,
    }
  })
  const [scriptures, setScriptures] = useState(initialData.scriptures)
  const [folders, setFolders] = useState(initialData.folders)
  const [storageMessage, setStorageMessage] = useState(initialData.error)
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState(
    initialData.scriptures[0]?.id ?? '',
  )
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null)
  const [activeTag, setActiveTag] = useState<string | null>(null)
  const [isAdding, setIsAdding] = useState(false)
  const [isCreatingFolder, setIsCreatingFolder] = useState(false)
  const [folderError, setFolderError] = useState('')
  const [isOrganizing, setIsOrganizing] = useState(false)
  const [isPracticing, setIsPracticing] = useState(false)
  const [isRevealed, setIsRevealed] = useState(false)
  const [isSpeaking, setIsSpeaking] = useState(false)
  const [audioRate, setAudioRate] = useState(1)
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([])
  const [selectedVoiceURI, setSelectedVoiceURI] = useState(initialData.voiceURI)
  const [themeMode, setThemeMode] = useState<ThemeMode>(initialData.themeMode)
  const [audioMessage, setAudioMessage] = useState<string | null>(null)
  const [player, setPlayer] = useState<PlaylistState>({
    scriptureIds: [],
    index: 0,
    source: '',
    isPlaying: false,
    isPaused: false,
    isShuffle: false,
    isLoop: false,
  })
  const playerRef = useRef(player)
  const scripturesRef = useRef(scriptures)
  const addDialogRef = useRef<HTMLDialogElement | null>(null)
  const speechRequestRef = useRef(0)
  const uploadedAudioRef = useRef<HTMLAudioElement | null>(null)
  const uploadedAudioUrlRef = useRef<string | null>(null)
  scripturesRef.current = scriptures

  function updatePlayer(
    update: (current: PlaylistState) => PlaylistState,
  ) {
    const next = update(playerRef.current)
    playerRef.current = next
    setPlayer(next)
  }

  const stopUploadedAudio = useCallback(() => {
    const audio = uploadedAudioRef.current
    if (audio) {
      audio.onended = null
      audio.onerror = null
      audio.pause()
      uploadedAudioRef.current = null
    }

    const audioUrl = uploadedAudioUrlRef.current
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl)
      uploadedAudioUrlRef.current = null
    }
  }, [])

  const folderById = new Map(folders.map((folder) => [folder.id, folder]))
  const filteredScriptures = scriptures.filter((scripture) => {
    const matchesFolder =
      activeFolderId === null || scripture.folderId === activeFolderId
    const matchesTag =
      activeTag === null ||
      scripture.tags.some(
        (tag) => tag.toLocaleLowerCase() === activeTag.toLocaleLowerCase(),
      )
    const searchableText = [
      scripture.reference,
      scripture.translation,
      scripture.text,
      ...scripture.tags,
      folderById.get(scripture.folderId ?? '')?.name ?? '',
    ]
      .join(' ')
      .toLocaleLowerCase()
    return (
      matchesFolder &&
      matchesTag &&
      searchableText.includes(query.trim().toLocaleLowerCase())
    )
  })
  const selectedScripture =
    filteredScriptures.find((scripture) => scripture.id === selectedId) ??
    filteredScriptures[0]
  const playingScripture = scriptures.find(
    (scripture) => scripture.id === player.scriptureIds[player.index],
  )
  const playerScripture =
    playingScripture ??
    scriptures.find((scripture) => scripture.id === selectedId) ??
    filteredScriptures[0] ??
    scriptures[0]
  const totalPractices = scriptures.reduce(
    (total, scripture) => total + scripture.practiceCount,
    0,
  )
  const hasCollection = scriptures.length > 0
  const allTags = [
    ...new Map(
      scriptures
        .flatMap((scripture) => scripture.tags)
        .map((tag) => [tag.toLocaleLowerCase(), tag]),
    ).values(),
  ]

  useEffect(() => {
    if (!('speechSynthesis' in window)) return

    function updateVoices() {
      const voices = window.speechSynthesis
        .getVoices()
        .filter(isEnglishVoice)
        .sort(
          (left, right) =>
            left.lang.localeCompare(right.lang) ||
            left.name.localeCompare(right.name),
        )
      setAvailableVoices(voices)
    }

    updateVoices()
    window.speechSynthesis.addEventListener('voiceschanged', updateVoices)
    return () => {
      window.speechSynthesis.removeEventListener('voiceschanged', updateVoices)
    }
  }, [])

  useEffect(() => {
    if (!isAdding) return
    const dialog = addDialogRef.current
    if (!dialog || dialog.open) return
    if (typeof dialog.showModal === 'function') {
      dialog.showModal()
    } else {
      dialog.setAttribute('open', '')
    }
  }, [isAdding])

  useEffect(() => {
    const systemPreference = window.matchMedia('(prefers-color-scheme: dark)')
    const applyTheme = () => {
      document.documentElement.dataset.theme =
        themeMode === 'system'
          ? systemPreference.matches
            ? 'dark'
            : 'light'
          : themeMode
    }

    applyTheme()
    if (themeMode !== 'system') return

    systemPreference.addEventListener('change', applyTheme)
    return () => systemPreference.removeEventListener('change', applyTheme)
  }, [themeMode])

  useEffect(
    () => () => {
      stopUploadedAudio()
    },
    [stopUploadedAudio],
  )

  function saveScriptures(nextScriptures: Scripture[]): boolean {
    setScriptures(nextScriptures)
    try {
      window.localStorage.setItem(SCRIPTURES_KEY, JSON.stringify(nextScriptures))
      setStorageMessage(null)
      return true
    } catch {
      setStorageMessage(
        'Could not save your library. Check your browser storage settings.',
      )
      return false
    }
  }

  function saveFolders(nextFolders: ScriptureFolder[]): boolean {
    setFolders(nextFolders)
    try {
      window.localStorage.setItem(FOLDERS_KEY, JSON.stringify(nextFolders))
      setStorageMessage(null)
      return true
    } catch {
      setStorageMessage(
        'Could not save your folders. Check your browser storage settings.',
      )
      return false
    }
  }

  function stopPlaylist(clearQueue = false) {
    speechRequestRef.current += 1
    window.speechSynthesis?.cancel()
    stopUploadedAudio()
    setIsSpeaking(false)
    updatePlayer((current) => ({
      ...current,
      ...(clearQueue
        ? { scriptureIds: [], index: 0, source: '' }
        : {}),
      isPlaying: false,
      isPaused: false,
    }))
  }

  function failUploadedAudio(
    requestId: number,
    continuePlaylist: boolean,
    message: string,
  ) {
    if (requestId !== speechRequestRef.current) return
    stopUploadedAudio()
    setIsSpeaking(false)
    if (continuePlaylist) {
      updatePlayer((current) => ({
        ...current,
        isPlaying: false,
        isPaused: false,
      }))
    }
    setAudioMessage(message)
  }

  async function playUploadedAudio(
    audioId: string,
    requestId: number,
    continuePlaylist: boolean,
  ) {
    let blob: Blob | null
    try {
      blob = await readVerseAudio(audioId)
    } catch {
      failUploadedAudio(
        requestId,
        continuePlaylist,
        'The uploaded recording could not be loaded from this device.',
      )
      return
    }

    if (requestId !== speechRequestRef.current) return
    if (!blob) {
      failUploadedAudio(
        requestId,
        continuePlaylist,
        'The uploaded recording is no longer available on this device.',
      )
      return
    }

    try {
      const audioUrl = URL.createObjectURL(blob)
      const audio = new Audio(audioUrl)
      uploadedAudioUrlRef.current = audioUrl
      uploadedAudioRef.current = audio
      audio.playbackRate = audioRate
      audio.onended = () => {
        if (requestId !== speechRequestRef.current) return
        stopUploadedAudio()
        setIsSpeaking(false)
        if (continuePlaylist) advancePlaylist(1, true)
      }
      audio.onerror = () => {
        failUploadedAudio(
          requestId,
          continuePlaylist,
          'The uploaded recording could not be played. Try another audio file.',
        )
      }
      await audio.play()
    } catch {
      failUploadedAudio(
        requestId,
        continuePlaylist,
        'The uploaded recording could not be played. Try another audio file.',
      )
    }
  }

  function speakScripture(scripture: Scripture, continuePlaylist = false): boolean {
    if (!('speechSynthesis' in window)) {
      setAudioMessage('Audio playback is not supported in this browser.')
      return false
    }

    stopUploadedAudio()
    const requestId = ++speechRequestRef.current
    const utterance = new SpeechSynthesisUtterance(
      scripture.audioId
        ? scripture.reference
        : `${scripture.reference}. ${scripture.text}`,
    )
    utterance.rate = audioRate
    utterance.voice =
      availableVoices.find((voice) => voice.voiceURI === selectedVoiceURI) ?? null
    utterance.onend = () => {
      if (requestId !== speechRequestRef.current) return
      if (scripture.audioId) {
        void playUploadedAudio(scripture.audioId, requestId, continuePlaylist)
        return
      }
      setIsSpeaking(false)
      if (continuePlaylist) advancePlaylist(1, true)
    }
    utterance.onerror = (event) => {
      if (requestId !== speechRequestRef.current) return
      setIsSpeaking(false)
      if (continuePlaylist) {
        updatePlayer((current) => ({
          ...current,
          isPlaying: false,
          isPaused: false,
        }))
      }
      if (event.error !== 'canceled' && event.error !== 'interrupted') {
        setAudioMessage('The verse could not be played. Try again.')
      }
    }

    window.speechSynthesis.cancel()
    window.speechSynthesis.speak(utterance)
    setAudioMessage(null)
    setIsSpeaking(true)
    return true
  }

  function startPlaylist() {
    if (!selectedScripture || filteredScriptures.length === 0) return
    if (!('speechSynthesis' in window)) {
      setAudioMessage('Audio playback is not supported in this browser.')
      return
    }
    const remaining = filteredScriptures
      .filter((scripture) => scripture.id !== selectedScripture.id)
      .map((scripture) => scripture.id)
    const scriptureIds = [
      selectedScripture.id,
      ...(playerRef.current.isShuffle ? shuffle(remaining) : remaining),
    ]
    const source = activeFolderId
      ? folderById.get(activeFolderId)?.name ?? 'Folder'
      : activeTag
        ? `#${activeTag}`
        : query.trim()
          ? 'Search results'
          : 'All verses'

    updatePlayer((current) => ({
      ...current,
      scriptureIds,
      index: 0,
      source,
      isPlaying: true,
      isPaused: false,
    }))
    setIsPracticing(false)
    setIsRevealed(false)
    speakScripture(selectedScripture, true)
  }

  function togglePlaylistPlayback() {
    const current = playerRef.current
    if (current.isPlaying) {
      if (current.isPaused) {
        if (uploadedAudioRef.current) {
          void resumeUploadedAudio()
        } else {
          window.speechSynthesis.resume()
        }
        updatePlayer((state) => ({ ...state, isPaused: false }))
      } else {
        if (uploadedAudioRef.current) {
          uploadedAudioRef.current.pause()
        } else {
          window.speechSynthesis.pause()
        }
        updatePlayer((state) => ({ ...state, isPaused: true }))
      }
      return
    }

    startPlaylist()
  }

  async function resumeUploadedAudio() {
    const audio = uploadedAudioRef.current
    if (!audio) return

    try {
      await audio.play()
    } catch {
      failUploadedAudio(
        speechRequestRef.current,
        playerRef.current.isPlaying,
        'The uploaded recording could not be played. Try another audio file.',
      )
    }
  }

  function advancePlaylist(direction: -1 | 1, automatic = false) {
    const current = playerRef.current
    if (current.scriptureIds.length === 0) return

    let nextIndex = current.index + direction
    if (nextIndex < 0) {
      if (current.isLoop) {
        nextIndex = current.scriptureIds.length - 1
      } else {
        nextIndex = 0
      }
    } else if (nextIndex >= current.scriptureIds.length) {
      if (!current.isLoop) {
        if (automatic) {
          updatePlayer((state) => ({
            ...state,
            isPlaying: false,
            isPaused: false,
          }))
          setIsSpeaking(false)
        } else {
          stopPlaylist()
        }
        return
      }
      nextIndex = 0
    }

    const nextScripture = scripturesRef.current.find(
      (scripture) => scripture.id === current.scriptureIds[nextIndex],
    )
    if (!nextScripture) {
      stopPlaylist()
      setAudioMessage('A verse in this playlist is no longer available.')
      return
    }

    updatePlayer((state) => ({
      ...state,
      index: nextIndex,
      isPlaying: true,
      isPaused: false,
    }))
    setSelectedId(nextScripture.id)
    setIsPracticing(false)
    setIsRevealed(false)
    speakScripture(nextScripture, true)
  }

  function toggleShuffle() {
    const current = playerRef.current
    const isShuffle = !current.isShuffle
    let scriptureIds = current.scriptureIds
    let index = current.index

    if (current.isPlaying && scriptureIds.length > 1) {
      const currentId = scriptureIds[index]
      const remaining = scriptureIds.filter((id) => id !== currentId)
      scriptureIds = [
        currentId,
        ...(isShuffle
          ? shuffle(remaining)
          : filteredScriptures
              .map((scripture) => scripture.id)
              .filter((id) => id !== currentId)),
      ]
      index = 0
    }

    updatePlayer((state) => ({
      ...state,
      scriptureIds,
      index,
      isShuffle,
    }))
  }

  function selectScripture(scripture: Scripture) {
    stopPlaylist(true)
    setAudioMessage(null)
    setSelectedId(scripture.id)
    setIsPracticing(false)
    setIsRevealed(false)
    setIsOrganizing(false)
  }

  async function addScripture(
    reference: string,
    translation: string,
    text: string,
    folderId: string | null,
    tags: string[],
    audioFile: File | null,
    copyright?: string,
  ): Promise<void> {
    stopPlaylist(true)
    const id = crypto.randomUUID()
    if (audioFile) {
      try {
        await saveVerseAudio(id, audioFile)
      } catch {
        throw new Error(
          'The audio recording could not be saved on this device. Check available storage and try again.',
        )
      }
    }

    const scripture: Scripture = {
      id,
      reference,
      translation,
      text,
      folderId,
      tags,
      audioId: audioFile ? id : null,
      copyright,
      practiceCount: 0,
      rememberedCount: 0,
      lastPracticedAt: null,
    }
    saveScriptures([scripture, ...scriptures])
    setSelectedId(scripture.id)
    setActiveFolderId(folderId)
    setActiveTag(null)
    setQuery('')
    setIsPracticing(false)
    setIsRevealed(false)
  }

  function createFolder(name: string): boolean {
    const cleanName = name.trim()
    if (
      folders.some(
        (folder) => folder.name.toLocaleLowerCase() === cleanName.toLocaleLowerCase(),
      )
    ) {
      setFolderError('A folder with that name already exists.')
      return false
    }

    const folder = { id: crypto.randomUUID(), name: cleanName }
    stopPlaylist(true)
    saveFolders([...folders, folder])
    setActiveFolderId(folder.id)
    setActiveTag(null)
    setFolderError('')
    setIsCreatingFolder(false)
    return true
  }

  async function deleteFolder(folder: ScriptureFolder) {
    const folderScriptures = scriptures.filter(
      (scripture) => scripture.folderId === folder.id,
    )
    const confirmation = folderScriptures.length > 0
      ? `Delete "${folder.name}"? Its ${folderScriptures.length} saved ${
          folderScriptures.length === 1 ? 'verse' : 'verses'
        }, attached audio recordings, and practice history will also be permanently deleted. This cannot be undone.`
      : `Delete the empty folder "${folder.name}"? This cannot be undone.`
    if (!window.confirm(confirmation)) return

    stopPlaylist(true)
    const audioIds = folderScriptures.flatMap((scripture) =>
      scripture.audioId ? [scripture.audioId] : [],
    )
    const audioRemovalResults = await Promise.allSettled(
      audioIds.map((audioId) => deleteVerseAudio(audioId)),
    )
    const audioRemovalFailed = audioRemovalResults.some(
      (result) => result.status === 'rejected',
    )
    const nextFolders = folders.filter((item) => item.id !== folder.id)
    const nextScriptures = scriptures.filter(
      (scripture) => scripture.folderId !== folder.id,
    )
    const removesSelection = folderScriptures.some(
      (scripture) => scripture.id === selectedId,
    )
    const removesActiveFolder = activeFolderId === folder.id

    setFolders(nextFolders)
    setScriptures(nextScriptures)
    let storageFailure = false
    try {
      window.localStorage.setItem(SCRIPTURES_KEY, JSON.stringify(nextScriptures))
      window.localStorage.setItem(FOLDERS_KEY, JSON.stringify(nextFolders))
    } catch {
      storageFailure = true
    }
    if (storageFailure) {
      setStorageMessage(
        'The folder and verses were removed for now, but could not be saved to browser storage. They may return after reload.',
      )
    } else if (audioRemovalFailed) {
      setStorageMessage(
        'The folder and verses were removed, but some audio recordings could not be deleted from this device.',
      )
    } else {
      setStorageMessage(null)
    }

    if (removesActiveFolder) {
      setActiveFolderId(null)
      setActiveTag(null)
    }
    if (removesSelection) {
      setSelectedId(nextScriptures[0]?.id ?? '')
      setIsPracticing(false)
      setIsRevealed(false)
      setIsOrganizing(false)
    }
  }

  async function deleteSelectedScripture() {
    if (!selectedScripture) return
    const confirmation = selectedScripture.audioId
      ? `Remove ${selectedScripture.reference} and its uploaded audio recording from your library?`
      : `Remove ${selectedScripture.reference} from your library?`
    if (!window.confirm(confirmation)) {
      return
    }

    stopPlaylist(true)
    let audioRemovalFailed = false
    if (selectedScripture.audioId) {
      try {
        await deleteVerseAudio(selectedScripture.audioId)
      } catch {
        audioRemovalFailed = true
      }
    }
    const nextScriptures = scriptures.filter(
      (scripture) => scripture.id !== selectedScripture.id,
    )
    const saved = saveScriptures(nextScriptures)
    if (audioRemovalFailed) {
      setStorageMessage(
        saved
          ? 'The verse was removed, but its audio recording could not be deleted from this device.'
          : 'The verse and audio recording could not be fully removed. Check your browser storage settings.',
      )
    }
    setSelectedId(nextScriptures[0]?.id ?? '')
    setIsPracticing(false)
    setIsRevealed(false)
    setIsOrganizing(false)
  }

  function saveOrganization(folderId: string | null, tags: string[]) {
    if (!selectedScripture) return
    stopPlaylist(true)
    saveScriptures(
      scriptures.map((scripture) =>
        scripture.id === selectedScripture.id
          ? { ...scripture, folderId, tags }
          : scripture,
      ),
    )
    setIsOrganizing(false)
  }

  function startPractice() {
    if (!selectedScripture) return
    stopPlaylist()
    const practicedAt = new Date().toISOString()
    saveScriptures(
      scriptures.map((scripture) =>
        scripture.id === selectedScripture.id
          ? {
              ...scripture,
              practiceCount: scripture.practiceCount + 1,
              lastPracticedAt: practicedAt,
            }
          : scripture,
      ),
    )
    setIsPracticing(true)
    setIsRevealed(false)
  }

  function markRemembered() {
    if (!selectedScripture) return
    saveScriptures(
      scriptures.map((scripture) =>
        scripture.id === selectedScripture.id
          ? { ...scripture, rememberedCount: scripture.rememberedCount + 1 }
          : scripture,
      ),
    )
    setIsPracticing(false)
    setIsRevealed(false)
  }

  function toggleAudio() {
    if (!selectedScripture) return
    if (playerRef.current.isPlaying) {
      stopPlaylist()
      return
    }
    if (isSpeaking) {
      speechRequestRef.current += 1
      window.speechSynthesis.cancel()
      stopUploadedAudio()
      setIsSpeaking(false)
      return
    }
    speakScripture(selectedScripture)
  }

  function closeAddDialog() {
    const dialog = addDialogRef.current
    if (dialog?.open) {
      if (typeof dialog.close === 'function') {
        dialog.close()
      } else {
        dialog.removeAttribute('open')
      }
    }
    setIsAdding(false)
  }

  function chooseVoice(voiceURI: string) {
    stopPlaylist()
    setSelectedVoiceURI(voiceURI)
    try {
      if (voiceURI) {
        window.localStorage.setItem(VOICE_KEY, voiceURI)
      } else {
        window.localStorage.removeItem(VOICE_KEY)
      }
      setStorageMessage(null)
    } catch {
      setStorageMessage(
        'Could not save your preferred voice. Check your browser storage settings.',
      )
    }
  }

  function chooseTheme(mode: ThemeMode) {
    setThemeMode(mode)
    try {
      window.localStorage.setItem(THEME_KEY, mode)
      setStorageMessage(null)
    } catch {
      setStorageMessage(
        'Could not save your appearance preference. Check your browser storage settings.',
      )
    }
  }

  function clearFilters() {
    setActiveFolderId(null)
    setActiveTag(null)
    setQuery('')
  }

  return (
    <div className={`app-shell${hasCollection ? ' has-player-dock' : ' is-empty-home'}`}>
      <header className="topbar">
        <a className="brand" href="/" aria-label="VerseWell home">
          <span className="brand-logo-frame">
            <img className="brand-logo" src={versewellIcon} alt="VerseWell logo" />
          </span>
          <span className="brand-name">VerseWell</span>
        </a>
        <div className="topbar-actions">
          <div className="topbar-note">
            <span className="status-dot" aria-hidden="true" />
            Your quiet place to remember
          </div>
          <div className="theme-control" role="group" aria-label="Appearance mode">
            {(['system', 'light', 'dark'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-label={mode === 'system' ? 'System' : mode === 'light' ? 'Light' : 'Dark'}
                title={`Use ${mode} appearance`}
                aria-pressed={themeMode === mode}
                onClick={() => chooseTheme(mode)}
              >
                <svg aria-hidden="true" viewBox="0 0 20 20">
                  {mode === 'system' ? (
                    <>
                      <rect x="3.5" y="3.5" width="13" height="9.5" rx="1.5" />
                      <path d="M7.5 17h5M10 13v4" />
                    </>
                  ) : mode === 'light' ? (
                    <>
                      <circle cx="10" cy="10" r="3.25" />
                      <path d="M10 2.5v1.75M10 15.75v1.75M2.5 10h1.75M15.75 10h1.75M4.7 4.7l1.25 1.25m8.1 8.1 1.25 1.25m0-10.6L14.05 5.95m-8.1 8.1L4.7 15.3" />
                    </>
                  ) : (
                    <path d="M15.8 12.8A6.3 6.3 0 0 1 7.2 4.2a6.5 6.5 0 1 0 8.6 8.6Z" />
                  )}
                </svg>
                <span className="theme-control-label" aria-hidden="true">
                  {mode === 'system' ? 'System' : mode === 'light' ? 'Light' : 'Dark'}
                </span>
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="page-content">
        <section className={`welcome${hasCollection ? '' : ' welcome-empty'}`}>
          <div>
            <p className="eyebrow">A GENTLER WAY TO LEARN</p>
            <h1>Keep the words close.</h1>
            <p className="welcome-copy">
              Gather the verses that matter to you, listen, and make space to
              remember them.
            </p>
          </div>
          {scriptures.length > 0 && (
            <div className="practice-summary" aria-label={`${totalPractices} practice sessions`}>
              <span className="summary-number">{totalPractices}</span>
              <span className="summary-label">practice sessions</span>
            </div>
          )}
        </section>

        {storageMessage && (
          <p className="notice" role="status">{storageMessage}</p>
        )}

        {!hasCollection ? (
          <section className="empty-home" aria-label="Start your collection">
            <div className="empty-home-hero">
              <button
                className="button button-primary empty-home-cta"
                type="button"
                onClick={() => setIsAdding(true)}
              >
                <span aria-hidden="true">+</span> Add your first verse
              </button>
              <p className="empty-home-hint">
                Start your collection and begin memorizing.
              </p>
            </div>

            <div className="home-section-divider" />

            <section className="home-features" aria-labelledby="home-features-title">
              <p className="eyebrow">WHAT YOU CAN DO</p>
              <h2 id="home-features-title">Focused tools for Scripture memorization.</h2>
              <div className="feature-grid">
                <article className="feature-card">
                  <svg aria-hidden="true" viewBox="0 0 32 32">
                    <path d="M4.5 6.5h8a4 4 0 0 1 4 4v15a4 4 0 0 0-4-4h-8z" />
                    <path d="M27.5 6.5h-8a4 4 0 0 0-4 4v15a4 4 0 0 1 4-4h8z" />
                  </svg>
                  <h3>Add Verses</h3>
                  <p>Save the verses that matter to you.</p>
                </article>
                <article className="feature-card">
                  <svg aria-hidden="true" viewBox="0 0 32 32">
                    <path d="M5 18v-3a11 11 0 0 1 22 0v3" />
                    <path d="M5 17h4v8H7a2 2 0 0 1-2-2zM27 17h-4v8h2a2 2 0 0 0 2-2z" />
                  </svg>
                  <h3>Listen</h3>
                  <p>Hear the verse with audio.</p>
                </article>
                <article className="feature-card">
                  <svg aria-hidden="true" viewBox="0 0 32 32">
                    <circle cx="16" cy="16" r="12" />
                    <circle cx="16" cy="16" r="7" />
                    <circle cx="16" cy="16" r="2" />
                  </svg>
                  <h3>Practice</h3>
                  <p>Test your memory and build recall.</p>
                </article>
                <article className="feature-card">
                  <svg aria-hidden="true" viewBox="0 0 32 32">
                    <path d="M6 26V17M13 26V12M20 26V7M27 26V3" />
                  </svg>
                  <h3>Track Progress</h3>
                  <p>See your practice and growth.</p>
                </article>
                <article className="feature-card">
                  <svg aria-hidden="true" viewBox="0 0 32 32">
                    <path d="m16 4 12 6-12 6L4 10zM4 16l12 6 12-6M4 22l12 6 12-6" />
                  </svg>
                  <h3>Organize</h3>
                  <p>Keep your verses in folders with tags.</p>
                </article>
              </div>
            </section>

            <section className="home-how" aria-labelledby="home-how-title">
              <div className="home-how-heading">
                <p className="eyebrow">GET STARTED</p>
                <h2 id="home-how-title">How it works</h2>
              </div>
              <div className="home-steps">
                <article className="home-step">
                  <span className="step-number">1</span>
                  <div>
                    <h3>Add a verse</h3>
                    <p>Choose from Bible or enter it manually.</p>
                  </div>
                  <span className="step-arrow" aria-hidden="true">›</span>
                </article>
                <article className="home-step">
                  <span className="step-number">2</span>
                  <div>
                    <h3>Practice it</h3>
                    <p>Listen, recall, and repeat to build memory.</p>
                  </div>
                  <span className="step-arrow" aria-hidden="true">›</span>
                </article>
                <article className="home-step">
                  <span className="step-number">3</span>
                  <div>
                    <h3>Grow over time</h3>
                    <p>Keep practicing and see your progress.</p>
                  </div>
                </article>
              </div>
            </section>
          </section>
        ) : (
        <div className="workspace">
          <aside className="library-panel" aria-label="Your scripture library">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">YOUR COLLECTION</p>
                <h2>My library <span className="count-pill">{scriptures.length}</span></h2>
              </div>
              <button
                className="add-button"
                type="button"
                onClick={() => setIsAdding(true)}
                aria-label="Add a verse"
              >
                <svg aria-hidden="true" viewBox="0 0 20 20">
                  <path d="M10 4v12M4 10h12" />
                </svg>
              </button>
            </div>

            <label className="search-field">
              <span className="visually-hidden">Search verses, folders, and tags</span>
              <span aria-hidden="true" className="search-icon">⌕</span>
              <input
                type="search"
                value={query}
                onChange={(event) => {
                  stopPlaylist(true)
                  setQuery(event.target.value)
                }}
                placeholder="Find a verse..."
              />
            </label>

            <div className="library-section">
              <p className="sidebar-section-title">FOLDERS</p>
              <nav className="folder-list" aria-label="Filter by folder">
                <button
                  className={`folder-filter${activeFolderId === null && activeTag === null ? ' is-active' : ''}`}
                  type="button"
                  aria-pressed={activeFolderId === null && activeTag === null}
                  onClick={() => {
                    stopPlaylist(true)
                    setActiveFolderId(null)
                    setActiveTag(null)
                  }}
                >
                  <span><span className="folder-icon" aria-hidden="true">▤</span> All verses</span>
                  <span className="folder-count">{scriptures.length}</span>
                </button>
                {folders.map((folder) => (
                  <div className="folder-row" key={folder.id}>
                    <button
                      className={`folder-filter${activeFolderId === folder.id ? ' is-active' : ''}`}
                      type="button"
                      aria-pressed={activeFolderId === folder.id}
                      onClick={() => {
                        stopPlaylist(true)
                        setActiveFolderId(folder.id)
                        setActiveTag(null)
                        const firstVerse = scriptures.find(
                          (scripture) => scripture.folderId === folder.id,
                        )
                        if (firstVerse) setSelectedId(firstVerse.id)
                      }}
                    >
                      <span><span className="folder-icon" aria-hidden="true">▤</span> {folder.name}</span>
                      <span className="folder-count">
                        {scriptures.filter((scripture) => scripture.folderId === folder.id).length}
                      </span>
                    </button>
                    <button
                      className="folder-delete-button"
                      type="button"
                      aria-label={`Delete ${folder.name} folder`}
                      title={`Delete ${folder.name} folder`}
                      onClick={() => deleteFolder(folder)}
                    >
                      <span aria-hidden="true">×</span>
                    </button>
                  </div>
                ))}
              </nav>
              {isCreatingFolder ? (
                <NewFolderForm
                  error={folderError}
                  onCreate={createFolder}
                  onCancel={() => {
                    setIsCreatingFolder(false)
                    setFolderError('')
                  }}
                />
              ) : (
                <button
                  className="new-folder-button"
                  type="button"
                  onClick={() => {
                    setFolderError('')
                    setIsCreatingFolder(true)
                  }}
                >
                  <span aria-hidden="true">+</span> Create folder
                </button>
              )}
            </div>

            <div className="library-section tag-section">
              <p className="sidebar-section-title">TAGS</p>
              {allTags.length > 0 ? (
                <div className="tag-filter-list" aria-label="Filter by tag">
                  {allTags.map((tag) => (
                    <button
                      className={`tag-filter${activeTag?.toLocaleLowerCase() === tag.toLocaleLowerCase() ? ' is-active' : ''}`}
                      key={tag.toLocaleLowerCase()}
                      type="button"
                      aria-pressed={activeTag?.toLocaleLowerCase() === tag.toLocaleLowerCase()}
                      onClick={() => {
                        stopPlaylist(true)
                        setActiveTag(
                          activeTag?.toLocaleLowerCase() === tag.toLocaleLowerCase()
                            ? null
                            : tag,
                        )
                        setActiveFolderId(null)
                      }}
                    >
                      #{tag}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="tag-empty">
                  Add tags like humility, grace, mercy, goodness, and kindness to a verse.
                </p>
              )}
            </div>

            <div className="verse-list-heading">
              <p className="sidebar-section-title">
                {activeTag ? `#${activeTag}` : activeFolderId ? folderById.get(activeFolderId)?.name : 'VERSES'}
              </p>
              <span className="folder-count">{filteredScriptures.length}</span>
            </div>
            <div className="verse-list">
              {filteredScriptures.map((scripture) => (
                <button
                  className={`verse-list-item${selectedScripture?.id === scripture.id ? ' is-selected' : ''}`}
                  key={scripture.id}
                  type="button"
                  onClick={() => selectScripture(scripture)}
                >
                  <span className="list-item-topline">
                    <span className="list-reference">{scripture.reference}</span>
                    <span className="list-translation">{scripture.translation}</span>
                  </span>
                  <span className="list-preview">{scripture.text}</span>
                  {scripture.tags.length > 0 && (
                    <span className="list-tags">
                      {scripture.tags.slice(0, 3).map((tag) => `#${tag}`).join('  ')}
                    </span>
                  )}
                </button>
              ))}
              {filteredScriptures.length === 0 && (
                <p className="empty-list">
                  {scriptures.length
                    ? 'No verses match this view.'
                    : 'Your library is ready for its first verse.'}
                </p>
              )}
            </div>
            <p className="local-note">
              <span aria-hidden="true">⌂</span> Saved privately on this device
            </p>
          </aside>

          <section className="study-panel" aria-label="Verse study">
            {activeFolderId ? (
              <section className="folder-album" aria-labelledby="folder-album-title">
                <div className="folder-album-heading">
                  <div className="folder-album-art" aria-hidden="true">▤</div>
                  <div className="folder-album-details">
                    <p className="eyebrow">VERSE COLLECTION</p>
                    <h2 id="folder-album-title">
                      {folderById.get(activeFolderId)?.name ?? 'Folder'}
                    </h2>
                    <p>
                      {filteredScriptures.length} {filteredScriptures.length === 1 ? 'verse' : 'verses'}
                      {query.trim() ? ' matching your search' : ' · ready for a listening session'}
                    </p>
                    {filteredScriptures.length > 0 && (
                      <button
                        className="button button-primary album-play-button"
                        type="button"
                        onClick={togglePlaylistPlayback}
                      >
                        <span aria-hidden="true">▶</span> Play collection
                      </button>
                    )}
                  </div>
                </div>
                <div className="album-track-list" aria-label="Verses in this collection">
                  {filteredScriptures.map((scripture, index) => (
                    <button
                      className={`album-track${playerScripture?.id === scripture.id ? ' is-selected' : ''}`}
                      key={scripture.id}
                      type="button"
                      onClick={() => selectScripture(scripture)}
                    >
                      <span className="album-track-number" aria-hidden="true">
                        {playerScripture?.id === scripture.id && player.isPlaying && !player.isPaused
                          ? '♫'
                          : String(index + 1).padStart(2, '0')}
                      </span>
                      <span className="album-track-copy">
                        <span className="album-track-reference">{scripture.reference}</span>
                        <span className="album-track-preview">{scripture.text}</span>
                      </span>
                      <span className="album-track-translation">{scripture.translation}</span>
                    </button>
                  ))}
                  {filteredScriptures.length === 0 && (
                    <p className="empty-list">No verses match this view.</p>
                  )}
                </div>
              </section>
            ) : selectedScripture ? (
              <>
                <div className="study-topline">
                  <span className="section-label">YOUR VERSE</span>
                  <div className="study-tools">
                    <button
                      className="text-button"
                      type="button"
                      onClick={() => setIsOrganizing((current) => !current)}
                      aria-expanded={isOrganizing}
                    >
                      {isOrganizing ? 'Close organize' : 'Organize'}
                    </button>
                    <button
                      className="text-button delete-button"
                      type="button"
                      onClick={deleteSelectedScripture}
                      aria-label={`Remove ${selectedScripture.reference}`}
                    >
                      Remove
                    </button>
                  </div>
                </div>
                {isOrganizing && (
                  <OrganizeScriptureForm
                    key={selectedScripture.id}
                    scripture={selectedScripture}
                    folders={folders}
                    onSave={saveOrganization}
                    onCancel={() => setIsOrganizing(false)}
                  />
                )}
                <div className="reference-row">
                  <div>
                    <h2 className="verse-reference">{selectedScripture.reference}</h2>
                    <span className="translation-badge">{selectedScripture.translation}</span>
                    {selectedScripture.folderId && folderById.has(selectedScripture.folderId) && (
                      <span className="verse-folder-badge">
                        {folderById.get(selectedScripture.folderId)?.name}
                      </span>
                    )}
                    {selectedScripture.audioId && (
                      <span className="audio-recording-badge">YOUR RECORDING</span>
                    )}
                  </div>
                  <span className="verse-ornament" aria-hidden="true">“ ”</span>
                </div>
                {selectedScripture.tags.length > 0 && (
                  <div className="verse-tags" aria-label="Verse tags">
                    {selectedScripture.tags.map((tag) => (
                      <button
                        className="tag-chip"
                        key={tag.toLocaleLowerCase()}
                        type="button"
                        onClick={() => {
                          setActiveTag(tag)
                          setActiveFolderId(null)
                        }}
                      >
                        #{tag}
                      </button>
                    ))}
                  </div>
                )}

                <div className={`verse-card${isPracticing && !isRevealed ? ' is-hidden' : ''}`}>
                  <p className="verse-text">
                    {isPracticing && !isRevealed
                      ? 'Take a breath. Say the verse from memory.'
                      : selectedScripture.text}
                  </p>
                  {isPracticing && !isRevealed && (
                    <span className="hidden-indicator">YOUR VERSE IS HIDDEN</span>
                  )}
                </div>
                {selectedScripture.copyright && (
                  <p className="verse-copyright">
                    Scripture text provided by API.Bible. {selectedScripture.copyright}
                  </p>
                )}

                <div className="action-row">
                  <button
                    className="button button-secondary"
                    type="button"
                    onClick={toggleAudio}
                    aria-pressed={isSpeaking}
                  >
                    <span aria-hidden="true">
                      {player.isPlaying
                        ? player.isPaused
                          ? '▶'
                          : 'Ⅱ'
                        : isSpeaking
                          ? 'Ⅱ'
                          : '▶'}
                    </span>
                    {player.isPlaying
                      ? 'Stop playlist'
                      : isSpeaking
                        ? 'Stop listening'
                        : 'Listen'}
                  </button>
                  {!isPracticing ? (
                    <button className="button button-primary" type="button" onClick={startPractice}>
                      Practice recall <span aria-hidden="true">→</span>
                    </button>
                  ) : isRevealed ? (
                    <>
                      <button
                        className="button button-secondary"
                        type="button"
                        onClick={() => setIsRevealed(false)}
                      >
                        Hide verse
                      </button>
                      <button className="button button-primary" type="button" onClick={markRemembered}>
                        I remembered it <span aria-hidden="true">✓</span>
                      </button>
                    </>
                  ) : (
                    <button
                      className="button button-primary"
                      type="button"
                      onClick={() => setIsRevealed(true)}
                    >
                      Reveal verse <span aria-hidden="true">→</span>
                    </button>
                  )}
                </div>
                <div className="reflection-row">
                  <div className="reflection-icon" aria-hidden="true">✦</div>
                  <div>
                    <p className="reflection-title">A little at a time</p>
                    <p className="reflection-copy">
                      Practiced {selectedScripture.practiceCount} {selectedScripture.practiceCount === 1 ? 'time' : 'times'}
                      {selectedScripture.rememberedCount > 0
                        ? ` · remembered ${selectedScripture.rememberedCount} ${selectedScripture.rememberedCount === 1 ? 'time' : 'times'}`
                        : ''}
                    </p>
                  </div>
                </div>
              </>
            ) : scriptures.length > 0 ? (
              <div className="empty-study">
                <div className="empty-mark" aria-hidden="true">V</div>
                <p className="eyebrow">NO VERSES HERE YET</p>
                <h2>Make this space yours.</h2>
                <p>Try a different folder or tag, or add a verse to this collection.</p>
                <div className="empty-actions">
                  <button className="button button-secondary" type="button" onClick={clearFilters}>
                    Show all verses
                  </button>
                  <button className="button button-primary" type="button" onClick={() => setIsAdding(true)}>
                    Add a verse <span aria-hidden="true">→</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="empty-study">
                <div className="empty-mark" aria-hidden="true">V</div>
                <p className="eyebrow">START YOUR COLLECTION</p>
                <h2>A verse worth keeping.</h2>
                <p>Choose NASB, NLT, or NKJV—or add your own verse—to begin listening and practicing.</p>
                <button className="button button-primary" type="button" onClick={() => setIsAdding(true)}>
                  Add your first verse <span aria-hidden="true">→</span>
                </button>
              </div>
            )}
          </section>
        </div>
        )}
      </main>
      {hasCollection && playerScripture && (
        <section className="bottom-player" aria-label="Verse playlist player">
          <div className="bottom-player-track">
            <p className="playlist-title">{playerScripture.reference}</p>
            <p className="bottom-player-preview">{playerScripture.text}</p>
            <p className="playlist-source">
              {player.isPlaying
                ? `Playing ${player.source}`
                : activeFolderId
                  ? `Ready to play ${folderById.get(activeFolderId)?.name ?? 'folder'}`
                  : activeTag
                    ? `Ready to play #${activeTag}`
                    : 'Ready to play this collection'}
            </p>
          </div>
          <div className="bottom-player-controls">
            <div className="playlist-controls">
              <button
                className="player-control"
                type="button"
                aria-label="Previous verse"
                disabled={
                  player.scriptureIds.length === 0 ||
                  (player.index === 0 && !player.isLoop)
                }
                onClick={() => advancePlaylist(-1)}
              >
                |◀
              </button>
              <button
                className="button button-primary player-play"
                type="button"
                disabled={filteredScriptures.length === 0}
                aria-label={
                  player.isPlaying
                    ? player.isPaused
                      ? 'Resume playlist'
                      : 'Pause playlist'
                    : activeFolderId
                      ? 'Play folder'
                      : 'Play verses'
                }
                onClick={togglePlaylistPlayback}
              >
                <span aria-hidden="true">
                  {player.isPlaying && !player.isPaused ? 'Ⅱ' : '▶'}
                </span>
                {player.isPlaying
                  ? player.isPaused
                    ? 'Resume'
                    : 'Pause'
                  : activeFolderId
                    ? 'Play folder'
                    : 'Play verses'}
              </button>
              <button
                className="player-control"
                type="button"
                aria-label="Next verse"
                disabled={
                  player.scriptureIds.length === 0 ||
                  (player.index === player.scriptureIds.length - 1 &&
                    !player.isLoop)
                }
                onClick={() => advancePlaylist(1)}
              >
                ▶|
              </button>
              <button
                className={`player-mode${player.isShuffle ? ' is-active' : ''}`}
                type="button"
                aria-label="Shuffle verses"
                aria-pressed={player.isShuffle}
                onClick={toggleShuffle}
              >
                <span aria-hidden="true">⤨</span> Shuffle
              </button>
              <button
                className={`player-mode${player.isLoop ? ' is-active' : ''}`}
                type="button"
                aria-label="Repeat playlist"
                aria-pressed={player.isLoop}
                onClick={() =>
                  updatePlayer((current) => ({
                    ...current,
                    isLoop: !current.isLoop,
                  }))
                }
              >
                <span aria-hidden="true">↻</span> Loop
              </button>
            </div>
            <p className="playlist-status" role="status" aria-live="polite">
              {player.isPlaying
                ? player.isPaused
                  ? 'Paused'
                  : `Verse ${player.index + 1} of ${player.scriptureIds.length}`
                : 'Ready'}
            </p>
          </div>
          <div className="bottom-player-audio">
            <VoiceSelector
              id="audio-voice"
              label="Voice"
              hint="next listen"
              availableVoices={availableVoices}
              selectedVoiceURI={selectedVoiceURI}
              disabled={!('speechSynthesis' in window)}
              onChange={chooseVoice}
            />
            <div className="audio-speed-control">
              <label htmlFor="audio-speed">
                Playback speed <span className="field-hint">next listen</span>
              </label>
              <input
                id="audio-speed"
                type="range"
                min="0.5"
                max="2"
                step="0.25"
                value={audioRate}
                onChange={(event) => setAudioRate(Number(event.target.value))}
                aria-valuetext={formatRate(audioRate)}
              />
              <output htmlFor="audio-speed">{formatRate(audioRate)}</output>
            </div>
          </div>
          {audioMessage && <p className="bottom-player-message" role="status">{audioMessage}</p>}
        </section>
      )}
      {isAdding && (
        <dialog
          ref={addDialogRef}
          className="add-dialog"
          aria-labelledby="add-verse-dialog-title"
          onCancel={(event) => {
            event.preventDefault()
            closeAddDialog()
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) closeAddDialog()
          }}
        >
          <button
            className="add-dialog-close"
            type="button"
            aria-label="Close add verse dialog"
            onClick={closeAddDialog}
          >
            <svg aria-hidden="true" viewBox="0 0 20 20">
              <path d="m5 5 10 10M15 5 5 15" />
            </svg>
          </button>
          <AddScriptureForm
            folders={folders}
            defaultFolderId={activeFolderId}
            availableVoices={availableVoices}
            selectedVoiceURI={selectedVoiceURI}
            voiceSelectionDisabled={!('speechSynthesis' in window)}
            onChooseVoice={chooseVoice}
            onAdd={addScripture}
            onCancel={closeAddDialog}
          />
        </dialog>
      )}
      <footer className="page-footer">
        <span>Made for slow mornings and steady hearts.</span>
        <span>YOUR WORDS. YOUR PACE.</span>
        <span>© {new Date().getFullYear()} VerseWell. All rights reserved.</span>
      </footer>
    </div>
  )
}

type AddScriptureFormProps = {
  folders: ScriptureFolder[]
  defaultFolderId: string | null
  availableVoices: SpeechSynthesisVoice[]
  selectedVoiceURI: string
  voiceSelectionDisabled: boolean
  onChooseVoice: (voiceURI: string) => void
  onAdd: (
    reference: string,
    translation: string,
    text: string,
    folderId: string | null,
    tags: string[],
    audioFile: File | null,
    copyright?: string,
  ) => Promise<void>
  onCancel: () => void
}

function AddScriptureForm({
  folders,
  defaultFolderId,
  availableVoices,
  selectedVoiceURI,
  voiceSelectionDisabled,
  onChooseVoice,
  onAdd,
  onCancel,
}: AddScriptureFormProps) {
  const [entryMode, setEntryMode] = useState<'bible' | 'manual'>('bible')
  const [reference, setReference] = useState('')
  const [translation, setTranslation] = useState('')
  const [manualTranslation, setManualTranslation] = useState('')
  const [text, setText] = useState('')
  const [folderId, setFolderId] = useState(defaultFolderId ?? '')
  const [tagInput, setTagInput] = useState('')
  const [audioFile, setAudioFile] = useState<File | null>(null)
  const [error, setError] = useState('')
  const [apiError, setApiError] = useState('')
  const [clearMessage, setClearMessage] = useState('')
  const [availableBibles, setAvailableBibles] = useState<
    Awaited<ReturnType<typeof fetchAvailableBibles>>
  >([])
  const [isLoadingBibles, setIsLoadingBibles] = useState(true)
  const [books, setBooks] = useState<ApiBibleBook[]>([])
  const [bookId, setBookId] = useState('')
  const [isLoadingBooks, setIsLoadingBooks] = useState(false)
  const [chapters, setChapters] = useState<ApiBibleChapter[]>([])
  const [chapterId, setChapterId] = useState('')
  const [isLoadingChapters, setIsLoadingChapters] = useState(false)
  const [verses, setVerses] = useState<ApiBibleVerse[]>([])
  const [verseId, setVerseId] = useState('')
  const [selectedVerse, setSelectedVerse] = useState<ApiBibleVerseText | null>(null)
  const [isLoadingVerses, setIsLoadingVerses] = useState(false)
  const [isLoadingVerseText, setIsLoadingVerseText] = useState(false)
  const audioInputRef = useRef<HTMLInputElement | null>(null)
  const previewAudioRef = useRef<HTMLAudioElement | null>(null)
  const previewAudioUrlRef = useRef<string | null>(null)
  const previewRequestRef = useRef(0)
  const [isVoicePreviewing, setIsVoicePreviewing] = useState(false)
  const [isRecordingPreviewing, setIsRecordingPreviewing] = useState(false)
  const selectedBible = availableBibles.find(({ bible }) => bible.id === translation)
  const previewReference =
    entryMode === 'manual' ? reference.trim() : selectedVerse?.reference ?? ''
  const previewText =
    entryMode === 'manual' ? text.trim() : selectedVerse?.content ?? ''
  const previewSpeech =
    previewReference && previewText ? `${previewReference}. ${previewText}` : ''

  function stopPreview() {
    previewRequestRef.current += 1
    window.speechSynthesis?.cancel()
    const audio = previewAudioRef.current
    if (audio) {
      audio.onended = null
      audio.onerror = null
      audio.pause()
      previewAudioRef.current = null
    }
    if (previewAudioUrlRef.current) {
      URL.revokeObjectURL(previewAudioUrlRef.current)
      previewAudioUrlRef.current = null
    }
    setIsVoicePreviewing(false)
    setIsRecordingPreviewing(false)
  }

  function clearSelection() {
    stopPreview()
    setEntryMode('bible')
    setReference('')
    setTranslation('')
    setManualTranslation('')
    setText('')
    setFolderId('')
    setTagInput('')
    setAudioFile(null)
    if (audioInputRef.current) audioInputRef.current.value = ''
    setBooks([])
    setBookId('')
    setChapters([])
    setChapterId('')
    setVerses([])
    setVerseId('')
    setSelectedVerse(null)
    setIsLoadingBooks(false)
    setIsLoadingChapters(false)
    setIsLoadingVerses(false)
    setIsLoadingVerseText(false)
    setError('')
    if (availableBibles.length > 0) setApiError('')
    if (selectedVoiceURI) onChooseVoice('')
    setClearMessage('Selection cleared. Please choose your intended selection.')
  }

  useEffect(
    () => () => {
      previewRequestRef.current += 1
      window.speechSynthesis?.cancel()
      const audio = previewAudioRef.current
      if (audio) {
        audio.onended = null
        audio.onerror = null
        audio.pause()
      }
      if (previewAudioUrlRef.current) {
        URL.revokeObjectURL(previewAudioUrlRef.current)
      }
    },
    [],
  )

  function toggleVoicePreview() {
    if (isVoicePreviewing) {
      stopPreview()
      return
    }
    if (!previewSpeech) return
    if (!('speechSynthesis' in window)) {
      setError('Spoken preview is not supported in this browser.')
      return
    }

    stopPreview()
    const requestId = previewRequestRef.current
    const utterance = new SpeechSynthesisUtterance(previewSpeech)
    utterance.voice =
      availableVoices.find((voice) => voice.voiceURI === selectedVoiceURI) ?? null
    utterance.onend = () => {
      if (requestId !== previewRequestRef.current) return
      setIsVoicePreviewing(false)
    }
    utterance.onerror = (event) => {
      if (requestId !== previewRequestRef.current) return
      setIsVoicePreviewing(false)
      if (event.error !== 'canceled' && event.error !== 'interrupted') {
        setError('The spoken preview could not be played. Try again.')
      }
    }
    window.speechSynthesis.speak(utterance)
    setError('')
    setIsVoicePreviewing(true)
  }

  async function toggleRecordingPreview() {
    if (isRecordingPreviewing) {
      stopPreview()
      return
    }
    if (!audioFile) return

    stopPreview()
    const requestId = previewRequestRef.current
    try {
      const audioUrl = URL.createObjectURL(audioFile)
      previewAudioUrlRef.current = audioUrl
      const audio = new Audio(audioUrl)
      previewAudioRef.current = audio
      audio.onended = () => {
        if (requestId !== previewRequestRef.current) return
        stopPreview()
      }
      audio.onerror = () => {
        if (requestId !== previewRequestRef.current) return
        stopPreview()
        setError('The uploaded recording could not be previewed. Try another file.')
      }
      setError('')
      setIsRecordingPreviewing(true)
      await audio.play()
    } catch {
      if (requestId === previewRequestRef.current) {
        stopPreview()
        setError('The uploaded recording could not be previewed. Try another file.')
      }
    }
  }

  useEffect(() => {
    if (folderId && !folders.some((folder) => folder.id === folderId)) {
      setFolderId(defaultFolderId ?? '')
    }
  }, [defaultFolderId, folderId, folders])

  useEffect(() => {
    let active = true
    setIsLoadingBibles(true)
    fetchAvailableBibles()
      .then((result) => {
        if (active) setAvailableBibles(result)
      })
      .catch((caught: unknown) => {
        if (active) {
          setApiError(
            caught instanceof Error
              ? caught.message
              : 'Bible translations could not be loaded. Please try again.',
          )
        }
      })
      .finally(() => {
        if (active) setIsLoadingBibles(false)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!translation || !selectedBible) return
    let active = true
    setBooks([])
    setBookId('')
    setChapters([])
    setChapterId('')
    setVerses([])
    setVerseId('')
    setSelectedVerse(null)
    setIsLoadingBooks(true)
    setApiError('')
    fetchBibleBooks(selectedBible.bible.id)
      .then((result) => {
        if (active) setBooks(result)
      })
      .catch((caught: unknown) => {
        if (active) {
          setApiError(
            caught instanceof Error
              ? caught.message
              : 'Books could not be loaded. Please try again.',
          )
        }
      })
      .finally(() => {
        if (active) setIsLoadingBooks(false)
      })
    return () => {
      active = false
    }
  }, [selectedBible, translation])

  useEffect(() => {
    if (!selectedBible || !bookId) return
    let active = true
    setChapters([])
    setChapterId('')
    setVerses([])
    setVerseId('')
    setSelectedVerse(null)
    setIsLoadingChapters(true)
    setApiError('')
    fetchBibleChapters(selectedBible.bible.id, bookId)
      .then((result) => {
        if (active) setChapters(result)
      })
      .catch((caught: unknown) => {
        if (active) {
          setApiError(
            caught instanceof Error
              ? caught.message
              : 'Chapters could not be loaded. Please try again.',
          )
        }
      })
      .finally(() => {
        if (active) setIsLoadingChapters(false)
      })
    return () => {
      active = false
    }
  }, [bookId, selectedBible])

  useEffect(() => {
    if (!selectedBible || !chapterId) return
    let active = true
    setVerses([])
    setVerseId('')
    setSelectedVerse(null)
    setIsLoadingVerses(true)
    setApiError('')
    fetchBibleVerses(selectedBible.bible.id, chapterId)
      .then((result) => {
        if (active) setVerses(result)
      })
      .catch((caught: unknown) => {
        if (active) {
          setApiError(
            caught instanceof Error
              ? caught.message
              : 'Verses could not be loaded. Please try again.',
          )
        }
      })
      .finally(() => {
        if (active) setIsLoadingVerses(false)
      })
    return () => {
      active = false
    }
  }, [chapterId, selectedBible])

  useEffect(() => {
    if (!selectedBible || !verseId) return
    let active = true
    setSelectedVerse(null)
    setIsLoadingVerseText(true)
    setApiError('')
    fetchBibleVerse(selectedBible.bible.id, verseId)
      .then(({ verse, fumsToken }) => {
        if (!active) return
        setSelectedVerse(verse)
        trackBibleView(fumsToken)
      })
      .catch((caught: unknown) => {
        if (active) {
          setApiError(
            caught instanceof Error
              ? caught.message
              : 'Verse text could not be loaded. Please try again.',
          )
        }
      })
      .finally(() => {
        if (active) setIsLoadingVerseText(false)
      })
    return () => {
      active = false
    }
  }, [selectedBible, verseId])

  async function saveVerse(
    verseReference: string,
    verseTranslation: string,
    verseText: string,
    copyright?: string,
  ) {
    try {
      await onAdd(
        verseReference,
        verseTranslation,
        verseText,
        folders.some((folder) => folder.id === folderId) ? folderId : null,
        parseTags(tagInput),
        audioFile,
        copyright,
      )
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'The verse could not be saved. Please try again.',
      )
      return false
    }
    stopPreview()
    setReference('')
    setManualTranslation('')
    setText('')
    setSelectedVerse(null)
    setVerseId('')
    setTagInput('')
    setAudioFile(null)
    if (audioInputRef.current) audioInputRef.current.value = ''
    setError('')
    onCancel()
    return true
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (entryMode !== 'manual') return
    if (!reference.trim() || !manualTranslation.trim() || !text.trim()) {
      setError('Add a reference, translation, and verse text.')
      return
    }
    await saveVerse(reference.trim(), manualTranslation.trim(), text.trim())
  }

  return (
    <form
      className="add-form"
      onSubmit={submit}
      onChangeCapture={() => setClearMessage('')}
      aria-busy={isLoadingBibles || isLoadingBooks || isLoadingChapters || isLoadingVerses || isLoadingVerseText}
    >
      <div className="add-form-heading">
        <p className="eyebrow">YOUR COLLECTION</p>
        <h2 className="form-title" id="add-verse-dialog-title">Add a verse</h2>
        <p className="form-description">
          Add a verse to your collection to listen, practice, and remember.
        </p>
      </div>
      <div className="entry-mode" role="group" aria-label="Verse source">
        <button
          className={`source-option${entryMode === 'bible' ? ' is-selected' : ''}`}
          type="button"
          aria-pressed={entryMode === 'bible'}
          onClick={() => {
            stopPreview()
            setEntryMode('bible')
            setError('')
            setClearMessage('')
          }}
        >
          <svg aria-hidden="true" viewBox="0 0 32 32">
            <path d="M4.5 6.5h8a4 4 0 0 1 4 4v15a4 4 0 0 0-4-4h-8z" />
            <path d="M27.5 6.5h-8a4 4 0 0 0-4 4v15a4 4 0 0 1 4-4h8z" />
          </svg>
          <span className="source-option-copy">
            <strong>Choose from Bible</strong>
            <span>Select the book, chapter, and verse.</span>
          </span>
          <span className="source-option-check" aria-hidden="true">✓</span>
        </button>
        <button
          className={`source-option${entryMode === 'manual' ? ' is-selected' : ''}`}
          type="button"
          aria-pressed={entryMode === 'manual'}
          onClick={() => {
            stopPreview()
            setEntryMode('manual')
            setError('')
            setClearMessage('')
          }}
        >
          <svg aria-hidden="true" viewBox="0 0 32 32">
            <path d="m22.5 5.5 4 4M5 27l1.5-6L22 5.5a2.8 2.8 0 0 1 4 4L10.5 25z" />
          </svg>
          <span className="source-option-copy">
            <strong>Enter manually</strong>
            <span>Use a translation not available in the list.</span>
          </span>
          <span className="source-option-check" aria-hidden="true">✓</span>
        </button>
      </div>
      {entryMode === 'bible' ? (
        <div className="bible-selector">
          {isLoadingBibles ? (
            <p className="field-hint" role="status">Loading available translations…</p>
          ) : availableBibles.length === 0 && !apiError ? (
            <p className="field-hint">
              No NASB, NLT, or NKJV translations are available for this API key.
            </p>
          ) : (
            <div className="bible-selection-grid">
              <label>
                Translation
                <select
                  aria-label="Translation"
                  value={translation}
                  onChange={(event) => {
                    stopPreview()
                    setTranslation(event.target.value)
                  }}
                >
                  <option value="">Choose a translation</option>
                  {availableBibles.map(({ bible, code, label }) => (
                    <option key={bible.id} value={bible.id}>{code} — {label}</option>
                  ))}
                </select>
              </label>
              <label>
                Book
                <select
                  aria-label="Book"
                  value={bookId}
                  disabled={!translation || isLoadingBooks}
                  onChange={(event) => {
                    stopPreview()
                    setBookId(event.target.value)
                  }}
                >
                  <option value="">{isLoadingBooks ? 'Loading books…' : 'Choose a book'}</option>
                  {books.map((book) => (
                    <option key={book.id} value={book.id}>{book.name || book.nameLong}</option>
                  ))}
                </select>
              </label>
              <label>
                Chapter
                <select
                  aria-label="Chapter"
                  value={chapterId}
                  disabled={!bookId || isLoadingChapters}
                  onChange={(event) => {
                    stopPreview()
                    setChapterId(event.target.value)
                  }}
                >
                  <option value="">
                    {isLoadingChapters ? 'Loading chapters…' : 'Choose a chapter'}
                  </option>
                  {chapters.map((chapter) => (
                    <option key={chapter.id} value={chapter.id}>
                      {bibleChapterLabel(chapter)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Verse
                <select
                  aria-label="Verse"
                  value={verseId}
                  disabled={!chapterId || isLoadingVerses}
                  onChange={(event) => {
                    stopPreview()
                    setVerseId(event.target.value)
                  }}
                >
                  <option value="">
                    {isLoadingVerses ? 'Loading verses…' : 'Choose a verse'}
                  </option>
                  {verses.map((verse) => (
                    <option key={verse.id} value={verse.id}>{bibleVerseLabel(verse)}</option>
                  ))}
                </select>
              </label>
            </div>
          )}
          {isLoadingVerseText && (
            <p className="field-hint" role="status">Loading verse text…</p>
          )}
          {selectedVerse && (
            <div className="selected-verse-preview">
              <span className="preview-quote" aria-hidden="true">“</span>
              <div>
                <p>{selectedVerse.content}</p>
                <strong>
                  {selectedVerse.reference} — {selectedBible?.code}
                </strong>
                {selectedVerse.copyright && (
                  <small>{selectedVerse.copyright}</small>
                )}
              </div>
            </div>
          )}
          {apiError && (
            <>
              <p className="form-error" role="alert">{apiError}</p>
              {!isLoadingBibles && !availableBibles.length && (
                <button
                  className="text-button"
                  type="button"
                  onClick={() => {
                    setApiError('')
                    setIsLoadingBibles(true)
                    fetchAvailableBibles()
                      .then(setAvailableBibles)
                      .catch((caught: unknown) => {
                        setApiError(
                          caught instanceof Error
                            ? caught.message
                            : 'Bible translations could not be loaded. Please try again.',
                        )
                      })
                      .finally(() => setIsLoadingBibles(false))
                  }}
                >
                  Try again
                </button>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="manual-fields">
          <label>
            Reference
            <input
              autoFocus
              value={reference}
              onChange={(event) => {
                if (isVoicePreviewing || isRecordingPreviewing) stopPreview()
                setReference(event.target.value)
              }}
              placeholder="e.g. Psalm 23:1"
              required
            />
          </label>
          <label>
            Translation
            <input
              value={manualTranslation}
              onChange={(event) => setManualTranslation(event.target.value)}
              placeholder="e.g. ESV, NIV, or my own"
              required
            />
          </label>
          <label className="manual-verse-text">
            Verse text
            <textarea
              value={text}
              onChange={(event) => {
                if (isVoicePreviewing || isRecordingPreviewing) stopPreview()
                setText(event.target.value)
              }}
              placeholder="Paste or type your verse..."
              rows={4}
              required
            />
          </label>
        </div>
      )}
      <div className="verse-organization-grid">
        <label>
          Folder
          <select value={folderId} onChange={(event) => setFolderId(event.target.value)}>
            <option value="">No folder</option>
            {folders.map((folder) => (
              <option key={folder.id} value={folder.id}>{folder.name}</option>
            ))}
          </select>
        </label>
        <label>
          Tags <span className="field-hint">Separate tags with commas</span>
          <input
            value={tagInput}
            onChange={(event) => setTagInput(event.target.value)}
            placeholder="E.g: humility, grace etc."
          />
        </label>
        <VoiceSelector
          id="add-voice"
          label="Voice for listening"
          hint="default for spoken playback"
          availableVoices={availableVoices}
          selectedVoiceURI={selectedVoiceURI}
          disabled={voiceSelectionDisabled}
          onChange={(voiceURI) => {
            stopPreview()
            onChooseVoice(voiceURI)
          }}
        />
      </div>
      <label className="audio-upload-field">
        Verse audio <span className="field-hint">Optional · maximum 25 MB (audio files such as MP3, WAV, M4A, OGG; playback depends on your browser)</span>
        <input
          ref={audioInputRef}
          type="file"
          accept="audio/*"
          onChange={(event) => {
            const file = event.target.files?.[0] ?? null
            stopPreview()
            if (file && !file.type.startsWith('audio/')) {
              setAudioFile(null)
              event.target.value = ''
              setError('Choose an audio file to attach to this verse.')
              return
            }
            if (file && file.size > MAX_AUDIO_FILE_SIZE) {
              setAudioFile(null)
              event.target.value = ''
              setError('Audio files must be 25 MB or smaller.')
              return
            }
            setAudioFile(file)
            setError('')
          }}
        />
      </label>
      {audioFile && (
        <p className="audio-file-name">
          {audioFile.name}
          <button
            className="text-button"
            type="button"
            onClick={() => {
              stopPreview()
              setAudioFile(null)
              if (audioInputRef.current) audioInputRef.current.value = ''
            }}
          >
            Remove audio
          </button>
        </p>
      )}
      <div className="pre-add-audio">
        <div className="pre-add-audio-heading">
          <strong>Listen before adding</strong>
          <span className="field-hint">
            Preview the verse with your selected voice or recording.
          </span>
        </div>
        <div className="pre-add-audio-controls">
          <button
            className="button button-secondary button-small"
            type="button"
            disabled={!previewSpeech || voiceSelectionDisabled}
            onClick={toggleVoicePreview}
          >
            {isVoicePreviewing ? 'Stop voice preview' : 'Listen with voice'}
          </button>
          {audioFile && (
            <button
              className="button button-secondary button-small"
              type="button"
              onClick={() => void toggleRecordingPreview()}
            >
              {isRecordingPreviewing
                ? 'Stop recording preview'
                : 'Listen to recording'}
            </button>
          )}
        </div>
      </div>
      {clearMessage && <p className="inline-message" role="status">{clearMessage}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions">
        <div className="add-form-secondary-actions">
          <button className="text-button" type="button" onClick={onCancel}>Cancel</button>
          <button className="text-button" type="button" onClick={clearSelection}>Clear selection</button>
        </div>
        {entryMode === 'manual' ? (
          <button className="button button-primary button-small" type="submit">Save verse</button>
        ) : (
          <button
            className="button button-primary button-small"
            type="button"
            disabled={!selectedBible || !selectedVerse || isLoadingVerseText}
            onClick={() => {
              if (!selectedBible || !selectedVerse) return
              void saveVerse(
                selectedVerse.reference,
                selectedBible.code,
                selectedVerse.content,
                selectedVerse.copyright,
              )
            }}
          >
            Save verse
          </button>
        )}
      </div>
    </form>
  )
}

type NewFolderFormProps = {
  error: string
  onCreate: (name: string) => boolean
  onCancel: () => void
}

function NewFolderForm({ error, onCreate, onCancel }: NewFolderFormProps) {
  const [name, setName] = useState('')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const cleanName = name.trim()
    if (!cleanName) return
    if (onCreate(cleanName)) setName('')
  }

  return (
    <form className="folder-form" onSubmit={submit}>
      <label className="visually-hidden" htmlFor="new-folder-name">Folder name</label>
      <input
        id="new-folder-name"
        autoFocus
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder="e.g. Marriage preparation"
        maxLength={40}
        required
      />
      <div className="folder-form-actions">
        <button className="button button-primary button-small" type="submit">Create</button>
        <button className="text-button" type="button" onClick={onCancel}>Cancel</button>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </form>
  )
}

type OrganizeScriptureFormProps = {
  scripture: Scripture
  folders: ScriptureFolder[]
  onSave: (folderId: string | null, tags: string[]) => void
  onCancel: () => void
}

function OrganizeScriptureForm({
  scripture,
  folders,
  onSave,
  onCancel,
}: OrganizeScriptureFormProps) {
  const [folderId, setFolderId] = useState(scripture.folderId ?? '')
  const [tagInput, setTagInput] = useState(scripture.tags.join(', '))

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onSave(folderId || null, parseTags(tagInput))
  }

  return (
    <form className="organize-form" onSubmit={submit}>
      <label>
        Folder
        <select value={folderId} onChange={(event) => setFolderId(event.target.value)}>
          <option value="">No folder</option>
          {folders.map((folder) => (
            <option key={folder.id} value={folder.id}>{folder.name}</option>
          ))}
        </select>
      </label>
      <label>
        Tags <span className="field-hint">Separate tags with commas</span>
        <input
          value={tagInput}
          onChange={(event) => setTagInput(event.target.value)}
          placeholder="humility, grace, mercy, goodness, and kindness"
        />
      </label>
      <div className="form-actions">
        <button className="text-button" type="button" onClick={onCancel}>Cancel</button>
        <button className="button button-primary button-small" type="submit">Save organization</button>
      </div>
    </form>
  )
}

export default App
