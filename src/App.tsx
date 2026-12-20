import {
  FormEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createPortal, flushSync } from 'react-dom'
import {
  deleteVerseAudio,
  readVerseAudio,
  saveVerseAudio,
} from './audioStorage'
import {
  type ApiBibleBook,
  type ApiBibleChapter,
  type ApiBibleVerse,
  type ApiBibleVerseText,
} from './apiBible'
import { esvBooks, esvChapters, esvVerses, fetchEsvAudio, fetchEsvVerse, isEsvTranslation, validateEsvStorage } from './esv'
import { silentAudio } from './silentAudio'
import HomeDashboard, { type HomeFoundationVerse } from './HomeDashboard'
import StudyVerses from './StudyVerses'
import { collectionVerseId, studyCollections, type StudyCollection } from './studyCollections'
import CollectionReading from './CollectionReading'
import TranslationUsage from './TranslationUsage'
import StorageUsage from './StorageUsage'
import Practice from './Practice'
import { deleteExpiredPracticeRecordings, deleteTreasurePracticeHistory } from './practiceStorage'
import { formatScheduleDate, type WeeklyVerse } from './weeklySchedule'
import weeklySchedule from './weeklySchedule.json'
import { RepeatIcon, ShuffleIcon } from './PlayerIcons'
import PlayerQueue from './PlayerQueue'
import { moveInOrder } from './playlistOrder'
import { manualAttribution, manualTranslationTag, weeklyAttribution } from './scriptureAttribution'
import { countTranslationVerses, restrictedAudioMessage, translationLimits, validateTranslationChange, type LimitedTranslation } from './translationLimits'
import { ManualAttribution, ManualTranslationTag } from './ManualAttribution'
import WeeklyAttribution from './WeeklyAttribution'
import ReferencePage from './ReferencePage'
import { bookAbbreviation, bookTestament, formatSpokenReference, parseReference, type ReferenceTarget } from './referenceUtils'
import type { KokoroAppRuntime } from './ai-voice/kokoro/production/appRuntime'
import type { PlaybackStatus, Voice as KokoroVoice } from './ai-voice/kokoro/production/controller'
import type { DownloadProgress } from './ai-voice/kokoro/production/protocol'
import { kokoroReleaseConfigured } from './ai-voice/kokoro/production/releaseConfig'
import { readRenamedPreference } from './legacyStorage'
import verseAbideIcon from './assets/VerseAbide Favicon.png'
import { closeDialogElement, slideDialogIn, slideDialogOut } from './dialogMotion'
import AiVoiceFactDialog from './AiVoiceFactDialog'
import AiVoiceReadyDialog from './AiVoiceReadyDialog'
import { loadRandomBibleFact, type BibleFact } from './bibleFacts'
import './App.css'

const homeFeatureIcons = {
  '/verses': 'M4 5h16v16H4zM4 9h16M8 3v4M16 3v4M8 13h2m4 0h2M8 17h2',
  '/my-verses': 'M16 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v2M6.5 7h5M6.5 10h3M6.5 13h2M10 15l8-8a2 2 0 0 1 2.8 2.8l-8 8-3.8 1zM17 8.5l2.5 2.5',
  '/practice': 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6',
  '/reference': 'M12 7c-2-2-5-3-9-2v13c4-1 7 0 9 2m0-13c2-2 5-3 9-2v13c-4-1-7 0-9 2m0-13v13',
} as const

const destinations = [
  { path: '/', label: 'Home', icon: 'M3 10 12 3l9 7M5 9v11h14V9M9 20v-6h6v6' },
  { path: '/verses', label: 'Study Verses', icon: homeFeatureIcons['/verses'] },
  { path: '/my-verses', label: 'My Treasures', icon: homeFeatureIcons['/my-verses'] },
  { path: '/practice', label: 'Practice', icon: homeFeatureIcons['/practice'] },
  { path: '/reference', label: 'Reference', icon: homeFeatureIcons['/reference'] },
] as const

const versePlayCounts = [1, 2, 3, 4]

const treasureTopics = [
  { name: 'Love', description: 'Living in God’s love and loving others', icon: 'heart' as const },
  { name: 'Faith', description: 'Trusting God in every season', icon: 'book' as const },
  { name: 'Hope', description: 'God’s promises for the future', icon: 'anchor' as const },
  { name: 'Forgiveness', description: 'Growing in grace and mercy', icon: 'heart' as const },
  { name: 'Prayer', description: 'Growing closer to God in Christ', icon: 'prayer' as const },
  { name: 'Anxiety', description: 'Finding peace in God', icon: 'shield' as const },
  { name: 'Wisdom', description: 'God’s guidance for daily life', icon: 'star' as const },
]

type AiVoiceTone = 'ready' | 'needed' | 'busy' | 'off'

type SettingsCategory = 'app' | 'voices' | 'data' | 'translations' | 'about'

const settingsCategories: Array<{ id: SettingsCategory; label: string; icon: string }> = [
  { id: 'app', label: 'App Experience', icon: 'M4 13v-2a8 8 0 0 1 16 0v2M4 12h3v7H5a1 1 0 0 1-1-1zm16 0h-3v7h2a1 1 0 0 0 1-1z' },
  { id: 'voices', label: 'Listening Voices', icon: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6' },
  { id: 'data', label: 'Data & Sync', icon: 'M20 11a8 8 0 0 0-14-4L4 9m0-5v5h5M4 13a8 8 0 0 0 14 4l2-2m0 5v-5h-5' },
  { id: 'translations', label: 'Translation Usage', icon: 'M4 5h16v16H4zM4 9h16M8 3v4M16 3v4M8 13h8M8 17h6' },
  { id: 'about', label: 'About', icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 8v5m0-8h.01' },
]

type Destination = (typeof destinations)[number]['path'] | '/settings'

type PlayerGesture = {
  pointerId: number
  startX: number
  startY: number
  currentY: number
  direction: 'open' | 'close'
  active: boolean
}

function positionPlayerForGesture(dialog: HTMLDialogElement, gesture: PlayerGesture) {
  const distance = gesture.direction === 'open'
    ? Math.max(0, gesture.startY - gesture.currentY)
    : Math.max(0, gesture.currentY - gesture.startY)
  const height = dialog.getBoundingClientRect().height || window.innerHeight
  const offset = gesture.direction === 'open' ? Math.max(0, height - distance) : Math.min(height, distance)
  dialog.style.transform = `translateY(${offset}px)`
}

function animatePanel(
  element: HTMLElement,
  opening: boolean,
  previous: Animation | null,
  onFinish?: () => void,
  fromCurrent = false,
  duration = 240,
  closedOffset = '100%',
): Animation | null {
  const start = opening && !fromCurrent && previous?.playState !== 'running'
    ? `translateY(${closedOffset})`
    : getComputedStyle(element).transform
  previous?.cancel()
  if (
    typeof element.animate !== 'function' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    if (fromCurrent) element.style.transform = opening ? 'translateY(0)' : `translateY(${closedOffset})`
    onFinish?.()
    return null
  }
  const animation = element.animate(
    [{ transform: start }, { transform: opening ? 'translateY(0)' : `translateY(${closedOffset})` }],
    { duration, easing: opening ? 'ease-out' : 'ease-in', fill: 'forwards' },
  )
  if (onFinish) animation.onfinish = onFinish
  return animation
}

function formatNkjvBookNumber(value: string, translation: string) {
  if (translation.trim().toUpperCase() !== 'NKJV') return value
  return value.replace(
    /^(?:III|II|I)(?=\s+(?:Samuel|Kings|Chronicles|Corinthians|Thessalonians|Timothy|Peter|John)\b)/i,
    (numeral) => String(numeral.length),
  )
}

function bibleVerseLabel(verse: ApiBibleVerse, translation: string) {
  const separator = verse.reference.lastIndexOf(':')
  return separator >= 0
    ? verse.reference.slice(separator + 1).trim()
    : formatNkjvBookNumber(verse.reference, translation)
}

function bookLabel(book: ApiBibleBook, translation: string) {
  return formatNkjvBookNumber(book.name || book.nameLong, translation)
}

function shortBookLabel(book: ApiBibleBook, translation: string) {
  return bookAbbreviation(book.id) ?? bookLabel(book, translation)
}

function EsvAttribution({ className }: { className: string }) {
  return (
    <small className={`esv-attribution ${className}`}>
      ESV® Bible © 2001 Crossway. Used by permission. All rights reserved.{' '}
      <a href="https://www.esv.org/" target="_blank" rel="noopener noreferrer">ESV.org</a> ·{' '}
      <a href="/copyright.html" target="_blank" rel="noopener noreferrer">Copyright</a>
    </small>
  )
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
  isManual: boolean
  practiceCount: number
  rememberedCount: number
  lastRememberedAt?: string
  lastPracticedAt: string | null
}

type FolderChoice = { id: string | null; name: string; icon: FolderIconId }

type WeeklyPlayerScripture = Scripture & {
  schedule: Pick<WeeklyVerse, 'audience' | 'date' | 'week' | 'type'>
}

function isWeeklyPlayerScripture(scripture: Scripture): scripture is WeeklyPlayerScripture {
  return 'schedule' in scripture
}

const folderIcons = [
  { id: 'folder', label: 'Folder', category: 'Objects', path: 'M3 6h7l2 2h9v10H3z', popular: true },
  { id: 'layers', label: 'Layers', category: 'Objects', path: 'm12 3 9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5', popular: true },
  { id: 'sprout', label: 'Sprout', category: 'Places', path: 'M12 21v-9M12 15C7 15 4 12 4 7c5 0 8 2 8 6M12 12c0-4 3-6 8-6 0 5-3 8-8 8', popular: true },
  { id: 'crown', label: 'Crown', category: 'Symbols', path: 'm3 7 3 11h12l3-11-6 4-3-7-3 7z', popular: true },
  { id: 'person', label: 'Person', category: 'People', path: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 20v-1c0-4 3-6 8-6s8 2 8 6v1z', popular: true },
  { id: 'prayer', label: 'Prayer', category: 'Faith', path: 'm8 20-3-3 3-5 2-8 2-1v9l2 3M16 20l3-3-3-5-2-8-2-1M8 20l4 2 4-2M6 17l-2 2 2 2 2-1M18 17l2 2-2 2-2-1', popular: true },
  { id: 'book', label: 'Book', category: 'Faith', path: 'M12 7c-2-2-5-3-9-2v13c4-1 7 0 9 2m0-13c2-2 5-3 9-2v13c-4-1-7 0-9 2m0-13v13', popular: true },
  { id: 'heart', label: 'Heart', category: 'Symbols', path: 'M12 20 4 12C-1 7 6 1 12 7c6-6 13 0 8 5z', popular: true },
  { id: 'cross', label: 'Cross', category: 'Faith', path: 'M10 3h4v5h5v4h-5v9h-4v-9H5V8h5z', popular: true },
  { id: 'dove', label: 'Dove', category: 'Faith', path: 'M3 6c5 0 8 2 10 5 3-2 6-2 8-1-1 5-5 7-10 7l-4 3 1-4c-3-2-5-5-5-10z', popular: true },
  { id: 'lamb', label: 'Lamb', category: 'Faith', path: 'M15 16H6a3 3 0 0 1-2-5 3 3 0 0 1 3-4 3 3 0 0 1 4-1 3 3 0 0 1 4 2M15 10c1-2 4-2 5 0l1 2-1 2c-1 2-4 2-5 0l-1-2 1-2ZM18 11h.01M7 16v3h2m4-3v3h2', popular: true },
  { id: 'harp', label: 'Harp', category: 'Faith', path: 'M5 21h15M7 21V5c0-1.7 1-3 2.5-3S12 3.2 12 4.5c0 1.2-.8 2-2 2M7 8c5 0 9 2 11 5l2 8M10 8v13M13 9v12M16 11v10', popular: true },
  { id: 'pigeon', label: 'Holy Spirit dove', category: 'Faith', path: 'M3 3c-.2 6 2 10.1 7 12.5L2 17l4 4 3.5-2.7c6 1.5 10.5-1.6 10.7-7.5l.1-1.7L23 8l-2.7-1.4C19 4 16.4 4.1 15 5.4 14 6.3 13.7 7.8 13 9 10.6 7 6.4 7 3 3Z', popular: true },
  { id: 'mountain', label: 'Mountain', category: 'Places', path: 'm2 19 7-11 4 6 3-5 6 10zM7 12l2 2 2-2', popular: true },
  { id: 'flame', label: 'Flame', category: 'Symbols', path: 'M13 3c1 5-3 6-3 10 0 2 1 3 2 3 1-2 3-3 4-5 3 3 4 5 3 7-1 3-4 4-7 4s-7-2-7-6c0-4 3-8 8-13z', popular: true },
  { id: 'anchor', label: 'Anchor', category: 'Objects', path: 'M12 8v13M8 11h8M5 15H3c0 4 4 6 9 6s9-2 9-6h-2M12 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z', popular: true },
  { id: 'shield', label: 'Shield', category: 'Faith', path: 'M12 3 20 6v6c0 5-3 8-8 10-5-2-8-5-8-10V6zM12 8v7M9 11h6', popular: true },
  { id: 'star', label: 'Star', category: 'Symbols', path: 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z', popular: false },
  { id: 'home', label: 'Home', category: 'Places', path: 'm3 11 9-8 9 8M5 10v10h14V10M10 20v-6h4v6', popular: false },
  { id: 'people', label: 'People', category: 'People', path: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM3 20v-1c0-3 2-5 6-5s6 2 6 5v1zM16 5a3 3 0 0 1 0 6M17 14c3 0 4 2 4 5v1h-3', popular: false },
  { id: 'fish', label: 'Fish', category: 'Faith', path: 'M3 5c5 0 11 3 17 10M3 19C8 19 14 16 20 9M6 9c2 2 3 4 3 6', popular: false },
  { id: 'tablets', label: 'Stone tablets', category: 'Faith', path: 'M3 20V7a4 4 0 0 1 8 0v13H3ZM13 20V7a4 4 0 0 1 8 0v13h-8ZM6 10h2M6 13h2M16 10h2M16 13h2', popular: false },
  { id: 'staff', label: 'Shepherd’s staff', category: 'Faith', path: 'M10 21V7a4 4 0 0 1 8 0c0 2-1 3-3 3s-2-1-2-2', popular: false },
  { id: 'ark', label: 'Ark', category: 'Faith', path: 'M2 14h20l-3 5H5l-3-5ZM6 14V8h12v6M5 8l7-4 7 4M10 14v-3h4v3M2 21c2-1 3-1 5 0s3 1 5 0 3-1 5 0 3 1 5 0', popular: false },
  { id: 'bread', label: 'Bread', category: 'Faith', path: 'M4 11a8 8 0 0 1 16 0v6a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-6ZM9 8 7 12m6-5-2 5m6-4-2 4', popular: false },
  { id: 'church', label: 'Church', category: 'Faith', path: 'M12 2v5M9.5 4h5M4 20V10l8-5 8 5v10zM10 20v-5a2 2 0 0 1 4 0v5M7 11h1M16 11h1', popular: false },
  { id: 'chalice', label: 'Chalice', category: 'Faith', path: 'M5 4h14c0 5-2 8-7 8S5 9 5 4ZM12 12v7M8 21h8M9 19h6', popular: false },
  { id: 'scroll', label: 'Scroll', category: 'Objects', path: 'M6 5h12a3 3 0 0 1 3 3v1h-3V8a3 3 0 0 0-6 0v9a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3v-1h4V5ZM8 9h2M8 12h2', popular: false },
  { id: 'lamp', label: 'Lamp', category: 'Objects', path: 'M7 14h10l-1 5H8zM6 21h12M12 14c-3-2-2-5 0-7 2 2 3 5 0 7ZM5 9 3 8M19 9l2-1M12 4V2', popular: false },
  { id: 'music', label: 'Music', category: 'Objects', path: 'M10 17V6l9-2v11M10 17c0 2-2 3-4 3s-3-1-3-2 2-3 4-3c1 0 2 1 3 2ZM19 15c0 2-2 3-4 3s-3-1-3-2 2-3 4-3c1 0 2 1 3 2Z', popular: false },
  { id: 'rings', label: 'Rings', category: 'People', path: 'M10 10a6 6 0 1 0 0 9M14 10a6 6 0 1 1 0 9M10 10a6 6 0 0 1 4 9M14 10a6 6 0 0 0-4 9', popular: false },
  { id: 'sun', label: 'Sun', category: 'Places', path: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1', popular: false },
  { id: 'moon', label: 'Moon', category: 'Places', path: 'M19 16A8 8 0 0 1 8 5a8 8 0 1 0 11 11ZM17 4v3M15.5 5.5h3', popular: false },
  { id: 'tree', label: 'Tree', category: 'Places', path: 'M12 21v-8M8 21h8M12 4c-4-3-8 0-7 4-3 3 0 7 3 6 1 2 3 2 4 1 1 1 3 1 4-1 3 1 6-3 3-6 1-4-3-7-7-4Z', popular: false },
  { id: 'olive', label: 'Olive branch', category: 'Symbols', path: 'M4 20C8 18 12 13 19 4M8 16c-4 0-5-3-5-5 3 0 5 1 6 4M12 12c-3-1-3-4-3-6 3 1 4 3 4 5M14 10c3 0 5-2 5-5-3 0-5 2-5 5', popular: false },
  { id: 'wheat', label: 'Wheat', category: 'Symbols', path: 'M12 21V5M12 9C9 9 8 7 8 5c3 0 4 1 4 4ZM12 13c-3 0-4-2-4-4 3 0 4 1 4 4ZM12 9c3 0 4-2 4-4-3 0-4 1-4 4ZM12 13c3 0 4-2 4-4-3 0-4 1-4 4ZM12 5c-2-1-2-3 0-4 2 1 2 3 0 4Z', popular: false },
  { id: 'rainbow', label: 'Rainbow', category: 'Symbols', path: 'M3 18a9 9 0 0 1 18 0M6 18a6 6 0 0 1 12 0M9 18a3 3 0 0 1 6 0M2 20h20', popular: false },
] as const

type FolderIconId = (typeof folderIcons)[number]['id']
type FolderIconCategory = 'Popular' | 'Faith' | 'People' | 'Places' | 'Objects' | 'Symbols' | 'All'

function FolderIcon({ name, className }: { name: FolderIconId; className?: string }) {
  const icon = folderIcons.find((item) => item.id === name) ?? folderIcons[0]
  return (
    <svg className={className} aria-hidden="true" data-icon={icon.id} viewBox="0 0 24 24">
      <path d={icon.path} />
    </svg>
  )
}

type ScriptureFolder = {
  id: string
  name: string
  description?: string
  icon?: FolderIconId
  verseOrder?: string[]
}

// Verses missing from a folder's saved order (for example newly added ones) stay first, in library order.
function applyFolderOrder<T extends { id: string }>(items: T[], verseOrder: string[] | undefined): T[] {
  if (!verseOrder || verseOrder.length === 0) return items
  const position = new Map(verseOrder.map((id, index) => [id, index]))
  const unlisted = items.filter((item) => !position.has(item.id))
  const listed = items
    .filter((item) => position.has(item.id))
    .sort((a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0))
  return [...unlisted, ...listed]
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
const SPEECH_ENGINE_KEY = 'verseabide.speech-engine.v1'
const KOKORO_VOICE_KEY = 'verseabide.kokoro-voice.v1'
const KOKORO_PREPARED_VERSION_KEY = 'verseabide.kokoro-prepared-version.v1'
const PLAYBACK_SPEED_KEY = 'verseabide.playback-speed.v1'
const FAVORITES_KEY = 'verseabide.favorites.v1'
const THEME_KEY = 'verseabide.theme.v1'
const MAX_AUDIO_FILE_SIZE = 25 * 1024 * 1024
type SpeechEngine = 'native' | 'kokoro'
const playbackSpeeds = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const
type PlaybackSpeed = (typeof playbackSpeeds)[number]

function isPlaybackSpeed(value: number): value is PlaybackSpeed {
  return playbackSpeeds.some((speed) => speed === value)
}
const esvBible = {
  code: 'ESV',
  label: 'English Standard Version',
}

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
    reference: formatNkjvBookNumber(scripture.reference, scripture.translation),
    translation: scripture.translation,
    text: scripture.text,
    folderId: typeof scripture.folderId === 'string' ? scripture.folderId : null,
    tags: Array.isArray(scripture.tags)
      ? scripture.tags.filter((tag): tag is string => typeof tag === 'string')
      : [],
    audioId: typeof scripture.audioId === 'string' ? scripture.audioId : null,
    copyright:
      typeof scripture.copyright === 'string' ? scripture.copyright : undefined,
    // Verses saved before this flag existed are manual unless they came with a Bible copyright or ESV text.
    isManual:
      typeof scripture.isManual === 'boolean'
        ? scripture.isManual
        : typeof scripture.copyright !== 'string' &&
          !isEsvTranslation(scripture.translation),
    practiceCount: scripture.practiceCount,
    rememberedCount: scripture.rememberedCount,
    ...(typeof scripture.lastRememberedAt === 'string' ? { lastRememberedAt: scripture.lastRememberedAt } : {}),
    lastPracticedAt: scripture.lastPracticedAt,
  }
}

function isScriptureFolder(value: unknown): value is ScriptureFolder {
  if (!value || typeof value !== 'object') return false

  const folder = value as Record<string, unknown>
  return typeof folder.id === 'string' && typeof folder.name === 'string' &&
    (folder.description === undefined || typeof folder.description === 'string') &&
    (folder.icon === undefined || folderIcons.some((icon) => icon.id === folder.icon)) &&
    (folder.verseOrder === undefined ||
      (Array.isArray(folder.verseOrder) && folder.verseOrder.every((id) => typeof id === 'string')))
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

function readPreparedKokoroVersion(): { version: string | null; error: string | null } {
  try {
    return { version: window.localStorage.getItem(KOKORO_PREPARED_VERSION_KEY), error: null }
  } catch {
    return { version: null, error: 'Your previous AI voice setup could not be read from browser storage.' }
  }
}

function readSpeechEnginePreference(): SpeechEngine {
  try {
    return readRenamedPreference(SPEECH_ENGINE_KEY, 'speech-engine.v1') === 'kokoro' ? 'kokoro' : 'native'
  } catch {
    return 'native'
  }
}

function readKokoroVoicePreference(): KokoroVoice {
  try {
    const saved = readRenamedPreference(KOKORO_VOICE_KEY, 'kokoro-voice.v1')
    return saved === 'am_michael' ? 'am_michael' : 'af_heart'
  } catch {
    return 'af_heart'
  }
}

function readPlaybackSpeedPreference(): PlaybackSpeed {
  try {
    const saved = Number(readRenamedPreference(PLAYBACK_SPEED_KEY, 'playback-speed.v1'))
    return isPlaybackSpeed(saved) ? saved : 1
  } catch {
    return 1
  }
}

function readThemePreference(): { mode: ThemeMode; error: string | null } {
  try {
    const saved = readRenamedPreference(THEME_KEY, 'theme.v1')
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
  return /^en(?:[-_]|$)/i.test(voice.lang)
}

type VoiceSelectorProps = {
  id: string
  label: string
  hint: string
  availableVoices: SpeechSynthesisVoice[]
  selectedVoiceURI: string
  disabled: boolean
  onChange: (voiceURI: string) => void
  onRefresh: () => void
  compact?: boolean
  showCompactHelp?: boolean
  showOrganizationIcon?: boolean
}

function VoiceSelector({
  id,
  label,
  hint,
  availableVoices,
  selectedVoiceURI,
  disabled,
  onChange,
  onRefresh,
  compact = false,
  showCompactHelp = false,
  showOrganizationIcon = false,
}: VoiceSelectorProps) {
  return (
    <div className={`voice-control${compact ? ' voice-control-compact' : ''}`}>
      <label htmlFor={id} className={compact ? 'visually-hidden' : undefined}>
        {showOrganizationIcon && <svg className="organization-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4zm12-1a6 6 0 0 1 0 8m2-11a10 10 0 0 1 0 14" /></svg>}
        {label} {!compact && <span className="field-hint">{hint}</span>}
      </label>
      <select
        id={id}
        value={
          availableVoices.some((voice) => voice.voiceURI === selectedVoiceURI)
            ? selectedVoiceURI
            : ''
        }
        disabled={disabled}
        title={compact ? 'Voice changes apply on the next listen' : undefined}
        onFocus={onRefresh}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">System default</option>
        {availableVoices.map((voice) => (
          <option key={voice.voiceURI} value={voice.voiceURI}>
            {voice.name} ({voice.lang})
          </option>
        ))}
      </select>
      <span className={compact && !(showCompactHelp && availableVoices.length === 0 && !disabled) ? 'audio-help visually-hidden' : 'audio-help'}>
        {availableVoices.length > 0
          ? 'Voices available on this device'
          : disabled
            ? 'Spoken playback is not supported in this browser'
            : 'No English voices found. Install voices in your device text-to-speech settings, then refresh.'}
      </span>
      {!disabled && availableVoices.length === 0 && (
        <button className="refresh-voices" type="button" aria-label="Refresh voices" onClick={onRefresh}>
          {compact ? '↻' : 'Refresh voices'}
        </button>
      )}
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

function formatTime(seconds: number): string {
  const wholeSeconds = Math.floor(seconds)
  return `${Math.floor(wholeSeconds / 60)}:${String(wholeSeconds % 60).padStart(2, '0')}`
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

function parseWeeklyReference(reference: string): { reference: string; translation: string } {
  const match = /,\s*(NASB|NLT|NKJV|TLB|ESV)\s*$/i.exec(reference)
  return {
    reference: match ? reference.slice(0, match.index) : reference,
    translation: match?.[1] ?? '',
  }
}

function weeklyPlayerScripture(item: WeeklyVerse): WeeklyPlayerScripture {
  const { reference, translation } = parseWeeklyReference(item.reference)
  return {
    id: `weekly:${item.id}`,
    reference,
    translation,
    text: item.text,
    folderId: null,
    tags: [],
    audioId: null,
    isManual: true,
    practiceCount: 0,
    rememberedCount: 0,
    lastPracticedAt: null,
    schedule: { audience: item.audience, date: item.date, week: item.week, type: item.type },
  }
}

function collectionSpeechText(text: string) {
  return text.replace(/\[[a-z]\]/gi, '').replace(/\*(?=\p{L})/gu, '').replace(/\s+/g, ' ').trim()
}

function readFavorites(): { ids: string[]; error: string | null } {
  try {
    const saved = window.localStorage.getItem(FAVORITES_KEY)
    if (!saved) return { ids: [], error: null }
    const parsed: unknown = JSON.parse(saved)
    if (!Array.isArray(parsed) || !parsed.every((id) => typeof id === 'string')) {
      return { ids: [], error: 'Your favorites could not be read from browser storage.' }
    }
    return { ids: [...new Set(parsed)], error: null }
  } catch {
    return { ids: [], error: 'Your favorites could not be read from browser storage.' }
  }
}

function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname)
  const [referenceOpened, setReferenceOpened] = useState(() => window.location.pathname === '/reference')
  const previousPathname = useRef(pathname)
  const referenceTargetNavigation = useRef(false)
  const captureReferencePosition = useRef<(() => void) | null>(null)
  const [initialData] = useState(() => {
    const scriptureData = readScriptures()
    const folderData = readFolders()
    const voicePreference = readVoicePreference()
    const themePreference = readThemePreference()
    const favorites = readFavorites()
    const preparedKokoro = readPreparedKokoroVersion()
    return {
      scriptures: scriptureData.scriptures,
      folders: folderData.folders,
      voiceURI: voicePreference.voiceURI,
      themeMode: themePreference.mode,
      favorites: favorites.ids,
      preparedKokoroVersion: preparedKokoro.version,
      favoritesError: favorites.error,
      error:
        scriptureData.error ??
        folderData.error ??
        voicePreference.error ??
        themePreference.error ??
        favorites.error ??
        preparedKokoro.error,
    }
  })
  const [scriptures, setScriptures] = useState(initialData.scriptures)
  const translationCounts = useMemo(() => countTranslationVerses(scriptures), [scriptures])
  const [favoriteIds, setFavoriteIds] = useState(initialData.favorites)
  const [isFavoritesView, setIsFavoritesView] = useState(false)
  const [isBrowsingEmptyLibrary, setIsBrowsingEmptyLibrary] = useState(false)
  const [isBrowsingAllTopics, setIsBrowsingAllTopics] = useState(false)
  const [folders, setFolders] = useState(initialData.folders)
  const [storageMessage, setStorageMessage] = useState(initialData.error)
  const [query, setQuery] = useState('')
  const [folderQuery, setFolderQuery] = useState('')
  const [libraryView, setLibraryView] = useState<'list' | 'grid'>('list')
  const [libraryEditingId, setLibraryEditingId] = useState<string | null>(null)
  const [libraryNotice, setLibraryNoticeState] = useState<{ text: string; autoDismiss: boolean } | null>(null)
  const [selectedId, setSelectedId] = useState(
    initialData.scriptures[0]?.id ?? '',
  )
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null)
  const [mobileLibraryView, setMobileLibraryView] = useState<'verses' | 'playlists' | 'folder'>('verses')
  const [isMobileLibrary, setIsMobileLibrary] = useState(() => window.matchMedia('(max-width: 760px)').matches)
  const [folderListMode, setFolderListMode] = useState<'edit' | 'reorder' | null>(null)
  const [selectedFolderVerseIds, setSelectedFolderVerseIds] = useState<Set<string>>(() => new Set())
  const [isDeletingSelected, setIsDeletingSelected] = useState(false)
  const [activeTag, setActiveTag] = useState<string | null>(null)
  const [isAdding, setIsAdding] = useState(false)
  const [isPlayerOpen, setIsPlayerOpen] = useState(false)
  const [isPlayerSettingsOpen, setIsPlayerSettingsOpen] = useState(false)
  const [playerSettingsOrigin, setPlayerSettingsOrigin] = useState<'player' | 'settings'>('player')
  const [referenceRequest, setReferenceRequest] = useState<{ target: ReferenceTarget | null; translation?: string; notice?: string; id: number }>({ target: null, id: 0 })
  const [isPlayerMaximized, setIsPlayerMaximized] = useState(false)
  const [isCreatingFolder, setIsCreatingFolder] = useState(false)
  const [settingsCategory, setSettingsCategory] = useState<SettingsCategory>('app')
  const [aiVoiceFact, setAiVoiceFact] = useState<BibleFact | null>(null)
  const [isAiVoiceReadyOpen, setIsAiVoiceReadyOpen] = useState(false)
  const aiVoicePromptHandledRef = useRef(false)
  const aiVoicePromptSetupRef = useRef(false)
  const [editingFolder, setEditingFolder] = useState<ScriptureFolder | null>(null)
  const [verseConfirmation, setVerseConfirmation] = useState<
    | { action: 'remove-folder' | 'delete'; scripture: Scripture }
    | { action: 'delete-folder'; folder: ScriptureFolder }
    | { action: 'delete-selected'; scriptures: Scripture[] }
    | null
  >(null)
  const [folderError, setFolderError] = useState('')
  const [organizingScripture, setOrganizingScripture] = useState<Scripture | null>(null)
  const [isPracticing, setIsPracticing] = useState(false)
  const [isRevealed, setIsRevealed] = useState(false)
  const [isSpeaking, setIsSpeaking] = useState(false)
  const [collectionSpokenId, setCollectionSpokenId] = useState<string | null>(null)
  const [versePlayCount, setVersePlayCount] = useState(1)
  const [playbackVolume, setPlaybackVolume] = useState(1)
  const [recordingProgress, setRecordingProgress] = useState<{
    audioId: string
    currentTime: number
    duration: number | null
  } | null>(null)
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([])
  const [selectedVoiceURI, setSelectedVoiceURI] = useState(initialData.voiceURI)
  const [speechEngine, setSpeechEngine] = useState<SpeechEngine>(readSpeechEnginePreference)
  const [kokoroVoice, setKokoroVoice] = useState<KokoroVoice>(readKokoroVoicePreference)
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>(readPlaybackSpeedPreference)
  const [isVoiceSetupOpen, setIsVoiceSetupOpen] = useState(false)
  const [isAboutOpen, setIsAboutOpen] = useState(false)
  const [kokoroAction, setKokoroAction] = useState<'idle' | 'downloading' | 'preparing' | 'removing'>('idle')
  const [kokoroStatusMessage, setKokoroStatusMessage] = useState('')
  const [kokoroDownloadProgress, setKokoroDownloadProgress] = useState<DownloadProgress | null>(null)
  const [activeKokoroVersion, setActiveKokoroVersion] = useState<string | null>(null)
  const [kokoroRuntimeReady, setKokoroRuntimeReady] = useState(false)
  const [kokoroModelPrepared, setKokoroModelPrepared] = useState(false)
  const [weeklyPrewarm, setWeeklyPrewarm] = useState<WeeklyVerse | null>(null)
  const [pageVisible, setPageVisible] = useState(() => document.visibilityState === 'visible')
  const [kokoroPlaybackStatus, setKokoroPlaybackStatus] = useState<PlaybackStatus>({
    mode: 'idle', sequence: 0, total: 0, ready: 0, inFlight: false,
    buffering: false, ttfaMs: null,
  })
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
  const pageTransitionRef = useRef<HTMLDivElement | null>(null)
  const libraryContentRef = useRef<HTMLDivElement | null>(null)
  const previousLibraryScreenRef = useRef<{ isLibrary: boolean; album: string | null }>({
    isLibrary: false,
    album: null,
  })
  const weeklyQueueRef = useRef<WeeklyPlayerScripture[]>([])
  const homeQueueRef = useRef<Scripture[]>([])
  const collectionQueueRef = useRef<Scripture[]>([])
  const favoriteQueueRef = useRef<string[]>([])
  const weeklyAlbumQueueRef = useRef<number | null>(null)
  const preparedQueueRef = useRef(false)
  const addDialogRef = useRef<HTMLDialogElement | null>(null)
  const voiceSetupDialogRef = useRef<HTMLDialogElement | null>(null)
  const voiceSetupButtonRef = useRef<HTMLButtonElement | null>(null)
  const aboutDialogRef = useRef<HTMLDialogElement | null>(null)
  const aboutButtonRef = useRef<HTMLButtonElement | null>(null)
  const playerDialogRef = useRef<HTMLDialogElement | null>(null)
  const playerSettingsDialogRef = useRef<HTMLDialogElement | null>(null)
  const playerSettingsOpenerRef = useRef<HTMLButtonElement | null>(null)
  const playerAnimationRef = useRef<Animation | null>(null)
  const playerSettingsAnimationRef = useRef<Animation | null>(null)
  const playerSettingsClosingRef = useRef(false)
  const playerClosingRef = useRef(false)
  const playerGestureRef = useRef<PlayerGesture | null>(null)
  const playerCardTouchRef = useRef<{ x: number; y: number; axis: 'pending' | 'horizontal' | 'vertical' } | null>(null)
  const playerCardAnimationRef = useRef<Animation | null>(null)
  const playerGestureCleanupRef = useRef<(() => void) | null>(null)
  const suppressPlayerClickUntilRef = useRef(0)
  const organizeButtonRef = useRef<HTMLButtonElement | null>(null)
  const folderDialogRef = useRef<HTMLDialogElement | null>(null)
  const confirmationDialogRef = useRef<HTMLDialogElement | null>(null)
  const confirmationOpenerRef = useRef<HTMLElement | null>(null)
  const folderButtonRef = useRef<HTMLButtonElement | null>(null)
  const folderEditOpenerRef = useRef<HTMLElement | null>(null)
  const verseEditOpenerRef = useRef<HTMLElement | null>(null)
  const speechRequestRef = useRef(0)
  const activeSpeechRef = useRef<{ scripture: Scripture; continuePlaylist: boolean } | null>(null)
  const kokoroRuntimeRef = useRef<KokoroAppRuntime | null>(null)
  const kokoroActiveRef = useRef(false)
  const uploadedAudioRef = useRef<HTMLAudioElement | null>(null)
  const sharedAudioRef = useRef<HTMLAudioElement | null>(null)
  const uploadedAudioUrlRef = useRef<string | null>(null)
  const versePlayCountRef = useRef(versePlayCount)
  const currentPlayRef = useRef(1)
  const playbackVolumeRef = useRef(playbackVolume)
  scripturesRef.current = scriptures

  useEffect(() => {
    const handlePopState = () => {
      if (window.location.pathname !== '/settings') aiVoicePromptSetupRef.current = false
      if (previousPathname.current === '/reference' && window.location.pathname !== '/reference') captureReferencePosition.current?.()
      if (window.location.pathname === '/reference') setReferenceOpened(true)
      if (window.location.pathname !== '/my-verses') setIsBrowsingAllTopics(false)
      setPathname(window.location.pathname)
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  useEffect(() => {
    const updateVisibility = () => setPageVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', updateVisibility)
    return () => document.removeEventListener('visibilitychange', updateVisibility)
  }, [])

  useLayoutEffect(() => {
    if (!isMobileLibrary) return
    const previous = window.history.scrollRestoration
    window.history.scrollRestoration = 'manual'
    return () => { window.history.scrollRestoration = previous }
  }, [isMobileLibrary])

  useLayoutEffect(() => {
    const previous = previousPathname.current
    const openingReferenceTarget = pathname === '/reference' && referenceTargetNavigation.current
    previousPathname.current = pathname
    referenceTargetNavigation.current = false
    if (previous === pathname || openingReferenceTarget || (!isMobileLibrary && previous !== '/reference')) return
    window.scrollTo(0, 0)
    // History navigation can restore its saved position after the route renders.
    const frame = window.requestAnimationFrame(() => window.scrollTo(0, 0))
    return () => window.cancelAnimationFrame(frame)
  }, [isMobileLibrary, pathname])

  useLayoutEffect(() => {
    if (isMobileLibrary && pathname === '/my-verses' && isBrowsingEmptyLibrary && mobileLibraryView === 'folder' && (activeFolderId || isFavoritesView)) {
      window.scrollTo(0, 0)
    }
  }, [activeFolderId, isBrowsingEmptyLibrary, isFavoritesView, isMobileLibrary, mobileLibraryView, pathname])

  useEffect(() => {
    let active = true
    const clean = () => {
      void deleteExpiredPracticeRecordings().then(() => {
        if (active) window.dispatchEvent(new Event('practice-recordings-cleaned'))
      }).catch(() => {
        if (active) setStorageMessage('Expired practice recordings could not be removed from this device. Please reopen the app and try again.')
      })
    }
    clean()
    const timer = window.setInterval(clean, 60 * 60 * 1000)
    return () => { active = false; window.clearInterval(timer) }
  }, [])

  useEffect(() => {
    if (!kokoroReleaseConfigured() || pathname !== '/settings' || kokoroRuntimeRef.current) return
    let active = true
    void import('./ai-voice/kokoro/production/appRuntime').then(({ KokoroAppRuntime: Runtime }) => {
      if (!active || kokoroRuntimeRef.current) return
      const runtime = new Runtime((status) => {
        setKokoroPlaybackStatus(status)
        const scripture = activeSpeechRef.current?.scripture
        if (status.mode === 'playing' && !status.buffering && kokoroActiveRef.current && scripture?.id.startsWith('collection:')) {
          setCollectionSpokenId(scripture.id)
        }
        if (status.mode === 'playing') setIsSpeaking(true)
        if (status.mode === 'idle' || status.mode === 'ended' || status.mode === 'error') setIsSpeaking(false)
        if (status.message) setAudioMessage(status.message)
        if (status.mode === 'paused' && status.message && !playerRef.current.isPaused) {
          updatePlayer((current) => ({ ...current, isPaused: true }))
        }
      })
      runtime.setPlaybackRate(playbackSpeed)
      if (!runtime.setVolume(playbackVolumeRef.current)) {
        setAudioMessage('This browser cannot adjust playback volume. Use your device volume controls.')
      }
      kokoroRuntimeRef.current = runtime
      setKokoroRuntimeReady(true)
    }).catch((error: unknown) => {
      if (active) setKokoroStatusMessage(`Kokoro could not be loaded: ${error instanceof Error ? error.message : String(error)}`)
    })
    return () => { active = false }
  }, [pathname, playbackSpeed])

  useEffect(() => {
    kokoroRuntimeRef.current?.setPlaybackRate(playbackSpeed)
    if (uploadedAudioRef.current) uploadedAudioRef.current.playbackRate = playbackSpeed
  }, [playbackSpeed])

  useEffect(() => () => {
    kokoroRuntimeRef.current?.dispose()
    kokoroRuntimeRef.current = null
  }, [])

  useEffect(() => {
    if (pathname !== '/settings' || !kokoroRuntimeReady) return
    let active = true
    void kokoroRuntimeRef.current?.activeVersion().then((version) => {
      if (active) setActiveKokoroVersion(version)
    }).catch((error: unknown) => {
      if (active) setKokoroStatusMessage(error instanceof Error ? error.message : String(error))
    })
    return () => { active = false }
  }, [pathname, kokoroRuntimeReady])

  useEffect(() => () => playerGestureCleanupRef.current?.(), [])

  useEffect(() => {
    if (!isPlayerOpen) playerCardAnimationRef.current?.cancel()
    return () => { playerCardAnimationRef.current?.cancel() }
  }, [isPlayerOpen])

  useEffect(() => {
    const mobile = window.matchMedia('(max-width: 760px)')
    const update = () => setIsMobileLibrary(mobile.matches)
    mobile.addEventListener('change', update)
    update()
    return () => mobile.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    setFolderListMode(null)
    setSelectedFolderVerseIds(new Set())
  }, [activeFolderId, isMobileLibrary, mobileLibraryView, pathname])

  const pageTransitionKey = pathname === '/my-verses'
    ? `${pathname}:${isBrowsingEmptyLibrary ? 'library' : isBrowsingAllTopics ? 'folders' : 'treasures'}`
    : pathname
  const visibleTreasureTopics = isBrowsingAllTopics
    ? treasureTopics
    : treasureTopics.slice(0, isMobileLibrary ? 4 : 6)

  useEffect(() => {
    const element = pageTransitionRef.current
    if (!element) return
    element.classList.remove('is-entering')
    void element.offsetWidth
    element.classList.add('is-entering')
    const timeout = window.setTimeout(() => element.classList.remove('is-entering'), 400)
    return () => window.clearTimeout(timeout)
  }, [pageTransitionKey])

  useEffect(() => {
    const previous = previousLibraryScreenRef.current
    const currentAlbum = isFavoritesView ? 'favorites' : activeFolderId
    previousLibraryScreenRef.current = { isLibrary: isBrowsingEmptyLibrary, album: currentAlbum }
    if (!previous.isLibrary || !isBrowsingEmptyLibrary || !currentAlbum || previous.album === currentAlbum) return

    const element = libraryContentRef.current
    if (!element) return
    element.classList.remove('is-album-entering')
    void element.offsetWidth
    element.classList.add('is-album-entering')
    const timeout = window.setTimeout(() => element.classList.remove('is-album-entering'), 400)
    return () => window.clearTimeout(timeout)
  }, [activeFolderId, isBrowsingEmptyLibrary, isFavoritesView])

  function navigate(path: Destination) {
    if (window.location.pathname === path) return
    if (path !== '/settings') aiVoicePromptSetupRef.current = false
    if (window.location.pathname === '/reference') captureReferencePosition.current?.()
    if (path === '/reference') setReferenceOpened(true)
    if (path !== '/my-verses') setIsBrowsingAllTopics(false)
    const returnTo = destinations.find((destination) => destination.path === window.location.pathname)?.path
    window.history.pushState(
      path === '/settings' && returnTo ? { settingsReturnTo: returnTo } : null,
      '', path,
    )
    setPathname(path)
  }

  function followDestination(event: ReactMouseEvent<HTMLAnchorElement>, path: Destination) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    navigate(path)
  }

  function openPlayerReference(scripture: Scripture) {
    const target = parseReference(scripture.reference)
    if (!target) {
      setAudioMessage('This reference could not be recognized. Open Reference and choose the passage manually.')
      return
    }
    const supported = ['WEB', 'ASV', 'KJV', 'BSB'].includes(scripture.translation.trim().toUpperCase())
    setReferenceRequest((current) => ({
      target,
      translation: supported ? scripture.translation : undefined,
      notice: supported ? undefined : `${scripture.translation} is not available in Reference. Showing WEB instead.`,
      id: current.id + 1,
    }))
    closePlayerDialog()
    referenceTargetNavigation.current = window.location.pathname !== '/reference'
    navigate('/reference')
  }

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
      audio.ontimeupdate = null
      audio.ondurationchange = null
      audio.pause()
      uploadedAudioRef.current = null
      setRecordingProgress(null)
    }

    const audioUrl = uploadedAudioUrlRef.current
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl)
      uploadedAudioUrlRef.current = null
    }
  }, [])

  const folderById = new Map(folders.map((folder) => [folder.id, folder]))
  const folderChoices: FolderChoice[] = [
    ...folders.map(({ id, name, icon }) => ({
      id, name, icon: treasureTopics.find((topic) => topic.name.toLocaleLowerCase() === name.toLocaleLowerCase())?.icon ?? icon ?? 'folder',
    })),
    ...treasureTopics.filter((topic) => !folders.some((folder) => folder.name.toLocaleLowerCase() === topic.name.toLocaleLowerCase()))
      .map((topic) => ({ id: null, name: topic.name, icon: topic.icon })),
  ]
  const mobileFolderSearch = isMobileLibrary && mobileLibraryView === 'playlists' ? folderQuery.trim().toLocaleLowerCase() : ''
  const matchingScriptures = scriptures.filter((scripture) => {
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
  const filteredScriptures = activeFolderId
    ? applyFolderOrder(matchingScriptures, folderById.get(activeFolderId)?.verseOrder)
    : matchingScriptures
  const folderListReorder = useFolderReorder(filteredScriptures, (ids) => {
    if (activeFolderId) reorderFolderVerses(activeFolderId, ids)
  }, JSON.stringify([activeFolderId, query, isMobileLibrary, mobileLibraryView, pathname, folderListMode]))
  const selectedScripture =
    filteredScriptures.find((scripture) => scripture.id === selectedId) ??
    filteredScriptures[0]
  const prewarmPathname = pathname === '/settings' ? window.history.state?.settingsReturnTo : pathname
  const prewarmScripture = prewarmPathname === '/my-verses' && selectedScripture && !selectedScripture.audioId && !restrictedAudioMessage(selectedScripture.translation) &&
    (selectedScripture.isManual || selectedScripture.translation.trim().toUpperCase() !== 'ESV')
    ? selectedScripture : null
  const prewarmWeekly = prewarmPathname === '/verses' && weeklyPrewarm && !restrictedAudioMessage(parseWeeklyReference(weeklyPrewarm.reference).translation) ? weeklyPrewarm : null
  const prewarmText = prewarmScripture?.text ?? prewarmWeekly?.text
  const prewarmReference = prewarmScripture?.reference ??
    (prewarmWeekly ? parseWeeklyReference(prewarmWeekly.reference).reference : undefined)
  useEffect(() => {
    const runtime = kokoroRuntimeRef.current
    if (!runtime || !kokoroModelPrepared || speechEngine !== 'kokoro' ||
        !pageVisible || player.isPlaying || isSpeaking ||
        prewarmText === undefined || prewarmReference === undefined) return
    try {
      runtime.prewarm(prewarmText, kokoroVoice, formatSpokenReference(prewarmReference))
    } catch (error) {
      setAudioMessage(`Kokoro could not prepare this verse: ${error instanceof Error ? error.message : String(error)}`)
    }
    return () => runtime.cancelPrewarm()
  }, [prewarmText, prewarmReference, kokoroModelPrepared, kokoroVoice, speechEngine, pageVisible, player.isPlaying, isSpeaking])
  const editingScripture = scriptures.find((scripture) => scripture.id === libraryEditingId)
  const playingWeeklyScripture = weeklyQueueRef.current.find(
    (scripture) => scripture.id === player.scriptureIds[player.index],
  )
  const playingScripture = scriptures.find(
    (scripture) => scripture.id === player.scriptureIds[player.index],
  ) ?? playingWeeklyScripture ?? homeQueueRef.current.find(
    (scripture) => scripture.id === player.scriptureIds[player.index],
  ) ?? collectionQueueRef.current.find(
    (scripture) => scripture.id === player.scriptureIds[player.index],
  )
  const activeCollection = studyCollections.find((collection) =>
    playingScripture?.id.startsWith(`collection:${collection.id}:`),
  )
  useEffect(() => {
    const runtime = kokoroRuntimeRef.current
    if (!runtime || !kokoroModelPrepared || speechEngine !== 'kokoro' ||
        !player.isPlaying || player.isPaused || !isSpeaking || !kokoroActiveRef.current) return
    const nextIndex = player.index + 1 < player.scriptureIds.length
      ? player.index + 1
      : player.isLoop && player.scriptureIds.length > 1 ? 0 : -1
    const nextId = player.scriptureIds[nextIndex]
    const next = scripturesRef.current.find(scripture => scripture.id === nextId) ??
      weeklyQueueRef.current.find(scripture => scripture.id === nextId) ??
      homeQueueRef.current.find(scripture => scripture.id === nextId) ??
      collectionQueueRef.current.find(scripture => scripture.id === nextId)
    if (!next || restrictedAudioMessage(next.translation)) return
    const spokenReference = formatSpokenReference(next.reference)
    const usesNarration = next.audioId || (next.translation.trim().toUpperCase() === 'ESV' && !next.isManual)
    try {
      const collectionVerse = next.id.startsWith('collection:')
      runtime.prepareUpcoming(usesNarration ? spokenReference : collectionVerse ? collectionSpeechText(next.text) : next.text, kokoroVoice, usesNarration || collectionVerse ? undefined : spokenReference)
    } catch (error) {
      setAudioMessage(`Kokoro could not prepare the next verse: ${error instanceof Error ? error.message : String(error)}`)
    }
    return () => runtime.cancelUpcoming()
  }, [player, scriptures, speechEngine, kokoroModelPrepared, kokoroVoice, isSpeaking])
  const playerScripture =
    playingScripture ??
    scriptures.find((scripture) => scripture.id === selectedId) ??
    filteredScriptures[0] ??
    scriptures[0]
  const favoriteVerses = favoriteIds.flatMap((id) => {
    if (id.startsWith('weekly:')) {
      const verse = weeklySchedule.find((item) => item.id === id.slice(7))
      return verse ? [weeklyPlayerScripture(verse)] : []
    }
    if (id.startsWith('treasure:')) {
      const verse = scriptures.find((item) => item.id === id.slice(9))
      return verse ? [verse] : []
    }
    return []
  })
  const playerFavoriteId = playerScripture
    ? playingWeeklyScripture ? playerScripture.id : `treasure:${playerScripture.id}`
    : ''
  const queueIds = player.scriptureIds.length
    ? player.scriptureIds
    : playerScripture && filteredScriptures.some((scripture) => scripture.id === playerScripture.id)
      ? [playerScripture.id, ...filteredScriptures.filter((scripture) => scripture.id !== playerScripture.id).map((scripture) => scripture.id)]
      : []
  const queueIndex = player.scriptureIds.length ? player.index : 0
  const queuedWeeklyById = new Map(weeklyQueueRef.current.map((scripture) => [scripture.id, scripture]))
  const queuedLibraryById = new Map(scriptures.map((scripture) => [scripture.id, scripture]))
  const queuedCollectionById = new Map(collectionQueueRef.current.map((scripture) => [scripture.id, scripture]))
  const queueItems = queueIds.slice(queueIndex + 1).flatMap((id) => {
    const weekly = queuedWeeklyById.get(id)
    const scripture = queuedLibraryById.get(id) ?? weekly ?? queuedCollectionById.get(id)
    if (!scripture) return []
    return [{
      id,
      reference: scripture.reference,
      detail: weekly ? `Week ${weekly.schedule.week} · ${formatScheduleDate(weekly.schedule.date)} · ${weekly.schedule.audience}` : scripture.translation,
      type: weekly?.schedule.type,
    }]
  })
  const activeRecording =
    recordingProgress && playerScripture?.audioId === recordingProgress.audioId
      ? recordingProgress
      : null
  const totalPractices = scriptures.reduce(
    (total, scripture) => total + scripture.practiceCount,
    0,
  )
  const hasCollection = scriptures.length > 0
  const hasPlayer = hasCollection || Boolean(playingScripture)
  const userAgent = navigator.userAgent
  const isTablet = /iPad|Android(?!.*Mobile)/i.test(userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const isPhone = /iPhone|iPod|Android.*Mobile|Windows Phone/i.test(userAgent) ||
    (!isTablet && /\bMobile\b/i.test(userAgent))
  const showVolumeControl = !isPhone && (!isMobileLibrary || isTablet)
  const kokoroNeedsSetup = speechEngine === 'kokoro' && !kokoroModelPrepared
  const kokoroSetupWarning = kokoroReleaseConfigured()
    ? 'AI voice not ready. Download if needed and prepare it in Settings.'
    : 'AI voice is unavailable in this build. Choose a device voice in Settings.'
  const aiVoicePromptNeeded = kokoroNeedsSetup && kokoroReleaseConfigured()
  const downloadStatus: { tone: AiVoiceTone; label: string } = kokoroAction === 'downloading'
    ? { tone: 'busy', label: 'Downloading…' }
    : kokoroAction === 'removing'
      ? { tone: 'busy', label: 'Removing…' }
      : activeKokoroVersion
        ? { tone: 'ready', label: 'Downloaded' }
        : { tone: 'needed', label: 'Not downloaded' }
  const prepareStatus: { tone: AiVoiceTone; label: string } = kokoroAction === 'preparing'
    ? { tone: 'busy', label: 'Preparing…' }
    : kokoroModelPrepared
      ? { tone: 'ready', label: 'Ready' }
      : { tone: 'needed', label: 'Not prepared' }
  const aiVoiceSummary: { tone: AiVoiceTone; title: string; detail: string } = speechEngine !== 'kokoro'
    ? { tone: 'off', title: 'Using device voice', detail: 'Choose Kokoro AI voice in step 1 to use the AI voice.' }
    : !kokoroReleaseConfigured()
      ? { tone: 'off', title: 'AI voice unavailable', detail: 'Kokoro is not enabled for this build.' }
      : kokoroAction !== 'idle'
        ? { tone: 'busy', title: kokoroAction === 'downloading' ? 'Downloading AI voice' : kokoroAction === 'preparing' ? 'Preparing AI voice' : 'Removing AI voice', detail: 'Keep VerseAbide open.' }
        : kokoroModelPrepared
          ? { tone: 'ready', title: 'AI voice is ready', detail: 'You can play verses with the AI voice now.' }
          : activeKokoroVersion
            ? { tone: 'needed', title: 'Downloaded, but not prepared', detail: 'Prepare the voice (step 3) each time you open VerseAbide.' }
            : { tone: 'needed', title: 'AI voice needs setup', detail: 'Download the model (step 2), then prepare it (step 3).' }
  const isPreparingVerseAudio = kokoroActiveRef.current && kokoroPlaybackStatus.mode === 'playing' && kokoroPlaybackStatus.buffering
  const allTags = [
    ...new Map(
      scriptures
        .flatMap((scripture) => scripture.tags)
        .map((tag) => [tag.toLocaleLowerCase(), tag]),
    ).values(),
  ]

  const updateVoices = useCallback(() => {
    if (!('speechSynthesis' in window)) return
    const voices = window.speechSynthesis
      .getVoices()
      .filter(isEnglishVoice)
      .sort(
        (left, right) =>
          left.lang.localeCompare(right.lang) ||
          left.name.localeCompare(right.name),
      )
    setAvailableVoices(voices)
  }, [])

  useEffect(() => {
    if (!('speechSynthesis' in window)) return

    function updateVisibleVoices() {
      if (document.visibilityState === 'visible') updateVoices()
    }

    window.speechSynthesis.addEventListener('voiceschanged', updateVoices)
    document.addEventListener('visibilitychange', updateVisibleVoices)
    updateVoices()
    return () => {
      window.speechSynthesis.removeEventListener('voiceschanged', updateVoices)
      document.removeEventListener('visibilitychange', updateVisibleVoices)
    }
  }, [updateVoices])

  useEffect(() => {
    if (!isVoiceSetupOpen || pathname !== '/settings') return
    const dialog = voiceSetupDialogRef.current
    if (!dialog || dialog.open) return
    if (typeof dialog.showModal === 'function') dialog.showModal()
    else dialog.setAttribute('open', '')
    slideDialogIn(dialog)
  }, [isVoiceSetupOpen, pathname])

  useEffect(() => {
    if (pathname !== '/settings') {
      setIsVoiceSetupOpen(false)
      setIsAboutOpen(false)
    }
  }, [pathname])

  useEffect(() => {
    if (!isAboutOpen || pathname !== '/settings') return
    const dialog = aboutDialogRef.current
    if (!dialog || dialog.open) return
    if (typeof dialog.showModal === 'function') dialog.showModal()
    else dialog.setAttribute('open', '')
    slideDialogIn(dialog)
    dialog.querySelector<HTMLButtonElement>('[aria-label="Close About"]')?.focus()
  }, [isAboutOpen, pathname])

  // The "Did You Know?" prompt appears at most once per app launch, and not when already in Settings.
  useEffect(() => {
    if (!aiVoicePromptNeeded || aiVoicePromptHandledRef.current) return
    if (window.location.pathname === '/settings') {
      aiVoicePromptHandledRef.current = true
      return
    }
    let active = true
    void loadRandomBibleFact().then((fact) => {
      if (!active || !fact) return
      aiVoicePromptHandledRef.current = true
      setAiVoiceFact(fact)
    }).catch(() => undefined)
    return () => { active = false }
  }, [aiVoicePromptNeeded])

  function openAiVoiceSetupFromPrompt() {
    setAiVoiceFact(null)
    aiVoicePromptSetupRef.current = true
    navigate('/settings')
    setSettingsCategory('voices')
    setIsVoiceSetupOpen(true)
  }

  function closeVoiceSetup() {
    aiVoicePromptSetupRef.current = false
    const dialog = voiceSetupDialogRef.current
    function finishClosing() {
      closeDialogElement(dialog)
      setIsVoiceSetupOpen(false)
      voiceSetupButtonRef.current?.focus()
    }
    if (dialog?.open) slideDialogOut(dialog, finishClosing)
    else finishClosing()
  }

  function closeAbout() {
    const dialog = aboutDialogRef.current
    function finishClosing() {
      closeDialogElement(dialog)
      setIsAboutOpen(false)
      aboutButtonRef.current?.focus()
    }
    if (dialog?.open) slideDialogOut(dialog, finishClosing)
    else finishClosing()
  }

  useEffect(() => {
    if (!isAdding) return
    const dialog = addDialogRef.current
    if (!dialog || dialog.open) return
    if (typeof dialog.showModal === 'function') {
      dialog.showModal()
    } else {
      dialog.setAttribute('open', '')
    }
    slideDialogIn(dialog)
    dialog.querySelector<HTMLElement>('#bible-book')?.focus()
  }, [isAdding])

  useEffect(() => {
    if (!isCreatingFolder) return
    const dialog = folderDialogRef.current
    if (!dialog || dialog.open) return
    if (typeof dialog.showModal === 'function') {
      dialog.showModal()
    } else {
      dialog.setAttribute('open', '')
    }
    slideDialogIn(dialog)
    dialog.querySelector<HTMLInputElement>('#new-folder-name')?.focus()
  }, [isCreatingFolder])

  useEffect(() => {
    if (!verseConfirmation) return
    const dialog = confirmationDialogRef.current
    if (!dialog || dialog.open) return
    if (typeof dialog.showModal === 'function') {
      dialog.showModal()
    } else {
      dialog.setAttribute('open', '')
    }
    slideDialogIn(dialog)
    dialog.querySelector<HTMLButtonElement>('[data-confirm-cancel]')?.focus()
  }, [verseConfirmation])

  useEffect(() => {
    if (!isPlayerOpen || !hasPlayer) return
    const dialog = playerDialogRef.current
    if (!dialog || dialog.open) return
    if (typeof dialog.showModal === 'function') {
      dialog.showModal()
    } else {
      dialog.setAttribute('open', '')
    }
    const gesture = playerGestureRef.current
    if (gesture?.direction === 'open' && gesture.active && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      positionPlayerForGesture(dialog, gesture)
    } else {
      playerAnimationRef.current = animatePanel(dialog, true, playerAnimationRef.current)
    }
    return () => {
      playerAnimationRef.current?.cancel()
      playerAnimationRef.current = null
      playerClosingRef.current = false
    }
  }, [hasPlayer, isPlayerOpen])

  useEffect(() => {
    if (!isPlayerSettingsOpen) return
    const dialog = playerSettingsDialogRef.current
    if (!dialog || dialog.open) return
    if (typeof dialog.showModal === 'function') dialog.showModal()
    else dialog.setAttribute('open', '')
    dialog.querySelector<HTMLButtonElement>('[data-player-settings-close]')?.focus()
    return () => {
      playerSettingsAnimationRef.current?.cancel()
      playerSettingsAnimationRef.current = null
      playerSettingsClosingRef.current = false
    }
  }, [isPlayerSettingsOpen])

  useEffect(() => {
    if ((playerSettingsOrigin === 'player' && (!isPlayerOpen || !hasPlayer)) ||
        (playerSettingsOrigin === 'settings' && pathname !== '/settings')) {
      setIsPlayerSettingsOpen(false)
    }
  }, [hasPlayer, isPlayerOpen, pathname, playerSettingsOrigin])

  useEffect(() => {
    if (!isPlayerOpen || !hasPlayer) return
    const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (!themeColor) return
    const previousColor = themeColor.getAttribute('content')
    const mobile = window.matchMedia('(max-width: 760px)')
    const restoreColor = () => {
      if (previousColor === null) themeColor.removeAttribute('content')
      else themeColor.setAttribute('content', previousColor)
    }
    const updateColor = () => {
      if (mobile.matches) themeColor.setAttribute('content', '#19291d')
      else restoreColor()
    }
    updateColor()
    mobile.addEventListener('change', updateColor)
    return () => {
      mobile.removeEventListener('change', updateColor)
      restoreColor()
    }
  }, [hasPlayer, isPlayerOpen])

  useEffect(() => {
    const systemPreference = window.matchMedia('(prefers-color-scheme: dark)')
    const applyTheme = () => {
      const resolved =
        themeMode === 'system'
          ? systemPreference.matches
            ? 'dark'
            : 'light'
          : themeMode
      document.documentElement.dataset.theme = resolved
    }

    applyTheme()
    if (themeMode !== 'system') return

    systemPreference.addEventListener('change', applyTheme)
    return () => systemPreference.removeEventListener('change', applyTheme)
  }, [themeMode])

  useEffect(
    () => () => {
      speechRequestRef.current += 1
      stopUploadedAudio()
    },
    [stopUploadedAudio],
  )

  useEffect(() => {
    if (!libraryNotice?.autoDismiss) return
    const timer = window.setTimeout(() => setLibraryNoticeState(null), 3000)
    return () => window.clearTimeout(timer)
  }, [libraryNotice])

  function setLibraryNotice(text: string, autoDismiss = false) {
    setLibraryNoticeState(text ? { text, autoDismiss } : null)
  }

  function saveScriptures(nextScriptures: Scripture[], applyOnFailure = true): boolean {
    try {
      window.localStorage.setItem(SCRIPTURES_KEY, JSON.stringify(nextScriptures))
      setScriptures(nextScriptures)
      if (nextScriptures.length === 0 && folders.length === 0) setIsBrowsingEmptyLibrary(false)
      setStorageMessage(null)
      return true
    } catch {
      if (applyOnFailure) {
        setScriptures(nextScriptures)
        if (nextScriptures.length === 0 && folders.length === 0) setIsBrowsingEmptyLibrary(false)
      }
      setStorageMessage(
        'Could not save your library. Check your browser storage settings.',
      )
      return false
    }
  }

  function toggleFavorite(id: string) {
    if (initialData.favoritesError) {
      setStorageMessage('Favorites could not be loaded. Check your browser storage before changing them.')
      return
    }
    const next = favoriteIds.includes(id) ? favoriteIds.filter((item) => item !== id) : [...favoriteIds, id]
    try {
      window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(next))
      setFavoriteIds(next)
      setStorageMessage(null)
    } catch {
      setStorageMessage('Could not save your favorites. Check your browser storage settings.')
    }
  }

  function saveFolders(nextFolders: ScriptureFolder[], applyOnFailure = true): boolean {
    try {
      window.localStorage.setItem(FOLDERS_KEY, JSON.stringify(nextFolders))
      setFolders(nextFolders)
      setStorageMessage(null)
      return true
    } catch {
      if (applyOnFailure) setFolders(nextFolders)
      setStorageMessage(
        'Could not save your folders. Check your browser storage settings.',
      )
      return false
    }
  }

  function stopPlaylist(clearQueue = false) {
    if (clearQueue) preparedQueueRef.current = false
    speechRequestRef.current += 1
    activeSpeechRef.current = null
    if (kokoroActiveRef.current) kokoroRuntimeRef.current?.stop()
    kokoroActiveRef.current = false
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

  // Mobile browsers only allow audio playback from an element first played during a tap, so
  // narration that starts after the spoken reference must reuse an element unlocked here.
  function unlockAudioElement(scripture: Scripture) {
    if (sharedAudioRef.current) return
    const needsAudioElement = (verse: Scripture) =>
      Boolean(verse.audioId) || (verse.translation.trim().toUpperCase() === 'ESV' && !verse.isManual)
    const queued = new Set(playerRef.current.scriptureIds)
    const queuedVerses = [...scripturesRef.current, ...weeklyQueueRef.current].filter((verse) => queued.has(verse.id))
    if (!needsAudioElement(scripture) && !queuedVerses.some(needsAudioElement)) return
    const audio = new Audio(silentAudio)
    sharedAudioRef.current = audio
    void Promise.resolve(audio.play()).catch((reason: unknown) => {
      if (reason instanceof Error && reason.name === 'NotAllowedError' && sharedAudioRef.current === audio) {
        sharedAudioRef.current = null
      }
    })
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
    scripture: Scripture,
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

    await playAudioBlob(blob, scripture, requestId, continuePlaylist, 'The uploaded recording could not be played. Try another audio file.')
  }

  async function playAudioBlob(blob: Blob, scripture: Scripture, requestId: number, continuePlaylist: boolean, errorMessage: string) {
    try {
      const audioUrl = URL.createObjectURL(blob)
      uploadedAudioUrlRef.current = audioUrl
      const audio = sharedAudioRef.current ?? new Audio()
      sharedAudioRef.current = audio
      audio.src = audioUrl
      uploadedAudioRef.current = audio
      audio.volume = playbackVolumeRef.current
      if (audio.volume !== playbackVolumeRef.current) {
        setAudioMessage('This browser cannot adjust playback volume. Use your device volume controls.')
      }
      audio.playbackRate = playbackSpeed
      const updateRecordingProgress = () => {
        if (uploadedAudioRef.current !== audio) return
        setRecordingProgress({
          audioId: scripture.audioId ?? scripture.id,
          currentTime: Number.isFinite(audio.currentTime) ? Math.max(0, audio.currentTime) : 0,
          duration: Number.isFinite(audio.duration) && audio.duration >= 0 ? audio.duration : null,
        })
      }
      audio.ontimeupdate = updateRecordingProgress
      audio.ondurationchange = updateRecordingProgress
      updateRecordingProgress()
      audio.onended = () => {
        if (requestId !== speechRequestRef.current) return
        stopUploadedAudio()
        setIsSpeaking(false)
        finishScripture(scripture, continuePlaylist, scripture.audioId ? undefined : blob)
      }
      audio.onerror = () => {
        failUploadedAudio(
          requestId,
          continuePlaylist,
          errorMessage,
        )
      }
      if (!continuePlaylist || !playerRef.current.isPaused) await audio.play()
    } catch {
      failUploadedAudio(
        requestId,
        continuePlaylist,
        errorMessage,
      )
    }
  }

  function finishScripture(scripture: Scripture, continuePlaylist: boolean, esvAudio?: Blob) {
    if (!(scripture.id.startsWith('collection:') && scripture.id.endsWith(':amen')) && currentPlayRef.current < versePlayCountRef.current) {
      currentPlayRef.current += 1
      speakScripture(scripture, continuePlaylist, true, esvAudio)
    } else if (continuePlaylist) {
      advancePlaylist(1, true)
    }
  }

  function playEsvNarration(scripture: Scripture, requestId: number, continuePlaylist: boolean, esvAudio?: Blob) {
    setIsSpeaking(true)
    void (esvAudio ? Promise.resolve(esvAudio) : fetchEsvAudio(scripture.reference)).then((blob) => {
      if (requestId === speechRequestRef.current) {
        void playAudioBlob(blob, scripture, requestId, continuePlaylist, 'ESV audio could not be played. Please try again.')
      }
    }).catch((reason: unknown) => {
      failUploadedAudio(requestId, continuePlaylist, reason instanceof Error ? reason.message : 'ESV audio could not be loaded.')
    })
  }

  function speakScripture(
    scripture: Scripture,
    continuePlaylist = false,
    repeating = false,
    esvAudio?: Blob,
    allowKokoro = true,
    nativeFallbackNotice?: string,
  ): boolean {
    const restriction = restrictedAudioMessage(scripture.translation)
    if (restriction) {
      stopPlaylist()
      setAudioMessage(restriction)
      return false
    }
    if (!repeating) {
      currentPlayRef.current = 1
      unlockAudioElement(scripture)
    }
    const hasEsvNarration = scripture.translation.trim().toUpperCase() === 'ESV' && !scripture.isManual && !scripture.audioId
    const canUseKokoro = allowKokoro && speechEngine === 'kokoro' && kokoroRuntimeRef.current !== null
    if (kokoroActiveRef.current && !canUseKokoro) kokoroRuntimeRef.current?.stop()
    kokoroActiveRef.current = false
    if (typeof window.speechSynthesis === 'undefined' && hasEsvNarration && !canUseKokoro) {
      window.dispatchEvent(new Event('practice-stop-audio'))
      stopUploadedAudio()
      activeSpeechRef.current = null
      const requestId = ++speechRequestRef.current
      setAudioMessage(`${nativeFallbackNotice ? `${nativeFallbackNotice} ` : ''}Device speech is unavailable. Playing ESV audio without the reference.`)
      setIsSpeaking(true)
      playEsvNarration(scripture, requestId, continuePlaylist, esvAudio)
      return true
    }
    if (typeof window.speechSynthesis === 'undefined' && !canUseKokoro) {
      setAudioMessage('Audio playback is not supported in this browser.')
      return false
    }

    window.dispatchEvent(new Event('practice-stop-audio'))
    stopUploadedAudio()
    const requestId = ++speechRequestRef.current
    const spokenReference = formatSpokenReference(scripture.reference)
    const isCollectionVerse = scripture.id.startsWith('collection:')
    const speechText = isCollectionVerse
      ? collectionSpeechText(scripture.text)
      : scripture.audioId || hasEsvNarration
      ? spokenReference
      : `${spokenReference}. ${scripture.text}`
    function finishSpokenPart() {
      if (requestId !== speechRequestRef.current) return
      activeSpeechRef.current = null
      if (scripture.audioId) {
        void playUploadedAudio(scripture, scripture.audioId, requestId, continuePlaylist)
      } else if (hasEsvNarration) {
        playEsvNarration(scripture, requestId, continuePlaylist, esvAudio)
      } else {
        setIsSpeaking(false)
        finishScripture(scripture, continuePlaylist)
      }
    }

    if (allowKokoro && speechEngine === 'kokoro') {
      const runtime = kokoroRuntimeRef.current
      if (!runtime) {
        setAudioMessage('Kokoro is not ready. Using your device voice instead.')
        return speakScripture(scripture, continuePlaylist, repeating, esvAudio, false, 'Kokoro is not ready. Using your device voice instead.')
      }
      setAudioMessage(null)
      setIsSpeaking(true)
      kokoroActiveRef.current = true
      activeSpeechRef.current = { scripture, continuePlaylist }
      runtime.play(scripture.audioId || hasEsvNarration || isCollectionVerse ? speechText : scripture.text, kokoroVoice, {
        onEnded: () => {
          if (requestId !== speechRequestRef.current) return
          kokoroActiveRef.current = false
          finishSpokenPart()
        },
        onError: (error) => {
          if (requestId !== speechRequestRef.current) return
          kokoroActiveRef.current = false
          activeSpeechRef.current = null
          const notice = `Kokoro could not play this verse (${error.message}).${typeof window.speechSynthesis === 'undefined' ? '' : ' Using your device voice instead.'}`
          speakScripture(scripture, continuePlaylist, repeating, esvAudio, false, notice)
        },
      }, scripture.audioId || hasEsvNarration || isCollectionVerse ? undefined : spokenReference)
      return true
    }

    const utterance = new SpeechSynthesisUtterance(
      speechText,
    )
    utterance.rate = playbackSpeed
    utterance.volume = playbackVolumeRef.current
    utterance.voice =
      availableVoices.find((voice) => voice.voiceURI === selectedVoiceURI) ?? null
    if (utterance.voice) utterance.lang = utterance.voice.lang.replace(/_/g, '-')
    if (isCollectionVerse) {
      utterance.onstart = () => {
        if (requestId === speechRequestRef.current) setCollectionSpokenId(scripture.id)
      }
    }
    utterance.onend = finishSpokenPart
    utterance.onerror = (event) => {
      if (requestId !== speechRequestRef.current) return
      activeSpeechRef.current = null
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

    window.speechSynthesis?.cancel()
    if (window.speechSynthesis?.paused) window.speechSynthesis.resume()
    activeSpeechRef.current = { scripture, continuePlaylist }
    window.speechSynthesis.speak(utterance)
    setAudioMessage(nativeFallbackNotice ?? null)
    setIsSpeaking(true)
    return true
  }

  function changeVersePlayCount(count: number) {
    versePlayCountRef.current = count
    setVersePlayCount(count)
  }

  function playlistSource() {
    return activeFolderId
      ? folderById.get(activeFolderId)?.name ?? 'Folder'
      : activeTag
        ? `#${activeTag}`
        : query.trim()
          ? 'Search results'
          : 'All verses'
  }

  function startPlaylist(startScripture = selectedScripture) {
    if (!startScripture || filteredScriptures.length === 0) return
    if (!('speechSynthesis' in window) && (startScripture.translation.trim().toUpperCase() !== 'ESV' || startScripture.isManual || startScripture.audioId)) {
      setAudioMessage('Audio playback is not supported in this browser.')
      return
    }
    const remaining = filteredScriptures
      .filter((scripture) => scripture.id !== startScripture.id)
      .map((scripture) => scripture.id)
    const scriptureIds = [
      startScripture.id,
      ...(playerRef.current.isShuffle ? shuffle(remaining) : remaining),
    ]
    const source = playlistSource()
    preparedQueueRef.current = false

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
    speakScripture(startScripture, true)
  }

  function playFromPlaylist(scripture: Scripture) {
    const current = playerRef.current
    if (current.isPlaying && current.scriptureIds[current.index] === scripture.id) {
      togglePlaylistPlayback()
      return
    }
    selectScripture(scripture)
    startPlaylist(scripture)
  }

  function playFavorite(scripture: Scripture) {
    const current = playerRef.current
    if (current.isPlaying && current.scriptureIds[current.index] === scripture.id) {
      togglePlaylistPlayback()
      return
    }
    if (!('speechSynthesis' in window) && (scripture.translation.trim().toUpperCase() !== 'ESV' || scripture.isManual || scripture.audioId)) {
      setAudioMessage('Audio playback is not supported in this browser.')
      return
    }
    weeklyQueueRef.current = favoriteVerses.filter(isWeeklyPlayerScripture)
    weeklyAlbumQueueRef.current = null
    favoriteQueueRef.current = favoriteVerses.map((item) => item.id)
    const remaining = favoriteQueueRef.current.filter((id) => id !== scripture.id)
    preparedQueueRef.current = false
    updatePlayer((state) => ({
      ...state,
      scriptureIds: [scripture.id, ...(state.isShuffle ? shuffle(remaining) : remaining)],
      index: 0,
      source: 'Favorites',
      isPlaying: true,
      isPaused: false,
    }))
    if (!scripture.id.startsWith('weekly:')) setSelectedId(scripture.id)
    setIsPracticing(false)
    setIsRevealed(false)
    speakScripture(scripture, true)
  }

  function playPracticeTreasure(id: string) {
    const scripture = scripturesRef.current.find((item) => item.id === id)
    if (!scripture) {
      setAudioMessage('This verse is no longer available in My Treasures.')
      return
    }
    if (!('speechSynthesis' in window) && (scripture.translation.trim().toUpperCase() !== 'ESV' || scripture.isManual || scripture.audioId)) {
      setAudioMessage('Audio playback is not supported in this browser.')
      return
    }
    preparedQueueRef.current = false
    weeklyAlbumQueueRef.current = null
    updatePlayer((state) => ({
      ...state, scriptureIds: [id], index: 0, source: 'Practice', isPlaying: true, isPaused: false,
    }))
    speakScripture(scripture, true)
  }

  function playHomeFoundation(verse: HomeFoundationVerse) {
    const id = `home:${verse.id}`
    const current = playerRef.current
    if (current.isPlaying && current.scriptureIds[current.index] === id) {
      togglePlaylistPlayback()
      return
    }
    const scripture: Scripture = {
      id,
      reference: verse.reference,
      translation: 'NASB',
      text: verse.text,
      folderId: null,
      tags: [],
      audioId: null,
      isManual: true,
      practiceCount: 0,
      rememberedCount: 0,
      lastPracticedAt: null,
    }
    homeQueueRef.current = [scripture]
    weeklyAlbumQueueRef.current = null
    preparedQueueRef.current = false
    updatePlayer((state) => ({
      ...state, scriptureIds: [scripture.id], index: 0, source: 'Three truths', isPlaying: true, isPaused: false,
    }))
    setIsPracticing(false)
    setIsRevealed(false)
    if (!speakScripture(scripture, true)) {
      updatePlayer((state) => ({ ...state, isPlaying: false, isPaused: false }))
    }
  }

  function playWeeklyVerse(verse: WeeklyVerse, queue: WeeklyVerse[], restart = false) {
    const id = `weekly:${verse.id}`
    const current = playerRef.current
    if (!restart && current.isPlaying && current.scriptureIds[current.index] === id) {
      togglePlaylistPlayback()
      return
    }
    if (!('speechSynthesis' in window)) {
      setAudioMessage('Audio playback is not supported in this browser.')
      return
    }
    weeklyAlbumQueueRef.current = restart ? verse.year : null
    weeklyQueueRef.current = queue.map(weeklyPlayerScripture)
    const first = weeklyQueueRef.current.find((item) => item.id === id)
    if (!first) {
      setAudioMessage('This weekly verse is no longer available.')
      return
    }
    const albumIds = weeklyQueueRef.current.map((item) => item.id)
    const position = albumIds.indexOf(id)
    // Continue with the verses after the played one, then wrap to the earlier verses.
    const remaining = [...albumIds.slice(position + 1), ...albumIds.slice(0, position)]
    preparedQueueRef.current = false
    updatePlayer((state) => ({
      ...state,
      scriptureIds: [id, ...(state.isShuffle ? shuffle(remaining) : remaining)],
      index: 0,
      source: `${verse.year} Weekly Verses`,
      isPlaying: true,
      isPaused: false,
    }))
    setIsPracticing(false)
    setIsRevealed(false)
    speakScripture(first, true)
  }

  function playCollection(collection: StudyCollection) {
    if (!collection.passage) return
    const current = playerRef.current
    if (current.isPlaying && current.scriptureIds[current.index]?.startsWith(`collection:${collection.id}:`)) {
      togglePlaylistPlayback()
      return
    }
    const passage = collection.passage
    const verses = [...passage.verses, { number: 'amen' as const, text: 'Amen' }]
    collectionQueueRef.current = verses.map(({ number, text }) => ({
      id: collectionVerseId(collection.id, number),
      reference: number === 'amen' ? passage.chapter : `${passage.chapter}:${number}`,
      translation: passage.translation,
      text,
      folderId: null,
      tags: [],
      audioId: null,
      isManual: true,
      practiceCount: 0,
      rememberedCount: 0,
      lastPracticedAt: null,
    }))
    const first = collectionQueueRef.current[0]
    if (!first) {
      setAudioMessage('This collection has no verses to play.')
      return
    }
    weeklyAlbumQueueRef.current = null
    preparedQueueRef.current = false
    setCollectionSpokenId(null)
    updatePlayer((state) => ({
      ...state,
      scriptureIds: collectionQueueRef.current.map((verse) => verse.id),
      index: 0,
      source: collection.title,
      isPlaying: true,
      isPaused: false,
    }))
    setIsPracticing(false)
    setIsRevealed(false)
    if (speakScripture(first, true)) setIsPlayerOpen(true)
    else updatePlayer((state) => ({ ...state, isPlaying: false, isPaused: false }))
  }

  function playCollectionVerse(id: string) {
    const current = playerRef.current
    const index = current.scriptureIds.indexOf(id)
    const scripture = collectionQueueRef.current.find((item) => item.id === id)
    if (index < 0 || !scripture) {
      setAudioMessage('This collection verse is no longer available.')
      return
    }
    stopPlaylist()
    updatePlayer((state) => ({ ...state, index, isPlaying: true, isPaused: false }))
    if (!speakScripture(scripture, true)) {
      updatePlayer((state) => ({ ...state, isPlaying: false, isPaused: false }))
    }
  }

  function togglePlaylistPlayback() {
    const current = playerRef.current
    if (current.isPlaying) {
      if (current.isPaused) {
        if (uploadedAudioRef.current) {
          void resumeUploadedAudio()
        } else if (kokoroActiveRef.current) {
          kokoroRuntimeRef.current?.resume()
        } else {
          window.speechSynthesis?.resume()
        }
        updatePlayer((state) => ({ ...state, isPaused: false }))
      } else {
        if (uploadedAudioRef.current) {
          uploadedAudioRef.current.pause()
        } else if (kokoroActiveRef.current) {
          kokoroRuntimeRef.current?.pause()
        } else {
          window.speechSynthesis?.pause()
        }
        updatePlayer((state) => ({ ...state, isPaused: true }))
      }
      return
    }

    const weeklyVerse = weeklyQueueRef.current.find(
      (verse) => verse.id === current.scriptureIds[current.index],
    )
    const preparedVerse = preparedQueueRef.current
      ? scripturesRef.current.find((verse) => verse.id === current.scriptureIds[current.index])
      : undefined
    const collectionVerse = collectionQueueRef.current.find(
      (verse) => verse.id === current.scriptureIds[current.index],
    )
    const replayCollection = collectionVerse && current.index === current.scriptureIds.length - 1
      ? collectionQueueRef.current.find((verse) => verse.id === current.scriptureIds[0])
      : undefined
    const queuedVerse = replayCollection ?? collectionVerse ?? weeklyVerse ?? homeQueueRef.current.find(
      (verse) => verse.id === current.scriptureIds[current.index],
    ) ?? preparedVerse
    if (queuedVerse) {
      updatePlayer((state) => ({ ...state, index: replayCollection ? 0 : state.index, isPlaying: true, isPaused: false }))
      preparedQueueRef.current = false
      speakScripture(queuedVerse, true)
      return
    }
    if (preparedQueueRef.current) {
      preparedQueueRef.current = false
      setAudioMessage('A verse in this playlist is no longer available.')
      return
    }
    startPlaylist()
  }

  function reorderQueue(original: string[], reordered: string[]) {
    const current = playerRef.current
    const baseIds = current.scriptureIds.length ? current.scriptureIds : queueIds
    const index = current.scriptureIds.length ? current.index : 0
    const upcoming = baseIds.slice(index + 1)
    if (upcoming.length !== original.length || upcoming.some((id, position) => id !== original[position])) {
      setAudioMessage('The queue changed while reordering. Please try again.')
      return false
    }
    if (!current.isPlaying) preparedQueueRef.current = true
    updatePlayer((state) => ({
      ...state,
      scriptureIds: [...baseIds.slice(0, index + 1), ...reordered],
      index,
      source: state.source || playlistSource(),
    }))
    return true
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
        playerScripture?.audioId
          ? 'The uploaded recording could not be played. Try another audio file.'
          : 'ESV audio could not be played. Please try again.',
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
    ) ?? weeklyQueueRef.current.find(
      (scripture) => scripture.id === current.scriptureIds[nextIndex],
    ) ?? homeQueueRef.current.find(
      (scripture) => scripture.id === current.scriptureIds[nextIndex],
    ) ?? collectionQueueRef.current.find(
      (scripture) => scripture.id === current.scriptureIds[nextIndex],
    )
    if (!nextScripture) {
      stopPlaylist()
      setAudioMessage('A verse in this playlist is no longer available.')
      return
    }
    if (!('speechSynthesis' in window) && !(nextScripture.id.startsWith('collection:') && speechEngine === 'kokoro' && kokoroModelPrepared) && (nextScripture.translation.trim().toUpperCase() !== 'ESV' || nextScripture.isManual || nextScripture.audioId)) {
      stopPlaylist()
      setAudioMessage('Audio playback is not supported in this browser.')
      return
    }

    updatePlayer((state) => ({
      ...state,
      index: nextIndex,
      isPlaying: true,
      isPaused: false,
    }))
    if (!nextScripture.id.startsWith('weekly:') && !nextScripture.id.startsWith('collection:')) setSelectedId(nextScripture.id)
    setIsPracticing(false)
    setIsRevealed(false)
    speakScripture(nextScripture, true)
  }

  function canAdvancePlaylist(current: PlaylistState, direction: -1 | 1) {
    return current.scriptureIds.length > 0 &&
      (current.isLoop || (direction === -1 ? current.index > 0 : current.index < current.scriptureIds.length - 1))
  }

  function swipeQueueState(): PlaylistState {
    const current = playerRef.current
    return current.scriptureIds.length ? current : { ...current, scriptureIds: queueIds, index: queueIndex }
  }

  function advanceSwipedPlaylist(direction: -1 | 1) {
    const current = playerRef.current
    if (!current.scriptureIds.length) {
      updatePlayer((state) => ({ ...state, scriptureIds: queueIds, index: queueIndex, source: playlistSource() }))
    }
    preparedQueueRef.current = false
    advancePlaylist(direction)
  }

  function settlePlayerCard(card: HTMLElement) {
    card.classList.add('is-settling')
    card.style.transform = ''
  }

  function finishPlayerCardSwipe(card: HTMLElement, direction: -1 | 1) {
    const current = playerRef.current
    const requestId = speechRequestRef.current
    const navigate = () => {
      if (playerRef.current !== current || speechRequestRef.current !== requestId || playerClosingRef.current || !playerDialogRef.current) {
        settlePlayerCard(card)
        return false
      }
      flushSync(() => advanceSwipedPlaylist(direction))
      return true
    }
    if (typeof card.animate !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      card.style.transform = ''
      navigate()
      return
    }
    const width = card.getBoundingClientRect().width
    if (!width) {
      card.style.transform = ''
      navigate()
      return
    }
    const outgoing = card.animate(
      [{ transform: card.style.transform || 'translateX(0)', opacity: 1 }, { transform: `translateX(${-direction * width}px)`, opacity: 0 }],
      { duration: 150, easing: 'ease-in', fill: 'forwards' },
    )
    playerCardAnimationRef.current = outgoing
    outgoing.onfinish = () => {
      card.style.transform = ''
      if (!navigate()) {
        outgoing.cancel()
        playerCardAnimationRef.current = null
        return
      }
      const incoming = card.animate(
        [{ transform: `translateX(${direction * width}px)`, opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }],
        { duration: 190, easing: 'ease-out' },
      )
      outgoing.cancel()
      playerCardAnimationRef.current = incoming
      incoming.onfinish = () => { playerCardAnimationRef.current = null }
    }
  }

  function toggleShuffle() {
    const current = playerRef.current
    const isShuffle = !current.isShuffle
    let scriptureIds = current.scriptureIds
    let index = current.index

    if ((current.isPlaying || preparedQueueRef.current || current.scriptureIds[current.index]?.startsWith('weekly:')) && scriptureIds.length > 1) {
      const currentId = scriptureIds[index]
      const remaining = scriptureIds.filter((id) => id !== currentId)
      scriptureIds = [
        currentId,
        ...(isShuffle
          ? shuffle(remaining)
          : (current.source === 'Favorites'
            ? favoriteQueueRef.current
            : (currentId.startsWith('weekly:') ? weeklyQueueRef.current : filteredScriptures).map((scripture) => scripture.id))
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

  function toggleRepeat() {
    updatePlayer((current) => ({ ...current, isLoop: !current.isLoop }))
  }

  function selectScripture(scripture: Scripture) {
    stopPlaylist(true)
    setAudioMessage(null)
    setSelectedId(scripture.id)
    setIsPracticing(false)
    setIsRevealed(false)
    setOrganizingScripture(null)
  }

  async function addScripture(
    reference: string,
    translation: string,
    text: string,
    folderId: string | null,
    tags: string[],
    audioFile: File | null,
    copyright?: string,
    isManual = false,
  ): Promise<void> {
    const limitError = validateTranslationChange(scriptures, [...scriptures, { reference, translation }], translation, false)
    if (limitError) throw new Error(limitError)
    const audioRestriction = restrictedAudioMessage(translation)
    if (audioFile && audioRestriction) throw new Error(`${audioRestriction} Remove the attached audio to save this verse.`)
    if (isEsvTranslation(translation)) {
      validateEsvStorage([
        ...scriptures.filter((item) => isEsvTranslation(item.translation)).map((item) => item.reference),
        reference,
      ])
    }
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
      reference: formatNkjvBookNumber(reference, translation),
      translation,
      text,
      folderId,
      tags,
      audioId: audioFile ? id : null,
      copyright,
      isManual,
      practiceCount: 0,
      rememberedCount: 0,
      lastPracticedAt: null,
    }
    saveScriptures([scripture, ...scriptures])
    setIsBrowsingEmptyLibrary(true)
    setMobileLibraryView(folderId ? 'folder' : 'verses')
    setSelectedId(scripture.id)
    setActiveFolderId(folderId)
    setActiveTag(null)
    setQuery('')
    setIsPracticing(false)
    setIsRevealed(false)
  }

  function createFolder(name: string, icon: FolderIconId, description: string): boolean {
    const cleanName = name.trim()
    if (
      folders.some(
        (folder) => folder.name.toLocaleLowerCase() === cleanName.toLocaleLowerCase(),
      )
    ) {
      setFolderError('A folder with that name already exists.')
      return false
    }

    const folder = {
      id: crypto.randomUUID(),
      name: cleanName,
      icon,
      ...(description ? { description } : {}),
    }
    stopPlaylist(true)
    saveFolders([...folders, folder])
    setIsBrowsingEmptyLibrary(true)
    setMobileLibraryView('folder')
    setActiveFolderId(folder.id)
    setActiveTag(null)
    closeFolderDialog()
    return true
  }

  function openTopicFolder(topic: (typeof treasureTopics)[number]) {
    const folder = folders.find((item) => item.name.toLocaleLowerCase() === topic.name.toLocaleLowerCase())
    if (folder) {
      setActiveFolderId(folder.id)
    } else {
      const newFolder = {
        id: crypto.randomUUID(),
        name: topic.name,
        icon: topic.icon,
        description: topic.description,
      }
      saveFolders([...folders, newFolder])
      setActiveFolderId(newFolder.id)
    }
    stopPlaylist(true)
    setIsBrowsingEmptyLibrary(true)
    setIsBrowsingAllTopics(false)
    setIsFavoritesView(false)
    setActiveTag(null)
    setMobileLibraryView('folder')
  }

  function renameFolder(
    folder: ScriptureFolder,
    name: string,
    description: string,
  ): string | null {
    const cleanName = name.trim()
    if (!cleanName) return 'Enter a folder name.'
    if (folders.some(
      (item) => item.id !== folder.id && item.name.toLocaleLowerCase() === cleanName.toLocaleLowerCase(),
    )) {
      return 'A folder with that name already exists.'
    }

    const saved = saveFolders(folders.map((item) =>
      item.id === folder.id ? { ...item, name: cleanName, description } : item,
    ), false)
    if (saved && activeFolderId === folder.id && playerRef.current.source === folder.name) {
      updatePlayer((current) => ({ ...current, source: cleanName }))
    }
    return saved ? null : 'Could not save your folders. Check your browser storage settings.'
  }

  function editFolder(folder: ScriptureFolder) {
    folderEditOpenerRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null
    setEditingFolder(folder)
  }

  async function deleteFolder(folder: ScriptureFolder) {
    const folderScriptures = scriptures.filter(
      (scripture) => scripture.folderId === folder.id,
    )
    stopPlaylist(true)
    const audioIds = folderScriptures.flatMap((scripture) =>
      scripture.audioId ? [scripture.audioId] : [],
    )
    const audioRemovalResults = await Promise.allSettled([
      ...audioIds.map((audioId) => deleteVerseAudio(audioId)),
      deleteTreasurePracticeHistory(folderScriptures.map((scripture) => scripture.id)),
    ])
    const audioRemovalFailed = audioRemovalResults.some(
      (result) => result.status === 'rejected',
    )
    const nextFolders = folders.filter((item) => item.id !== folder.id)
    const nextScriptures = scriptures.filter(
      (scripture) => scripture.folderId !== folder.id,
    )
    if (nextScriptures.length === 0) setIsPlayerOpen(false)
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
        'The folder and verses were removed, but some audio recordings or practice history could not be deleted from this device.',
      )
    } else {
      setStorageMessage(null)
    }

    if (removesActiveFolder) {
      setMobileLibraryView('verses')
      setActiveFolderId(null)
      setActiveTag(null)
    }
    if (removesSelection) {
      setSelectedId(nextScriptures[0]?.id ?? '')
      setIsPracticing(false)
      setIsRevealed(false)
      setOrganizingScripture(null)
    }
  }

  function deleteSelectedScripture() {
    if (selectedScripture) requestVerseConfirmation('delete', selectedScripture)
  }

  function requestVerseConfirmation(action: 'remove-folder' | 'delete', scripture: Scripture) {
    const active = document.activeElement
    confirmationOpenerRef.current = active instanceof HTMLElement
      ? active.closest('.playlist-track-actions')?.querySelector<HTMLButtonElement>('.playlist-track-menu-button') ?? active
      : null
    setVerseConfirmation({ action, scripture })
  }

  function requestFolderConfirmation(folder: ScriptureFolder) {
    confirmationOpenerRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null
    setVerseConfirmation({ action: 'delete-folder', folder })
  }

  function requestBulkDeletion() {
    const selected = filteredScriptures.filter((scripture) => selectedFolderVerseIds.has(scripture.id))
    if (!selected.length) return
    confirmationOpenerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setVerseConfirmation({ action: 'delete-selected', scriptures: selected })
  }

  function folderDeletionWarning(folder: ScriptureFolder) {
    const count = scriptures.filter((scripture) => scripture.folderId === folder.id).length
    return count > 0
      ? `Delete "${folder.name}"? Its ${count} saved ${count === 1 ? 'verse' : 'verses'}, attached audio recordings, and practice history will also be permanently deleted. This cannot be undone.`
      : `Delete the empty folder "${folder.name}"? This cannot be undone.`
  }

  function closeVerseConfirmation() {
    const dialog = confirmationDialogRef.current
    function finishClosing() {
      closeDialogElement(dialog)
      setVerseConfirmation(null)
      confirmationOpenerRef.current?.focus()
      confirmationOpenerRef.current = null
    }
    if (dialog?.open) slideDialogOut(dialog, finishClosing)
    else finishClosing()
  }

  function confirmVerseAction() {
    if (!verseConfirmation) return
    const confirmation = verseConfirmation
    closeVerseConfirmation()
    if (confirmation.action === 'remove-folder') {
      moveScriptureToFolder(confirmation.scripture, null)
    } else if (confirmation.action === 'delete-folder') {
      void deleteFolder(confirmation.folder)
    } else if (confirmation.action === 'delete-selected') {
      void deleteSelectedFolderVerses(confirmation.scriptures)
    } else {
      void deleteScripture(confirmation.scripture)
    }
  }

  async function deleteSelectedFolderVerses(targets: Scripture[]) {
    setIsDeletingSelected(true)
    stopPlaylist(true)
    const ids = new Set(targets.map((scripture) => scripture.id))
    const results = await Promise.allSettled([
      ...targets.flatMap((scripture) => scripture.audioId ? [deleteVerseAudio(scripture.audioId)] : []),
      deleteTreasurePracticeHistory([...ids]),
    ])
    const nextScriptures = scripturesRef.current.filter((scripture) => !ids.has(scripture.id))
    if (!nextScriptures.length) setIsPlayerOpen(false)
    const saved = saveScriptures(nextScriptures)
    if (results.some((result) => result.status === 'rejected')) {
      setStorageMessage(saved
        ? 'The verses were removed, but some audio recordings or practice history could not be deleted from this device.'
        : 'The verses and their audio or practice history could not be fully removed. Check your browser storage settings.')
    }
    if (ids.has(selectedId)) {
      setSelectedId(nextScriptures[0]?.id ?? '')
      setIsPracticing(false)
      setIsRevealed(false)
      setOrganizingScripture(null)
    }
    setSelectedFolderVerseIds(new Set())
    setFolderListMode(null)
    setIsDeletingSelected(false)
  }

  async function deleteScripture(target: Scripture) {
    stopPlaylist(true)
    let audioRemovalFailed = false
    if (target.audioId) {
      try {
        await deleteVerseAudio(target.audioId)
      } catch {
        audioRemovalFailed = true
      }
      try {
        await deleteTreasurePracticeHistory([target.id])
      } catch {
        audioRemovalFailed = true
      }
    }
    const nextScriptures = scriptures.filter(
      (scripture) => scripture.id !== target.id,
    )
    if (nextScriptures.length === 0) setIsPlayerOpen(false)
    const saved = saveScriptures(nextScriptures)
    if (audioRemovalFailed) {
      setStorageMessage(
        saved
          ? 'The verse was removed, but its audio recording or practice history could not be deleted from this device.'
          : 'The verse and its audio or practice history could not be fully removed. Check your browser storage settings.',
      )
    }
    setSelectedId(nextScriptures[0]?.id ?? '')
    setIsPracticing(false)
    setIsRevealed(false)
    setOrganizingScripture(null)
  }

  function saveOrganization(folderId: string | null, tags: string[]) {
    if (!organizingScripture) return
    stopPlaylist(true)
    saveScriptures(
      scriptures.map((scripture) =>
        scripture.id === organizingScripture.id
          ? { ...scripture, folderId, tags }
          : scripture,
      ),
    )
  }

  function moveScriptureToFolder(target: Scripture, folderId: string | null) {
    stopPlaylist(true)
    saveScriptures(
      scriptures.map((scripture) =>
        scripture.id === target.id ? { ...scripture, folderId } : scripture,
      ),
    )
  }

  function moveScriptureToChoice(target: Scripture, choice: FolderChoice) {
    setLibraryNotice('')
    let folderId = choice.id
    if (!folderId) {
      const topic = treasureTopics.find((item) => item.name === choice.name)
      if (!topic) {
        setStorageMessage('This folder is no longer available. Please choose another folder.')
        return
      }
      const folder = { id: crypto.randomUUID(), name: topic.name, icon: topic.icon, description: topic.description }
      if (!saveFolders([...folders, folder], false)) {
        setLibraryNotice('Move failed. Check your browser storage settings.')
        return
      }
      folderId = folder.id
    } else if (!folderById.has(folderId)) {
      setStorageMessage('This folder is no longer available. Please choose another folder.')
      return
    }
    stopPlaylist(true)
    if (saveScriptures(scriptures.map((scripture) =>
      scripture.id === target.id ? { ...scripture, folderId } : scripture,
    ), false)) {
      setLibraryNotice(`${target.reference} moved to ${choice.name}.`, true)
    } else {
      setLibraryNotice('Move failed. Check your browser storage settings.')
    }
  }

  function reorderFolderVerses(folderId: string, orderedIds: string[]) {
    const folder = folders.find((item) => item.id === folderId)
    if (!folder) return
    const folderVerseIds = applyFolderOrder(
      scriptures.filter((scripture) => scripture.folderId === folderId),
      folder.verseOrder,
    ).map((scripture) => scripture.id)
    // A search can show only some verses; keep the hidden ones in their slots.
    const reordered = new Set(orderedIds)
    let next = 0
    const verseOrder = folderVerseIds.map((id) => (reordered.has(id) ? orderedIds[next++] : id))
    saveFolders(folders.map((item) => (item.id === folderId ? { ...item, verseOrder } : item)))
  }

  function updateManualScripture(
    target: Scripture,
    reference: string,
    translation: string,
    text: string,
  ): string | null {
    if (!target.isManual) return 'Only manually added verses can be edited.'
    const cleanReference = reference.trim()
    const cleanTranslation = translation.trim()
    const cleanText = text.trim()
    if (!cleanReference || !cleanTranslation || !cleanText) {
      return 'Add a reference, translation, and verse text.'
    }
    const limitError = validateTranslationChange(
      scriptures,
      [...scriptures.filter((item) => item.id !== target.id), { reference: cleanReference, translation: cleanTranslation }],
      cleanTranslation,
      true,
    )
    if (limitError) return limitError
    if (isEsvTranslation(cleanTranslation)) {
      try {
        validateEsvStorage([
          ...scriptures
            .filter((item) => item.id !== target.id && isEsvTranslation(item.translation))
            .map((item) => item.reference),
          cleanReference,
        ])
      } catch (caught) {
        return caught instanceof Error ? caught.message : 'This ESV verse could not be saved.'
      }
    }
    stopPlaylist(true)
    const saved = saveScriptures(
      scriptures.map((scripture) =>
        scripture.id === target.id
          ? {
              ...scripture,
              reference: formatNkjvBookNumber(cleanReference, cleanTranslation),
              translation: cleanTranslation,
              text: cleanText,
            }
          : scripture,
      ),
      false,
    )
    return saved ? null : 'Could not save your library. Check your browser storage settings.'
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
          ? { ...scripture, rememberedCount: scripture.rememberedCount + 1, lastRememberedAt: new Date().toISOString() }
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
      activeSpeechRef.current = null
      if (kokoroActiveRef.current) kokoroRuntimeRef.current?.stop()
      kokoroActiveRef.current = false
      window.speechSynthesis?.cancel()
      stopUploadedAudio()
      setIsSpeaking(false)
      return
    }
    speakScripture(selectedScripture)
  }

  function closeAddDialog() {
    const dialog = addDialogRef.current
    function finishClosing() {
      closeDialogElement(dialog)
      setIsAdding(false)
    }
    if (dialog?.open) slideDialogOut(dialog, finishClosing)
    else finishClosing()
  }

  function closeFolderDialog() {
    const dialog = folderDialogRef.current
    function finishClosing() {
      closeDialogElement(dialog)
      setIsCreatingFolder(false)
      setFolderError('')
      folderButtonRef.current?.focus()
    }
    if (dialog?.open) slideDialogOut(dialog, finishClosing)
    else finishClosing()
  }

  function closePlayerDialog() {
    setIsPlayerSettingsOpen(false)
    const dialog = playerDialogRef.current
    if (playerClosingRef.current) return
    playerClosingRef.current = true
    function finishClosing() {
      if (dialog?.open) {
        if (typeof dialog.close === 'function') {
          dialog.close()
        } else {
          dialog.removeAttribute('open')
        }
      }
      playerClosingRef.current = false
      setIsPlayerOpen(false)
      setIsPlayerMaximized(false)
    }
    if (dialog?.open) {
      playerAnimationRef.current = animatePanel(dialog, false, playerAnimationRef.current, finishClosing)
    } else {
      finishClosing()
    }
  }

  function closePlayerSettings(afterClose?: () => void) {
    const dialog = playerSettingsDialogRef.current
    if (playerSettingsClosingRef.current) return
    playerSettingsClosingRef.current = true
    function finishClosing() {
      if (dialog?.open) {
        if (typeof dialog.close === 'function') dialog.close()
        else dialog.removeAttribute('open')
      }
      playerSettingsClosingRef.current = false
      setIsPlayerSettingsOpen(false)
      playerSettingsOpenerRef.current?.focus()
      afterClose?.()
    }
    if (dialog?.open) {
      dialog.classList.add('is-closing')
      playerSettingsAnimationRef.current = animatePanel(dialog, false, playerSettingsAnimationRef.current, finishClosing, false, 280, '100vh')
    } else {
      finishClosing()
    }
  }

  function openAiVoiceSetupFromPlayer() {
    setIsPlayerSettingsOpen(false)
    setIsPlayerOpen(false)
    setIsPlayerMaximized(false)
    navigate('/settings')
    setSettingsCategory('voices')
    setIsVoiceSetupOpen(true)
  }

  function startPlayerGesture(event: ReactPointerEvent<HTMLElement>, direction: PlayerGesture['direction']) {
    if (
      event.pointerType !== 'touch' ||
      event.isPrimary === false ||
      !window.matchMedia('(max-width: 760px)').matches ||
      playerClosingRef.current ||
      playerGestureRef.current ||
      (direction === 'close' && event.target instanceof Element && event.target.closest('button'))
    ) return

    const gesture: PlayerGesture = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      currentY: event.clientY,
      direction,
      active: false,
    }
    playerGestureRef.current = gesture

    function cleanup() {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      playerGestureRef.current = null
      playerGestureCleanupRef.current = null
    }

    function move(moveEvent: PointerEvent) {
      if (moveEvent.pointerId !== gesture.pointerId) return
      const vertical = direction === 'open'
        ? gesture.startY - moveEvent.clientY
        : moveEvent.clientY - gesture.startY
      if (!gesture.active) {
        if (Math.abs(moveEvent.clientX - gesture.startX) > Math.abs(moveEvent.clientY - gesture.startY)) {
          cleanup()
          return
        }
        if (vertical < 8) return
        gesture.active = true
        if (direction === 'open') {
          setIsPlayerOpen(true)
        } else {
          playerAnimationRef.current?.cancel()
          playerAnimationRef.current = null
        }
      }
      gesture.currentY = moveEvent.clientY
      const dialog = playerDialogRef.current
      if (dialog && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        positionPlayerForGesture(dialog, gesture)
      }
    }

    function finish(finishEvent: PointerEvent) {
      if (finishEvent.pointerId !== gesture.pointerId) return
      cleanup()
      if (!gesture.active) return
      suppressPlayerClickUntilRef.current = performance.now() + 400
      const distance = direction === 'open'
        ? gesture.startY - gesture.currentY
        : gesture.currentY - gesture.startY
      const shouldClose = direction === 'open'
        ? finishEvent.type === 'pointercancel' || distance < 64
        : finishEvent.type !== 'pointercancel' && distance >= 64
      if (shouldClose) {
        closePlayerDialog()
      } else {
        const dialog = playerDialogRef.current
        if (dialog) {
          playerAnimationRef.current = animatePanel(dialog, true, playerAnimationRef.current, undefined, true)
        }
      }
    }

    playerGestureCleanupRef.current = cleanup
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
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

  function chooseSpeechEngine(engine: SpeechEngine) {
    if (engine === 'kokoro' && !kokoroReleaseConfigured()) {
      setKokoroStatusMessage('Kokoro is not configured for this release. Device speech remains available.')
      return
    }
    stopPlaylist()
    if (engine !== 'kokoro') aiVoicePromptSetupRef.current = false
    setSpeechEngine(engine)
    try {
      window.localStorage.setItem(SPEECH_ENGINE_KEY, engine)
      setStorageMessage(null)
      setKokoroStatusMessage('')
    } catch {
      setStorageMessage('Could not save your preferred voice engine. Check your browser storage settings.')
    }
  }

  function chooseKokoroVoice(voice: KokoroVoice) {
    stopPlaylist()
    setKokoroVoice(voice)
    try {
      window.localStorage.setItem(KOKORO_VOICE_KEY, voice)
      setStorageMessage(null)
    } catch {
      setStorageMessage('Could not save your preferred AI voice. Check your browser storage settings.')
    }
  }

  function choosePlaybackSpeed(speed: PlaybackSpeed) {
    setPlaybackSpeed(speed)
    try {
      window.localStorage.setItem(PLAYBACK_SPEED_KEY, String(speed))
      setStorageMessage(null)
    } catch {
      setStorageMessage('Could not save your playback speed. Check your browser storage settings.')
    }
  }

  async function downloadKokoroModel() {
    const runtime = kokoroRuntimeRef.current
    if (!runtime || !kokoroReleaseConfigured()) {
      setKokoroStatusMessage('Kokoro model delivery is not configured for this release.')
      return
    }
    stopPlaylist()
    setKokoroAction('downloading')
    setKokoroDownloadProgress(null)
    setKokoroStatusMessage('Downloading and verifying the Kokoro voice bundle on this device. This is about 121 MiB.')
    try {
      const version = await runtime.download(setKokoroDownloadProgress)
      setKokoroModelPrepared(false)
      setActiveKokoroVersion(version)
      setKokoroStatusMessage('')
    } catch (error) {
      const failure = error instanceof Error ? error : new Error(String(error))
      setKokoroDownloadProgress(null)
      setKokoroStatusMessage(failure.name === 'AbortError'
        ? 'Kokoro download cancelled.'
        : `Kokoro download failed: ${failure.message}`)
    } finally {
      setKokoroAction('idle')
    }
  }

  async function prepareKokoroModel() {
    const runtime = kokoroRuntimeRef.current
    if (!runtime || !activeKokoroVersion) {
      setKokoroStatusMessage('Download or repair the Kokoro bundle on this device first.')
      return
    }
    stopPlaylist()
    setKokoroAction('preparing')
    setKokoroStatusMessage('Preparing the local voice engine. Keep VerseAbide open.')
    try {
      await runtime.prepare()
      setKokoroModelPrepared(true)
      setKokoroStatusMessage('')
      try {
        window.localStorage.setItem(KOKORO_PREPARED_VERSION_KEY, activeKokoroVersion)
      } catch {
        setStorageMessage('Your AI voice is ready, but its setup history could not be saved on this device.')
      }
      if (aiVoicePromptSetupRef.current && initialData.preparedKokoroVersion === activeKokoroVersion &&
          window.location.pathname === '/settings') {
        aiVoicePromptSetupRef.current = false
        closeDialogElement(voiceSetupDialogRef.current)
        setIsVoiceSetupOpen(false)
        navigate('/')
        setIsAiVoiceReadyOpen(true)
      }
    } catch (error) {
      setKokoroStatusMessage(`Kokoro could not be prepared: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setKokoroAction('idle')
    }
  }

  function cancelKokoroDownload() {
    kokoroRuntimeRef.current?.cancelDownload()
    setKokoroStatusMessage('Cancelling Kokoro download…')
  }

  async function removeKokoroModel() {
    const runtime = kokoroRuntimeRef.current
    if (!runtime || !activeKokoroVersion ||
        !window.confirm('Remove the downloaded Kokoro model and voice data from this device? You can download it again later.')) return
    stopPlaylist()
    setKokoroModelPrepared(false)
    setKokoroAction('removing')
    setKokoroStatusMessage('Removing Kokoro voice data from this device.')
    try {
      await runtime.removeModel()
      setActiveKokoroVersion(null)
      try {
        window.localStorage.removeItem(KOKORO_PREPARED_VERSION_KEY)
      } catch {
        setStorageMessage('The AI voice was removed, but its setup history could not be cleared on this device.')
      }
      setKokoroPlaybackStatus({
        mode: 'idle', sequence: 0, total: 0, ready: 0,
        inFlight: false, buffering: false, ttfaMs: null,
      })
      setKokoroStatusMessage('')
    } catch (error) {
      setKokoroStatusMessage(`Kokoro data could not be fully removed: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setKokoroAction('idle')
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

  function renderThemeControl() {
    const modes: readonly ThemeMode[] = ['system', 'light', 'dark']
    return (
      <div
        className="theme-control settings-theme-control"
        role="group"
        aria-label="Appearance mode"
      >
        {modes.map((mode) => (
          <button
            key={mode}
            type="button"
            aria-label={mode === 'system' ? 'System' : mode === 'light' ? 'Light' : 'Dark'}
            title={`Use ${mode} appearance`}
            aria-pressed={themeMode === mode}
            onClick={() => chooseTheme(mode)}
          >
            <span className="theme-control-label" aria-hidden="true">
              {mode === 'system' ? 'System' : mode === 'light' ? 'Light' : 'Dark'}
            </span>
          </button>
        ))}
      </div>
    )
  }

  function renderLibrarySearch(className: string) {
    if (isMobileLibrary && mobileLibraryView === 'playlists') {
      return (
        <label className={`search-field ${className}`}>
          <span className="visually-hidden">Search folders</span>
          <span aria-hidden="true" className="search-icon">⌕</span>
          <input
            type="search"
            value={folderQuery}
            onChange={(event) => setFolderQuery(event.target.value)}
            placeholder="Find a folder..."
          />
        </label>
      )
    }
    return (
      <label className={`search-field ${className}`}>
        <span className="visually-hidden">Search verses, folders, and tags</span>
        <span aria-hidden="true" className="search-icon">⌕</span>
        <input
          type="search"
          value={query}
          onChange={(event) => {
            stopPlaylist(true)
            setSelectedFolderVerseIds(new Set())
            setQuery(event.target.value)
          }}
          placeholder="Find a verse..."
        />
      </label>
    )
  }

  function clearFilters() {
    setMobileLibraryView('verses')
    setActiveFolderId(null)
    setActiveTag(null)
    setQuery('')
  }

  function changePlaybackVolume(volume: number) {
    playbackVolumeRef.current = volume
    setPlaybackVolume(volume)
    const kokoroVolumeApplied = kokoroRuntimeRef.current?.setVolume(volume) ?? true
    const audio = uploadedAudioRef.current
    if (audio) audio.volume = volume
    if (!kokoroVolumeApplied || (audio && audio.volume !== volume)) {
      setAudioMessage('This browser cannot adjust playback volume. Use your device volume controls.')
    }
  }

  function renderVolumeControl(className: string) {
    return (
      <label className={className}>
        <span className="visually-hidden">Playback volume</span>
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="M4 10v4h4l5 4V6l-5 4H4zm12-1a4 4 0 0 1 0 6m2-9a8 8 0 0 1 0 12" />
        </svg>
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={playbackVolume}
          aria-valuetext={`${Math.round(playbackVolume * 100)}%`}
          title="Playback volume; device voice changes apply to the next verse"
          onChange={(event) => changePlaybackVolume(Number(event.target.value))}
        />
      </label>
    )
  }

  function renderPlayerControls(expanded: boolean) {
    return (
      <div className={expanded ? 'expanded-player-controls' : 'playlist-controls'}>
        <button
          className={expanded ? 'expanded-player-mode' : 'desktop-player-mode'}
          type="button"
          aria-label="Shuffle verses"
          aria-pressed={activeCollection ? false : player.isShuffle}
          disabled={Boolean(activeCollection)}
          title={activeCollection ? 'Collections play in passage order' : undefined}
          onClick={toggleShuffle}
        >
          <ShuffleIcon />
        </button>
        <button
          className="player-control"
          type="button"
          aria-label="Previous verse"
          disabled={!canAdvancePlaylist(player, -1)}
          onClick={() => advancePlaylist(-1)}
        >
          {expanded ? <span aria-hidden="true">|◀</span> : <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 4h2v16H5zM20 4v16L8 12z" /></svg>}
        </button>
        <button
          className="button button-primary player-play"
          type="button"
          disabled={filteredScriptures.length === 0 && !playingScripture}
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
        </button>
        <button
          className="player-control"
          type="button"
          aria-label="Next verse"
          disabled={!canAdvancePlaylist(player, 1)}
          onClick={() => advancePlaylist(1)}
        >
          {expanded ? <span aria-hidden="true">▶|</span> : <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M17 4h2v16h-2zM4 4v16l12-8z" /></svg>}
        </button>
        <button
          className={expanded ? 'expanded-player-mode' : 'desktop-player-mode'}
          type="button"
          aria-label="Repeat playlist"
          aria-pressed={player.isLoop}
          onClick={toggleRepeat}
        >
          <RepeatIcon />
        </button>
      </div>
    )
  }

  const settingsReturnTo = destinations.find(
    (destination) => destination.path === window.history.state?.settingsReturnTo,
  )?.path
  const activeFolder = activeFolderId ? folderById.get(activeFolderId) : undefined

  return (
    <div className={`app-shell${hasPlayer ? ' has-player-dock' : ''}${pathname === '/' ? ' is-empty-home' : ''}${pathname === '/practice' ? ' is-practice' : ''}${playerScripture?.audioId ? ' has-recording-dock' : ''}`}>
      <header className="topbar">
        <a className="brand" href="/" aria-label="VerseAbide home" onClick={(event) => followDestination(event, '/')}>
          <span className="brand-logo-frame">
            <img className="brand-logo" src={verseAbideIcon} alt="VerseAbide logo" />
          </span>
          <span className="brand-name">VerseAbide</span>
        </a>
        <nav className="app-navigation" aria-label="Main navigation">
          {destinations.some((destination) => destination.path === pathname) && (
            <span
              className="mobile-nav-indicator"
              aria-hidden="true"
              style={{ transform: `translateX(${destinations.findIndex((destination) => destination.path === pathname) * 100}%)` }}
            />
          )}
          {destinations.map(({ path, label, icon }) => (
            <a
              key={path}
              href={path}
              aria-current={pathname === path ? 'page' : undefined}
              onClick={(event) => followDestination(event, path)}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24"><path d={icon} /></svg>
              <span>{label}</span>
            </a>
          ))}
        </nav>
        <div className="topbar-actions">
          <a
            className="settings-link"
            href="/settings"
            aria-label="Settings"
            aria-current={pathname === '/settings' ? 'page' : undefined}
            onClick={(event) => followDestination(event, '/settings')}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d="M10 3.2 10.5 2h3l.5 1.2.5 1.6c.5.2 1 .4 1.5.7l1.5-.8 1.2-.5 2.1 2.1-.5 1.2-.8 1.5c.3.5.5 1 .7 1.5l1.6.5 1.2.5v3l-1.2.5-1.6.5c-.2.5-.4 1-.7 1.5l.8 1.5.5 1.2-2.1 2.1-1.2-.5-1.5-.8c-.5.3-1 .5-1.5.7l-.5 1.6-.5 1.2h-3l-.5-1.2-.5-1.6c-.5-.2-1-.4-1.5-.7l-1.5.8-1.2.5-2.1-2.1.5-1.2.8-1.5c-.3-.5-.5-1-.7-1.5L2 13.5v-3l1.7-.5c.2-.5.4-1 .7-1.5l-.8-1.5-.5-1.2 2.1-2.1 1.2.5 1.5.8c.5-.3 1-.5 1.5-.7z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          </a>
        </div>
      </header>

      <main className="page-content">
        {(Object.keys(translationLimits) as LimitedTranslation[]).map((code) => {
          const { count, uncounted, completeBooks } = translationCounts[code]
          if (count < translationLimits[code] - 10 && !uncounted.length && !completeBooks.length) return null
          return (
            <div className="notice translation-limit-notice" role="status" key={code}>
              {count >= translationLimits[code] - 10 && <p>{code}: {uncounted.length ? 'At least ' : ''}{count} of {translationLimits[code]} distinct verses, including bundled and saved verses on this device.</p>}
              {uncounted.length > 0 && <p>Cannot count these {code} references: {uncounted.join(', ')}. Correct them to verify the limit.</p>}
              {completeBooks.length > 0 && <p>{code} includes a complete Bible book ({completeBooks.join(', ')}). Remove verses to comply with the restriction.</p>}
            </div>
          )
        })}
        {storageMessage && !isPlayerOpen && !isVoiceSetupOpen && (
          <p className="notice" role="status">{storageMessage}</p>
        )}
        {(pathname === '/practice' || pathname === '/verses' || (pathname === '/my-verses' && isFavoritesView)) && audioMessage && !hasPlayer && (
          <p className="notice" role="status">{audioMessage}</p>
        )}

        <div className="page-transition" ref={pageTransitionRef}>
        {pathname === '/' && (
          <HomeDashboard
            onNavigate={followDestination}
            onPlayFoundation={playHomeFoundation}
            featureIcons={homeFeatureIcons}
            playingFoundationId={player.isPlaying && !player.isPaused && playingScripture?.id.startsWith('home:') ? playingScripture.id.slice(5) : null}
          />
        )}
        {pathname === '/my-verses' && !isBrowsingEmptyLibrary && (
          <section
            className={`treasures-welcome${isBrowsingAllTopics ? ' is-folder-browser' : ''}`}
            aria-labelledby={isBrowsingAllTopics ? 'treasures-folder-browser-title' : 'treasures-welcome-title'}
          >
            {isBrowsingAllTopics ? (
              <header className="treasure-topics-heading">
                <button type="button" className="treasure-topics-back" onClick={() => setIsBrowsingAllTopics(false)}>
                  <span aria-hidden="true">←</span> My Treasures
                </button>
                <h1 id="treasures-folder-browser-title">All folders</h1>
              </header>
            ) : (
              <>
                <header className="treasures-page-heading">
                  <h1 id="treasures-welcome-title">My Treasures</h1>
                  <p className="treasures-welcome-intro">Your personal library of verses to keep, organize, and practice.</p>
                </header>
                <div className="treasures-topic-heading">
                  <div>
                    <h2>Explore Scripture by Topic</h2>
                    <p>Discover collections and add the verses you love to your own lists.</p>
                  </div>
                </div>
              </>
            )}
            <div className="treasures-topic-grid" aria-label="Scripture topics">
              {visibleTreasureTopics.map((topic) => {
                const folder = folders.find((item) => item.name.toLocaleLowerCase() === topic.name.toLocaleLowerCase())
                const verseCount = folder ? scriptures.filter((scripture) => scripture.folderId === folder.id).length : 0
                return (
                  <button className="treasures-topic-card" key={topic.name} type="button" onClick={() => openTopicFolder(topic)}>
                    <span className="treasures-topic-icon" aria-hidden="true"><FolderIcon name={topic.icon} /></span>
                    <span className="treasures-topic-copy">
                      <strong>{topic.name}</strong>
                      <span>{topic.description}</span>
                    </span>
                    <span className="treasures-topic-meta">
                      <span>{verseCount} {verseCount === 1 ? 'verse' : 'verses'}</span>
                      <span className="treasures-topic-open" aria-hidden="true">+</span>
                    </span>
                  </button>
                )
              })}
              <button className="treasures-topic-card is-favorites-topic" type="button" onClick={() => {
                setIsBrowsingEmptyLibrary(true)
                setIsBrowsingAllTopics(false)
                setIsFavoritesView(true)
                setActiveFolderId(null)
                setActiveTag(null)
                setMobileLibraryView('folder')
              }}>
                <span className="treasures-topic-icon" aria-hidden="true"><FolderIcon name="heart" /></span>
                <span className="treasures-topic-copy">
                  <strong>Favorites</strong>
                  <span>Your favorite verses from every collection.</span>
                </span>
                <span className="treasures-topic-meta">
                  <span>{favoriteVerses.length} {favoriteVerses.length === 1 ? 'verse' : 'verses'}</span>
                  <span className="treasures-topic-open" aria-hidden="true">+</span>
                </span>
              </button>
              {isBrowsingAllTopics && folders.filter((folder) => !treasureTopics.some((topic) => topic.name.toLocaleLowerCase() === folder.name.toLocaleLowerCase())).map((folder) => {
                const verseCount = scriptures.filter((scripture) => scripture.folderId === folder.id).length
                return (
                  <button className="treasures-topic-card" key={folder.id} type="button" onClick={() => {
                    setIsBrowsingEmptyLibrary(true)
                    setIsBrowsingAllTopics(false)
                    setIsFavoritesView(false)
                    setActiveFolderId(folder.id)
                    setActiveTag(null)
                    setMobileLibraryView('folder')
                  }}>
                    <span className="treasures-topic-icon" aria-hidden="true"><FolderIcon name={folder.icon ?? 'folder'} /></span>
                    <span className="treasures-topic-copy">
                      <strong>{folder.name}</strong>
                      <span>{folder.description || 'A personal collection of Scripture.'}</span>
                    </span>
                    <span className="treasures-topic-meta">
                      <span>{verseCount} {verseCount === 1 ? 'verse' : 'verses'}</span>
                      <span className="treasures-topic-open" aria-hidden="true">+</span>
                    </span>
                  </button>
                )
              })}
            </div>
            {!isBrowsingAllTopics && (
              <div className="treasures-browse-row">
                <button className="text-button treasures-browse-all" type="button" onClick={() => setIsBrowsingAllTopics(true)}>
                  Browse all topics <span aria-hidden="true">›</span>
                </button>
              </div>
            )}
            {!isBrowsingAllTopics && <div className="treasures-start-actions">
              <article className="treasures-start-card">
                <span className="treasures-start-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24"><path d="M3 6h7l2 2h9v12H3zM16 11v6m-3-3h6" /></svg>
                </span>
                <div><h3>Create Your Own</h3><p>Make a folder for the verses you want to keep and practice.</p></div>
                <button ref={folderButtonRef} type="button" aria-haspopup="dialog" onClick={() => { setFolderError(''); setIsCreatingFolder(true) }}>Create folder <span aria-hidden="true">›</span></button>
              </article>
              <article className="treasures-start-card">
                <span className="treasures-start-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 4h16v16H4zM8 8h8M8 12h8M8 16h5" /></svg></span>
                <div><h3>Add a Verse</h3><p>Search the Bible, select a verse, and save it to a list.</p></div>
                <button type="button" aria-label="Add your first verse" onClick={() => setIsAdding(true)}>Add a verse <span aria-hidden="true">›</span></button>
              </article>
            </div>}
          </section>
        )}
        {pathname === '/verses' && (
          <StudyVerses
            onPlay={playWeeklyVerse}
            onPrewarm={setWeeklyPrewarm}
            onTogglePlayback={togglePlaylistPlayback}
            onPlayCollection={playCollection}
            activeCollectionId={activeCollection?.id ?? null}
            activeAlbumYear={playingWeeklyScripture && player.isPlaying ? weeklyAlbumQueueRef.current : null}
            isPaused={player.isPaused}
            playingId={playingScripture?.id.startsWith('weekly:') ? playingScripture.id.slice(7) : null}
            isPlaying={player.isPlaying && !player.isPaused}
            canPlay={'speechSynthesis' in window}
            canPlayCollection={'speechSynthesis' in window || (speechEngine === 'kokoro' && kokoroModelPrepared && kokoroRuntimeReady)}
            isShuffle={player.isShuffle}
            isLoop={player.isLoop}
            onToggleShuffle={toggleShuffle}
            onToggleLoop={toggleRepeat}
          />
        )}
        {pathname === '/practice' && (
          <Practice
            treasures={scriptures}
            folders={folderChoices}
            favoriteIds={favoriteIds}
            onListenTreasure={playPracticeTreasure}
            onListenWeekly={(verse) => {
              playWeeklyVerse(verse, [verse], true)
              weeklyAlbumQueueRef.current = null
            }}
            onStartRecording={() => stopPlaylist()}
          />
        )}
        {referenceOpened && (
          <ReferencePage key={referenceRequest.id} active={pathname === '/reference'} capturePositionRef={captureReferencePosition} restorePagePosition={!isMobileLibrary} target={referenceRequest.target} translation={referenceRequest.translation} notice={referenceRequest.notice} themeMode={themeMode} onThemeChange={chooseTheme} />
        )}
        {pathname === '/settings' && (
          <section className="destination-page settings-page">
            <a
              className="settings-back"
              href={settingsReturnTo ?? '/'}
              onClick={(event) => {
                if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                event.preventDefault()
                if (settingsReturnTo) window.history.back()
                else navigate('/')
              }}
            >
              <span aria-hidden="true">←</span> Back
            </a>
            <h1>Settings</h1>
            <p className="settings-subtitle">Customize your VerseAbide experience</p>
            <div className="settings-layout">
            <nav className="settings-categories" aria-label="Settings categories">
              <h2>Categories</h2>
              {settingsCategories.map((category) => (
                <button
                  key={category.id}
                  type="button"
                  aria-current={settingsCategory === category.id ? 'true' : undefined}
                  onClick={() => setSettingsCategory(category.id)}
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24"><path d={category.icon} /></svg>
                  {category.label}
                </button>
              ))}
            </nav>
            <div className="settings-content">
            <div className={`settings-panel${settingsCategory === 'app' ? ' is-active' : ''}`}>
            <h2 className="settings-section-title">App Experience</h2>
            <div className="settings-experience">
              <button className="settings-row settings-row-link settings-action-button" type="button" aria-label="Open playback and audio settings"
                aria-haspopup="dialog" aria-expanded={isPlayerSettingsOpen && playerSettingsOrigin === 'settings'} onClick={(event) => {
                  playerSettingsOpenerRef.current = event.currentTarget
                  setPlayerSettingsOrigin('settings')
                  setIsPlayerSettingsOpen(true)
                }}>
                <span className="settings-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 13v-2a8 8 0 0 1 16 0v2M4 12h3v7H5a1 1 0 0 1-1-1zm16 0h-3v7h2a1 1 0 0 0 1-1z" /></svg></span>
                <span className="settings-action-copy"><strong>Playback &amp; Audio</strong><span>Adjust voice and verse repetitions in the player.</span></span>
                <span className="settings-chevron" aria-hidden="true">›</span>
              </button>
              <div className="settings-appearance">
                <span className="settings-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4m0-14.2-1.4 1.4M6.3 17.7l-1.4 1.4" /></svg></span>
                <div>
                  <h2>Appearance</h2>
                  <p>Choose a theme or follow your device settings.</p>
                  {renderThemeControl()}
                </div>
              </div>
              <div className="settings-row">
                <span className="settings-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 4 6 4 9s-1 6-4 9c-3-3-4-6-4-9s1-6 4-9z" /></svg></span>
                <div><h3>App Language</h3><p>English</p></div>
              </div>
            </div>
            </div>
            <div className={`settings-panel${settingsCategory === 'voices' ? ' is-active' : ''}`}>
            <h2 className="settings-section-title">Listening voices</h2>
            <div className="settings-card kokoro-settings-card">
              <button ref={voiceSetupButtonRef} className="settings-row settings-row-link settings-action-button" type="button"
                aria-label="Open voice setup" aria-haspopup="dialog" aria-expanded={isVoiceSetupOpen} onClick={() => setIsVoiceSetupOpen(true)}>
                <span className="settings-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6" /></svg></span>
                <span className="settings-action-copy"><strong>Voice setup</strong><span>Choose a device or optional AI voice.</span></span>
                <span className="settings-chevron" aria-hidden="true">›</span>
              </button>
              <div className="voice-setup-intro">
                <p>Kokoro is optional. Device voice remains the default and fallback.</p>
                <ol>
                  <li>Open voice setup and choose Kokoro as your voice engine.</li>
                  <li>Download the model once on this device (about 121 MiB).</li>
                  <li>Prepare the local voice each time you open VerseAbide.</li>
                  <li>Choose Heart or Michael, then play a verse.</li>
                </ol>
                {!isVoiceSetupOpen && kokoroStatusMessage && /(?:could not|failed|not configured|unavailable|download or repair)/i.test(kokoroStatusMessage) && <p role="status">{kokoroStatusMessage}</p>}
              </div>
              {isVoiceSetupOpen && <dialog
                ref={voiceSetupDialogRef}
                className="voice-setup-dialog"
                aria-labelledby="voice-setup-title"
                onCancel={(event) => { event.preventDefault(); closeVoiceSetup() }}
                onClick={(event) => { if (event.target === event.currentTarget) closeVoiceSetup() }}
              >
                <div className="voice-setup-heading">
                  <div><span className="voice-setup-eyebrow">LISTENING PREFERENCES</span><h2 id="voice-setup-title">Voice setup</h2><p>Choose how you would like to listen.</p></div>
                  <button type="button" className="voice-setup-close" aria-label="Close voice setup" onClick={closeVoiceSetup}>×</button>
                </div>
                <div className={`voice-setup-summary is-${aiVoiceSummary.tone}`} aria-label="AI voice status">
                  <div className="voice-setup-summary-main">
                    <span className="voice-setup-summary-icon" aria-hidden="true">{aiVoiceSummary.tone === 'ready' ? '✓' : aiVoiceSummary.tone === 'busy' ? '…' : aiVoiceSummary.tone === 'off' ? '–' : '!'}</span>
                    <div><strong>{aiVoiceSummary.title}</strong><span>{aiVoiceSummary.detail}</span></div>
                  </div>
                  <ul className="voice-setup-pills">
                    <li className={`voice-pill is-${downloadStatus.tone}`}><span aria-hidden="true" className="voice-pill-dot" />Model: {downloadStatus.label}</li>
                    <li className={`voice-pill is-${prepareStatus.tone}`}><span aria-hidden="true" className="voice-pill-dot" />Voice: {prepareStatus.label}</li>
                  </ul>
                </div>
                {(kokoroStatusMessage || storageMessage || kokoroPlaybackStatus.mode === 'playing') && <div className="voice-setup-feedback">
                  {kokoroStatusMessage && <p className="kokoro-settings-status" role="status" aria-live="polite">{kokoroStatusMessage}</p>}
                  {storageMessage && <p className="kokoro-settings-status" role="status">{storageMessage}</p>}
                  {kokoroPlaybackStatus.mode === 'playing' && (
                    <p className="kokoro-settings-status">
                      Local AI playback · segment {kokoroPlaybackStatus.sequence + 1} of {kokoroPlaybackStatus.total}
                      {kokoroPlaybackStatus.buffering ? ' · buffering' : ''}
                    </p>
                  )}
                </div>}
                <div className="kokoro-settings-controls">
                  <div className="voice-setup-step">
                    <span className="voice-step-number" aria-hidden="true">1</span>
                    <div className="voice-step-content">
                      <label htmlFor="voice-setup-engine">Voice engine</label>
                      <p>Choose your device voice or Kokoro AI.</p>
                      <select id="voice-setup-engine" value={speechEngine} onChange={(event) => chooseSpeechEngine(event.target.value === 'kokoro' ? 'kokoro' : 'native')}>
                        <option value="native">Device voice (default)</option>
                        <option value="kokoro" disabled={!kokoroReleaseConfigured()}>Kokoro AI voice (local)</option>
                      </select>
                    </div>
                  </div>
                  <div className="voice-setup-step">
                    <span className={`voice-step-number is-${downloadStatus.tone}`} aria-hidden="true">{downloadStatus.tone === 'ready' ? '✓' : '2'}</span>
                    <div className="voice-step-content">
                      <span className="voice-step-title">Download the model <span className={`voice-step-badge is-${downloadStatus.tone}`}>{downloadStatus.label}</span></span>
                      <p>Download once on this device · about 121 MiB.</p>
                      <div className="kokoro-settings-actions">
                        <button className="button button-secondary" type="button" onClick={() => void downloadKokoroModel()} disabled={!kokoroReleaseConfigured() || !kokoroRuntimeReady || kokoroAction !== 'idle'}>
                          {activeKokoroVersion ? 'Download or repair model' : 'Download model'}
                        </button>
                        {kokoroAction === 'downloading' && (
                          <button className="button button-secondary" type="button" onClick={cancelKokoroDownload}>Cancel download</button>
                        )}
                        {activeKokoroVersion && (
                          <button className="button button-secondary" type="button" onClick={() => void removeKokoroModel()} disabled={!kokoroRuntimeReady || kokoroAction !== 'idle'}>
                            {kokoroAction === 'removing' ? 'Removing local voice…' : 'Remove downloaded model'}
                          </button>
                        )}
                      </div>
                      {kokoroAction === 'downloading' && kokoroDownloadProgress && (
                        <div className="kokoro-download-progress">
                          <progress aria-label="Kokoro model download progress" max={kokoroDownloadProgress.totalBytes} value={kokoroDownloadProgress.completedBytes} />
                          <p>
                            {Math.floor(kokoroDownloadProgress.completedBytes / kokoroDownloadProgress.totalBytes * 100)}%
                            {' · '}
                            {(kokoroDownloadProgress.completedBytes / (1024 * 1024)).toFixed(1)}
                            {' / '}
                            {(kokoroDownloadProgress.totalBytes / (1024 * 1024)).toFixed(1)} MiB
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="voice-setup-step">
                    <span className={`voice-step-number is-${prepareStatus.tone}`} aria-hidden="true">{prepareStatus.tone === 'ready' ? '✓' : '3'}</span>
                    <div className="voice-step-content">
                      <span className="voice-step-title">Prepare the local voice <span className={`voice-step-badge is-${prepareStatus.tone}`}>{prepareStatus.label}</span></span>
                      <p>Prepare after opening VerseAbide.</p>
                      <div className="kokoro-settings-actions">
                        <button className="button button-secondary" type="button" onClick={() => void prepareKokoroModel()} disabled={!activeKokoroVersion || !kokoroRuntimeReady || kokoroAction !== 'idle'}>
                          {kokoroAction === 'preparing' ? 'Preparing local voice…' : 'Prepare local voice'}
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="voice-setup-step">
                    <span className="voice-step-number" aria-hidden="true">4</span>
                    <div className="voice-step-content">
                      <label htmlFor="voice-setup-voice">Kokoro voice</label>
                      <p>Both voices have an American accent.</p>
                      <select
                        id="voice-setup-voice"
                        value={kokoroVoice}
                        onChange={(event) => {
                          if (event.target.value === 'af_heart' || event.target.value === 'am_michael') {
                            chooseKokoroVoice(event.target.value)
                          }
                        }}
                      >
                        <option value="af_heart">Heart (female)</option>
                        <option value="am_michael">Michael (male)</option>
                      </select>
                    </div>
                  </div>
                  <div className="voice-setup-speed">
                    <label htmlFor="voice-setup-speed">Playback speed</label>
                    <select
                      id="voice-setup-speed"
                      value={playbackSpeed}
                      onChange={(event) => {
                        const speed = Number(event.target.value)
                        if (isPlaybackSpeed(speed)) {
                          choosePlaybackSpeed(speed)
                        }
                      }}
                    >
                      {playbackSpeeds.map((speed) => <option key={speed} value={speed}>{speed}×{speed === 1 ? ' (normal)' : ''}</option>)}
                    </select>
                  </div>
                </div>
              </dialog>}
            </div>
            </div>
            <div className={`settings-panel${settingsCategory === 'data' ? ' is-active' : ''}`}>
              <h2 className="settings-section-title">Data &amp; Sync</h2>
              <div className="settings-card">
                <StorageUsage folders={folders} scriptures={scriptures} />
              </div>
            </div>
            <div className={`settings-panel${settingsCategory === 'translations' ? ' is-active' : ''}`}>
              <h2 className="settings-section-title">Translation Usage</h2>
              <TranslationUsage scriptures={scriptures} translationCounts={translationCounts} />
            </div>
            <div className={`settings-panel${settingsCategory === 'about' ? ' is-active' : ''}`}>
              <h2 className="settings-section-title">About</h2>
              <div className="settings-card">
                <button ref={aboutButtonRef} className="settings-row settings-row-link settings-action-button" type="button" aria-haspopup="dialog" aria-expanded={isAboutOpen} onClick={() => setIsAboutOpen(true)}>
                  <span className="settings-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 11v5m0-8h.01" /></svg></span>
                  <span className="settings-action-copy"><strong>About VerseAbide</strong><span>Scripture memory at your own pace.</span></span>
                  <span className="settings-chevron" aria-hidden="true">›</span>
                </button>
                {isAboutOpen && <dialog
                  ref={aboutDialogRef}
                  className="about-dialog"
                  aria-labelledby="about-dialog-title"
                  onCancel={(event) => { event.preventDefault(); closeAbout() }}
                  onKeyDown={(event) => { if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); closeAbout() } }}
                  onClick={(event) => { if (event.target === event.currentTarget) closeAbout() }}
                >
                  <div className="about-dialog-heading">
                    <div><span className="about-dialog-eyebrow">YOUR WORDS. YOUR PACE.</span><h2 id="about-dialog-title">About VerseAbide</h2></div>
                    <button type="button" className="voice-setup-close" aria-label="Close About" onClick={closeAbout}>×</button>
                  </div>
                  <div className="about-dialog-content">
                    <p>VerseAbide helps you collect, listen to, practice, and explore Scripture at your own pace.</p>
                    <h3>How to use VerseAbide</h3>
                    <ul>
                      <li><strong>My Treasures.</strong> Add your own verses or save ESV verses; organize them with folders, tags, and favorites.</li>
                      <li><strong>Study Verses.</strong> Explore the 2027 weekly collection, search and filter by level or type, and listen to individual verses or playlists. Curated collections are coming soon.</li>
                      <li><strong>Listen.</strong> Play verses and folders, shuffle or repeat, adjust playback speed, and choose a device or optional AI voice. Some translations have audio restrictions.</li>
                      <li><strong>Practice.</strong> Recite and record verses, review recordings, and track your recall progress.</li>
                      <li><strong>Reference.</strong> Read Scripture in context and highlight verses in available translations.</li>
                      <li><strong>Settings.</strong> Choose your appearance and listening voice, review translation usage and restrictions, and check estimated device storage.</li>
                    </ul>
                    <div className="about-storage-note">
                      <h3>Your data</h3>
                      <p>Your library and recordings are stored in this browser on this device and do not sync. Clearing browser data can remove them. Practice recordings expire after 30 days.</p>
                    </div>
                    <button className="button button-secondary about-done" type="button" onClick={closeAbout}>Done</button>
                  </div>
                </dialog>}
              </div>
            </div>
            </div>
            </div>
          </section>
        )}
        {pathname !== '/settings' && !destinations.some((destination) => destination.path === pathname) && (
          <section className="destination-page">
            <h1>Page not found</h1>
            <a href="/" onClick={(event) => followDestination(event, '/')}>Go to Home</a>
          </section>
        )}
        {pathname === '/my-verses' && isBrowsingEmptyLibrary && (
        <div className={`workspace is-mobile-${mobileLibraryView}${isFavoritesView ? ' is-favorites' : ''}${activeFolderId || isFavoritesView ? ' is-treasure-album' : ''}`}>
          <aside className="library-panel" aria-label="Your scripture library">
            <div className="library-header">
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">YOUR COLLECTION</p>
                  <h1 className="visually-hidden">My Treasures</h1>
                  <h2>My Treasures <span className="count-pill">{scriptures.length}</span></h2>
                  <p className="library-description">Your collection of verses, organized in folders.</p>
                  <p className="library-count-summary">{scriptures.length} {scriptures.length === 1 ? 'verse' : 'verses'} · {folders.length + 1} {folders.length === 0 ? 'playlist' : 'playlists'}</p>
                  <p className="library-practice-summary">{totalPractices} practice {totalPractices === 1 ? 'session' : 'sessions'}</p>
                </div>
                <button
                  className="add-button"
                  type="button"
                  onClick={() => setIsAdding(true)}
                  aria-label="Add a verse"
                >
                  <svg aria-hidden="true" viewBox="0 0 20 20">
                    <path d="M9 5H5a2 2 0 0 0-2 2v9h5a3 3 0 0 1 3 2V9a4 4 0 0 0-4-4M11 18a3 3 0 0 1 3-2h3v-4M15 3v6M12 6h6" />
                  </svg>
                  Add verse
                </button>
              </div>

              <div className="library-actions">
                <div className="folder-creation">
                  <button
                    ref={folderButtonRef}
                    className="new-folder-button"
                    type="button"
                    aria-haspopup="dialog"
                    onClick={() => {
                      setFolderError('')
                      setIsCreatingFolder(true)
                    }}
                  >
                    <svg aria-hidden="true" viewBox="0 0 20 20">
                      <path d="M2.5 5h5l1.5 2h8.5v8.5H2.5zM10 9v5M7.5 11.5h5" />
                    </svg>
                    Create folder
                  </button>
                </div>
              </div>
            </div>
            <div className="library-mobile-switch" role="group" aria-label="Browse library">
              <button type="button" aria-pressed={mobileLibraryView === 'verses'} onClick={() => {
                setFolderQuery('')
                if (activeFolderId || activeTag) stopPlaylist(true)
                setIsFavoritesView(false)
                setActiveFolderId(null)
                setActiveTag(null)
                setMobileLibraryView('verses')
              }}>
                <svg aria-hidden="true" viewBox="0 0 32 32"><path d="m16 4 12 6-12 6L4 10zM4 16l12 6 12-6M4 22l12 6 12-6" /></svg>
                <span>All verses ({scriptures.length})</span>
              </button>
              <button type="button" aria-pressed={mobileLibraryView !== 'verses'} onClick={() => {
                setMobileLibraryView('playlists')
              }}>
                <svg aria-hidden="true" viewBox="0 0 20 20"><path d="M7 5h10M7 10h10M7 15h10M3 5h.1M3 10h.1M3 15h.1" /></svg>
                Playlists
              </button>
            </div>
            {!isFavoritesView && !activeFolderId && renderLibrarySearch('library-list-search')}
            <div className="library-sidebar">
            <h2 className="library-sidebar-title">Playlists</h2>
            <nav className="folder-list" aria-label="Filter by folder">
              <button
                className={`folder-filter all-verses-filter${!isFavoritesView && activeFolderId === null && activeTag === null ? ' is-active' : ''}`}
                type="button"
                aria-pressed={!isFavoritesView && activeFolderId === null && activeTag === null}
                onClick={() => {
                  stopPlaylist(true)
                  setIsFavoritesView(false)
                  setActiveFolderId(null)
                  setActiveTag(null)
                  setMobileLibraryView('verses')
                }}
              >
                <span className="all-verses-label">
                  <svg className="all-verses-icon" aria-hidden="true" viewBox="0 0 32 32">
                    <path d="m16 4 12 6-12 6L4 10zM4 16l12 6 12-6M4 22l12 6 12-6" />
                  </svg>
                  <span>All verses</span>
                </span>
                <span className="folder-count">
                  {scriptures.length}
                  <span className="all-verses-count-label"> {scriptures.length === 1 ? 'verse' : 'verses'}</span>
                </span>
              </button>
              {(!mobileFolderSearch || 'favorites'.includes(mobileFolderSearch)) && <button className={`folder-filter${isFavoritesView ? ' is-active' : ''}`} type="button" aria-pressed={isFavoritesView} onClick={() => {
                setIsFavoritesView(true)
                setActiveFolderId(null)
                setActiveTag(null)
                setMobileLibraryView('folder')
              }}>
                <span className="folder-label"><FolderIcon name="folder" className="folder-icon" /><span>Favorites</span></span>
                <span className="folder-count">{favoriteVerses.length}</span>
              </button>}
              {folders.filter((folder) => !mobileFolderSearch || folder.name.toLocaleLowerCase().includes(mobileFolderSearch)).map((folder) => {
                const verseCount = scriptures.filter((scripture) => scripture.folderId === folder.id).length
                return (
                  <div className="folder-row" key={folder.id}>
                    <button
                      className={`folder-filter${activeFolderId === folder.id ? ' is-active' : ''}`}
                      type="button"
                      aria-pressed={activeFolderId === folder.id}
                      onClick={() => {
                        stopPlaylist(true)
                        setIsFavoritesView(false)
                        setActiveFolderId(folder.id)
                        setActiveTag(null)
                        setMobileLibraryView('folder')
                        setIsPracticing(false)
                        setIsRevealed(false)
                        const [firstVerse] = applyFolderOrder(
                          scriptures.filter((scripture) => scripture.folderId === folder.id),
                          folder.verseOrder,
                        )
                        if (firstVerse) setSelectedId(firstVerse.id)
                      }}
                    >
                      <span className="folder-label">
                        <FolderIcon name={folder.icon ?? 'folder'} className="folder-icon" />
                        <span>{folder.name}</span>
                      </span>
                      <span className="folder-count">{verseCount}</span>
                    </button>
                    <FolderActions
                      folder={folder}
                      onRename={() => editFolder(folder)}
                      onDelete={() => requestFolderConfirmation(folder)}
                    />
                  </div>
                )
              })}
              {mobileFolderSearch && !'favorites'.includes(mobileFolderSearch) && !folders.some((folder) => folder.name.toLocaleLowerCase().includes(mobileFolderSearch)) && (
                <p className="tag-empty">No folders match.</p>
              )}
            </nav>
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
                        setIsFavoritesView(false)
                        setActiveTag(
                          activeTag?.toLocaleLowerCase() === tag.toLocaleLowerCase()
                            ? null
                            : tag,
                        )
                        setActiveFolderId(null)
                        setMobileLibraryView(activeTag?.toLocaleLowerCase() === tag.toLocaleLowerCase() ? 'verses' : 'folder')
                      }}
                    >
                      <svg className="tag-icon" aria-hidden="true" viewBox="0 0 20 20">
                        <path d="M2.5 3.5h7l8 8-6 6-8-8z" />
                        <circle cx="7" cy="7" r="1" />
                      </svg>
                      #{tag}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="tag-empty">No tags added.</p>
              )}
            </div>
            </div>

            <div ref={libraryContentRef} className={`library-content${activeFolderId ? ' is-folder-selected' : ''}`}>
            {!activeFolderId && !isFavoritesView && (
              <header className="treasure-topics-heading">
                <button type="button" className="treasure-topics-back" onClick={() => {
                  stopPlaylist(true)
                  setIsBrowsingEmptyLibrary(false)
                  setIsFavoritesView(false)
                  setActiveFolderId(null)
                  setActiveTag(null)
                  setQuery('')
                  setMobileLibraryView('verses')
                }}>
                  <span aria-hidden="true">←</span> My Treasures
                </button>
                <h1>All topics</h1>
              </header>
            )}
            {(activeFolderId || isFavoritesView) && <button type="button" className="treasure-album-back" onClick={() => {
              stopPlaylist(true)
              setIsBrowsingEmptyLibrary(false)
              setIsFavoritesView(false)
              setActiveFolderId(null)
              setActiveTag(null)
              setQuery('')
              setMobileLibraryView('verses')
            }}>
              <span aria-hidden="true">←</span> My Treasures
            </button>}
            {(activeFolderId || isFavoritesView) && (
              <header className="treasure-album-header">
                <div className="treasure-album-cover" aria-hidden="true">
                  <FolderIcon name={isFavoritesView ? 'heart' : folderById.get(activeFolderId ?? '')?.icon ?? 'folder'} />
                </div>
                <div className="treasure-album-summary">
                  <p className="eyebrow">{isFavoritesView ? 'YOUR FAVORITES' : 'SCRIPTURE COLLECTION'}</p>
                  <h1>{isFavoritesView ? 'Favorites' : folderById.get(activeFolderId ?? '')?.name ?? 'My collection'}</h1>
                  <p className="treasure-album-description">{isFavoritesView
                    ? 'Verses you have saved from your treasures and weekly collections.'
                    : folderById.get(activeFolderId ?? '')?.description || 'A personal collection of Scripture to keep, listen to, and practice.'}</p>
                  <p className="treasure-album-count">
                    {isFavoritesView ? favoriteVerses.length : filteredScriptures.length} {isFavoritesView
                      ? favoriteVerses.length === 1 ? 'verse' : 'verses'
                      : filteredScriptures.length === 1 ? 'verse' : 'verses'}
                    {' · '}Playlist
                  </p>
                </div>
                <div className="treasure-album-actions" role="group" aria-label="Playlist controls">
                    <button className="treasure-album-play" type="button"
                      disabled={isFavoritesView ? favoriteVerses.length === 0 : filteredScriptures.length === 0}
                      onClick={() => {
                        const name = isFavoritesView ? 'Favorites' : folderById.get(activeFolderId ?? '')?.name
                        if (player.isPlaying && player.source === name) {
                          togglePlaylistPlayback()
                        } else if (isFavoritesView) {
                          const firstFavorite = favoriteVerses[0]
                          if (firstFavorite) playFavorite(firstFavorite)
                        } else if (filteredScriptures[0]) {
                          playFromPlaylist(filteredScriptures[0])
                        }
                      }}>
                      <span aria-hidden="true">{player.isPlaying && !player.isPaused ? 'Ⅱ' : '▶'}</span>
                      {player.isPlaying && player.source === (isFavoritesView ? 'Favorites' : folderById.get(activeFolderId ?? '')?.name)
                        ? player.isPaused ? 'Resume playlist' : 'Pause playlist'
                        : 'Play all'}
                    </button>
                    <button type="button" className="album-mode-button" aria-label="Shuffle album" aria-pressed={player.isShuffle} onClick={toggleShuffle}><ShuffleIcon /></button>
                    <button type="button" className="album-mode-button" aria-label="Repeat album" aria-pressed={player.isLoop} onClick={toggleRepeat}><RepeatIcon /></button>
                    {activeFolderId && (
                      <button className="folder-action-button treasure-album-rename" type="button" onClick={() => {
                        const folder = folderById.get(activeFolderId)
                        if (folder) editFolder(folder)
                      }}>Rename folder</button>
                    )}
                    {activeFolder && (
                      <div className="treasure-album-mobile-menu">
                        <FolderActions
                          folder={activeFolder}
                          onRename={() => editFolder(activeFolder)}
                          onDelete={() => requestFolderConfirmation(activeFolder)}
                          onAddVerse={() => setIsAdding(true)}
                          albumMenu
                        />
                      </div>
                    )}
                    {activeFolderId && <button className="folder-action-button delete-button treasure-album-delete" type="button" onClick={() => {
                      const folder = folderById.get(activeFolderId)
                      if (folder) requestFolderConfirmation(folder)
                    }}>Delete</button>}
                    {!isFavoritesView && <button className="folder-action-button treasure-add-verse" type="button" onClick={() => setIsAdding(true)}>Add verse</button>}
                </div>
              </header>
            )}
            {activeFolderId && renderLibrarySearch('treasure-album-search')}
            <button type="button" className="text-button mobile-folder-back" onClick={() => {
              setMobileLibraryView('playlists')
            }}>
              <span aria-hidden="true">←</span> Back to playlists
            </button>
            {isFavoritesView ? (
              <section className="favorites-view" aria-labelledby="favorites-title">
                <h2 id="favorites-title">Favorites</h2>
                <p>Verses you have saved from your treasures and weekly collections.</p>
                {favoriteVerses.length === 0 ? <p>No favorites yet. Use the heart in the player to add a verse.</p> : (
                  <ul className="favorites-list">
                    {favoriteVerses.map((verse) => {
                      const weekly = isWeeklyPlayerScripture(verse) ? verse : null
                      const favoriteId = weekly ? verse.id : `treasure:${verse.id}`
                      return (
                        <li key={favoriteId} className="favorite-card">
                          <div>
                            <h3>{verse.reference} <span>{verse.translation}</span></h3>
                            {weekly && <p className="favorite-meta">Week {weekly.schedule.week} · {formatScheduleDate(weekly.schedule.date)} · {weekly.schedule.audience}</p>}
                            <p>{verse.text}</p>
                            {weekly && <p className="favorite-attribution"><WeeklyAttribution reference={`${verse.reference}, ${verse.translation}`} /></p>}
                            {!weekly && verse.copyright && <p className="favorite-attribution">{verse.copyright}</p>}
                            {!weekly && isEsvTranslation(verse.translation) && <EsvAttribution className="favorite-attribution" />}
                            {!weekly && verse.isManual && manualAttribution(verse.translation) && <p className="favorite-attribution"><ManualAttribution translation={verse.translation} /></p>}
                          </div>
                          <div className="favorite-actions">
                            <button className="button button-secondary" type="button" onClick={() => playFavorite(verse)}>
                              {player.isPlaying && playingScripture?.id === verse.id && !player.isPaused ? 'Pause' : 'Play'} {verse.reference}
                            </button>
                            <button className="button button-secondary" type="button" onClick={() => toggleFavorite(favoriteId)} aria-label={`Remove ${verse.reference} from favorites`}>Remove</button>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </section>
            ) : <>
            <div className="verse-list-heading">
              <div className="verse-list-heading-title">
                <p className="sidebar-section-title">
                  {activeTag
                    ? `Verses tagged #${activeTag}`
                    : `Verses in ${activeFolderId ? folderById.get(activeFolderId)?.name ?? 'folder' : 'All verses'}`}
                </p>
                <span className="folder-count">{filteredScriptures.length}</span>
              </div>
              <div className="verse-list-heading-actions">
                {activeFolderId && (
                  <>
                    <button type="button" className="folder-mode-icon-button" aria-label="Edit" title="Edit verses"
                      disabled={isDeletingSelected} aria-pressed={folderListMode === 'edit'} onClick={() => {
                        setFolderListMode(folderListMode === 'edit' ? null : 'edit')
                        setSelectedFolderVerseIds(new Set())
                      }}>
                      <svg aria-hidden="true" viewBox="0 0 20 20"><path d="M3 14.5V17h2.5L16 6.5 13.5 4 3 14.5ZM12.5 5l2.5 2.5" /></svg>
                    </button>
                    <button type="button" className="folder-mode-icon-button" title={folderListMode === 'reorder' ? 'Done reordering' : 'Reorder verses'}
                      aria-pressed={folderListMode === 'reorder'} aria-label={folderListMode === 'reorder' ? 'Done reordering' : 'Reorder'} disabled={isDeletingSelected || (filteredScriptures.length < 2 && folderListMode !== 'reorder')} onClick={() => {
                        setFolderListMode(folderListMode === 'reorder' ? null : 'reorder')
                        setSelectedFolderVerseIds(new Set())
                      }}>
                      <svg aria-hidden="true" viewBox="0 0 20 20"><path d="M3 5h9M3 10h9M3 15h9M15 4l2 2-2 2M17 6h-3M15 12l2 2-2 2M17 14h-3" /></svg>
                    </button>
                  </>
                )}
                <div className="library-view-toggle" role="group" aria-label="Verse list layout">
                  <button type="button" aria-label="List view" aria-pressed={libraryView === 'list'} disabled={folderListMode === 'reorder'} onClick={() => setLibraryView('list')}>
                    <svg aria-hidden="true" viewBox="0 0 20 20"><path d="M7 5h10M7 10h10M7 15h10M3 5h.1M3 10h.1M3 15h.1" /></svg>
                  </button>
                  <button type="button" aria-label="Grid view" aria-pressed={libraryView === 'grid'} disabled={folderListMode === 'reorder'} onClick={() => setLibraryView('grid')}>
                    <svg aria-hidden="true" viewBox="0 0 20 20"><rect x="3" y="3" width="5" height="5" /><rect x="12" y="3" width="5" height="5" /><rect x="3" y="12" width="5" height="5" /><rect x="12" y="12" width="5" height="5" /></svg>
                  </button>
                </div>
              </div>
            </div>
            {activeFolderId && folderListMode !== null && (
              <div className="folder-list-tools">
                    {folderListMode === 'edit' && (
                      <div className="folder-selection-tools">
                        <label>
                          <input type="checkbox" checked={filteredScriptures.length > 0 && filteredScriptures.every((scripture) => selectedFolderVerseIds.has(scripture.id))}
                            disabled={isDeletingSelected || !filteredScriptures.length} onChange={(event) => {
                              setSelectedFolderVerseIds(event.target.checked ? new Set(filteredScriptures.map((scripture) => scripture.id)) : new Set())
                            }} />
                          Select all
                        </label>
                        <button type="button" className="text-button delete-button" disabled={isDeletingSelected || !selectedFolderVerseIds.size} onClick={requestBulkDeletion}>
                          Delete selected ({selectedFolderVerseIds.size})
                        </button>
                      </div>
                    )}
                    {folderListMode === 'reorder' && <p className="folder-reorder-hint">Drag the handles or use the up and down arrow keys.</p>}
              </div>
            )}
            <div
              className={`verse-list${libraryView === 'grid' && folderListMode !== 'reorder' ? ' is-grid' : ''}${folderListMode === 'reorder' ? ' is-folder-reordering' : ''}${folderListReorder.draftIds ? ' is-dragging' : ''}`}
              role="region"
              aria-label="Verse list"
              ref={folderListMode === 'reorder' ? folderListReorder.listRef : undefined}
              onPointerMove={folderListMode === 'reorder' ? folderListReorder.dragOver : undefined}
              onPointerUp={folderListMode === 'reorder' ? folderListReorder.endDrag : undefined}
              onPointerCancel={folderListMode === 'reorder' ? folderListReorder.endDrag : undefined}
              onScroll={() => {
                if (folderListReorder.dragPointerRef.current) folderListReorder.updateDrag(folderListReorder.dragPointerRef.current.y)
              }}
            >
              {(folderListMode === 'reorder' ? folderListReorder.displayed : filteredScriptures).map((scripture, index) => {
                const manualTag = scripture.isManual ? manualTranslationTag(scripture.translation) : undefined
                const verseDetails = (
                  <>
                    <span className="list-item-topline">
                      <span className="list-reference" id={`library-reference-${index}`}>{scripture.reference}</span>
                      <span className="list-translation">{scripture.translation}</span>
                    </span>
                    <span className="list-preview">{scripture.text}{manualTag && manualTag !== 'NET' && ` (${manualTag})`}</span>
                    {scripture.tags.length > 0 && (
                      <span className="list-tags">
                        {scripture.tags.slice(0, 3).map((tag) => `#${tag}`).join('  ')}
                      </span>
                    )}
                  </>
                )
                return (
                  <div className={`verse-list-entry${folderListReorder.dragId === scripture.id ? ' is-drag-source' : ''}`} data-track-id={scripture.id} key={scripture.id}>
                    {folderListMode === 'reorder' ? (
                      <button className="playlist-track-handle folder-list-handle" type="button" data-handle-id={scripture.id}
                        aria-label={`Reorder ${scripture.reference}`} title="Drag to reorder, or use the up and down arrow keys"
                        onPointerDown={(event) => folderListReorder.startDrag(event, scripture.id)}
                        onKeyDown={(event) => folderListReorder.keyboardMove(event, scripture.id)}>
                        <svg aria-hidden="true" viewBox="0 0 20 20"><circle cx="7" cy="5" r="1.4" /><circle cx="13" cy="5" r="1.4" /><circle cx="7" cy="10" r="1.4" /><circle cx="13" cy="10" r="1.4" /><circle cx="7" cy="15" r="1.4" /><circle cx="13" cy="15" r="1.4" /></svg>
                      </button>
                    ) : folderListMode !== 'edit' && <button
                      className="verse-list-play"
                      type="button"
                      aria-label={player.isPlaying && playingScripture?.id === scripture.id && !player.isPaused ? 'Pause verse' : 'Play verse'}
                      aria-describedby={`library-reference-${index}`}
                      onClick={() => playFromPlaylist(scripture)}
                    >
                      {player.isPlaying && playingScripture?.id === scripture.id && !player.isPaused ? 'Ⅱ' : '▶'}
                    </button>}
                    {folderListMode === 'edit' ? (
                      <label className="verse-list-item folder-select-item">
                        <input type="checkbox" className="folder-select-checkbox" aria-label={`Select ${scripture.reference}`}
                          checked={selectedFolderVerseIds.has(scripture.id)} disabled={isDeletingSelected} onChange={(event) => {
                            const checked = event.target.checked
                            setSelectedFolderVerseIds((current) => {
                              const next = new Set(current)
                              if (checked) next.add(scripture.id)
                              else next.delete(scripture.id)
                              return next
                            })
                          }} />
                        {verseDetails}
                      </label>
                    ) : isMobileLibrary ? (
                      <div className="verse-list-item">{verseDetails}</div>
                    ) : (
                      <button
                        className={`verse-list-item${selectedScripture?.id === scripture.id ? ' is-selected' : ''}`}
                        type="button"
                        onClick={() => {
                          selectScripture(scripture)
                        }}
                      >
                        {verseDetails}
                      </button>
                    )}
                    {manualTag === 'NET' && (
                      <span className="list-net-attribution"><ManualTranslationTag translation={scripture.translation} /></span>
                    )}
                    {folderListMode !== 'edit' && <VerseOptions
                      scripture={scripture}
                      folders={folderChoices}
                      label="Verse options"
                      describedBy={`library-reference-${index}`}
                      className="verse-list-options"
                      onEdit={() => {
                        verseEditOpenerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
                        setLibraryEditingId(scripture.id)
                      }}
                      onMove={(folder) => folder === null ? requestVerseConfirmation('remove-folder', scripture) : moveScriptureToChoice(scripture, folder)}
                      onDelete={() => requestVerseConfirmation('delete', scripture)}
                      onNotice={setLibraryNotice}
                    />}
                  </div>
                )
              })}
              {filteredScriptures.length === 0 && (
                <p className="empty-list">{activeFolderId && !query.trim()
                  ? 'This playlist is ready for verses. Add them whenever you are ready.'
                  : 'No verses match this view.'}</p>
              )}
            </div>
            {folderListMode === 'reorder' && folderListReorder.notice && <p className="playlist-notice" role="status">{folderListReorder.notice}</p>}
            {libraryNotice && <div className="library-notice" role="status"><span>{libraryNotice.text}</span><button type="button" aria-label="Dismiss notification" onClick={() => setLibraryNotice('')}>×</button></div>}
            <p className="local-note">
              <span aria-hidden="true">⌂</span> Saved privately on this device
            </p>
            </>}
            </div>
          </aside>

          {!isFavoritesView && <section className="study-panel" aria-label="Verse study">
            {selectedScripture ? (
              <>
                <div className="study-topline">
                  <span className="section-label">YOUR VERSE</span>
                  <div className="study-tools">
                    <button
                      ref={organizeButtonRef}
                      className="text-button"
                      type="button"
                      onClick={() => setOrganizingScripture(selectedScripture)}
                      aria-haspopup="dialog"
                      aria-expanded={Boolean(organizingScripture)}
                    >
                      Organize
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
                          setMobileLibraryView('folder')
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
                      : <>{selectedScripture.text}{selectedScripture.isManual && <ManualTranslationTag translation={selectedScripture.translation} />}</>}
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
                {isEsvTranslation(selectedScripture.translation) && (
                  <EsvAttribution className="verse-copyright" />
                )}
                {selectedScripture.isManual && manualAttribution(selectedScripture.translation) && (
                  <p className="verse-copyright"><ManualAttribution translation={selectedScripture.translation} /></p>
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
                <p>Choose an ESV verse or add your own verse to begin listening and practicing.</p>
                <button className="button button-primary" type="button" onClick={() => setIsAdding(true)}>
                  Add your first verse <span aria-hidden="true">→</span>
                </button>
              </div>
            )}
          </section>}
        </div>
        )}
        </div>
      </main>
      {hasPlayer && playerScripture && (
        <section
          className={`bottom-player${playerScripture.audioId ? ' has-recording' : ''}`}
          aria-label="Verse playlist player"
          aria-hidden={isPlayerOpen}
          onClick={() => setIsPlayerOpen(true)}
        >
          <button
            className="bottom-player-track"
            type="button"
            aria-label={`Open player for ${playerScripture.reference}${playingWeeklyScripture ? `, ${playingWeeklyScripture.schedule.audience}, ${formatScheduleDate(playingWeeklyScripture.schedule.date)}` : ''}`}
            aria-describedby={kokoroNeedsSetup ? 'bottom-player-status kokoro-dock-warning' : 'bottom-player-status'}
            aria-haspopup="dialog"
            onPointerDown={(event) => startPlayerGesture(event, 'open')}
          >
            <svg className="bottom-player-chevron" aria-hidden="true" viewBox="0 0 24 24"><path d="m6 15 6-6 6 6" /></svg>
            <span className="bottom-player-track-copy">
              <span className="bottom-player-now-playing" id="bottom-player-status">
                <span>{isPreparingVerseAudio ? 'Preparing verse audio…' : player.isPlaying
                  ? (player.isPaused ? 'Playback paused' : 'Now playing')
                  : isSpeaking && activeSpeechRef.current?.scripture.id === playerScripture.id
                    ? 'Now playing'
                    : 'Ready to play'}</span>
                <span className="bottom-player-mobile-details"> · {playerScripture.translation}</span>
              </span>
              <span className="playlist-title">{playerScripture.reference}</span>
              <span className="desktop-player-translation">{playerScripture.translation}</span>
              {kokoroNeedsSetup && <span className="kokoro-dock-warning" id="kokoro-dock-warning">AI voice not ready</span>}
              {playingWeeklyScripture && (
                <span className="weekly-player-meta">{playingWeeklyScripture.schedule.audience} · {formatScheduleDate(playingWeeklyScripture.schedule.date)}</span>
              )}
            </span>
          </button>
          {!isPlayerOpen && (
            <p className="visually-hidden">
              {player.isPlaying
                ? `Playing ${player.source}`
                : activeFolderId
                  ? `Ready to play ${folderById.get(activeFolderId)?.name ?? 'folder'}`
                  : activeTag
                    ? `Ready to play #${activeTag}`
                    : 'Ready to play this collection'}
            </p>
          )}
          <div className="bottom-player-controls" onClick={(event) => event.stopPropagation()}>
            {renderPlayerControls(false)}
          </div>
          {!isPlayerOpen && showVolumeControl && isMobileLibrary && (
            <div className="tablet-player-volume" onClick={(event) => event.stopPropagation()}>
              {renderVolumeControl('player-volume')}
            </div>
          )}
          {!isPlayerOpen && (
            <div className="desktop-player-settings" onClick={(event) => event.stopPropagation()}>
              {playerScripture.audioId && activeRecording && (
                <span className="desktop-player-time" aria-label="Recording playback time">
                  {`${formatTime(activeRecording.currentTime)} / ${activeRecording.duration === null ? '--:--' : formatTime(activeRecording.duration)}`}
                </span>
              )}
              {showVolumeControl && !isMobileLibrary && renderVolumeControl('player-volume')}
              <label className="desktop-player-count">
                <span className="visually-hidden">Plays per verse</span>
                <RepeatIcon />
                <select
                  value={versePlayCount}
                  title="Plays per verse"
                  onChange={(event) => changeVersePlayCount(Number(event.target.value))}
                >
                  {versePlayCounts.map((count) => (
                    <option key={count} value={count}>{count} {count === 1 ? 'play' : 'plays'}</option>
                  ))}
                </select>
              </label>
              <div className="desktop-player-voice">
                <svg aria-hidden="true" viewBox="0 0 24 24">
                  <path d="M4 10v4h4l5 4V6l-5 4H4zm12-1a4 4 0 0 1 0 6m2-9a8 8 0 0 1 0 12" />
                </svg>
                <VoiceSelector
                  id="dock-voice"
                  label="Player voice"
                  hint="next listen"
                  availableVoices={availableVoices}
                  selectedVoiceURI={selectedVoiceURI}
                  disabled={!('speechSynthesis' in window)}
                  onChange={chooseVoice}
                  onRefresh={updateVoices}
                  compact
                />
              </div>
            </div>
          )}
          {!isPlayerOpen && (
            <p className="visually-hidden" role="status" aria-live={isPlayerOpen ? 'off' : 'polite'}>
              {isPreparingVerseAudio ? 'Preparing verse audio…' : player.isPlaying
                ? player.isPaused
                  ? 'Paused'
                  : `Verse ${player.index + 1} of ${player.scriptureIds.length}`
                : 'Ready'}
            </p>
          )}
          {audioMessage && !isPlayerOpen && <p className="bottom-player-message" role="status">{audioMessage}</p>}
        </section>
      )}
      {isPlayerOpen && hasPlayer && playerScripture && (
        <dialog
          ref={playerDialogRef}
          className={`expanded-player${isPlayerMaximized ? ' is-maximized' : ''}${activeCollection ? ' is-collection-player' : ''}`}
          aria-labelledby="expanded-player-title"
          onCancel={(event) => {
            event.preventDefault()
            closePlayerDialog()
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) closePlayerDialog()
          }}
        >
          <header className="expanded-player-header" onPointerDown={(event) => startPlayerGesture(event, 'close')}>
            <span className="expanded-player-drag-handle" aria-hidden="true" />
            <button
              className="expanded-player-close"
              type="button"
              aria-label="Close player"
              onClick={closePlayerDialog}
              autoFocus
            >
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d="m5 9 7 7 7-7" />
              </svg>
            </button>
            <div>
              <h2 id="expanded-player-title">Verse Player</h2>
              <p>{activeCollection || playingScripture?.id.startsWith('weekly:') || playingScripture?.id.startsWith('home:') ? player.source : folderById.get(playerScripture.folderId ?? '')?.name ?? 'No folder'}</p>
            </div>
            <button
              className="player-settings-trigger"
              type="button"
              aria-label="Player settings"
              aria-haspopup="dialog"
              aria-expanded={isPlayerSettingsOpen}
              onClick={(event) => {
                playerSettingsOpenerRef.current = event.currentTarget
                setPlayerSettingsOrigin('player')
                setIsPlayerSettingsOpen(true)
              }}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
            </button>
            <div className="expanded-player-window-actions">
              <button type="button" aria-label="Minimize player" onClick={closePlayerDialog}>
                <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 12h14" /></svg>
              </button>
              {!activeCollection && <button
                type="button"
                aria-label={isPlayerMaximized ? 'Restore player size' : 'Expand player'}
                aria-pressed={isPlayerMaximized}
                onClick={() => setIsPlayerMaximized((value) => !value)}
              >
                <svg aria-hidden="true" viewBox="0 0 24 24"><path d={isPlayerMaximized ? 'M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5' : 'M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5'} /></svg>
              </button>}
            </div>
          </header>
          <div className="expanded-player-body">
            <div className="expanded-verse-column">
              <div className="expanded-card-swipe-area">
              <div
                className="expanded-verse-card"
                onTouchStart={(event) => {
                  if (activeCollection) return
                  playerCardAnimationRef.current?.cancel()
                  playerCardAnimationRef.current = null
                  event.currentTarget.classList.remove('is-settling')
                  event.currentTarget.style.transform = ''
                  if (event.touches.length !== 1 || (event.target instanceof Element && event.target.closest('a, button, input, select, textarea'))) {
                    playerCardTouchRef.current = null
                    return
                  }
                  const touch = event.touches[0]
                  playerCardTouchRef.current = { x: touch.clientX, y: touch.clientY, axis: 'pending' }
                }}
                onTouchMove={(event) => {
                  const start = playerCardTouchRef.current
                  if (!start) return
                  if (event.touches.length !== 1) {
                    playerCardTouchRef.current = null
                    settlePlayerCard(event.currentTarget)
                    return
                  }
                  const dx = event.touches[0].clientX - start.x
                  const dy = event.touches[0].clientY - start.y
                  if (start.axis === 'pending' && Math.max(Math.abs(dx), Math.abs(dy)) >= 8) {
                    start.axis = Math.abs(dx) > Math.abs(dy) ? 'horizontal' : 'vertical'
                  }
                  if (start.axis !== 'horizontal') return
                  const width = event.currentTarget.getBoundingClientRect().width
                  const distance = width ? Math.max(-width, Math.min(width, dx)) : dx
                  const direction = dx < 0 ? 1 : -1
                  event.currentTarget.style.transform = `translateX(${canAdvancePlaylist(swipeQueueState(), direction) ? distance : distance * 0.25}px)`
                }}
                onTouchEnd={(event) => {
                  const start = playerCardTouchRef.current
                  playerCardTouchRef.current = null
                  if (!start) return
                  if (event.touches.length !== 0 || event.changedTouches.length !== 1 || start.axis === 'vertical') {
                    settlePlayerCard(event.currentTarget)
                    return
                  }
                  const touch = event.changedTouches[0]
                  const dx = touch.clientX - start.x
                  const dy = touch.clientY - start.y
                  if (Math.abs(dx) < 45 || Math.abs(dx) <= Math.abs(dy)) {
                    settlePlayerCard(event.currentTarget)
                    return
                  }
                  const direction = dx < 0 ? 1 : -1
                  if (canAdvancePlaylist(swipeQueueState(), direction)) finishPlayerCardSwipe(event.currentTarget, direction)
                  else settlePlayerCard(event.currentTarget)
                }}
                onTouchCancel={(event) => {
                  playerCardTouchRef.current = null
                  settlePlayerCard(event.currentTarget)
                }}
              >
                {activeCollection ? (
                  <CollectionReading key={activeCollection.id} collection={activeCollection} activeId={collectionSpokenId} isMaximized={isPlayerMaximized} isMobile={isMobileLibrary} onToggleMaximized={() => setIsPlayerMaximized((value) => !value)} onPlayVerse={playCollectionVerse} />
                ) : (
                  <>
                    <p className="expanded-card-reference">{playerScripture.reference}</p>
                    <div className="expanded-card-ornament" aria-hidden="true">
                      <span /><FolderIcon name="cross" /><span />
                    </div>
                    <p className="expanded-verse-text">
                      {isPracticing && !isRevealed && selectedScripture?.id === playerScripture.id
                        ? 'Take a breath. Say the verse from memory.'
                        : playerScripture.text}
                    </p>
                    <span className="expanded-translation">
                      {!playingWeeklyScripture && playerScripture.isManual && manualTranslationTag(playerScripture.translation) === 'NET'
                        ? <ManualTranslationTag translation={playerScripture.translation} bracketed={false} />
                        : playerScripture.translation}
                    </span>
                  </>
                )}
              </div>
              </div>
              {playerScripture.copyright && (
                <p className="expanded-copyright">
                  Scripture text provided by API.Bible. {playerScripture.copyright}
                </p>
              )}
              {isEsvTranslation(playerScripture.translation) && (
                <EsvAttribution className="expanded-copyright" />
              )}
              {activeCollection && (
                <p className="expanded-copyright"><WeeklyAttribution reference={`${activeCollection.passage?.reference}, NASB`} /></p>
              )}
              {(playingWeeklyScripture || playerScripture.id.startsWith('home:')) && weeklyAttribution(`${playerScripture.reference}, ${playerScripture.translation}`) && (
                <p className="expanded-copyright"><WeeklyAttribution reference={`${playerScripture.reference}, ${playerScripture.translation}`} /></p>
              )}
              {!playingWeeklyScripture && !playerScripture.id.startsWith('home:') && playerScripture.isManual && manualAttribution(playerScripture.translation) && (
                <p className="expanded-copyright"><ManualAttribution translation={playerScripture.translation} /></p>
              )}
            </div>
            <div className="expanded-player-panel">
              <div className="expanded-track-info">
                <div className="expanded-track-copy">
                  <h3>{playerScripture.reference}</h3>
                  <p>{playerScripture.translation}</p>
                  {playingWeeklyScripture && (
                    <p>{playingWeeklyScripture.schedule.audience} · {formatScheduleDate(playingWeeklyScripture.schedule.date)}</p>
                  )}
                </div>
                {!activeCollection && <button type="button" className="expanded-reference-link" onClick={() => openPlayerReference(playerScripture)}>
                  <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 7c-2-2-5-3-9-2v13c4-1 7 0 9 2m0-13c2-2 5-3 9-2v13c-4-1-7 0-9 2m0-13v13" /></svg>
                  Go to reference
                </button>}
                {!activeCollection && !playerScripture.id.startsWith('home:') && <button type="button" className="player-favorite" aria-label={favoriteIds.includes(playerFavoriteId) ? 'Remove from Favorites' : 'Add to Favorites'} aria-pressed={favoriteIds.includes(playerFavoriteId)} onClick={() => toggleFavorite(playerFavoriteId)}>
                  <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 20 4 12C-1 7 6 1 12 7c6-6 13 0 8 5z" /></svg>
                </button>}
              </div>
              <div className="expanded-player-options">
                <div className="expanded-settings">
                  <VoiceSelector
                    id="audio-voice"
                    label="Voice for listening"
                    hint="next listen"
                    availableVoices={availableVoices}
                    selectedVoiceURI={selectedVoiceURI}
                    disabled={!('speechSynthesis' in window)}
                    onChange={chooseVoice}
                    onRefresh={updateVoices}
                    compact
                    showCompactHelp
                  />
                </div>
                <div className="expanded-count">
                  <label className="expanded-count-select">
                    <span className="visually-hidden">Plays per verse</span>
                    <RepeatIcon />
                    <select
                      value={versePlayCount}
                      aria-describedby="verse-play-count-hint"
                      onChange={(event) => changeVersePlayCount(Number(event.target.value))}
                    >
                      {versePlayCounts.map((count) => (
                        <option key={count} value={count}>{count} {count === 1 ? 'play' : 'plays'}</option>
                      ))}
                    </select>
                    <svg className="expanded-count-chevron" aria-hidden="true" viewBox="0 0 24 24">
                      <path d="m7 10 5 5 5-5" />
                    </svg>
                  </label>
                </div>
              </div>
              <p className="expanded-count-hint" id="verse-play-count-hint">Plays each verse before moving on</p>
              {renderPlayerControls(true)}
              {showVolumeControl && (
                <>
                  {renderVolumeControl('player-volume expanded-player-volume')}
                  <p className="expanded-volume-hint">
                    Device voice volume changes apply to the next verse.
                    {isTablet && ' Some tablet browsers require the device volume controls.'}
                  </p>
                </>
              )}
              <p className="expanded-status" role="status" aria-live={isPlayerSettingsOpen ? 'off' : 'polite'}>
                {isPreparingVerseAudio ? 'Preparing verse audio…' : player.isPlaying
                  ? player.isPaused
                    ? 'Paused'
                    : activeCollection?.passage
                      ? playerScripture.id.endsWith(':amen') ? 'Closing' : `Verse ${player.index + 1} of ${activeCollection.passage.verses.length}`
                      : `Verse ${player.index + 1} of ${player.scriptureIds.length}`
                  : 'Ready'}
              </p>
              {kokoroNeedsSetup && <p className="kokoro-player-warning" role="status" aria-live={isPlayerSettingsOpen ? 'off' : 'polite'}>{kokoroSetupWarning}</p>}
              {audioMessage && <p className="expanded-audio-error" role="status">{audioMessage}</p>}
              {storageMessage && <p className="expanded-audio-error" role="status">{storageMessage}</p>}
              {!activeCollection && <PlayerQueue
                key={playerScripture.id}
                items={queueItems}
                startNumber={queueIndex + 2}
                onReorder={reorderQueue}
              />}
            </div>
          </div>
        </dialog>
      )}
      {isPlayerSettingsOpen && <dialog
            ref={playerSettingsDialogRef}
            className={`player-settings-dialog${playerSettingsOrigin === 'settings' ? ' is-settings-entry' : ''}`}
            aria-labelledby="player-settings-title"
            onCancel={(event) => { event.preventDefault(); closePlayerSettings() }}
            onKeyDown={(event) => { if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); closePlayerSettings() } }}
            onClick={(event) => { if (event.target === event.currentTarget) closePlayerSettings() }}
          >
            <div className="player-settings-heading">
              <span className="player-settings-handle" aria-hidden="true" />
              <h2 id="player-settings-title">Player Settings</h2>
              <button type="button" className="player-settings-close" data-player-settings-close aria-label="Close player settings" onClick={() => closePlayerSettings()}>×</button>
            </div>
            <div className="player-settings-content">
              <div className="player-settings-links">
                {playerSettingsOrigin === 'player' && playerScripture && !activeCollection && <button type="button" onClick={() => {
                  if (parseReference(playerScripture.reference)) closePlayerSettings(() => openPlayerReference(playerScripture))
                  else openPlayerReference(playerScripture)
                }}>
                  <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 7c-2-2-5-3-9-2v13c4-1 7 0 9 2m0-13c2-2 5-3 9-2v13c-4-1-7 0-9 2m0-13v13" /></svg>
                  Go to reference <span aria-hidden="true">›</span>
                </button>}
                {playerSettingsOrigin === 'player' && playerScripture && !activeCollection && !playerScripture.id.startsWith('home:') && <button type="button" onClick={() => toggleFavorite(playerFavoriteId)} aria-pressed={favoriteIds.includes(playerFavoriteId)}>
                  <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 20 4 12C-1 7 6 1 12 7c6-6 13 0 8 5z" /></svg>
                  {favoriteIds.includes(playerFavoriteId) ? 'Remove from Favorites' : 'Add to Favorites'} <span aria-hidden="true">›</span>
                </button>}
                <button type="button" onClick={() => {
                  closePlayerSettings(openAiVoiceSetupFromPlayer)
                }}>
                  <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 10v4h4l5 4V6l-5 4H4zm12-1a4 4 0 0 1 0 6m2-9a8 8 0 0 1 0 12" /></svg>
                  AI voice setup <span aria-hidden="true">›</span>
                </button>
              </div>
              {playerSettingsOrigin === 'player' && !activeCollection && <p className="player-settings-favorites-hint">Find favorites in My Treasures playlists and Practice.</p>}
              {kokoroNeedsSetup && <p className="kokoro-settings-warning" role="status">{kokoroSetupWarning}</p>}
              <div className="player-settings-row player-settings-voice-row">
                <div><h3><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 10v4h4l5 4V6l-5 4H4zm12-1a4 4 0 0 1 0 6m2-9a8 8 0 0 1 0 12" /></svg>Voice</h3><p>{speechEngine === 'kokoro' ? 'Device voice is used as a fallback for Kokoro.' : 'Changes apply on the next listen.'}</p></div>
                <VoiceSelector id="player-settings-voice" label="Player settings voice" hint="next listen"
                  availableVoices={availableVoices} selectedVoiceURI={selectedVoiceURI}
                  disabled={!('speechSynthesis' in window)} onChange={chooseVoice} onRefresh={updateVoices} compact showCompactHelp />
              </div>
              <div className="player-settings-speed">
                <label htmlFor="player-settings-speed"><span><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 18a9 9 0 1 1 16 0M12 12l4-4M12 4v2M5 10l2 1m12-1-2 1" /><circle cx="12" cy="13" r="1" /></svg>Playback Speed</span><strong>{playbackSpeed}×</strong></label>
                <input id="player-settings-speed" type="range" min="0.5" max="2" step="0.25" value={playbackSpeed}
                  aria-valuetext={`${playbackSpeed} times`}
                  onChange={(event) => { const speed = Number(event.target.value); if (isPlaybackSpeed(speed)) choosePlaybackSpeed(speed) }} />
                <div aria-hidden="true"><span>0.5×</span><span>1×</span><span>1.5×</span><span>2×</span></div>
              </div>
              <div className="player-settings-row">
                <div><h3><RepeatIcon />Play Count</h3><p>How many times to play each verse</p></div>
                <label>
                  <span className="visually-hidden">Player settings plays per verse</span>
                  <select value={versePlayCount} onChange={(event) => changeVersePlayCount(Number(event.target.value))}>
                    {versePlayCounts.map((count) => <option key={count} value={count}>{count} {count === 1 ? 'play' : 'plays'}</option>)}
                  </select>
                </label>
              </div>
              {audioMessage && <p className="player-settings-message" role="status">{audioMessage}</p>}
              {storageMessage && <p className="player-settings-message" role="status">{storageMessage}</p>}
              {isPreparingVerseAudio && <p className="player-settings-message" role="status">Preparing verse audio…</p>}
            </div>
          </dialog>}
      {organizingScripture && (
        <OrganizeScriptureForm
          scripture={organizingScripture}
          folders={folders}
          onSave={saveOrganization}
          onCancel={() => {
            setOrganizingScripture(null)
            organizeButtonRef.current?.focus()
          }}
        />
      )}
      {editingScripture && (
        <VerseEditForm
          scripture={editingScripture}
          onSave={(reference, translation, text) => updateManualScripture(editingScripture, reference, translation, text)}
          onClose={() => {
            setLibraryEditingId(null)
            verseEditOpenerRef.current?.focus()
            verseEditOpenerRef.current = null
          }}
          onNotice={setLibraryNotice}
        />
      )}
      {editingFolder && (
        <FolderDetailsDialog
          folder={editingFolder}
          onSave={(name, description) => renameFolder(editingFolder, name, description)}
          onClose={() => {
            setEditingFolder(null)
            folderEditOpenerRef.current?.focus()
            folderEditOpenerRef.current = null
          }}
        />
      )}
      {verseConfirmation && (
        <dialog
          ref={confirmationDialogRef}
          className="verse-confirmation-dialog"
          aria-labelledby="verse-confirmation-title"
          aria-describedby="verse-confirmation-description"
          onCancel={(event) => {
            event.preventDefault()
            closeVerseConfirmation()
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) closeVerseConfirmation()
          }}
        >
          <h2 id="verse-confirmation-title">
            {verseConfirmation.action === 'remove-folder'
              ? 'Remove from folder?'
              : verseConfirmation.action === 'delete-folder'
                ? 'Delete playlist?'
                : verseConfirmation.action === 'delete-selected'
                ? 'Delete selected verses?'
                : 'Delete verse?'}
          </h2>
          <p id="verse-confirmation-description">
            {verseConfirmation.action === 'delete-folder'
              ? folderDeletionWarning(verseConfirmation.folder)
              : verseConfirmation.action === 'remove-folder'
              ? `Remove ${verseConfirmation.scripture.reference} from this folder? It will remain in All verses.`
              : verseConfirmation.action === 'delete-selected'
              ? `Permanently delete ${verseConfirmation.scriptures.length} selected ${verseConfirmation.scriptures.length === 1 ? 'verse' : 'verses'} from My Treasures, including their uploaded audio and practice history? This cannot be undone.`
              : `Delete ${verseConfirmation.scripture.reference} from your library? This permanently removes the verse${verseConfirmation.scripture.audioId ? ', its uploaded audio recording,' : ''} and its practice history. This cannot be undone.`}
          </p>
          <div className="verse-confirmation-actions">
            <button className="button button-secondary" type="button" data-confirm-cancel onClick={closeVerseConfirmation}>
              Cancel
            </button>
            <button className="button verse-confirmation-danger" type="button" onClick={confirmVerseAction}>
              {verseConfirmation.action === 'remove-folder'
                ? 'Remove from folder'
                : verseConfirmation.action === 'delete-folder'
                  ? 'Delete playlist'
                  : verseConfirmation.action === 'delete-selected'
                    ? 'Delete selected verses'
                  : 'Delete verse'}
            </button>
          </div>
        </dialog>
      )}
      {isCreatingFolder && (
        <dialog
          ref={folderDialogRef}
          className="folder-dialog"
          aria-labelledby="folder-dialog-title"
          onCancel={(event) => {
            event.preventDefault()
            closeFolderDialog()
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) closeFolderDialog()
          }}
        >
          <NewFolderForm error={folderError} onCreate={createFolder} onCancel={closeFolderDialog} />
        </dialog>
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
            <svg className="add-dialog-close-icon" aria-hidden="true" viewBox="0 0 20 20">
              <path d="m5 5 10 10M15 5 5 15" />
            </svg>
            <svg className="add-dialog-back-icon" aria-hidden="true" viewBox="0 0 20 20">
              <path d="M17 10H4m6-6-6 6 6 6" />
            </svg>
          </button>
          <AddScriptureForm
            folders={folders}
            defaultFolderId={activeFolderId}
            isMobile={isMobileLibrary || window.matchMedia('(pointer: coarse)').matches}
            availableVoices={availableVoices}
            selectedVoiceURI={selectedVoiceURI}
            voiceSelectionDisabled={!('speechSynthesis' in window)}
            speechEngine={speechEngine}
            kokoroVoice={kokoroVoice}
            kokoroRuntime={kokoroRuntimeRef.current}
            playbackSpeed={playbackSpeed}
            playbackVolume={playbackVolume}
            onStartPreview={stopPlaylist}
            onChooseVoice={chooseVoice}
            onRefreshVoices={updateVoices}
            onAdd={addScripture}
            onCancel={closeAddDialog}
          />
        </dialog>
      )}
      {aiVoiceFact && (
        <AiVoiceFactDialog fact={aiVoiceFact} onSetup={openAiVoiceSetupFromPrompt} onDismiss={() => setAiVoiceFact(null)} />
      )}
      {isAiVoiceReadyOpen && (
        <AiVoiceReadyDialog onDismiss={() => {
          setIsAiVoiceReadyOpen(false)
          document.querySelector<HTMLAnchorElement>('a[aria-label="VerseAbide home"]')?.focus()
        }} />
      )}
      <footer className="page-footer">
        <span>YOUR WORDS. YOUR PACE.</span>
        <span>© {new Date().getFullYear()} VerseAbide. All rights reserved.</span>
      </footer>
    </div>
  )
}

type AddScriptureFormProps = {
  folders: ScriptureFolder[]
  defaultFolderId: string | null
  isMobile: boolean
  availableVoices: SpeechSynthesisVoice[]
  selectedVoiceURI: string
  voiceSelectionDisabled: boolean
  speechEngine: SpeechEngine
  kokoroVoice: KokoroVoice
  kokoroRuntime: KokoroAppRuntime | null
  playbackSpeed: number
  playbackVolume: number
  onStartPreview: () => void
  onChooseVoice: (voiceURI: string) => void
  onRefreshVoices: () => void
  onAdd: (
    reference: string,
    translation: string,
    text: string,
    folderId: string | null,
    tags: string[],
    audioFile: File | null,
    copyright?: string,
    isManual?: boolean,
  ) => Promise<void>
  onCancel: () => void
}

function AddScriptureForm({
  folders,
  defaultFolderId,
  isMobile,
  availableVoices,
  selectedVoiceURI,
  voiceSelectionDisabled,
  speechEngine,
  kokoroVoice,
  kokoroRuntime,
  playbackSpeed,
  playbackVolume,
  onStartPreview,
  onChooseVoice,
  onRefreshVoices,
  onAdd,
  onCancel,
}: AddScriptureFormProps) {
  const [entryMode, setEntryMode] = useState<'bible' | 'manual'>('bible')
  const [manualStep, setManualStep] = useState<'entry' | 'review'>('entry')
  const [reference, setReference] = useState('')
  const [bibleStep, setBibleStep] = useState<'book' | 'chapter' | 'verse' | 'review'>('book')
  const [bookQuery, setBookQuery] = useState('')
  const [testamentFilter, setTestamentFilter] = useState<'All' | 'Old Testament' | 'New Testament'>('All')
  const [bookView, setBookView] = useState<'grid' | 'list'>('grid')
  const [collapsedBookGroups, setCollapsedBookGroups] = useState<Set<string>>(() => new Set())
  const [manualTranslation, setManualTranslation] = useState('')
  const [text, setText] = useState('')
  const [folderId, setFolderId] = useState(defaultFolderId ?? '')
  const [tagInput, setTagInput] = useState('')
  const [audioFile, setAudioFile] = useState<File | null>(null)
  const [error, setError] = useState('')
  const [apiError, setApiError] = useState('')
  const [clearMessage, setClearMessage] = useState('')
  const books = useMemo(esvBooks, [])
  const [bookId, setBookId] = useState('')
  const [chapters, setChapters] = useState<ApiBibleChapter[]>([])
  const [chapterId, setChapterId] = useState('')
  const [isLoadingChapters, setIsLoadingChapters] = useState(false)
  const [verses, setVerses] = useState<ApiBibleVerse[]>([])
  const [verseId, setVerseId] = useState('')
  const [selectedVerse, setSelectedVerse] = useState<ApiBibleVerseText | null>(null)
  const [isLoadingVerses, setIsLoadingVerses] = useState(false)
  const [isLoadingVerseText, setIsLoadingVerseText] = useState(false)
  const [chaptersRequestVersion, setChaptersRequestVersion] = useState(0)
  const [versesRequestVersion, setVersesRequestVersion] = useState(0)
  const [verseRequestVersion, setVerseRequestVersion] = useState(0)
  const audioInputRef = useRef<HTMLInputElement | null>(null)
  const previewAudioRef = useRef<HTMLAudioElement | null>(null)
  const previewAudioUrlRef = useRef<string | null>(null)
  const previewKokoroRef = useRef<KokoroAppRuntime | null>(null)
  const previewRequestRef = useRef(0)
  const pendingVerseAdvanceRef = useRef<string | null>(null)
  const [isVoicePreviewing, setIsVoicePreviewing] = useState(false)
  const [isRecordingPreviewing, setIsRecordingPreviewing] = useState(false)
  const selectedBible = esvBible
  const selectedBibleCode = selectedBible.code
  const selectedBook = books.find((book) => book.id === bookId)
  const selectedChapter = chapters.find((chapter) => chapter.id === chapterId)
  const numberedChapters = chapters.filter((chapter) => /^\d+$/.test(chapter.number))
  const verseCount = verses.filter((verse) => /^\d/.test(bibleVerseLabel(verse, selectedBibleCode))).length
  const bookGroups = (['Old Testament', 'New Testament', 'Other books'] as const).map((testament) => {
    const testamentBooks = books.filter((book) => bookTestament(book.id) === testament)
    return {
      testament,
      count: testamentBooks.length,
      books: testamentBooks.filter((book) =>
        `${bookLabel(book, selectedBibleCode)} ${book.nameLong} ${shortBookLabel(book, selectedBibleCode)}`
          .toLowerCase().includes(bookQuery.trim().toLowerCase()),
      ),
    }
  }).filter((group) => (testamentFilter === 'All' || group.testament === testamentFilter) && group.books.length > 0)
  const previewReference =
    entryMode === 'manual'
      ? formatNkjvBookNumber(reference.trim(), manualTranslation)
      : selectedVerse?.reference ?? ''
  const previewText =
    entryMode === 'manual' ? text.trim() : selectedVerse?.content ?? ''
  const previewSpeech =
    previewReference && previewText ? `${formatSpokenReference(previewReference)}. ${previewText}` : ''
  const selectedVerseContent = selectedVerse && (
    <div className="selected-verse-preview">
      <strong>{selectedVerse.reference} — {selectedBible?.code}</strong>
      <p>{selectedVerse.content}</p>
      {selectedVerse.copyright && <small>{selectedVerse.copyright}</small>}
      {selectedBibleCode === 'ESV' && <EsvAttribution className="preview-copyright" />}
    </div>
  )
  const versePreview = selectedVerse && (bibleStep === 'verse' ? (
    <details className="verse-preview verse-preview-disclosure" open>
      <summary>
        <span className="verse-preview-desktop-heading">Verse preview</span>
        <span className="verse-preview-mobile-heading">{selectedVerse.reference} ({selectedBible?.code})</span>
        <svg aria-hidden="true" viewBox="0 0 20 20"><path d="m5 7 5 5 5-5" /></svg>
      </summary>
      {selectedVerseContent}
    </details>
  ) : (
    <div className="verse-preview">
      <h4>Verse preview</h4>
      {selectedVerseContent}
    </div>
  ))

  function stopPreview() {
    previewRequestRef.current += 1
    previewKokoroRef.current?.stop()
    previewKokoroRef.current = null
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

  const navigateBibleStep = useCallback((step: typeof bibleStep) => {
    pendingVerseAdvanceRef.current = null
    setBibleStep(step)
    requestAnimationFrame(() => document.getElementById(`bible-${step}`)?.focus())
  }, [])

  function clearSelection() {
    stopPreview()
    pendingVerseAdvanceRef.current = null
    setEntryMode('bible')
    setManualStep('entry')
    setReference('')
    navigateBibleStep('book')
    setBookQuery('')
    setTestamentFilter('All')
    setCollapsedBookGroups(new Set())
    setManualTranslation('')
    setText('')
    setFolderId('')
    setTagInput('')
    setAudioFile(null)
    if (audioInputRef.current) audioInputRef.current.value = ''
    setBookId('')
    setChapters([])
    setChapterId('')
    setVerses([])
    setVerseId('')
    setSelectedVerse(null)
    setIsLoadingChapters(false)
    setIsLoadingVerses(false)
    setIsLoadingVerseText(false)
    setError('')
    setApiError('')
    if (selectedVoiceURI) onChooseVoice('')
    setClearMessage('Selection cleared. Please choose your intended selection.')
  }

  useEffect(
    () => () => {
      previewRequestRef.current += 1
      previewKokoroRef.current?.stop()
      previewKokoroRef.current = null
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
    const restriction = restrictedAudioMessage(entryMode === 'manual' ? manualTranslation : selectedBibleCode)
    if (restriction) { setError(restriction); return }
    if (!previewSpeech) return
    stopPreview()
    onStartPreview()
    const requestId = previewRequestRef.current
    if (entryMode === 'bible' && selectedBibleCode === 'ESV' && selectedVerse) {
      setError('')
      setIsVoicePreviewing(true)
      void fetchEsvAudio(selectedVerse.reference).then(async (blob) => {
        if (requestId !== previewRequestRef.current) return
        const url = URL.createObjectURL(blob)
        previewAudioUrlRef.current = url
        const audio = new Audio(url)
        previewAudioRef.current = audio
        audio.onended = () => { if (requestId === previewRequestRef.current) stopPreview() }
        audio.onerror = () => {
          if (requestId !== previewRequestRef.current) return
          stopPreview()
          setError('ESV audio could not be played. Please try again.')
        }
        await audio.play()
      }).catch((reason: unknown) => {
        if (requestId !== previewRequestRef.current) return
        stopPreview()
        setError(reason instanceof Error ? reason.message : 'ESV audio could not be loaded.')
      })
      return
    }
    function playDevicePreview(notice = '') {
      if (typeof window.speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined') {
        setIsVoicePreviewing(false)
        setError(`${notice}${notice ? ' ' : ''}Spoken preview is not supported in this browser.`)
        return
      }
      const utterance = new SpeechSynthesisUtterance(previewSpeech)
      utterance.rate = playbackSpeed
      utterance.volume = playbackVolume
      utterance.voice =
        availableVoices.find((voice) => voice.voiceURI === selectedVoiceURI) ?? null
      if (utterance.voice) utterance.lang = utterance.voice.lang.replace(/_/g, '-')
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
      setError(notice)
      setIsVoicePreviewing(true)
      window.speechSynthesis.speak(utterance)
    }

    if (speechEngine === 'kokoro') {
      if (!kokoroRuntime) {
        playDevicePreview(`Kokoro is not ready.${typeof window.speechSynthesis === 'undefined' ? '' : ' Using your device voice instead.'}`)
        return
      }
      setError('')
      setIsVoicePreviewing(true)
      previewKokoroRef.current = kokoroRuntime
      kokoroRuntime.play(previewText, kokoroVoice, {
        onEnded: () => {
          if (requestId !== previewRequestRef.current) return
          previewKokoroRef.current = null
          setIsVoicePreviewing(false)
        },
        onError: (error) => {
          if (requestId !== previewRequestRef.current) return
          previewKokoroRef.current = null
          playDevicePreview(`Kokoro could not play this verse (${error.message}).${typeof window.speechSynthesis === 'undefined' ? '' : ' Using your device voice instead.'}`)
        },
      }, formatSpokenReference(previewReference))
      return
    }
    playDevicePreview()
  }

  async function toggleRecordingPreview() {
    if (isRecordingPreviewing) {
      stopPreview()
      return
    }
    const restriction = restrictedAudioMessage(entryMode === 'manual' ? manualTranslation : selectedBibleCode)
    if (restriction) { setError(restriction); return }
    if (!audioFile) return

    stopPreview()
    onStartPreview()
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
    if (!bookId) return
    let active = true
    setChapters([])
    setChapterId('')
    setVerses([])
    setVerseId('')
    setSelectedVerse(null)
    setIsLoadingChapters(true)
    setApiError('')
    const request = Promise.resolve(esvChapters(bookId))
    request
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
  }, [bookId, chaptersRequestVersion, selectedBible])

  useEffect(() => {
    if (!chapterId) return
    let active = true
    setVerses([])
    setVerseId('')
    setSelectedVerse(null)
    setIsLoadingVerses(true)
    setApiError('')
    const request = Promise.resolve(esvVerses(chapterId))
    request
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
  }, [chapterId, selectedBible, versesRequestVersion])

  useEffect(() => {
    if (!verseId) return
    let active = true
    setSelectedVerse(null)
    setIsLoadingVerseText(true)
    setApiError('')
    const esvVerse = verses.find((verse) => verse.id === verseId)
    const request = esvVerse
      ? fetchEsvVerse(esvVerse)
      : Promise.reject(new Error('Choose a valid ESV verse.'))
    request
      .then(({ verse }) => {
        if (!active) return
        setSelectedVerse({
          ...verse,
          reference: formatNkjvBookNumber(verse.reference, selectedBible.code),
        })
        if (pendingVerseAdvanceRef.current === verseId) navigateBibleStep('review')
      })
      .catch((caught: unknown) => {
        if (active) {
          pendingVerseAdvanceRef.current = null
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
  }, [navigateBibleStep, selectedBible, verseId, verses, verseRequestVersion])

  async function saveVerse(
    verseReference: string,
    verseTranslation: string,
    verseText: string,
    copyright?: string,
    isManual = false,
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
        isManual,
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
    if (manualStep === 'entry') {
      setError('')
      setManualStep('review')
      requestAnimationFrame(() => document.getElementById('manual-review')?.focus())
      return
    }
    await saveVerse(
      reference.trim(),
      manualTranslation.trim(),
      text.trim(),
      undefined,
      true,
    )
  }

  const preAddAudio = (
    <div className="pre-add-audio">
      <div className="pre-add-audio-heading">
        <strong>Listen before adding</strong>
        <span className="field-hint">
          Preview the verse with ESV audio, your selected voice, or a recording.
        </span>
      </div>
      <div className="pre-add-audio-controls">
        <button
          className="button button-secondary button-small"
          type="button"
          disabled={!previewSpeech}
          onClick={toggleVoicePreview}
        >
          <svg className="pre-add-audio-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4zm12-1a6 6 0 0 1 0 8m2-11a10 10 0 0 1 0 14" /></svg>
          {isVoicePreviewing ? 'Stop voice preview' : entryMode === 'bible' && selectedBibleCode === 'ESV' ? 'Listen to ESV audio' : 'Listen with voice'}
        </button>
        {audioFile && (
          <button
            className="button button-secondary button-small"
            type="button"
            onClick={() => void toggleRecordingPreview()}
          >
            {isRecordingPreviewing ? 'Stop recording preview' : 'Listen to recording'}
          </button>
        )}
      </div>
      {entryMode === 'manual' && manualTranslationTag(manualTranslation) === 'NET' && (
        <p className="field-hint">For non-commercial ministry recordings, include a spoken credit to Biblical Studies Press, L.L.C.</p>
      )}
    </div>
  )

  function returnToBible() {
    stopPreview()
    setEntryMode('bible')
    setError('')
    requestAnimationFrame(() => document.getElementById('choose-from-bible')?.focus())
  }

  function returnToVerses() {
    stopPreview()
    navigateBibleStep('verse')
  }

  function returnToManualEntry() {
    setManualStep('entry')
    requestAnimationFrame(() => document.getElementById(isMobile ? 'manual-entry' : 'manual-translation')?.focus())
  }

  return (
    <form
      className={`add-form${entryMode === 'bible' ? ' is-mobile-bible-picker' : ' is-manual-mode'}${entryMode === 'manual' && manualStep === 'entry' ? ' is-manual-entry' : ''}${entryMode === 'bible' && bibleStep === 'book' ? ' is-book-step' : ''}${entryMode === 'bible' && bibleStep === 'chapter' ? ' is-chapter-step' : ''}${entryMode === 'bible' && bibleStep === 'verse' ? ' is-verse-step' : ''}${entryMode === 'bible' && bibleStep === 'review' ? ' is-review-step' : ''}`}
      onSubmit={submit}
      onChangeCapture={() => setClearMessage('')}
      aria-busy={isLoadingChapters || isLoadingVerses || isLoadingVerseText}
    >
      <div className="add-form-mobile-brand">
        {entryMode === 'manual' && manualStep === 'entry' && (
          <button className="picker-mobile-back" type="button" aria-label="Go back to Bible selection" onClick={returnToBible}>
            <svg aria-hidden="true" viewBox="0 0 20 20"><path d="M17 10H4m6-6-6 6 6 6" /></svg>
          </button>
        )}
        {entryMode === 'bible' && (bibleStep === 'book' || bibleStep === 'chapter' || bibleStep === 'verse' || bibleStep === 'review') && (
          <button className="picker-mobile-back" type="button" aria-label={bibleStep === 'book' ? 'Close add verse dialog' : bibleStep === 'chapter' ? 'Go back to books' : bibleStep === 'verse' ? 'Go back to chapters' : 'Go back to verses'} onClick={() => {
            if (bibleStep === 'book') {
              onCancel()
            } else if (bibleStep === 'review') {
              returnToVerses()
            } else {
              stopPreview()
              navigateBibleStep(bibleStep === 'chapter' ? 'book' : 'chapter')
            }
          }}>
            <svg aria-hidden="true" viewBox="0 0 20 20"><path d="M17 10H4m6-6-6 6 6 6" /></svg>
          </button>
        )}
        <img src={verseAbideIcon} alt="" />
        <span aria-hidden="true">VerseAbide</span>
      </div>
      <div className="add-form-heading">
        <p className="eyebrow">YOUR COLLECTION</p>
        <h2 className="form-title" id="add-verse-dialog-title"><span>Add</span> a verse</h2>
        <p className="form-description">
          Add a verse to your collection to listen, practice, and remember.
        </p>
      </div>
      <div className="entry-mode" role="group" aria-label="Verse source">
        <button
          id="choose-from-bible"
          className={`source-option${entryMode === 'bible' ? ' is-selected' : ''}`}
          type="button"
          aria-label="Choose from Bible"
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
            <strong><span className="source-option-prefix">Choose </span>from Bible</strong>
            <span>Pick an ESV book, chapter, and verse.</span>
          </span>
          <span className="source-option-check" aria-hidden="true">✓</span>
        </button>
        <button
          className={`source-option${entryMode === 'manual' ? ' is-selected' : ''}`}
          type="button"
          aria-pressed={entryMode === 'manual'}
          onClick={() => {
            stopPreview()
            pendingVerseAdvanceRef.current = null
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
            <span>Enter a verse in any translation.</span>
          </span>
          <span className="source-option-check" aria-hidden="true">✓</span>
        </button>
      </div>
      {entryMode === 'bible' ? (
        <div className="bible-selector">
          <nav className="bible-steps" aria-label="Verse selection steps">
            {(['book', 'chapter', 'verse'] as const).map((step, index) => {
              return (
                <button
                  type="button"
                  key={step}
                  className={step === bibleStep || (step === 'verse' && bibleStep === 'review') ? 'is-active' : ''}
                  aria-current={step === bibleStep || (step === 'verse' && bibleStep === 'review') ? 'step' : undefined}
                  disabled={(index > 0 && !bookId) || (index > 1 && !chapterId)}
                  onClick={() => {
                    stopPreview()
                    navigateBibleStep(step)
                  }}
                >
                  {step[0].toUpperCase() + step.slice(1)}
                </button>
              )
            })}
          </nav>
          {bibleStep === 'book' && (
            <div className="book-picker">
              <p className="field-hint">Currently, ESV is the only translation available here with Bible audio, subject to usage restrictions. For other translations, choose Enter manually.</p>
              <div className="book-picker-title">
                <h3 id="bible-book" tabIndex={-1}>Select a Book</h3>
                <div className="book-view-toggle" role="group" aria-label="Book view">
                  <button type="button" aria-pressed={bookView === 'grid'} onClick={() => setBookView('grid')}>
                    <svg aria-hidden="true" viewBox="0 0 20 20"><path d="M3 3h5v5H3zM12 3h5v5h-5zM3 12h5v5H3zM12 12h5v5h-5z" /></svg>
                    Grid
                  </button>
                  <button type="button" aria-pressed={bookView === 'list'} onClick={() => setBookView('list')}>
                    <svg aria-hidden="true" viewBox="0 0 20 20"><path d="M3 5h2m3 0h9M3 10h2m3 0h9M3 15h2m3 0h9" /></svg>
                    List
                  </button>
                </div>
              </div>
              <div className="book-picker-controls">
                <label className="translation-search">
                  <span className="visually-hidden">Search books</span>
                  <svg className="translation-search-icon" aria-hidden="true" viewBox="0 0 20 20"><circle cx="8.5" cy="8.5" r="5.5" /><path d="m13 13 4 4" /></svg>
                  <input id="book-search" type="search" placeholder="Search books (e.g., John, Genesis)"
                    value={bookQuery} onChange={(event) => {
                      setBookQuery(event.target.value)
                      if (event.target.value.trim()) setCollapsedBookGroups(new Set())
                    }} />
                </label>
                <div className="translation-filters" role="group" aria-label="Testament">
                  {(['All', 'Old Testament', 'New Testament'] as const).map((filter) => (
                    <button type="button" key={filter} aria-pressed={testamentFilter === filter} onClick={() => {
                      setTestamentFilter(filter)
                      if (filter !== 'All') {
                        setCollapsedBookGroups((current) => {
                          const next = new Set(current)
                          next.delete(filter)
                          return next
                        })
                      }
                    }}>{filter}</button>
                  ))}
                </div>
              </div>
              <div className="book-groups">
                {bookGroups.map((group) => (
                  <section key={group.testament} aria-label={group.testament}>
                    <h4>
                      <button type="button" className="book-group-toggle" aria-expanded={!collapsedBookGroups.has(group.testament)} onClick={() => {
                        setCollapsedBookGroups((current) => {
                          const next = new Set(current)
                          if (next.has(group.testament)) next.delete(group.testament)
                          else next.add(group.testament)
                          return next
                        })
                      }}>
                        <span>{group.testament} ({group.count})</span>
                        <svg aria-hidden="true" viewBox="0 0 20 20"><path d="m5 7 5 5 5-5" /></svg>
                      </button>
                    </h4>
                    {!collapsedBookGroups.has(group.testament) && <div className={`book-cards is-${bookView}`} role="region" aria-label={`${group.testament} books`} tabIndex={0} key={`${testamentFilter}-${bookQuery}`}>
                      {group.books.map((book) => (
                        <button
                          type="button"
                          key={book.id}
                          aria-label={bookLabel(book, selectedBibleCode)}
                          aria-pressed={bookId === book.id}
                          onClick={() => {
                            stopPreview()
                            if (bookId === book.id && apiError) setChaptersRequestVersion((version) => version + 1)
                            setBookId(book.id)
                            navigateBibleStep('chapter')
                          }}
                        >
                          {bookView === 'grid' ? shortBookLabel(book, selectedBibleCode) : bookLabel(book, selectedBibleCode)}
                        </button>
                      ))}
                    </div>}
                  </section>
                ))}
                {bookGroups.length === 0 && !apiError && <p className="field-hint">No books match this selection.</p>}
              </div>
              {bookGroups.some((group) => !collapsedBookGroups.has(group.testament) && group.books.length > 6) && <p className="field-hint book-scroll-hint">Scroll within each section for more books.</p>}
            </div>
          )}
          {bibleStep === 'chapter' ? (
            <div className="chapter-picker">
              <div className="chapter-mobile-context">
                <span>{selectedBible?.code}</span>
                <strong>{selectedBook && bookLabel(selectedBook, selectedBibleCode)}</strong>
              </div>
              <h3 id="bible-chapter" tabIndex={-1}>Select a Chapter</h3>
              <p className="chapter-instruction">Choose the chapter for the selected book.</p>
              <div className="chapter-context">
                <svg aria-hidden="true" viewBox="0 0 32 32">
                  <path d="M4.5 6.5h8a4 4 0 0 1 4 4v15a4 4 0 0 0-4-4h-8zM27.5 6.5h-8a4 4 0 0 0-4 4v15a4 4 0 0 1 4-4h8z" />
                </svg>
                <strong>{selectedBible?.code} — {selectedBible?.label}</strong>
                <strong className="chapter-context-book">{selectedBook && formatNkjvBookNumber(selectedBook.name || selectedBook.nameLong, selectedBibleCode)}</strong>
                {!isLoadingChapters && !apiError && <span className="chapter-count"><span className="chapter-count-book">{selectedBook && bookLabel(selectedBook, selectedBibleCode)} (</span>{numberedChapters.length} {numberedChapters.length === 1 ? 'chapter' : 'chapters'}<span className="chapter-count-book">)</span></span>}
              </div>
              {isLoadingChapters ? (
                <p className="field-hint" role="status">Loading chapters…</p>
              ) : numberedChapters.length > 0 && (
                <div className="chapter-cards" role="group" aria-label="Chapters">
                  {numberedChapters.map((chapter) => (
                    <button
                      key={chapter.id}
                      type="button"
                      aria-label={`Chapter ${chapter.number}`}
                      aria-pressed={chapterId === chapter.id}
                      onClick={() => {
                        stopPreview()
                        if (chapterId === chapter.id && apiError) setVersesRequestVersion((version) => version + 1)
                        setChapterId(chapter.id)
                        navigateBibleStep('verse')
                      }}
                    >
                      {chapter.number}
                    </button>
                  ))}
                </div>
              )}
              <div className="chapter-actions">
                <button className="button button-secondary button-small" type="button" onClick={() => {
                  stopPreview()
                  navigateBibleStep('book')
                }}><span aria-hidden="true">←</span> Back</button>
              </div>
            </div>
          ) : bibleStep === 'verse' ? (
            <div className="chapter-picker verse-picker">
              <div className="chapter-mobile-context">
                <span>{selectedBible?.code}</span>
                <strong>{selectedBook && bookLabel(selectedBook, selectedBibleCode)} {selectedChapter?.number}</strong>
              </div>
              <h3 id="bible-verse" tabIndex={-1}>Select a Verse</h3>
              <p>Choose a verse to add.</p>
              {preAddAudio}
              <div className="chapter-context">
                <svg aria-hidden="true" viewBox="0 0 32 32">
                  <path d="M4.5 6.5h8a4 4 0 0 1 4 4v15a4 4 0 0 0-4-4h-8zM27.5 6.5h-8a4 4 0 0 0-4 4v15a4 4 0 0 1 4-4h8z" />
                </svg>
                <strong>{selectedBible?.code} — {selectedBible?.label}</strong>
                <strong className="chapter-context-book">{selectedBook && formatNkjvBookNumber(selectedBook.name || selectedBook.nameLong, selectedBibleCode)} {selectedChapter?.number}</strong>
                {!isLoadingVerses && !apiError && <span>{verseCount} {verseCount === 1 ? 'verse' : 'verses'}</span>}
              </div>
              {isLoadingVerses ? (
                <p className="field-hint" role="status">Loading verses…</p>
              ) : (
                <div className="chapter-cards verse-cards" role="group" aria-label="Verses">
                  {verses.map((verse) => {
                    const label = bibleVerseLabel(verse, selectedBibleCode)
                    return (
                      <button
                        key={verse.id}
                        type="button"
                        className={/^\d/.test(label) ? undefined : 'verse-card-description'}
                        aria-label={/^\d+$/.test(label) ? `Verse ${label}` : label}
                        aria-pressed={verseId === verse.id}
                        onClick={() => {
                          stopPreview()
                          if (verseId === verse.id && selectedVerse) {
                            navigateBibleStep('review')
                          } else {
                            pendingVerseAdvanceRef.current = verse.id
                            if (verseId === verse.id) {
                              if (!isLoadingVerseText) setVerseRequestVersion((version) => version + 1)
                            } else {
                              setVerseId(verse.id)
                            }
                          }
                        }}
                      >{label}</button>
                    )
                  })}
                </div>
              )}
              {!isLoadingVerses && verses.length === 0 && !apiError && <p className="field-hint">No verses are available for this chapter.</p>}
              {isLoadingVerseText && <p className="field-hint" role="status">Loading verse text…</p>}
              {versePreview}
              <div className="chapter-actions">
                <button className="button button-secondary button-small" type="button" onClick={() => {
                  stopPreview()
                  navigateBibleStep('chapter')
                }}><span aria-hidden="true">←</span> Back</button>
              </div>
            </div>
          ) : bibleStep === 'review' ? (
            <div className="chapter-picker">
              <h3 id="bible-review" tabIndex={-1}>Review &amp; Save</h3>
              <p>Review your verse and collection settings before saving.</p>
              {preAddAudio}
              {versePreview}
              <div className="chapter-actions">
                <button className="button button-secondary button-small" type="button" onClick={returnToVerses}><span aria-hidden="true">←</span> Back to verses</button>
              </div>
            </div>
          ) : null}
          {selectedBibleCode === 'ESV' && (
            <p className="field-hint">ESV storage is limited to 500 verses and half of any book.</p>
          )}
          {apiError && (
            <>
              <p className="form-error" role="alert">{apiError}</p>
            </>
          )}
        </div>
      ) : (
        <div className="manual-panel">
          <nav className="bible-steps manual-steps" aria-label="Manual entry steps">
            <button type="button" className={manualStep === 'entry' ? 'is-active' : ''} aria-current={manualStep === 'entry' ? 'step' : undefined} onClick={returnToManualEntry}><span>1.</span> Enter Verse <span className="manual-step-arrow" aria-hidden="true">→</span></button>
            <button type="button" className={manualStep === 'review' ? 'is-active' : ''} aria-current={manualStep === 'review' ? 'step' : undefined} disabled={!reference.trim() || !manualTranslation.trim() || !text.trim()} onClick={() => {
              setError('')
              setManualStep('review')
              requestAnimationFrame(() => document.getElementById('manual-review')?.focus())
            }}><span>2.</span> Review &amp; Save</button>
          </nav>
          {manualStep === 'entry' ? (
            <div className="chapter-picker">
              <h3 id="manual-entry" tabIndex={-1}>Enter Manually</h3>
              <p>Add a custom verse with translation, reference, and text.</p>
              <div className="manual-fields">
                <label>
                  <span>Translation <span className="manual-required" aria-hidden="true" /></span>
                  <input
                    id="manual-translation"
                    autoFocus={!isMobile}
                    value={manualTranslation}
                    onChange={(event) => {
                      if (isVoicePreviewing || isRecordingPreviewing) stopPreview()
                      setManualTranslation(event.target.value)
                    }}
                    placeholder="e.g., NASB, NLT, ESV, TPT"
                    required
                  />
                </label>
                <label>
                  <span>Reference <span className="manual-required" aria-hidden="true" /></span>
                  <input
                    value={reference}
                    onChange={(event) => {
                      if (isVoicePreviewing || isRecordingPreviewing) stopPreview()
                      setReference(event.target.value)
                    }}
                    placeholder="e.g., John 3:16"
                    required
                  />
                </label>
                <label className="manual-verse-text">
                  <span>Verse text <span className="manual-required" aria-hidden="true" /></span>
                  <textarea
                    value={text}
                    onChange={(event) => {
                      if (isVoicePreviewing || isRecordingPreviewing) stopPreview()
                      setText(event.target.value)
                    }}
                    placeholder="Type or paste the verse here..."
                    rows={6}
                    required
                  />
                </label>
                {isEsvTranslation(manualTranslation) && Boolean(text.trim()) && (
                  <EsvAttribution className="verse-copyright manual-esv-attribution" />
                )}
                {Boolean(text.trim()) && manualAttribution(manualTranslation) && (
                  <p className="verse-copyright"><ManualAttribution translation={manualTranslation} /></p>
                )}
              </div>
              <div className="chapter-actions">
                <button className="button button-secondary button-small" type="button" onClick={returnToBible}><span aria-hidden="true">←</span> Back</button>
                <button className="button button-primary button-small" type="submit">Next <span aria-hidden="true">→</span></button>
              </div>
            </div>
          ) : (
            <div className="chapter-picker">
              <h3 id="manual-review" tabIndex={-1}>Review &amp; Save</h3>
              <p>Review your verse and collection settings before saving.</p>
              <div className="verse-preview">
                <h4>Verse preview</h4>
                <div className="selected-verse-preview">
                  <strong>{previewReference} — {manualTranslation.trim()}</strong>
                  <p>{previewText}<ManualTranslationTag translation={manualTranslation} /></p>
                  {isEsvTranslation(manualTranslation) && <EsvAttribution className="preview-copyright" />}
                  {manualAttribution(manualTranslation) && <small><ManualAttribution translation={manualTranslation} /></small>}
                </div>
              </div>
              <div className="chapter-actions">
                <button className="button button-secondary button-small" type="button" onClick={returnToManualEntry}><span aria-hidden="true">←</span> Back to entry</button>
              </div>
            </div>
          )}
          {preAddAudio}
        </div>
      )}
      <div className="verse-organization-grid">
        <label className="organization-field">
          <span className="organization-label"><FolderIcon name="folder" className="organization-icon" />Folder</span>
          <select value={folderId} onChange={(event) => setFolderId(event.target.value)}>
            <option value="">No folder</option>
            {folders.map((folder) => (
              <option key={folder.id} value={folder.id}>{folder.name}</option>
            ))}
          </select>
        </label>
        <label className="organization-field">
          <span className="organization-label"><svg className="organization-icon" aria-hidden="true" viewBox="0 0 20 20"><path d="M2.5 3.5h7l8 8-6 6-8-8z" /><circle cx="7" cy="7" r="1" /></svg>Tags <span className="field-hint">Separate tags with commas</span></span>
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
          onRefresh={onRefreshVoices}
          showOrganizationIcon
          onChange={(voiceURI) => {
            stopPreview()
            onChooseVoice(voiceURI)
          }}
        />
      </div>
      <div className="audio-upload-field">
        <p className="audio-upload-heading"><svg className="organization-icon" aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="m10 8 6 4-6 4z" /></svg>Verse audio <span>(Optional)</span></p>
        <div className="audio-upload-controls">
          <button
            className="audio-upload-preview"
            type="button"
            aria-label="Preview uploaded recording"
            aria-pressed={isRecordingPreviewing}
            disabled={!audioFile}
            onClick={() => void toggleRecordingPreview()}
          >
            {isRecordingPreviewing ? <span aria-hidden="true">■</span> : <span aria-hidden="true">▶</span>}
          </button>
          <div className="audio-upload-copy">
            <p id="audio-upload-description">Add your own recording (MP3, WAV, M4A, OGG) up to 25 MB.</p>
            <label className="audio-file-picker">
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d="M7 18H5a3 3 0 0 1-.2-6A7 7 0 0 1 18 10a4 4 0 0 1 1 8h-2M12 19V11m-3 3 3-3 3 3" />
              </svg>
              <span>Choose File</span>
              <input
                ref={audioInputRef}
                className="audio-upload-input"
                type="file"
                aria-label="Verse audio"
                aria-describedby="audio-upload-description audio-playback-hint"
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
            <p id="audio-playback-hint" className="audio-playback-hint">Playback depends on your browser.</p>
          </div>
        </div>
      </div>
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
      {clearMessage && <p className="inline-message" role="status">{clearMessage}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions">
        <button
          className="button add-form-reset"
          type="button"
          aria-describedby="reset-form-description"
          title="Clears the verse, folder, tags, voice, and audio."
          onClick={clearSelection}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <path d="M4 5v5h5M4.7 10a8 8 0 1 1 .8 6" />
          </svg>
          Start over
        </button>
        <span id="reset-form-description" className="visually-hidden">Clears the verse, folder, tags, voice, and audio.</span>
        <div className="add-form-completion-actions">
          <button className="button button-secondary" type="button" onClick={onCancel}>Cancel</button>
          {entryMode === 'manual' && manualStep === 'review' ? (
            <button className="button button-primary" type="submit">Save verse</button>
          ) : entryMode === 'bible' && bibleStep === 'review' ? (
            <button
              className="button button-primary"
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
          ) : null}
        </div>
      </div>
    </form>
  )
}

function copyableVerse(scripture: Scripture) {
  const tag = scripture.isManual ? manualTranslationTag(scripture.translation) : undefined
  const notices = [
    scripture.copyright,
    isEsvTranslation(scripture.translation) ? 'ESV® Bible © 2001 Crossway. Used by permission. All rights reserved.' : undefined,
    scripture.isManual ? manualAttribution(scripture.translation) : undefined,
  ].filter((notice): notice is string => Boolean(notice))
  const notice = notices.length ? ` ${[...new Set(notices)].join(' ')}` : ''
  const links = tag === 'NET' ? ' https://netbible.com/' : tag === 'AMP' ? ' https://www.lockman.org/' : ''
  return tag
    ? `“${scripture.text}” (${tag}) — ${scripture.reference}${notice}${links}`
    : `“${scripture.text}” — ${scripture.reference} (${scripture.translation})${notice}`
}

function OptionsSheet({ title, verseReference, moveReference, copyReference, onDismiss, children }: {
  title: string
  verseReference?: string
  moveReference?: string
  copyReference?: string
  onDismiss: () => void
  children: (close: (action?: () => void) => void) => ReactNode
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (typeof dialog.showModal === 'function') dialog.showModal()
    else dialog.setAttribute('open', '')
    slideDialogIn(dialog, 360)
    dialog.querySelector<HTMLButtonElement>('[data-options-close]')?.focus()
    return () => closeDialogElement(dialog)
  }, [])

  function close(action?: () => void) {
    const dialog = dialogRef.current
    function finish() {
      closeDialogElement(dialog)
      onDismiss()
      action?.()
    }
    if (dialog?.open) slideDialogOut(dialog, finish, 280)
    else finish()
  }

  return createPortal(
    <dialog
      ref={dialogRef}
      className={`mobile-options-sheet${verseReference ? ' is-verse-options' : ''}${moveReference ? ' is-move-options' : ''}${copyReference ? ' is-copy-options' : ''}`}
      aria-label={title}
      onCancel={(event) => { event.preventDefault(); close() }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          close()
        }
      }}
      onClick={(event) => { if (event.target === event.currentTarget) close() }}
    >
      <header className="mobile-options-heading">
        <span className="mobile-options-handle" aria-hidden="true" />
        {moveReference || copyReference ? (
          <div className="options-detail-heading">
            <h2>{moveReference ? `Move ${moveReference}` : `Copy ${copyReference}`}</h2>
            <p>{moveReference ? 'Choose a folder for this verse.' : 'Choose what you want to copy.'}</p>
          </div>
        ) : verseReference ? (
          <>
            <span className="verse-options-heading-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24"><path d="M12 7c-2-2-5-3-9-2v13c4-1 7 0 9 2m0-13c2-2 5-3 9-2v13c-4-1-7 0-9 2m0-13v13" /></svg>
            </span>
            <div className="verse-options-heading-copy">
              <p>Verse options</p>
              <h2>{verseReference}</h2>
            </div>
          </>
        ) : <h2>{title}</h2>}
        <button type="button" aria-label="Close options" data-options-close onClick={() => close()}>×</button>
      </header>
      <div className="mobile-options-actions">{children(close)}</div>
    </dialog>,
    document.body,
  )
}

function VerseOptions({ scripture, folders, label, describedBy, className = '', onEdit, onMove, onDelete, onNotice }: {
  scripture: Scripture
  folders: FolderChoice[]
  label: string
  describedBy?: string
  className?: string
  onEdit: () => void
  onMove: (folder: FolderChoice | null) => void
  onDelete: () => void
  onNotice: (message: string, autoDismiss?: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const [moving, setMoving] = useState(false)
  const [copying, setCopying] = useState(false)
  const [folderSearch, setFolderSearch] = useState('')
  const [selectedFolder, setSelectedFolder] = useState<FolderChoice | null>(null)
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const copyRequestedRef = useRef(false)
  const otherFolders = folders.filter((folder) => (!folder.id || folder.id !== scripture.folderId) && folder.name.toLocaleLowerCase().includes(folderSearch.trim().toLocaleLowerCase()))
  const currentFolder = folders.find((folder) => folder.id === scripture.folderId)

  async function copyVerse(referenceOnly: boolean) {
    try {
      await navigator.clipboard.writeText(referenceOnly ? scripture.reference : copyableVerse(scripture))
      onNotice(`Copied ${scripture.reference}.`, true)
    } catch {
      onNotice('Copying is not available in this browser.')
    }
  }

  function dismiss() {
    setOpen(false)
    setMoving(false)
    setCopying(false)
    copyRequestedRef.current = false
    setFolderSearch('')
    setSelectedFolder(null)
    buttonRef.current?.focus()
  }

  function renderActions(close: (action?: () => void) => void) {
    if (copying) {
      function chooseCopy(referenceOnly: boolean) {
        if (copyRequestedRef.current) return
        copyRequestedRef.current = true
        void copyVerse(referenceOnly)
        close()
      }
      return (
        <div className="copy-options-list">
          <button type="button" className="copy-option" aria-label="Copy verse and reference" autoFocus onClick={() => chooseCopy(false)}>
            <span className="copy-option-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="13" rx="2" /><path d="M16 5V4a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2" /></svg></span>
            <span className="copy-option-text"><strong>Copy verse and reference</strong><span>Includes the full verse text and {scripture.reference}</span></span>
            <svg className="copy-option-chevron" aria-hidden="true" viewBox="0 0 24 24"><path d="m9 5 7 7-7 7" /></svg>
          </button>
          <button type="button" className="copy-option" aria-label="Copy reference only" onClick={() => chooseCopy(true)}>
            <span className="copy-option-icon" aria-hidden="true"><FolderIcon name="book" /></span>
            <span className="copy-option-text"><strong>Copy reference only</strong><span>Copies just {scripture.reference}</span></span>
            <svg className="copy-option-chevron" aria-hidden="true" viewBox="0 0 24 24"><path d="m9 5 7 7-7 7" /></svg>
          </button>
          <button type="button" className="copy-options-cancel" onClick={() => close()}>Cancel</button>
        </div>
      )
    }
    if (moving) {
      return (
        <div className="move-folder-picker">
          <label className="move-folder-search">
            <span className="visually-hidden">Find a folder</span>
            <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" /></svg>
            <input type="search" placeholder="Find a folder" value={folderSearch} onChange={(event) => setFolderSearch(event.target.value)} />
          </label>
          <div className="move-folder-list" role="radiogroup" aria-label="Choose a folder. Select again to clear.">
            {otherFolders.length ? otherFolders.map((folder) => {
              const checked = selectedFolder?.id === folder.id && selectedFolder?.name === folder.name
              return (
                <label key={folder.id ?? `topic:${folder.name}`} className={`move-folder-row${checked ? ' is-selected' : ''}`}>
                  <input type="radio" name={`move-folder-${scripture.id}`} checked={checked} onChange={() => setSelectedFolder(folder)} onClick={() => { if (checked) setSelectedFolder(null) }} onKeyDown={(event) => { if (checked && event.key === ' ') { event.preventDefault(); setSelectedFolder(null) } }} />
                  <FolderIcon name={folder.icon} />
                  <span>{folder.name}</span>
                  {checked && <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m4 12 5 5L20 6" /></svg>}
                </label>
              )
            }) : <p>No folders match your search.</p>}
          </div>
          <button type="button" className="move-folder-submit" disabled={!selectedFolder} onClick={() => { if (selectedFolder) close(() => onMove(selectedFolder)) }}>Move Here</button>
        </div>
      )
    }
    function actionContent(name: string, description: string, icon: ReactNode) {
      return (
        <>
          <span className="verse-option-icon" aria-hidden="true"><svg viewBox="0 0 24 24">{icon}</svg></span>
          <span className="verse-option-copy"><strong>{name}</strong><span>{description}</span></span>
          <svg className="verse-option-chevron" aria-hidden="true" viewBox="0 0 24 24"><path d="m9 5 7 7-7 7" /></svg>
        </>
      )
    }

    return (
      <>
        {scripture.isManual && <button type="button" aria-label="Edit verse" onClick={() => close(onEdit)}>{actionContent('Edit verse', 'Update this verse in your library', <path d="m4 20 4-.8L19 8.2 15.8 5 4.8 16zM14.8 6l3.2 3.2" />)}</button>}
        <button type="button" aria-label="Move to another folder" aria-expanded={moving} onClick={() => setMoving(!moving)}>{actionContent('Move to another folder', 'Place this verse in a different folder', <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />)}</button>
        {scripture.folderId && <button type="button" aria-label="Remove from this folder" onClick={() => close(() => onMove(null))}>{actionContent('Remove from this folder', currentFolder ? `Remove this verse from ${currentFolder.name}` : 'Remove this verse from its folder', <><path d="M13 20H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h4l2 2h2" /><path d="M12 13h9m-4-4 4 4-4 4" /></>)}</button>}
        <button type="button" aria-label="Copy verse / reference" onClick={() => setCopying(true)}>{actionContent('Copy verse / reference', 'Copy the verse text and Bible reference', <><rect x="8" y="8" width="12" height="13" rx="2" /><path d="M16 5V4a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2" /></>)}</button>
        <button className="is-danger" type="button" aria-label="Delete verse" onClick={() => close(onDelete)}>{actionContent('Delete verse', 'Permanently remove from your library', <><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m3 0-1 14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1L5 6" /><path d="M10 10v7m4-7v7" /></>)}</button>
      </>
    )
  }

  return (
    <div className={`playlist-track-actions ${className}`}>
      <button
        ref={buttonRef}
        className="playlist-track-menu-button"
        type="button"
        aria-label={label}
        aria-describedby={describedBy}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open)
          setMoving(false)
          setCopying(false)
        }}
      >
        <svg aria-hidden="true" viewBox="0 0 20 20"><circle cx="10" cy="4" r="1.5" /><circle cx="10" cy="10" r="1.5" /><circle cx="10" cy="16" r="1.5" /></svg>
      </button>
      {open && <OptionsSheet title={moving ? `Move ${scripture.reference}` : copying ? `Copy ${scripture.reference}` : `Options for ${scripture.reference}`} verseReference={moving || copying ? undefined : scripture.reference} moveReference={moving ? scripture.reference : undefined} copyReference={copying ? scripture.reference : undefined} onDismiss={dismiss}>{renderActions}</OptionsSheet>}
    </div>
  )
}

function VerseEditForm({ scripture, onSave, onClose, onNotice }: {
  scripture: Scripture
  onSave: (reference: string, translation: string, text: string) => string | null
  onClose: () => void
  onNotice: (message: string) => void
}) {
  const [values, setValues] = useState({ reference: scripture.reference, translation: scripture.translation, text: scripture.text })
  const [error, setError] = useState('')
  const dialogRef = useRef<HTMLDialogElement | null>(null)
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || dialog.open) return
    if (typeof dialog.showModal === 'function') dialog.showModal()
    else dialog.setAttribute('open', '')
    slideDialogIn(dialog)
    dialog.querySelector<HTMLInputElement>('input')?.focus()
  }, [])
  function close() {
    const dialog = dialogRef.current
    function finishClosing() {
      closeDialogElement(dialog)
      onClose()
    }
    if (dialog?.open) slideDialogOut(dialog, finishClosing)
    else finishClosing()
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const result = onSave(values.reference, values.translation, values.text)
    if (result) setError(result)
    else { close(); onNotice(`Updated ${values.reference.trim()}.`) }
  }
  return (
    <dialog
      ref={dialogRef}
      className="folder-dialog folder-details-dialog"
      aria-labelledby="edit-verse-title"
      onCancel={(event) => { event.preventDefault(); close() }}
      onClick={(event) => { if (event.target === event.currentTarget) close() }}
    >
      <form className="folder-details-form verse-edit-form" onSubmit={submit}>
        <h2 id="edit-verse-title">Edit verse</h2>
        <label>Reference<input value={values.reference} onChange={(event) => setValues({ ...values, reference: event.target.value })} required /></label>
        <label>Translation<input value={values.translation} onChange={(event) => setValues({ ...values, translation: event.target.value })} required /></label>
        <label>Verse text<textarea rows={4} value={values.text} onChange={(event) => setValues({ ...values, text: event.target.value })} required /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="folder-details-actions">
          <button className="button button-secondary" type="button" onClick={close}>Cancel</button>
          <button className="button button-primary" type="submit">Save changes</button>
        </div>
      </form>
    </dialog>
  )
}

function useFolderReorder(scriptures: Scripture[], onReorder: (orderedIds: string[]) => void, resetKey?: string) {
  const [draftIds, setDraftIds] = useState<string[] | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const draggingIdRef = useRef<string | null>(null)
  const draftRef = useRef<string[] | null>(null)
  const dragPointerRef = useRef<{ id: number; offset: number; y: number } | null>(null)
  const dragRowRef = useRef<HTMLElement | null>(null)
  const rowPositionsRef = useRef<Map<string, number> | null>(null)
  const rowAnimationsRef = useRef(new Map<HTMLElement, Animation>())
  const focusHandleIdRef = useRef<string | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const dragScrollFrameRef = useRef<number | null>(null)

  useEffect(() => {
    setNotice('')
    if (!draggingIdRef.current) return
    if (dragScrollFrameRef.current !== null) cancelAnimationFrame(dragScrollFrameRef.current)
    dragScrollFrameRef.current = null
    if (dragRowRef.current) dragRowRef.current.style.transform = ''
    draggingIdRef.current = null
    draftRef.current = null
    dragPointerRef.current = null
    dragRowRef.current = null
    rowPositionsRef.current = null
    setDraftIds(null)
    setDragId(null)
  }, [resetKey])

  const byId = new Map(scriptures.map((scripture) => [scripture.id, scripture]))
  const displayed = (draftIds ?? scriptures.map((scripture) => scripture.id))
    .map((id) => byId.get(id))
    .filter((scripture): scripture is Scripture => Boolean(scripture))
  useEffect(() => {
    const id = focusHandleIdRef.current
    if (!id) return
    focusHandleIdRef.current = null
    listRef.current?.querySelector<HTMLElement>(`[data-handle-id="${id}"]`)?.focus()
  })

  useLayoutEffect(() => {
    const positions = rowPositionsRef.current
    const list = listRef.current
    if (!positions || !list) return
    rowPositionsRef.current = null
    for (const row of list.querySelectorAll<HTMLElement>('[data-track-id]')) {
      if (row === dragRowRef.current) continue
      const previousTop = positions.get(row.dataset.trackId ?? '')
      rowAnimationsRef.current.get(row)?.cancel()
      rowAnimationsRef.current.delete(row)
      if (previousTop === undefined) continue
      const distance = previousTop - row.getBoundingClientRect().top
      animateRow(row, distance)
    }
    updateDragPosition()
  }, [draftIds])

  useEffect(() => {
    const animations = rowAnimationsRef.current
    return () => {
      if (dragScrollFrameRef.current !== null) cancelAnimationFrame(dragScrollFrameRef.current)
      for (const animation of animations.values()) animation.cancel()
      animations.clear()
    }
  }, [])

  function animateRow(row: HTMLElement, distance: number) {
    if (
      !distance ||
      typeof row.animate !== 'function' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) return
    const animation = row.animate(
      [{ transform: `translateY(${distance}px)` }, { transform: 'translateY(0)' }],
      { duration: 180, easing: 'ease-out' },
    )
    rowAnimationsRef.current.set(row, animation)
    animation.onfinish = () => {
      if (rowAnimationsRef.current.get(row) === animation) rowAnimationsRef.current.delete(row)
    }
  }

  function startDrag(event: ReactPointerEvent<HTMLButtonElement>, id: string) {
    if (event.button > 0 || scriptures.length < 2) return
    const list = listRef.current
    const row = event.currentTarget.closest<HTMLElement>('[data-track-id]')
    if (!list || !row) return
    const rowTop = row.getBoundingClientRect().top
    rowAnimationsRef.current.get(row)?.cancel()
    rowAnimationsRef.current.delete(row)
    event.preventDefault()
    list.setPointerCapture?.(event.pointerId)
    const ids = scriptures.map((scripture) => scripture.id)
    draggingIdRef.current = id
    draftRef.current = ids
    dragPointerRef.current = { id: event.pointerId, offset: event.clientY - rowTop, y: event.clientY }
    dragRowRef.current = row
    updateDragPosition()
    setDraftIds(ids)
    setDragId(id)
  }

  function updateDragPosition() {
    const list = listRef.current
    const row = dragRowRef.current
    const pointer = dragPointerRef.current
    if (!list || !row || !pointer) return
    const top = list.getBoundingClientRect().top + row.offsetTop - list.scrollTop
    row.style.transform = `translateY(${pointer.y - pointer.offset - top}px)`
  }

  function updateDrag(y: number) {
    const id = draggingIdRef.current
    const current = draftRef.current
    const pointer = dragPointerRef.current
    const list = listRef.current
    if (!id || !current || !pointer || !list) return
    pointer.y = y
    updateDragPosition()
    const listTop = list.getBoundingClientRect().top - list.scrollTop
    const rows = [...list.querySelectorAll<HTMLElement>('[data-track-id]')]
    const target = rows.filter((row) =>
      row !== dragRowRef.current && y > listTop + row.offsetTop + row.offsetHeight / 2,
    ).length
    if (target === current.indexOf(id)) return
    rowPositionsRef.current = new Map(
      rows.map((row) => [row.dataset.trackId ?? '', row.getBoundingClientRect().top]),
    )
    const next = moveInOrder(current, id, target)
    draftRef.current = next
    setDraftIds(next)
  }

  function scrollDuringDrag() {
    dragScrollFrameRef.current = null
    const list = listRef.current
    const pointer = dragPointerRef.current
    if (!list || !pointer) return
    const scrollList = list.scrollHeight > list.clientHeight
    const bounds = list.getBoundingClientRect()
    const dockTop = document.querySelector<HTMLElement>('.bottom-player')?.getBoundingClientRect().top ?? window.innerHeight
    const navTop = document.querySelector<HTMLElement>('.app-navigation')?.getBoundingClientRect().top ?? window.innerHeight
    const top = scrollList ? bounds.top : 0
    const bottom = scrollList ? bounds.bottom : Math.min(window.innerHeight, dockTop, navTop)
    const edge = 36
    const distance = pointer.y < top + edge
      ? -Math.min(12, Math.max(0, (top + edge - pointer.y) / 3))
      : pointer.y > bottom - edge
        ? Math.min(12, Math.max(0, (pointer.y - bottom + edge) / 3))
        : 0
    if (!distance) return
    if (scrollList) {
      const lastRow = list.querySelector<HTMLElement>('[data-track-id]:last-child')
      if (!lastRow) return
      const maxScroll = Math.max(0, lastRow.offsetTop + lastRow.offsetHeight - list.clientHeight)
      const previous = list.scrollTop
      list.scrollTop = Math.max(0, Math.min(maxScroll, previous + distance))
      if (list.scrollTop === previous) return
    } else {
      const previous = window.scrollY
      window.scrollBy(0, distance)
      if (window.scrollY === previous) return
    }
    updateDrag(pointer.y)
    dragScrollFrameRef.current = requestAnimationFrame(scrollDuringDrag)
  }

  function dragOver(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerId !== dragPointerRef.current?.id) return
    updateDrag(event.clientY)
    if (dragScrollFrameRef.current === null) {
      dragScrollFrameRef.current = requestAnimationFrame(scrollDuringDrag)
    }
  }

  function endDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const id = draggingIdRef.current
    const finalIds = draftRef.current
    if (event.pointerId !== dragPointerRef.current?.id) return
    if (dragScrollFrameRef.current !== null) {
      cancelAnimationFrame(dragScrollFrameRef.current)
      dragScrollFrameRef.current = null
    }
    const row = dragRowRef.current
    if (row) {
      const currentTop = row.getBoundingClientRect().top
      row.style.transform = ''
      animateRow(row, currentTop - row.getBoundingClientRect().top)
    }
    draggingIdRef.current = null
    draftRef.current = null
    dragPointerRef.current = null
    dragRowRef.current = null
    setDraftIds(null)
    setDragId(null)
    if (!id || !finalIds || event.type === 'pointercancel') return
    if (finalIds.some((value, index) => value !== scriptures[index]?.id)) {
      focusHandleIdRef.current = id
      onReorder(finalIds)
    }
  }

  function keyboardMove(event: ReactKeyboardEvent<HTMLButtonElement>, id: string) {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    event.preventDefault()
    const ids = scriptures.map((scripture) => scripture.id)
    const index = ids.indexOf(id)
    const target = event.key === 'ArrowUp' ? index - 1 : index + 1
    if (target < 0 || target >= ids.length) return
    focusHandleIdRef.current = id
    onReorder(moveInOrder(ids, id, target))
    setNotice(`${byId.get(id)?.reference ?? 'Verse'} moved to position ${target + 1} of ${ids.length}.`)
  }

  return { displayed, draftIds, dragId, notice, listRef, dragPointerRef, startDrag, updateDrag, dragOver, endDrag, keyboardMove }
}

function FolderDetailsDialog({
  folder,
  onSave,
  onClose,
}: {
  folder: ScriptureFolder
  onSave: (name: string, description: string) => string | null
  onClose: () => void
}) {
  const [name, setName] = useState(folder.name)
  const [description, setDescription] = useState(folder.description ?? '')
  const [error, setError] = useState<string | null>(null)
  const dialogRef = useRef<HTMLDialogElement | null>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || dialog.open) return
    if (typeof dialog.showModal === 'function') {
      dialog.showModal()
    } else {
      dialog.setAttribute('open', '')
    }
    slideDialogIn(dialog)
    dialog.querySelector<HTMLInputElement>('#edit-folder-name')?.focus()
  }, [])

  function close() {
    const dialog = dialogRef.current
    function finishClosing() {
      closeDialogElement(dialog)
      onClose()
    }
    if (dialog?.open) slideDialogOut(dialog, finishClosing)
    else finishClosing()
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const result = onSave(name, description.trim())
    if (result) {
      setError(result)
    } else {
      close()
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="folder-dialog folder-details-dialog"
      aria-labelledby="edit-folder-title"
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close()
      }}
    >
      <form className="folder-details-form" onSubmit={submit}>
        <h2 id="edit-folder-title">Edit folder</h2>
        <label htmlFor="edit-folder-name">Folder name</label>
        <input
          id="edit-folder-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={40}
          required
        />
        <label htmlFor="edit-folder-description">Description (optional)</label>
        <textarea
          id="edit-folder-description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          rows={4}
        />
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="folder-details-actions">
          <button className="button button-secondary" type="button" onClick={close}>Cancel</button>
          <button className="button button-primary" type="submit">Save changes</button>
        </div>
      </form>
    </dialog>
  )
}

type FolderActionsProps = {
  folder: ScriptureFolder
  onRename: () => void
  onDelete: () => void
  onAddVerse?: () => void
  albumMenu?: boolean
}

function FolderActions({ folder, onRename, onDelete, onAddVerse, albumMenu = false }: FolderActionsProps) {
  const [isOpen, setIsOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement | null>(null)

  function close() {
    setIsOpen(false)
    buttonRef.current?.focus()
  }

  function renderActions(dismiss: (action?: () => void) => void) {
    return (
      <>
        <button type="button" onClick={() => dismiss(onRename)}>{albumMenu ? 'Rename folder' : 'Rename'}</button>
        {onAddVerse && <button type="button" onClick={() => dismiss(onAddVerse)}>Add verse</button>}
        <button type="button" className="is-danger" aria-label={`Delete ${folder.name} folder`} onClick={() => dismiss(onDelete)}>{albumMenu ? 'Delete folder' : 'Delete'}</button>
      </>
    )
  }

  return (
    <div className={`folder-actions${isOpen ? ' is-open' : ''}`}>
      <button
        ref={buttonRef}
        className="folder-actions-button"
        type="button"
        aria-label={`${albumMenu ? 'Album options for' : 'Options for'} ${folder.name} folder`}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={() => {
          setIsOpen((open) => !open)
        }}
      >
        <svg aria-hidden="true" viewBox="0 0 20 20">
          <circle cx="4" cy="10" r="1.5" />
          <circle cx="10" cy="10" r="1.5" />
          <circle cx="16" cy="10" r="1.5" />
        </svg>
      </button>
      {isOpen && <OptionsSheet title={`${folder.name} options`} onDismiss={close}>{renderActions}</OptionsSheet>}
    </div>
  )
}

type NewFolderFormProps = {
  error: string
  onCreate: (name: string, icon: FolderIconId, description: string) => boolean
  onCancel: () => void
}

function NewFolderForm({ error, onCreate, onCancel }: NewFolderFormProps) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [icon, setIcon] = useState<FolderIconId>('folder')
  const [category, setCategory] = useState<FolderIconCategory>('Popular')
  const [nameError, setNameError] = useState('')
  const iconPickerRef = useRef<HTMLDivElement | null>(null)
  const categories: FolderIconCategory[] = ['Popular', 'Faith', 'People', 'Places', 'Objects', 'Symbols', 'All']
  const visibleIcons = folderIcons.filter((item) =>
    item.id !== 'dove' && item.id !== 'lamb' && (category === 'All' || (category === 'Popular' ? item.popular : item.category === category)),
  )

  useEffect(() => {
    if (iconPickerRef.current) iconPickerRef.current.scrollTop = 0
  }, [category])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const cleanName = name.trim()
    if (!cleanName) {
      setNameError('Enter a folder name.')
      return
    }
    setNameError('')
    onCreate(cleanName, icon, description.trim())
  }

  return (
    <form id="new-folder-form" className="folder-form" onSubmit={submit}>
      <button className="folder-dialog-close" type="button" aria-label="Close create folder dialog" onClick={onCancel}>
        <svg aria-hidden="true" viewBox="0 0 20 20"><path d="m5 5 10 10M15 5 5 15" /></svg>
      </button>
      <div className="folder-dialog-heading">
        <div className="folder-dialog-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M3 5h7l2 2h9v7M3 5v14h9M17 15v7M13.5 18.5h7" /></svg>
        </div>
        <div>
          <h2 id="folder-dialog-title">Create New Folder</h2>
          <p>Organize your verses by topic, theme or study.</p>
        </div>
      </div>
      <label className="folder-name-label" htmlFor="new-folder-name">Folder Name</label>
      <input id="new-folder-name" autoFocus value={name} onChange={(event) => {
        setName(event.target.value)
        setNameError('')
      }} placeholder="e.g., Humility, Grace, Prayer" maxLength={40} required />
      {(nameError || error) && <p className="form-error" role="alert">{nameError || error}</p>}
      <label className="folder-description-label" htmlFor="new-folder-description">Description (optional)</label>
      <textarea
        id="new-folder-description"
        value={description}
        onChange={(event) => setDescription(event.target.value)}
        rows={3}
      />
      <div className="folder-icon-heading" id="folder-icons-label">Choose an Icon</div>
      <div className="folder-icon-categories" aria-label="Icon categories">
        {categories.map((item) => (
          <button key={item} type="button" aria-pressed={category === item} onClick={() => setCategory(item)}>{item}</button>
        ))}
      </div>
      <div ref={iconPickerRef} className="folder-icon-picker" role="group" aria-labelledby="folder-icons-label">
        {visibleIcons.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-label={`${item.label} icon`}
            title={item.label}
            aria-pressed={icon === item.id}
            onClick={() => setIcon(item.id)}
          >
            <FolderIcon name={item.id} />
          </button>
        ))}
      </div>
      {visibleIcons.length > 12 && <p className="folder-icon-scroll-hint">Scroll for more icons</p>}
      <div className="folder-form-actions">
        <button className="folder-cancel-button" type="button" onClick={onCancel}>Cancel</button>
        <button className="folder-submit-button" type="submit"><span aria-hidden="true">＋</span> Create Folder</button>
      </div>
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
  const dialogRef = useRef<HTMLDialogElement | null>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || dialog.open) return
    if (typeof dialog.showModal === 'function') {
      dialog.showModal()
    } else {
      dialog.setAttribute('open', '')
    }
    slideDialogIn(dialog)
    dialog.querySelector<HTMLSelectElement>('select')?.focus()
  }, [])

  function close() {
    const dialog = dialogRef.current
    function finishClosing() {
      closeDialogElement(dialog)
      onCancel()
    }
    if (dialog?.open) slideDialogOut(dialog, finishClosing)
    else finishClosing()
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onSave(folderId || null, parseTags(tagInput))
    close()
  }

  return (
    <dialog
      ref={dialogRef}
      className="folder-dialog folder-details-dialog"
      aria-labelledby="organize-dialog-title"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault()
          close()
        }
      }}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close()
      }}
    >
    <form className="organize-form" onSubmit={submit}>
      <h2 id="organize-dialog-title">Organize verse</h2>
      <p>{scripture.reference}</p>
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
        <button className="button button-secondary" type="button" onClick={close}>Cancel</button>
        <button className="button button-primary" type="submit">Save organization</button>
      </div>
    </form>
    </dialog>
  )
}

export default App
