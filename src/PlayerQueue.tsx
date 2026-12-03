import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { moveInOrder } from './playlistOrder'

export type QueueItem = {
  id: string
  reference: string
  detail: string
  type?: string
}

type Props = {
  items: QueueItem[]
  startNumber: number
  onReorder: (original: string[], reordered: string[]) => boolean
}

function PlayerQueue({ items, startNumber, onReorder }: Props) {
  const [draft, setDraft] = useState<string[] | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const listRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{
    pointerId: number
    id: string
    original: string[]
    ids: string[]
    row: HTMLElement
    offset: number
    y: number
  } | null>(null)
  const frameRef = useRef<number | null>(null)
  const byId = new Map(items.map((item) => [item.id, item]))
  const displayed = (draft ?? items.map((item) => item.id))
    .map((id) => byId.get(id))
    .filter((item): item is QueueItem => Boolean(item))

  useEffect(() => () => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
  }, [])

  function updateDrag(y: number) {
    const list = listRef.current
    const drag = dragRef.current
    if (!list || !drag) return
    drag.y = y
    const top = list.getBoundingClientRect().top + drag.row.offsetTop - list.scrollTop
    drag.row.style.transform = `translateY(${y - drag.offset - top}px)`
    const target = [...list.querySelectorAll<HTMLElement>('[data-queue-id]')]
      .filter((row) => row !== drag.row && y > list.getBoundingClientRect().top - list.scrollTop + row.offsetTop + row.offsetHeight / 2)
      .length
    if (target !== drag.ids.indexOf(drag.id)) {
      drag.ids = moveInOrder(drag.ids, drag.id, target)
      setDraft(drag.ids)
    }
  }

  useEffect(() => {
    if (dragRef.current) updateDrag(dragRef.current.y)
  }, [draft])

  function scrollDuringDrag() {
    frameRef.current = null
    const list = listRef.current
    const drag = dragRef.current
    if (!list || !drag) return
    const bounds = list.getBoundingClientRect()
    const distance = drag.y < bounds.top + 36
      ? -Math.min(12, Math.max(0, (bounds.top + 36 - drag.y) / 3))
      : drag.y > bounds.bottom - 36
        ? Math.min(12, Math.max(0, (drag.y - bounds.bottom + 36) / 3))
        : 0
    const last = list.querySelector<HTMLElement>('[data-queue-id]:last-child')
    if (!distance || !last) return
    const maxScroll = Math.max(0, last.offsetTop + last.offsetHeight - list.clientHeight)
    const previous = list.scrollTop
    list.scrollTop = Math.max(0, Math.min(maxScroll, previous + distance))
    if (list.scrollTop === previous) return
    updateDrag(drag.y)
    frameRef.current = requestAnimationFrame(scrollDuringDrag)
  }

  function startDrag(event: PointerEvent<HTMLButtonElement>, id: string) {
    if (event.button > 0 || items.length < 2) return
    const list = listRef.current
    const row = event.currentTarget.closest<HTMLElement>('[data-queue-id]')
    if (!list || !row) return
    event.preventDefault()
    list.setPointerCapture?.(event.pointerId)
    const ids = items.map((item) => item.id)
    dragRef.current = {
      pointerId: event.pointerId, id, original: ids, ids, row,
      offset: event.clientY - row.getBoundingClientRect().top, y: event.clientY,
    }
    setDraft(ids)
    setDragId(id)
  }

  function finishDrag(event: PointerEvent<HTMLDivElement>, cancelled = false) {
    const drag = dragRef.current
    if (!drag || event.pointerId !== drag.pointerId) return
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    frameRef.current = null
    drag.row.style.transform = ''
    dragRef.current = null
    setDraft(null)
    setDragId(null)
    if (!cancelled && drag.ids.some((id, index) => id !== drag.original[index])) {
      if (onReorder(drag.original, drag.ids)) {
        setNotice(`${byId.get(drag.id)?.reference ?? 'Verse'} moved to position ${drag.ids.indexOf(drag.id) + 1} of ${drag.ids.length}.`)
      }
    }
  }

  function keyboardMove(event: KeyboardEvent<HTMLButtonElement>, item: QueueItem) {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    event.preventDefault()
    const ids = items.map((verse) => verse.id)
    const target = ids.indexOf(item.id) + (event.key === 'ArrowUp' ? -1 : 1)
    if (target < 0 || target >= ids.length) return
    if (onReorder(ids, moveInOrder(ids, item.id, target))) {
      setNotice(`${item.reference} moved to position ${target + 1} of ${ids.length}.`)
    }
  }

  return (
    <section className="player-queue" aria-labelledby="player-queue-title">
      <div className="player-queue-heading">
        <h3 id="player-queue-title">
          <svg aria-hidden="true" viewBox="0 0 20 20"><path d="M7 5h10M7 10h10M7 15h10" /><circle cx="3" cy="5" r="1" /><circle cx="3" cy="10" r="1" /><circle cx="3" cy="15" r="1" /></svg>
          Up Next ({items.length})
        </h3>
        {items.length > 1 && <span><svg aria-hidden="true" viewBox="0 0 20 20"><path d="M4 5h12M6 10h8M4 15h12M10 2v16m0-16-2 2m2-2 2 2m-2 14-2-2m2 2 2-2" /></svg>Drag to reorder</span>}
      </div>
      {items.length === 0 ? <p className="player-queue-empty">No upcoming verses.</p> : (
        <div
          className="player-queue-list"
          role="list"
          aria-label="Upcoming verses"
          tabIndex={0}
          ref={listRef}
          onPointerMove={(event) => {
            if (event.pointerId !== dragRef.current?.pointerId) return
            updateDrag(event.clientY)
            if (frameRef.current === null) frameRef.current = requestAnimationFrame(scrollDuringDrag)
          }}
          onPointerUp={(event) => finishDrag(event)}
          onPointerCancel={(event) => finishDrag(event, true)}
          onScroll={() => { if (dragRef.current) updateDrag(dragRef.current.y) }}
        >
          {displayed.map((item, index) => (
            <div className={`player-queue-row${dragId === item.id ? ' is-dragging' : ''}`} role="listitem" data-queue-id={item.id} key={item.id}>
              <button
                type="button"
                className="player-queue-handle"
                aria-label={`Reorder upcoming ${item.reference}`}
                title="Drag to reorder, or use the up and down arrow keys"
                disabled={items.length < 2}
                onPointerDown={(event) => startDrag(event, item.id)}
                onKeyDown={(event) => keyboardMove(event, item)}
              >
                <svg aria-hidden="true" viewBox="0 0 20 20">
                  <circle cx="7" cy="5" r="1.4" /><circle cx="13" cy="5" r="1.4" />
                  <circle cx="7" cy="10" r="1.4" /><circle cx="13" cy="10" r="1.4" />
                  <circle cx="7" cy="15" r="1.4" /><circle cx="13" cy="15" r="1.4" />
                </svg>
              </button>
              <span className="player-queue-number">{startNumber + index}</span>
              <div className="player-queue-copy">
                <strong>{item.reference}</strong>
                <span>{item.detail}</span>
              </div>
              {item.type && <span className={`player-queue-type${item.type.toLowerCase() === 'command' ? ' is-command' : ''}`}>{item.type}</span>}
            </div>
          ))}
        </div>
      )}
      <p className="visually-hidden" role="status">{notice}</p>
    </section>
  )
}

export default PlayerQueue
