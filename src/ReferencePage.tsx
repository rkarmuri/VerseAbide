import { useEffect, useLayoutEffect, useRef, useState, type MutableRefObject, type TouchEvent as ReactTouchEvent, type WheelEvent as ReactWheelEvent } from 'react'
import {
  fetchAvailableBibles, fetchBibleChapter,
  type LocalBible, type LocalTranslation,
} from './localBible'
import { trackBibleView, type ApiBibleChapterText } from './apiBible'
import PassagePicker from './PassagePicker'
import { parseChapterContent, type ReferenceTarget } from './referenceUtils'
import { useReferenceDialog } from './useReferenceDialog'
import './ReferencePage.css'

type Translation = LocalTranslation
type AvailableBible = LocalBible
type Bookmark = { code: string; chapterId: string; label: string }
type FontFamily = 'classic' | 'georgia' | 'sans'
type ThemeMode = 'system' | 'light' | 'dark'
type Direction = 'previous' | 'next'
type Saved = { bookmarks: Bookmark[]; highlights: string[]; fontSize: number; verticalScrolling: boolean; fontFamily: FontFamily }
type Props = {
  active?: boolean
  capturePositionRef?: MutableRefObject<(() => void) | null>
  restorePagePosition?: boolean
  target: ReferenceTarget | null
  translation?: string
  notice?: string
  themeMode: ThemeMode
  onThemeChange: (mode: ThemeMode) => void
}

const STORAGE_KEY = 'verseabide.reference.v1'
const MAX_LOADED_CHAPTERS = 15
const defaultSaved: Saved = { bookmarks: [], highlights: [], fontSize: 1, verticalScrolling: true, fontFamily: 'classic' }
const codes: Translation[] = ['WEB', 'ASV', 'KJV', 'BSB']
const fontFamilies: FontFamily[] = ['classic', 'georgia', 'sans']

function readSaved(): { saved: Saved; error: string } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { saved: defaultSaved, error: '' }
    const value: unknown = JSON.parse(raw)
    if (!value || typeof value !== 'object') throw new Error('Invalid data')
    const data = value as Partial<Saved>
    if (!Array.isArray(data.bookmarks) || !data.bookmarks.every((item) =>
      item && typeof item.code === 'string' && typeof item.chapterId === 'string' && typeof item.label === 'string',
    ) || !Array.isArray(data.highlights) || !data.highlights.every((item) => typeof item === 'string') ||
      typeof data.fontSize !== 'number' || ![0, 1, 2].includes(data.fontSize) ||
      (data.verticalScrolling !== undefined && typeof data.verticalScrolling !== 'boolean') ||
      (data.fontFamily !== undefined && !fontFamilies.includes(data.fontFamily))) throw new Error('Invalid data')
    return { saved: {
      bookmarks: data.bookmarks,
      highlights: data.highlights,
      fontSize: data.fontSize,
      verticalScrolling: data.verticalScrolling ?? true,
      fontFamily: data.fontFamily ?? 'classic',
    }, error: '' }
  } catch {
    return { saved: defaultSaved, error: 'Reference preferences could not be loaded from browser storage. They will not be overwritten.' }
  }
}

function ReferencePage({ active = true, capturePositionRef, restorePagePosition = true, target, translation, notice, themeMode, onThemeChange }: Props) {
  const [initialSaved] = useState(readSaved)
  const [saved, setSaved] = useState(initialSaved.saved)
  const [storageError, setStorageError] = useState(initialSaved.error)
  const [bibles, setBibles] = useState<AvailableBible[]>([])
  const [code, setCode] = useState<Translation>(
    codes.find((item) => item === translation?.trim().toUpperCase()) ?? 'WEB',
  )
  const [chapterId, setChapterId] = useState(target?.chapterId ?? 'JHN.15')
  const [anchorId, setAnchorId] = useState(target?.chapterId ?? 'JHN.15')
  const [chapters, setChapters] = useState<ApiBibleChapterText[]>([])
  const [loadedBibleId, setLoadedBibleId] = useState('')
  const [streamLoading, setStreamLoading] = useState<Record<Direction, boolean>>({ previous: false, next: false })
  const [streamErrors, setStreamErrors] = useState<Record<Direction, string>>({ previous: '', next: '' })
  const [streamEnd, setStreamEnd] = useState<Record<Direction, boolean>>({ previous: false, next: false })
  const [navigating, setNavigating] = useState(false)
  const [translationsLoading, setTranslationsLoading] = useState(true)
  const [loading, setLoading] = useState('')
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [selectedTarget, setSelectedTarget] = useState(target)
  const [showReaderSettings, setShowReaderSettings] = useState(false)
  const [showPassagePicker, setShowPassagePicker] = useState(false)
  const [controlsVisible, setControlsVisible] = useState(true)
  const [scrollLocked, setScrollLocked] = useState(false)
  const readerRef = useRef<HTMLElement | null>(null)
  const contentRef = useRef<HTMLDivElement | null>(null)
  const settingsButtonRef = useRef<HTMLButtonElement | null>(null)
  const { dialogRef: settingsDialogRef, close: closeReaderSettings } = useReferenceDialog(showReaderSettings, () => {
    setShowReaderSettings(false)
    settingsButtonRef.current?.focus({ preventScroll: true })
  })
  const pickerButtonRef = useRef<HTMLButtonElement | null>(null)
  const chromeRef = useRef<HTMLDivElement | null>(null)
  const streamGeneration = useRef(0)
  const pendingDirections = useRef<Record<Direction, boolean>>({ previous: false, next: false })
  const prependAnchor = useRef<{ element: HTMLElement; top: number } | null>(null)
  const adjustingScroll = useRef(false)
  const activeChapter = useRef(chapterId)
  const scrolledTarget = useRef<{ target: ReferenceTarget; bibleId: string } | null>(null)
  const continuousEnabled = useRef(saved.verticalScrolling && !scrollLocked)
  const horizontalEntry = useRef<string | null>(null)
  const horizontalPending = useRef(false)
  const touchStart = useRef<{ x: number; y: number; atStart: boolean; atEnd: boolean } | null>(null)
  const wheelGesture = useRef<{ atStart: boolean; atEnd: boolean; used: boolean; timer: number } | null>(null)
  const readingPosition = useRef<{ y: number; x: number | null } | null>(null)

  const bible = bibles.find((item) => item.code === code)

  useLayoutEffect(() => { continuousEnabled.current = active && saved.verticalScrolling && !scrollLocked }, [active, saved.verticalScrolling, scrollLocked])
  useEffect(() => { activeChapter.current = chapterId }, [chapterId])
  useEffect(() => () => { if (wheelGesture.current) window.clearTimeout(wheelGesture.current.timer) }, [])

  useLayoutEffect(() => {
    if (!active) {
      prependAnchor.current = null
      setShowReaderSettings(false)
      setShowPassagePicker(false)
      setScrollLocked(false)
      return
    }
    const reader = readerRef.current
    if (capturePositionRef) {
      capturePositionRef.current = () => {
        readingPosition.current = {
          y: window.scrollY,
          x: reader?.querySelector<HTMLElement>('.reference-passage.is-horizontal')?.scrollLeft ?? null,
        }
      }
    }
    const restore = () => {
      const position = readingPosition.current
      if (!position) return
      if (restorePagePosition) {
        const before = window.scrollY
        window.scrollTo(0, position.y)
        if (window.scrollY !== before) adjustingScroll.current = true
      }
      const passage = reader?.querySelector<HTMLElement>('.reference-passage.is-horizontal')
      if (passage && position.x !== null) passage.scrollLeft = position.x
    }
    restore()
    const frame = readingPosition.current ? window.requestAnimationFrame(restore) : null
    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame)
      if (capturePositionRef) capturePositionRef.current = null
    }
  }, [active, capturePositionRef, restorePagePosition])

  useEffect(() => {
    if (!active || !scrollLocked) return
    const blockScroll = (event: Event) => {
      if (event.target instanceof Node && contentRef.current?.contains(event.target)) event.preventDefault()
    }
    const blockKeys = (event: KeyboardEvent) => {
      const element = event.target instanceof Element ? event.target : null
      if (!element || !contentRef.current?.contains(element)) return
      if (element?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (event.key === ' ' && element?.closest('button, a, [role="button"]')) return
      if (['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'PageDown', 'PageUp', 'Home', 'End', ' '].includes(event.key)) event.preventDefault()
    }
    window.addEventListener('wheel', blockScroll, { passive: false })
    window.addEventListener('touchmove', blockScroll, { passive: false })
    window.addEventListener('keydown', blockKeys, true)
    return () => {
      window.removeEventListener('wheel', blockScroll)
      window.removeEventListener('touchmove', blockScroll)
      window.removeEventListener('keydown', blockKeys, true)
    }
  }, [active, scrollLocked])

  useEffect(() => {
    let active = true
    setTranslationsLoading(true)
    setError('')
    void fetchAvailableBibles().then((items) => {
      if (!active) return
      setBibles(items)
      setTranslationsLoading(false)
    }).catch((reason: unknown) => {
      if (!active) return
      setError(reason instanceof Error ? reason.message : 'Translations could not be loaded.')
      setTranslationsLoading(false)
    })
    return () => { active = false }
  }, [attempt])

  useEffect(() => {
    const generation = ++streamGeneration.current
    pendingDirections.current = { previous: false, next: false }
    prependAnchor.current = null
    setStreamLoading({ previous: false, next: false })
    setStreamErrors({ previous: '', next: '' })
    setStreamEnd({ previous: false, next: false })
    setNavigating(false)
    scrolledTarget.current = null
    if (!bible || !anchorId) {
      horizontalPending.current = false
      setLoading('')
      setChapters([])
      return
    }
    let active = true
    activeChapter.current = anchorId
    setChapterId(anchorId)
    setLoading('Loading chapter...')
    setError('')
    setChapters([])
    void fetchBibleChapter(bible.bible.id, anchorId).then(({ chapter: result, fumsToken }) => {
      if (!active || streamGeneration.current !== generation) return
      if (typeof result?.content !== 'string' || !result.content.trim()) throw new Error('The chapter response was empty.')
      setChapters([result])
      setLoadedBibleId(bible.bible.id)
      setLoading('')
      horizontalPending.current = false
      trackBibleView(fumsToken)
    }).catch((reason: unknown) => {
      if (!active) return
      setLoading('')
      horizontalPending.current = false
      setError(reason instanceof Error ? reason.message : 'The chapter could not be loaded.')
    })
    return () => { active = false; streamGeneration.current += 1 }
  }, [bible, anchorId, attempt])

  useLayoutEffect(() => {
    if (!active) return
    const anchor = prependAnchor.current
    if (!anchor) return
    prependAnchor.current = null
    if (anchor.element.isConnected) {
      const offset = anchor.element.getBoundingClientRect().top - anchor.top
      if (offset) {
        adjustingScroll.current = true
        window.scrollBy(0, offset)
      }
    }
  }, [active, chapters])

  useLayoutEffect(() => {
    if (!active || saved.verticalScrolling || horizontalEntry.current !== chapterId) return
    const passage = contentRef.current?.querySelector<HTMLElement>('.reference-passage.is-horizontal')
    if (passage) {
      passage.scrollLeft = passage.scrollWidth - passage.clientWidth
      horizontalEntry.current = null
    }
  }, [active, chapters, chapterId, saved.verticalScrolling])

  useEffect(() => {
    if (!active || scrollLocked || loadedBibleId !== bible?.bible.id || !selectedTarget || !chapters.some((item) => item.id === selectedTarget.chapterId)) return
    if (scrolledTarget.current?.target === selectedTarget && scrolledTarget.current.bibleId === loadedBibleId) return
    const element = contentRef.current?.querySelector<HTMLElement>('[data-reference-target="true"]')
    if (element) {
      if (typeof element.scrollIntoView === 'function') element.scrollIntoView({ block: 'center' })
      scrolledTarget.current = { target: selectedTarget, bibleId: loadedBibleId }
    }
  }, [active, bible, chapters, loadedBibleId, selectedTarget, scrollLocked])

  function updateSaved(next: Saved) {
    if (initialSaved.error) return false
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      setSaved(next)
      setStorageError('')
      return true
    } catch {
      setStorageError('Reference preferences could not be saved on this device.')
      return false
    }
  }

  function openChapter(id: string, enterAtEnd = false) {
    horizontalEntry.current = enterAtEnd ? id : null
    const element = Array.from(contentRef.current?.querySelectorAll<HTMLElement>('[data-chapter-id]') ?? [])
      .find((item) => item.dataset.chapterId === id)
    if (saved.verticalScrolling && !scrollLocked && element) {
      activeChapter.current = id
      setChapterId(id)
      setSelectedTarget(null)
      if (typeof element.scrollIntoView === 'function') element.scrollIntoView({ block: 'start' })
      return
    }
    activeChapter.current = id
    setAnchorId(id)
    setChapterId(id)
    setSelectedTarget(null)
  }

  const visibleChapters = loadedBibleId === bible?.bible.id ? chapters : []
  const visibleChapter = visibleChapters.find((item) => item.id === chapterId) ?? null
  const label = visibleChapter?.reference ?? chapterId

  function hideControls() {
    const active = document.activeElement
    const mobileAppControl = window.matchMedia('(max-width: 760px)').matches &&
      active instanceof Element && active.closest('.app-navigation, .bottom-player')
    if (chromeRef.current?.contains(active) || mobileAppControl) {
      contentRef.current?.querySelector<HTMLElement>('.reference-passage')?.focus({ preventScroll: true })
    }
    setControlsVisible(false)
  }

  async function navigateAdjacent(direction: Direction): Promise<boolean> {
    if (!bible || !visibleChapter || navigating || scrollLocked || streamEnd[direction]) return false
    const index = visibleChapters.findIndex((item) => item.id === visibleChapter.id)
    const loaded = visibleChapters[index + (direction === 'previous' ? -1 : 1)]
    if (loaded) { openChapter(loaded.id, !saved.verticalScrolling && direction === 'previous'); return true }
    let id = visibleChapter[direction]?.id
    if (!id) return false
    if (!id.endsWith('.intro')) { openChapter(id, direction === 'previous'); return true }
    const generation = streamGeneration.current
    setNavigating(true)
    setError('')
    try {
      const visited = new Set<string>()
      while (id?.endsWith('.intro')) {
        if (visited.has(id)) throw new Error('The chapter links contain a loop.')
        visited.add(id)
        const { chapter: intro } = await fetchBibleChapter(bible.bible.id, id)
        if (generation !== streamGeneration.current) return false
        if (intro.id !== id) throw new Error('The requested chapter could not be loaded.')
        id = intro[direction]?.id
      }
      if (id) { openChapter(id, direction === 'previous'); return true }
      setStreamEnd((value) => ({ ...value, [direction]: true }))
      return false
    } catch (reason: unknown) {
      if (generation === streamGeneration.current) setError(reason instanceof Error ? reason.message : 'The adjacent chapter could not be loaded.')
      return false
    } finally {
      if (generation === streamGeneration.current) setNavigating(false)
    }
  }

  function navigateHorizontal(direction: Direction) {
    if (saved.verticalScrolling || scrollLocked || horizontalPending.current) return
    horizontalPending.current = true
    void navigateAdjacent(direction).then((opened) => {
      if (!opened) horizontalPending.current = false
    })
  }

  function horizontalEdges(element: HTMLElement) {
    const maximum = Math.max(0, element.scrollWidth - element.clientWidth)
    return { atStart: element.scrollLeft <= 1, atEnd: element.scrollLeft >= maximum - 1 }
  }

  function startHorizontalTouch(event: ReactTouchEvent<HTMLDivElement>) {
    if (saved.verticalScrolling || scrollLocked || event.touches.length !== 1) { touchStart.current = null; return }
    const touch = event.touches[0]
    touchStart.current = { x: touch.clientX, y: touch.clientY, ...horizontalEdges(event.currentTarget) }
  }

  function endHorizontalTouch(event: ReactTouchEvent<HTMLDivElement>) {
    const start = touchStart.current
    touchStart.current = null
    if (!start || event.changedTouches.length !== 1) return
    const touch = event.changedTouches[0]
    const dx = touch.clientX - start.x
    const dy = touch.clientY - start.y
    if (Math.abs(dx) < 45 || Math.abs(dx) <= Math.abs(dy)) return
    if (window.matchMedia('(max-width: 760px)').matches) hideControls()
    if (dx < 0 && start.atEnd) navigateHorizontal('next')
    else if (dx > 0 && start.atStart) navigateHorizontal('previous')
  }

  function horizontalWheel(event: ReactWheelEvent<HTMLDivElement>) {
    if (saved.verticalScrolling || scrollLocked || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return
    const gesture = wheelGesture.current ?? { ...horizontalEdges(event.currentTarget), used: false, timer: 0 }
    window.clearTimeout(gesture.timer)
    gesture.timer = window.setTimeout(() => { wheelGesture.current = null }, 250)
    wheelGesture.current = gesture
    if (gesture.used) return
    if (event.deltaX > 0 && gesture.atEnd) { gesture.used = true; navigateHorizontal('next') }
    else if (event.deltaX < 0 && gesture.atStart) { gesture.used = true; navigateHorizontal('previous') }
  }

  function loadAdjacent(direction: Direction) {
    if (!bible || !saved.verticalScrolling || scrollLocked || streamEnd[direction] || pendingDirections.current[direction]) return
    const edge = direction === 'previous' ? visibleChapters[0] : visibleChapters[visibleChapters.length - 1]
    let id = edge?.[direction]?.id
    if (!id || visibleChapters.some((item) => item.id === id)) return
    const generation = streamGeneration.current
    pendingDirections.current[direction] = true
    setStreamLoading((value) => ({ ...value, [direction]: true }))
    setStreamErrors((value) => ({ ...value, [direction]: '' }))
    void (async () => {
      const visited = new Set<string>()
      while (id) {
        if (visited.has(id)) throw new Error('The chapter links contain a loop.')
        visited.add(id)
        const { chapter: result, fumsToken } = await fetchBibleChapter(bible.bible.id, id)
        if (generation !== streamGeneration.current || !continuousEnabled.current) return
        if (result.id !== id) throw new Error('The requested chapter could not be loaded.')
        if (!/^\d+$/.test(result.number)) {
          id = result[direction]?.id
          continue
        }
        if (typeof result.content !== 'string' || !result.content.trim()) throw new Error('The chapter response was empty.')
        const articles = contentRef.current?.querySelectorAll<HTMLElement>('[data-chapter-id]')
        const pruneFirst = direction === 'next' && (articles?.length ?? 0) >= MAX_LOADED_CHAPTERS && articles?.[0]?.dataset.chapterId !== activeChapter.current
        const pruneLast = direction === 'previous' && (articles?.length ?? 0) >= MAX_LOADED_CHAPTERS && articles?.[articles.length - 1]?.dataset.chapterId !== activeChapter.current
        if (direction === 'previous' || pruneFirst) {
          const element = articles?.[pruneFirst ? 1 : 0]
          if (element) prependAnchor.current = { element, top: element.getBoundingClientRect().top }
        }
        if (pruneFirst || pruneLast) {
          const reopened = pruneFirst ? 'previous' : 'next'
          setStreamEnd((value) => ({ ...value, [reopened]: false }))
          setStreamErrors((value) => ({ ...value, [reopened]: '' }))
        }
        setChapters((items) => {
          if (items.some((item) => item.id === result.id)) return items
          const next = direction === 'previous' ? [result, ...items] : [...items, result]
          if (next.length > MAX_LOADED_CHAPTERS) {
            if (direction === 'previous' && next[next.length - 1].id !== activeChapter.current) next.pop()
            else if (direction === 'next' && next[0].id !== activeChapter.current) next.shift()
          }
          return next
        })
        trackBibleView(fumsToken)
        return
      }
      if (generation === streamGeneration.current) setStreamEnd((value) => ({ ...value, [direction]: true }))
    })().catch((reason: unknown) => {
      if (generation === streamGeneration.current) setStreamErrors((value) => ({
        ...value, [direction]: reason instanceof Error ? reason.message : 'The adjacent chapter could not be loaded.',
      }))
    }).finally(() => {
      if (generation === streamGeneration.current) {
        pendingDirections.current[direction] = false
        setStreamLoading((value) => ({ ...value, [direction]: false }))
      }
    })
  }

  useEffect(() => {
    if (!active || !saved.verticalScrolling || scrollLocked || !visibleChapters.length) return
    let lastY = window.scrollY
    let touchY: number | null = null
    const updateCurrentChapter = () => {
      const articles = Array.from(contentRef.current?.querySelectorAll<HTMLElement>('[data-chapter-id]') ?? [])
      const point = Math.min(window.innerHeight * .3, 200)
      const current = articles.find((item) => item.getBoundingClientRect().bottom > point) ?? articles[articles.length - 1]
      const id = current?.dataset.chapterId
      if (id) { activeChapter.current = id; setChapterId(id) }
    }
    const checkEdge = (direction: Direction) => {
      if (streamErrors[direction] || showReaderSettings || showPassagePicker) return
      const articles = contentRef.current?.querySelectorAll<HTMLElement>('[data-chapter-id]')
      const edge = direction === 'previous' ? articles?.[0] : articles?.[articles.length - 1]
      if (!edge) return
      const rect = edge.getBoundingClientRect()
      if (direction === 'previous' ? rect.top >= -300 : rect.bottom <= window.innerHeight + 300) loadAdjacent(direction)
    }
    const onScroll = () => {
      const y = window.scrollY
      updateCurrentChapter()
      if (adjustingScroll.current) { adjustingScroll.current = false; lastY = y; return }
      if (y !== lastY) {
        if (!showReaderSettings && !showPassagePicker) {
          hideControls()
        }
        checkEdge(y < lastY ? 'previous' : 'next')
      }
      lastY = y
    }
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY) checkEdge(event.deltaY < 0 ? 'previous' : 'next')
    }
    const onTouchStart = (event: TouchEvent) => { touchY = event.touches[0]?.clientY ?? null }
    const onTouchMove = (event: TouchEvent) => {
      const y = event.touches[0]?.clientY
      if (touchY !== null && y !== undefined && y !== touchY) checkEdge(y > touchY ? 'previous' : 'next')
      touchY = y ?? null
    }
    const onKeyDown = (event: KeyboardEvent) => {
      const element = event.target instanceof Element ? event.target : null
      if (event.defaultPrevented || element?.closest('input, textarea, select, [contenteditable="true"], dialog')) return
      if (event.key === ' ' && element?.closest('button, a, [role="button"]')) return
      if (['ArrowUp', 'PageUp', 'Home'].includes(event.key)) checkEdge('previous')
      if (['ArrowDown', 'PageDown', 'End', ' '].includes(event.key)) checkEdge('next')
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('wheel', onWheel, { passive: true })
    window.addEventListener('touchstart', onTouchStart, { passive: true })
    window.addEventListener('touchmove', onTouchMove, { passive: true })
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('wheel', onWheel)
      window.removeEventListener('touchstart', onTouchStart)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('keydown', onKeyDown)
    }
  })

  function toggleHighlight(chapter: string, verse: string) {
    const id = `${code}:${chapter}:${verse}`
    updateSaved({
      ...saved,
      highlights: saved.highlights.includes(id)
        ? saved.highlights.filter((item) => item !== id)
        : [...saved.highlights, id],
    })
    setSelectedTarget(null)
  }

  return (
    <section ref={readerRef} className={`reference-reader${saved.verticalScrolling ? '' : ' is-horizontal'}`} aria-labelledby="reference-title" hidden={!active}>
      <div ref={chromeRef} className={`reference-chrome${!controlsVisible ? ' is-hidden' : ''}`}>
      <header className="reference-header">
        <div><h1 id="reference-title">Reference</h1><p>The whole Bible to read, explore, and study.</p></div>
        <div className="reference-actions">
          <button ref={settingsButtonRef} type="button" aria-label="Reader settings" title="Reader settings" aria-haspopup="dialog" aria-expanded={showReaderSettings} onClick={() => setShowReaderSettings(true)}><svg aria-hidden="true" viewBox="0 0 24 24" strokeLinecap="round" strokeLinejoin="round"><path d="M4 6h3m4 0h9M4 12h8m4 0h4M4 18h1m4 0h11" /><circle cx="9" cy="6" r="2" /><circle cx="14" cy="12" r="2" /><circle cx="7" cy="18" r="2" /></svg></button>
        </div>
      </header>
      <div className="reference-toolbar">
        <span className="reference-current-passage">{label} · {code}</span>
        <button ref={pickerButtonRef} type="button" aria-label="Choose passage" title="Choose passage" aria-haspopup="dialog" aria-expanded={showPassagePicker} onClick={() => setShowPassagePicker(true)}>
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6" /></svg>
        </button>
      </div>
      </div>
      {notice && <p className="reference-notice" role="status">{notice}</p>}
      {storageError && <p className="reference-error" role="alert">{storageError}</p>}
      {showPassagePicker && <PassagePicker
        bibles={bibles}
        translationsLoading={translationsLoading}
        translationsError={!bibles.length && !translationsLoading ? error : ''}
        currentCode={code}
        currentChapterId={chapterId}
        currentVerse={selectedTarget?.chapterId === chapterId ? selectedTarget.firstVerse : undefined}
        onRetryTranslations={() => setAttempt((value) => value + 1)}
        onClose={() => { setShowPassagePicker(false); pickerButtonRef.current?.focus({ preventScroll: true }) }}
        onSelect={(nextCode, nextTarget) => {
          horizontalEntry.current = null
          horizontalPending.current = false
          setCode(nextCode)
          if (nextCode !== code || !saved.verticalScrolling || scrollLocked || !visibleChapters.some((item) => item.id === nextTarget.chapterId)) setAnchorId(nextTarget.chapterId)
          activeChapter.current = nextTarget.chapterId
          setChapterId(nextTarget.chapterId)
          setSelectedTarget(nextTarget)
        }}
      />}
      {showReaderSettings && (
        <dialog ref={settingsDialogRef} className="reference-settings-dialog" aria-labelledby="reader-settings-title" onCancel={(event) => { event.preventDefault(); closeReaderSettings() }} onKeyDown={(event) => { if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); closeReaderSettings() } }} onClick={(event) => { if (event.target === event.currentTarget) closeReaderSettings() }}>
          <div className="reference-settings-heading">
            <div>
              <span className="reference-settings-eyebrow">YOUR READING SPACE</span>
              <h2 id="reader-settings-title">Reader settings</h2>
              <p>Make your reading experience feel like yours.</p>
            </div>
            <button type="button" aria-label="Close reader settings" autoFocus onClick={() => closeReaderSettings()}>×</button>
          </div>
          <div className="reference-settings">
            <section aria-labelledby="reader-appearance-title">
              <h3 id="reader-appearance-title">Appearance</h3>
              <div className="reference-settings-card reference-settings-fields">
                <label>Select theme
                  <select value={themeMode} onChange={(event) => { onThemeChange(event.target.value as ThemeMode); closeReaderSettings() }}>
                    <option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option>
                  </select>
                </label>
                <label>Font size
                  <select value={saved.fontSize} onChange={(event) => { updateSaved({ ...saved, fontSize: Number(event.target.value) }); closeReaderSettings() }}>
                    <option value={0}>Small</option><option value={1}>Medium</option><option value={2}>Large</option>
                  </select>
                </label>
                <label className="reference-settings-font">Font family
                  <select value={saved.fontFamily} onChange={(event) => { updateSaved({ ...saved, fontFamily: event.target.value as FontFamily }); closeReaderSettings() }}>
                    <option value="classic">Classic serif</option><option value="georgia">Georgia</option><option value="sans">Sans serif</option>
                  </select>
                </label>
              </div>
            </section>
            <section aria-labelledby="reader-behavior-title">
              <h3 id="reader-behavior-title">Reading</h3>
              <div className="reference-settings-card reference-settings-toggles">
                <label className="reference-toggle">
                  <span><strong>Vertical scrolling</strong><small id="reference-scrolling-hint">{saved.verticalScrolling ? 'Scroll continuously through chapters.' : 'Swipe horizontally through chapters.'}</small></span>
                  <input type="checkbox" aria-label="Vertical scrolling" aria-describedby="reference-scrolling-hint" checked={saved.verticalScrolling} onChange={(event) => {
                    const verticalScrolling = event.target.checked
                    if (updateSaved({ ...saved, verticalScrolling }) && !verticalScrolling) {
                      setChapters((items) => items.filter((item) => item.id === chapterId))
                      setAnchorId(chapterId)
                    }
                    setControlsVisible(true)
                    closeReaderSettings()
                  }} />
                </label>
                <label className="reference-toggle">
                  <span><strong>Lock toolbar</strong><small id="reference-lock-hint">{scrollLocked ? 'Reader scrolling is locked until switched off.' : 'Prevent scrolling in the reader.'}</small></span>
                  <input type="checkbox" aria-label="Lock toolbar" aria-describedby="reference-lock-hint" checked={scrollLocked} onChange={(event) => { setScrollLocked(event.target.checked); closeReaderSettings() }} />
                </label>
              </div>
            </section>
          </div>
        </dialog>
      )}
      {!bible && !translationsLoading && !error && <p className="reference-error" role="status">{code} is not available for this API.Bible key. Choose another translation or check your license.</p>}
      {(translationsLoading || loading || navigating) && <p role="status">{translationsLoading ? 'Loading translations...' : loading || 'Loading chapter...'}</p>}
      {error && <p className="reference-error" role="alert">{error} <button type="button" onClick={() => { setAnchorId(chapterId); setAttempt((value) => value + 1) }}>Try again</button></p>}
      {visibleChapter && bible && (
        <div ref={contentRef} className="reference-chapter-stream">
        {saved.verticalScrolling && streamLoading.previous && <p role="status" className="reference-previous-loading">Loading previous chapter...</p>}
        {saved.verticalScrolling && streamErrors.previous && <p className="reference-error" role="alert">{streamErrors.previous} <button type="button" disabled={scrollLocked} onClick={() => loadAdjacent('previous')}>Try previous chapter again</button>{scrollLocked && ' Unlock scrolling to retry.'}</p>}
        {(saved.verticalScrolling ? visibleChapters : [visibleChapter]).map((current) => {
          const blocks = parseChapterContent(current.content)
          const targetInChapter = selectedTarget?.chapterId === current.id ? selectedTarget : null
          return <article key={current.id} data-chapter-id={current.id} className={`reference-content reference-size-${saved.fontSize} reference-font-${saved.fontFamily}`} onClick={() => setControlsVisible(true)}>
          <h2>{current.reference}</h2>
          <p className="reference-reading-hint">{saved.verticalScrolling ? 'Select a verse to highlight it. Tap the reading area to show reader controls.' : 'Select a verse to highlight it. Swipe horizontally to keep reading.'}</p>
          {targetInChapter?.spansChapters && <p className="reference-notice">This passage continues beyond this chapter. {saved.verticalScrolling ? 'Scroll down to continue reading.' : 'Swipe left at the end of the chapter to continue reading.'}</p>}
          {targetInChapter && !blocks.some((block) => block.parts.some((part) => {
            const number = Number.parseInt(part.verse ?? '', 10)
            return number >= targetInChapter.firstVerse && number <= targetInChapter.lastVerse
          })) && <p className="reference-notice" role="status">The requested verse was not found in this chapter. Check the translation and passage.</p>}
          {blocks.length === 0 && <p className="reference-error">The chapter content could not be displayed.</p>}
          <div className={`reference-passage${saved.verticalScrolling ? '' : ' is-horizontal'}${scrollLocked ? ' is-locked' : ''}`} role="region" aria-label={saved.verticalScrolling ? 'Scripture passage' : 'Scripture passage, scroll horizontally'} tabIndex={0}
            onTouchStart={startHorizontalTouch}
            onTouchEnd={endHorizontalTouch}
            onTouchCancel={() => { touchStart.current = null }}
            onWheel={horizontalWheel}
            onKeyDown={(event) => {
              if (event.target !== event.currentTarget) return
              if ((saved.verticalScrolling || !controlsVisible) && (event.key === 'Enter' || event.key === ' ')) {
                event.preventDefault()
                setControlsVisible(true)
              } else if (!saved.verticalScrolling && !scrollLocked) {
                const edges = horizontalEdges(event.currentTarget)
                if (event.key === 'ArrowRight' && edges.atEnd) { event.preventDefault(); navigateHorizontal('next') }
                if (event.key === 'ArrowLeft' && edges.atStart) { event.preventDefault(); navigateHorizontal('previous') }
              }
            }}>
          {blocks.map((block, index) => block.heading
            ? <h3 key={index}>{block.parts.map((part) => part.text).join('')}</h3>
            : <p key={index}>{block.parts.map((part, partIndex) => {
              const number = part.verse && Number.parseInt(part.verse, 10)
              const highlighted = part.verse && saved.highlights.includes(`${code}:${current.id}:${part.verse}`)
              const targeted = number && targetInChapter && number >= targetInChapter.firstVerse && number <= targetInChapter.lastVerse
              if (part.number) return <sup key={partIndex}>{part.number} </sup>
              if (!part.verse || !part.text.trim()) return <span key={partIndex}>{part.text}</span>
              return <span role="button" tabIndex={0} key={partIndex} className={`reference-verse${highlighted || targeted ? ' is-highlighted' : ''}`} data-reference-target={Boolean(targeted)} aria-label={`${highlighted ? 'Remove highlight from' : 'Highlight'} verse ${part.verse}: ${part.text.trim()}`} aria-pressed={Boolean(highlighted)} onClick={() => toggleHighlight(current.id, part.verse!)} onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  toggleHighlight(current.id, part.verse!)
                }
              }}>{part.text}</span>
            })}</p>)}
          </div>
          <p className="reference-copyright">{code === 'BSB' ? 'Berean Standard Bible, public domain.' : `${code}, public domain.`}</p>
        </article>
        })}
        {saved.verticalScrolling && streamLoading.next && <p role="status">Loading next chapter...</p>}
        {saved.verticalScrolling && streamErrors.next && <p className="reference-error" role="alert">{streamErrors.next} <button type="button" disabled={scrollLocked} onClick={() => loadAdjacent('next')}>Try next chapter again</button>{scrollLocked && ' Unlock scrolling to retry.'}</p>}
        </div>
      )}
    </section>
  )
}

export default ReferencePage
