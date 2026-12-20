import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { collectionVerseId, type StudyCollection } from './studyCollections'
import WeeklyAttribution from './WeeklyAttribution'

type Props = {
  collection: StudyCollection
  activeId: string | null
  isMaximized: boolean
  isMobile: boolean
  onToggleMaximized: () => void
  onPlayVerse: (id: string) => void
}

export default function CollectionReading({ collection, activeId, isMaximized, isMobile, onToggleMaximized, onPlayVerse }: Props) {
  const [following, setFollowing] = useState(true)
  const scrollRef = useRef<HTMLDivElement>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const fullscreenButtonRef = useRef<HTMLButtonElement>(null)
  const savedScrollTop = useRef(0)
  const wasMobileModalOpen = useRef(false)
  const mobileModalOpen = isMobile && isMaximized

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (mobileModalOpen && dialog) {
      if (typeof dialog.showModal === 'function') dialog.showModal()
      else dialog.setAttribute('open', '')
      fullscreenButtonRef.current?.focus()
      wasMobileModalOpen.current = true
      return () => {
        if (typeof dialog.close === 'function' && dialog.open) dialog.close()
        else dialog.removeAttribute('open')
      }
    }
    if (wasMobileModalOpen.current) {
      fullscreenButtonRef.current?.focus()
      wasMobileModalOpen.current = false
    }
  }, [mobileModalOpen])

  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = savedScrollTop.current
  }, [mobileModalOpen])

  useLayoutEffect(() => {
    const container = scrollRef.current
    const active = container?.querySelector<HTMLElement>('[aria-current="true"]')
    if (!following || !container || !active) return
    const top = container.scrollTop + active.getBoundingClientRect().top - container.getBoundingClientRect().top -
      (container.clientHeight - active.clientHeight) / 2
    if (typeof container.scrollTo === 'function') {
      container.scrollTo({
        top,
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      })
    } else {
      container.scrollTop = top
    }
  }, [activeId, following, mobileModalOpen])

  const passage = collection.passage
  if (!passage) return null

  const reading = (
    <div className="collection-reading">
      <div className="collection-reading-heading">
        <p className="expanded-card-reference">{collection.reference}</p>
        <div className="collection-reading-actions">
          {(!following || mobileModalOpen) && <button type="button" aria-label="Follow playback" title="Follow playback" aria-pressed={mobileModalOpen ? following : undefined} onClick={() => setFollowing(true)}>
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="7" />
              <circle cx="12" cy="12" r="2" />
              <path d="M12 2v3m0 14v3M2 12h3m14 0h3" />
            </svg>
          </button>}
          <button ref={fullscreenButtonRef} type="button" aria-label={isMaximized ? 'Exit full screen' : 'Full screen'} title={isMaximized ? 'Exit full screen' : 'Full screen'} aria-pressed={isMaximized} onClick={() => {
            savedScrollTop.current = scrollRef.current?.scrollTop ?? 0
            onToggleMaximized()
          }}>
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d={isMaximized ? 'M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5' : 'M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5'} />
            </svg>
          </button>
        </div>
      </div>
      <div
        ref={scrollRef}
        className="collection-reading-scroll"
        role="region"
        aria-label={`${collection.title} passage`}
        tabIndex={0}
        onWheel={() => setFollowing(false)}
        onTouchMove={() => setFollowing(false)}
        onPointerDown={() => setFollowing(false)}
        onKeyDown={(event) => {
          if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) setFollowing(false)
        }}
      >
        {passage.heading && <p className="collection-reading-introduction"><strong>{passage.heading}</strong></p>}
        {passage.superscription && <p className="collection-reading-introduction">{passage.superscription}</p>}
        {passage.verses.map((verse) => (
          <button
            key={verse.number}
            className="collection-reading-verse"
            type="button"
            aria-label={`Play ${passage.chapter}:${verse.number}`}
            aria-describedby={`collection-${collection.id}-verse-${verse.number}`}
            aria-current={activeId === collectionVerseId(collection.id, verse.number) ? 'true' : undefined}
            onClick={() => {
              setFollowing(true)
              onPlayVerse(collectionVerseId(collection.id, verse.number))
            }}
          >
            <span className="collection-reading-number">{verse.number}</span>{' '}
            <span id={`collection-${collection.id}-verse-${verse.number}`}>{verse.text}</span>
          </button>
        ))}
        <p className="collection-reading-amen" aria-current={activeId === collectionVerseId(collection.id, 'amen') ? 'true' : undefined}>Amen</p>
      </div>
    </div>
  )

  if (!mobileModalOpen) return reading
  return createPortal(
    <dialog
      ref={dialogRef}
      className="collection-fullscreen-dialog"
      aria-label={`${collection.title} full-screen passage`}
      aria-modal="true"
      onCancel={(event) => {
        event.preventDefault()
        event.stopPropagation()
        savedScrollTop.current = scrollRef.current?.scrollTop ?? 0
        onToggleMaximized()
      }}
    >
      {reading}
      <p className="collection-fullscreen-copyright"><WeeklyAttribution reference={`${passage.reference}, NASB`} /></p>
    </dialog>,
    document.body,
  )
}
