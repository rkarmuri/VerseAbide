import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ReferencePage from './ReferencePage'
import weeklySchedule from './weeklySchedule.json'
import { formatSpokenReference, parseChapterContent, parseReference } from './referenceUtils'
import * as localBible from './localBible'

const KEY = 'verseabide.reference.v1'

async function chapterFixture(_bibleId: string, id: string) {
  const links: Record<string, { previous: string | null; next: string | null }> = {
    'JHN.14': { previous: null, next: 'JHN.15' },
    'JHN.15': { previous: 'JHN.14', next: 'JHN.16' },
    'JHN.16': { previous: 'JHN.15', next: 'ACT.1' },
    'ACT.1': { previous: 'JHN.16', next: null },
  }
  const link = (chapterId: string | null | undefined) => chapterId
    ? { id: chapterId, bookId: chapterId.split('.')[0], number: chapterId.split('.')[1] } : null
  const reference = id.startsWith('ACT.') ? `Acts ${id.split('.')[1]}` : `John ${id.split('.')[1]}`
  return { chapter: {
    id, reference, number: id.split('.')[1],
    content: '<p class="s">A heading</p><p><span data-number="1" class="v">1</span>First example. <span data-number="2" class="v">2</span>Second example.</p>',
    next: link(links[id]?.next), previous: link(links[id]?.previous),
  }, fumsToken: null }
}

describe('Reference reader', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.spyOn(localBible, 'fetchAvailableBibles').mockResolvedValue([
      { bible: { id: 'WEB' }, code: 'WEB', label: 'World English Bible' },
      { bible: { id: 'ASV' }, code: 'ASV', label: 'American Standard Version' },
      { bible: { id: 'KJV' }, code: 'KJV', label: 'King James Version' },
      { bible: { id: 'BSB' }, code: 'BSB', label: 'Berean Standard Bible' },
    ])
    vi.spyOn(localBible, 'fetchBibleChapter').mockImplementation(chapterFixture)
    vi.spyOn(localBible, 'fetchBibleBooks').mockResolvedValue([{ id: 'JHN', name: 'John', nameLong: 'John' }])
    vi.spyOn(localBible, 'fetchBibleChapters').mockResolvedValue([14, 15, 16].map((number) => ({
      id: `JHN.${number}`, number: String(number), reference: `John ${number}`,
    })))
    vi.spyOn(localBible, 'fetchBibleVerses').mockImplementation(async (_id, chapter) =>
      [1, 2].map((number) => ({ id: `${chapter}.${number}`, reference: `John ${chapter.split('.')[1]}:${number}` })))
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })))
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('renders bundled chapters and saves highlights and text size across visits', async () => {
    const user = userEvent.setup()
    const { unmount } = render(<ReferencePage target={null} themeMode="system" onThemeChange={vi.fn()} />)
    expect(await screen.findByRole('heading', { name: 'John 15' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'A heading' })).toBeInTheDocument()
    expect(screen.getByText('WEB, public domain.')).toBeInTheDocument()
    screen.getByRole('button', { name: /^Highlight verse 2:/ }).focus()
    await user.keyboard('{Enter}')
    expect(screen.queryByRole('button', { name: 'Text size' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reader settings' }))
    await user.selectOptions(screen.getByLabelText('Font size'), '2')
    expect(screen.queryByRole('dialog', { name: 'Reader settings' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'John 15' }).closest('article')).toHaveClass('reference-size-2')
    unmount()
    render(<ReferencePage target={null} themeMode="system" onThemeChange={vi.fn()} />)
    expect(await screen.findByRole('button', { name: /^Remove highlight from verse 2:/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('heading', { name: 'John 15' }).closest('article')).toHaveClass('reference-size-2')
    await user.click(screen.getByRole('button', { name: 'Reader settings' }))
    expect(screen.getByLabelText('Font size')).toHaveValue('2')
    await user.selectOptions(screen.getByLabelText('Font size'), '0')
    expect(screen.queryByRole('dialog', { name: 'Reader settings' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'John 15' }).closest('article')).toHaveClass('reference-size-0')
    fireEvent.wheel(window, { deltaY: 100 })
    expect(await screen.findByRole('heading', { name: 'John 16' })).toBeInTheDocument()
  })

  it('shows reader settings without search, bookmarks, or a back button', () => {
    render(<ReferencePage target={null} themeMode="system" onThemeChange={vi.fn()} />)
    const header = screen.getByRole('heading', { name: 'Reference' }).closest('header')!
    expect(within(header).getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual([
      'Reader settings',
    ])
    expect(within(header).queryByRole('button', { name: 'Back' })).not.toBeInTheDocument()
  })

  it('loads chapters in both directions across a book boundary and keeps highlights chapter-specific', async () => {
    const user = userEvent.setup()
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
    render(<ReferencePage target={null} themeMode="system" onThemeChange={vi.fn()} />)
    const article = (await screen.findByRole('heading', { name: 'John 15' })).closest('article')!
    vi.spyOn(article, 'getBoundingClientRect').mockImplementation(() => ({
      top: document.querySelector('[data-chapter-id="JHN.14"]') ? 300 : 100,
      bottom: 200, left: 0, right: 0, width: 0, height: 100, x: 0, y: 0, toJSON: () => ({}),
    }))
    fireEvent.wheel(window, { deltaY: -100 })
    expect(await screen.findByRole('heading', { name: 'John 14' })).toBeInTheDocument()
    expect(scrollBy).toHaveBeenCalledWith(0, 200)
    fireEvent.wheel(window, { deltaY: 100 })
    const john16 = (await screen.findByRole('heading', { name: 'John 16' })).closest('article')!
    await user.click(within(john16).getByRole('button', { name: /^Highlight verse 2:/ }))
    expect(within(john16).getByRole('button', { name: /^Remove highlight from verse 2:/ })).toHaveAttribute('aria-pressed', 'true')
    expect(within(article).getByRole('button', { name: /^Highlight verse 2:/ })).toHaveAttribute('aria-pressed', 'false')
    await waitFor(() => expect(screen.queryByText('Loading next chapter...')).not.toBeInTheDocument())
    fireEvent.wheel(window, { deltaY: 100 })
    await waitFor(() => expect(localBible.fetchBibleChapter).toHaveBeenCalledWith('WEB', 'ACT.1'))
    expect(await screen.findByRole('heading', { name: 'Acts 1' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Acts intro' })).not.toBeInTheDocument()
    expect(localBible.fetchBibleChapter).toHaveBeenCalledTimes(4)
  })

  it('reports adjacent chapter errors and retries without losing the current chapter', async () => {
    const user = userEvent.setup()
    let failed = false
    vi.mocked(localBible.fetchBibleChapter).mockImplementation((id, chapter) => {
      if (chapter === 'JHN.16' && !failed) {
        failed = true
        return Promise.reject(new Error('Chapter unavailable.'))
      }
      return chapterFixture(id, chapter)
    })
    render(<ReferencePage target={null} themeMode="system" onThemeChange={vi.fn()} />)
    await screen.findByRole('heading', { name: 'John 15' })
    fireEvent.wheel(window, { deltaY: 100 })
    expect(await screen.findByRole('alert')).toHaveTextContent('Chapter unavailable.')
    expect(screen.getByRole('heading', { name: 'John 15' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reader settings' }))
    await user.click(screen.getByRole('checkbox', { name: 'Lock toolbar' }))
    expect(screen.getByRole('button', { name: 'Try next chapter again' })).toBeDisabled()
    expect(screen.getByRole('alert')).toHaveTextContent('Unlock scrolling to retry.')
    await user.click(screen.getByRole('button', { name: 'Reader settings' }))
    await user.click(screen.getByRole('checkbox', { name: 'Lock toolbar' }))
    await user.click(screen.getByRole('button', { name: 'Try next chapter again' }))
    expect(await screen.findByRole('heading', { name: 'John 16' })).toBeInTheDocument()
  })

  it('scrolls upward across a book boundary and updates the current chapter', async () => {
    render(<ReferencePage target={{ chapterId: 'ACT.1', firstVerse: 1, lastVerse: 1, spansChapters: false }} themeMode="system" onThemeChange={vi.fn()} />)
    await screen.findByRole('heading', { name: 'Acts 1' })
    fireEvent.wheel(window, { deltaY: -100 })
    const previous = (await screen.findByRole('heading', { name: 'John 16' })).closest('article')!
    expect(screen.queryByRole('heading', { name: 'Acts intro' })).not.toBeInTheDocument()
    vi.spyOn(previous, 'getBoundingClientRect').mockReturnValue({
      top: 0, bottom: 500, left: 0, right: 0, width: 0, height: 500, x: 0, y: 0, toJSON: () => ({}),
    })
    fireEvent.scroll(window)
    expect(screen.getByText('John 16 · WEB')).toBeInTheDocument()
  })

  it('swipes across book boundaries and returns to the end of the previous chapter', async () => {
    localStorage.setItem(KEY, JSON.stringify({
      bookmarks: [], highlights: [], fontSize: 1, verticalScrolling: false, fontFamily: 'classic',
    }))
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(1000)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300)
    render(<ReferencePage target={{ chapterId: 'JHN.16', firstVerse: 1, lastVerse: 1, spansChapters: false }} themeMode="system" onThemeChange={vi.fn()} />)
    await screen.findByRole('heading', { name: 'John 16' })
    const first = screen.getByRole('region', { name: 'Scripture passage, scroll horizontally' })
    first.scrollLeft = 700
    fireEvent.touchStart(first, { touches: [{ clientX: 250, clientY: 100 }] })
    fireEvent.touchEnd(first, { changedTouches: [{ clientX: 100, clientY: 100 }] })
    await screen.findByRole('heading', { name: 'Acts 1' })
    const second = screen.getByRole('region', { name: 'Scripture passage, scroll horizontally' })
    fireEvent.touchStart(second, { touches: [{ clientX: 100, clientY: 100 }] })
    fireEvent.touchEnd(second, { changedTouches: [{ clientX: 250, clientY: 100 }] })
    await screen.findByRole('heading', { name: 'John 16' })
    expect(screen.getByRole('region', { name: 'Scripture passage, scroll horizontally' }).scrollLeft).toBe(700)
    expect(screen.queryByRole('heading', { name: 'Acts intro' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Next chapter' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Previous chapter' })).not.toBeInTheDocument()
  })

  it('keeps swipes within a chapter until an edge is reached', async () => {
    localStorage.setItem(KEY, JSON.stringify({
      bookmarks: [], highlights: [], fontSize: 1, verticalScrolling: false, fontFamily: 'classic',
    }))
    render(<ReferencePage target={null} themeMode="system" onThemeChange={vi.fn()} />)
    await screen.findByRole('heading', { name: 'John 15' })
    const passage = screen.getByRole('region', { name: 'Scripture passage, scroll horizontally' })
    Object.defineProperty(passage, 'scrollWidth', { value: 1000 })
    Object.defineProperty(passage, 'clientWidth', { value: 300 })
    passage.scrollLeft = 200
    fireEvent.touchStart(passage, { touches: [{ clientX: 250, clientY: 100 }] })
    fireEvent.touchEnd(passage, { changedTouches: [{ clientX: 100, clientY: 100 }] })
    expect(screen.getByRole('heading', { name: 'John 15' })).toBeInTheDocument()
    expect(localBible.fetchBibleChapter).not.toHaveBeenCalledWith('WEB', 'JHN.16')
  })

  it('restores horizontal reading position and does not react to other pages while hidden', async () => {
    localStorage.setItem(KEY, JSON.stringify({
      bookmarks: [], highlights: [], fontSize: 1, verticalScrolling: false, fontFamily: 'classic',
    }))
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1)
    const capturePositionRef: { current: (() => void) | null } = { current: null }
    const props = { target: null, themeMode: 'system' as const, onThemeChange: vi.fn(), capturePositionRef }
    const { rerender } = render(<ReferencePage {...props} active />)
    await screen.findByRole('heading', { name: 'John 15' })
    const passage = screen.getByRole('region', { name: 'Scripture passage, scroll horizontally' })
    passage.scrollLeft = 240
    capturePositionRef.current?.()
    rerender(<ReferencePage {...props} active={false} />)
    expect(screen.queryByRole('heading', { name: 'Reference' })).not.toBeInTheDocument()
    passage.scrollLeft = 0
    fireEvent.wheel(window, { deltaY: 100 })
    expect(localBible.fetchBibleChapter).not.toHaveBeenCalledWith('WEB', 'JHN.16')
    rerender(<ReferencePage {...props} active />)
    expect(screen.getByRole('heading', { name: 'John 15' })).toBeInTheDocument()
    expect(passage.scrollLeft).toBe(240)
  })

  it('suspends continuous chapter loading while the reader is hidden', async () => {
    const props = { target: null, themeMode: 'system' as const, onThemeChange: vi.fn() }
    const { rerender } = render(<ReferencePage {...props} active />)
    await screen.findByRole('heading', { name: 'John 15' })
    rerender(<ReferencePage {...props} active={false} />)
    fireEvent.wheel(window, { deltaY: 100 })
    expect(localBible.fetchBibleChapter).not.toHaveBeenCalledWith('WEB', 'JHN.16')
    rerender(<ReferencePage {...props} active />)
    fireEvent.wheel(window, { deltaY: 100 })
    expect(await screen.findByRole('heading', { name: 'John 16' })).toBeInTheDocument()
  })

  it('reveals reader controls on passage tap without losing verse highlighting', async () => {
    const user = userEvent.setup()
    let scrollY = 0
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => scrollY)
    render(<ReferencePage target={null} themeMode="system" onThemeChange={vi.fn()} />)
    await screen.findByRole('heading', { name: 'John 15' })
    const chrome = screen.getByRole('button', { name: 'Choose passage' }).closest('.reference-chrome')!
    screen.getByRole('button', { name: 'Choose passage' }).focus()
    scrollY = 100
    fireEvent.scroll(window)
    expect(chrome).toHaveClass('is-hidden')
    const passage = screen.getByRole('region', { name: 'Scripture passage' })
    expect(passage).toHaveFocus()
    await user.click(within(passage).getByRole('button', { name: /^Highlight verse 2:/ }))
    expect(chrome).not.toHaveClass('is-hidden')
    expect(within(passage).getByRole('button', { name: /^Remove highlight from verse 2:/ })).toHaveAttribute('aria-pressed', 'true')
  })

  it('hides mobile controls on a horizontal swipe and reveals them on tap', async () => {
    localStorage.setItem(KEY, JSON.stringify({
      bookmarks: [], highlights: [], fontSize: 1, verticalScrolling: false, fontFamily: 'classic',
    }))
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query === '(max-width: 760px)' })))
    const user = userEvent.setup()
    render(<ReferencePage target={null} themeMode="system" onThemeChange={vi.fn()} />)
    await screen.findByRole('heading', { name: 'John 15' })
    const chrome = screen.getByRole('button', { name: 'Choose passage' }).closest('.reference-chrome')!
    const passage = screen.getByRole('region', { name: 'Scripture passage, scroll horizontally' })
    Object.defineProperty(passage, 'scrollWidth', { value: 1000 })
    Object.defineProperty(passage, 'clientWidth', { value: 300 })
    passage.scrollLeft = 200
    fireEvent.touchStart(passage, { touches: [{ clientX: 250, clientY: 100 }] })
    fireEvent.touchEnd(passage, { changedTouches: [{ clientX: 100, clientY: 100 }] })
    expect(chrome).toHaveClass('is-hidden')
    await user.click(within(passage).getByRole('button', { name: /^Highlight verse 2:/ }))
    expect(chrome).not.toHaveClass('is-hidden')
    expect(within(passage).getByRole('button', { name: /^Remove highlight from verse 2:/ })).toHaveAttribute('aria-pressed', 'true')
  })

  it('moves focus into the reader when focused mobile navigation is hidden', async () => {
    let scrollY = 0
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => scrollY)
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query === '(max-width: 760px)' })))
    render(<div className="app-shell"><nav className="app-navigation"><button type="button">Navigation</button></nav><ReferencePage target={null} themeMode="system" onThemeChange={vi.fn()} /></div>)
    await screen.findByRole('heading', { name: 'John 15' })
    screen.getByRole('button', { name: 'Navigation' }).focus()
    scrollY = 100
    fireEvent.scroll(window)
    expect(screen.getByRole('region', { name: 'Scripture passage' })).toHaveFocus()
  })

  it('discards a pending neighboring chapter after navigating away', async () => {
    const user = userEvent.setup()
    let finishChapter: ((response: Awaited<ReturnType<typeof chapterFixture>>) => void) | undefined
    vi.mocked(localBible.fetchBibleChapter).mockImplementation((id, chapter) => {
      if (chapter === 'JHN.16') {
        return new Promise<Awaited<ReturnType<typeof chapterFixture>>>((resolve) => { finishChapter = resolve })
      }
      return chapterFixture(id, chapter)
    })
    render(<ReferencePage target={null} themeMode="system" onThemeChange={vi.fn()} />)
    await screen.findByRole('heading', { name: 'John 15' })
    fireEvent.wheel(window, { deltaY: 100 })
    await waitFor(() => expect(finishChapter).toBeDefined())
    await user.click(screen.getByRole('button', { name: 'Choose passage' }))
    await user.click(screen.getByRole('button', { name: 'WEB' }))
    await user.click(await screen.findByRole('button', { name: 'John' }))
    await user.click(await screen.findByRole('button', { name: '14' }))
    await user.click(await screen.findByRole('button', { name: 'John 14:1' }))
    await screen.findByRole('heading', { name: 'John 14' })
    const response = await chapterFixture('WEB', 'JHN.16')
    await act(async () => { finishChapter!(response) })
    await waitFor(() => expect(screen.queryByText('Loading next chapter...')).not.toBeInTheDocument())
    expect(screen.queryByRole('heading', { name: 'John 16' })).not.toBeInTheDocument()
  })

  it('limits loaded chapters and reloads an evicted chapter when scrolling back', async () => {
    vi.mocked(localBible.fetchBibleChapter).mockImplementation(async (_bibleId, id) => {
      const number = Number(id.split('.')[1])
      const link = (n: number) => ({ id: `JHN.${n}`, bookId: 'JHN', number: String(n) })
      return {
        chapter: {
          id, reference: `John ${number}`, number: String(number),
          content: '<p><span data-number="1" class="v">1</span>Example.</p>',
          previous: number > 1 ? link(number - 1) : null,
          next: number < 17 ? link(number + 1) : null,
        },
        fumsToken: null,
      }
    })
    const { container } = render(<ReferencePage target={{ chapterId: 'JHN.1', firstVerse: 1, lastVerse: 1, spansChapters: false }} themeMode="system" onThemeChange={vi.fn()} />)
    await screen.findByRole('heading', { name: 'John 1' })
    for (let number = 2; number <= 16; number += 1) {
      fireEvent.wheel(window, { deltaY: 100 })
      await screen.findByRole('heading', { name: `John ${number}` })
      await waitFor(() => expect(screen.queryByText('Loading next chapter...')).not.toBeInTheDocument())
      fireEvent.scroll(window)
    }
    expect(container.querySelectorAll('[data-chapter-id]')).toHaveLength(15)
    expect(screen.queryByRole('heading', { name: 'John 1' })).not.toBeInTheDocument()
    const first = container.querySelector<HTMLElement>('[data-chapter-id="JHN.2"]')!
    vi.spyOn(first, 'getBoundingClientRect').mockReturnValue({
      top: 0, bottom: 500, left: 0, right: 0, width: 0, height: 500, x: 0, y: 0, toJSON: () => ({}),
    })
    fireEvent.scroll(window)
    fireEvent.wheel(window, { deltaY: -100 })
    expect(await screen.findByRole('heading', { name: 'John 1' })).toBeInTheDocument()
    expect(container.querySelectorAll('[data-chapter-id]')).toHaveLength(15)
  })

  it('offers the four bundled translations', async () => {
    const user = userEvent.setup()
    render(<ReferencePage target={null} themeMode="system" onThemeChange={vi.fn()} />)
    await screen.findByRole('heading', { name: 'John 15' })
    await user.click(screen.getByRole('button', { name: 'Choose passage' }))
    for (const code of ['WEB', 'ASV', 'KJV', 'BSB']) {
      expect(screen.getByRole('button', { name: code })).toBeEnabled()
    }
    expect(screen.queryByRole('button', { name: 'NASB' })).not.toBeInTheDocument()
  })

  it('chooses a translation, book, chapter, and verse without changing the passage until selection', async () => {
    const user = userEvent.setup()
    render(<ReferencePage target={null} themeMode="system" onThemeChange={vi.fn()} />)
    await screen.findByRole('heading', { name: 'John 15' })
    await user.click(screen.getByRole('button', { name: 'Choose passage' }))
    await user.click(screen.getByRole('button', { name: 'ASV' }))
    await user.click(await screen.findByRole('button', { name: 'John' }))
    await user.click(await screen.findByRole('button', { name: '16' }))
    expect(screen.getByRole('heading', { name: 'John 15', hidden: true })).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'John 16:2' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'John 16' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Highlight verse 2:/ })).toHaveClass('is-highlighted')
    expect(screen.getByText('John 16 · ASV')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Choose passage' })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Choose passage' }))
    await user.click(screen.getByRole('button', { name: 'ASV' }))
    await user.click(await screen.findByRole('button', { name: 'John' }))
    await user.click(await screen.findByRole('button', { name: '16' }))
    await user.click(await screen.findByRole('button', { name: 'John 16:1' }))
    expect(screen.getByRole('button', { name: /^Highlight verse 1:/ })).toHaveClass('is-highlighted')
    expect(screen.getByRole('button', { name: /^Highlight verse 2:/ })).not.toHaveClass('is-highlighted')
  })

  it('groups book choices and marks the current passage in the picker', async () => {
    const user = userEvent.setup()
    vi.mocked(localBible.fetchBibleBooks).mockResolvedValue([
      { id: 'GEN', name: 'Genesis', nameLong: 'Genesis' },
      { id: 'JHN', name: 'John', nameLong: 'John' },
    ])
    render(<ReferencePage target={{ chapterId: 'JHN.15', firstVerse: 2, lastVerse: 2, spansChapters: false }} themeMode="system" onThemeChange={vi.fn()} />)
    await screen.findByRole('heading', { name: 'John 15' })
    await user.click(screen.getByRole('button', { name: 'Choose passage' }))
    expect(screen.getByRole('button', { name: 'WEB' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'WEB' }))
    expect(await screen.findByRole('heading', { name: 'Old Testament' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'New Testament' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Other books' })).not.toBeInTheDocument()
    const john = screen.getByRole('button', { name: 'John' })
    expect(john).toHaveTextContent('Jhn')
    expect(john).toHaveAttribute('aria-pressed', 'true')
    const view = within(screen.getByRole('group', { name: 'Book view' }))
    expect(view.getByRole('button', { name: 'Grid' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(view.getByRole('button', { name: 'List' }))
    expect(view.getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'true')
    expect(john).toHaveTextContent('John')
    expect(john).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Genesis' })).toHaveTextContent('Genesis')
    const oldTestament = screen.getByRole('button', { name: 'Old Testament' })
    expect(oldTestament).toHaveAttribute('aria-expanded', 'true')
    await user.click(oldTestament)
    expect(oldTestament).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: 'Genesis' })).not.toBeInTheDocument()
    expect(john).toBeInTheDocument()
    await user.click(view.getByRole('button', { name: 'Grid' }))
    expect(screen.getByRole('button', { name: 'Genesis' })).toBeInTheDocument()
    expect(john).toHaveTextContent('Jhn')
    await user.click(view.getByRole('button', { name: 'List' }))
    expect(screen.getByRole('button', { name: 'Old Testament' })).toHaveAttribute('aria-expanded', 'false')
    await user.click(screen.getByRole('button', { name: 'Old Testament' }))
    expect(screen.getByRole('button', { name: 'Genesis' })).toBeInTheDocument()
    await user.click(john)
    expect(await screen.findByRole('button', { name: '15' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: '15' }))
    expect(await screen.findByRole('button', { name: 'John 15:2' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('closes the picker without changing the passage and retries a failed request', async () => {
    const user = userEvent.setup()
    let failed = false
    vi.mocked(localBible.fetchBibleBooks).mockImplementation(async () => {
      if (!failed) {
        failed = true
        throw new Error('Books unavailable.')
      }
      return [{ id: 'JHN', name: 'John', nameLong: 'John' }]
    })
    render(<ReferencePage target={null} themeMode="system" onThemeChange={vi.fn()} />)
    await screen.findByRole('heading', { name: 'John 15' })
    await user.click(screen.getByRole('button', { name: 'Choose passage' }))
    await user.click(screen.getByRole('button', { name: 'ASV' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Books unavailable.')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('button', { name: 'John' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '← Back' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText('John 15 · WEB')).toBeInTheDocument()
  })

  it('surfaces provider and storage failures instead of overwriting saved data', async () => {
    localStorage.setItem(KEY, '{broken')
    vi.mocked(localBible.fetchBibleChapter).mockRejectedValue(new Error('Reference unavailable.'))
    render(<ReferencePage target={null} themeMode="system" onThemeChange={vi.fn()} />)
    expect(screen.getByRole('alert')).toHaveTextContent('could not be loaded from browser storage')
    expect(await screen.findByText(/Reference unavailable/)).toBeInTheDocument()
    expect(localStorage.getItem(KEY)).toBe('{broken')
  })

  it('reports a storage write failure without showing the highlight as saved', async () => {
    const user = userEvent.setup()
    render(<ReferencePage target={null} themeMode="system" onThemeChange={vi.fn()} />)
    await screen.findByRole('heading', { name: 'John 15' })
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Quota exceeded') })
    await user.click(screen.getByRole('button', { name: /^Highlight verse 2:/ }))
    expect(screen.getByRole('alert')).toHaveTextContent('could not be saved')
    expect(screen.getByRole('button', { name: /^Highlight verse 2:/ })).toHaveAttribute('aria-pressed', 'false')
    setItem.mockRestore()
  })

  it('preserves existing reading data and saves font and scrolling preferences', async () => {
    localStorage.setItem(KEY, JSON.stringify({
      bookmarks: [{ code: 'NASB', chapterId: 'JHN.15', label: 'John 15' }],
      highlights: ['NASB:JHN.15:2', 'WEB:JHN.15:2'], fontSize: 1,
    }))
    const user = userEvent.setup()
    const changeTheme = vi.fn()
    const { unmount } = render(<ReferencePage target={null} themeMode="system" onThemeChange={changeTheme} />)
    await screen.findByRole('heading', { name: 'John 15' })
    await user.click(screen.getByRole('button', { name: 'Reader settings' }))
    expect(screen.getByRole('dialog', { name: 'Reader settings' })).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Select theme'), 'dark')
    expect(changeTheme).toHaveBeenCalledWith('dark')
    expect(screen.queryByRole('dialog', { name: 'Reader settings' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reader settings' })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Reader settings' }))
    await user.selectOptions(screen.getByLabelText('Font family'), 'sans')
    expect(screen.queryByRole('dialog', { name: 'Reader settings' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reader settings' }))
    await user.click(screen.getByRole('checkbox', { name: 'Vertical scrolling' }))
    expect(screen.queryByRole('dialog', { name: 'Reader settings' })).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Scripture passage, scroll horizontally' })).toHaveClass('is-horizontal')
    expect(screen.getByRole('heading', { name: 'John 15' }).closest('article')).toHaveClass('reference-font-sans')
    unmount()
    render(<ReferencePage target={null} themeMode="system" onThemeChange={vi.fn()} />)
    expect(await screen.findByRole('button', { name: /^Remove highlight from verse 2:/ })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Scripture passage, scroll horizontally' })).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem(KEY)!).bookmarks).toEqual([{ code: 'NASB', chapterId: 'JHN.15', label: 'John 15' }])
    expect(JSON.parse(localStorage.getItem(KEY)!).highlights).toContain('NASB:JHN.15:2')
  })

  it('blocks reader scrolling while leaving headers and dialogs scrollable', async () => {
    const user = userEvent.setup()
    const { unmount } = render(<ReferencePage target={null} themeMode="system" onThemeChange={vi.fn()} />)
    await screen.findByRole('heading', { name: 'John 15' })
    await user.click(screen.getByRole('button', { name: 'Reader settings' }))
    await user.click(screen.getByRole('checkbox', { name: 'Lock toolbar' }))
    expect(screen.queryByRole('dialog', { name: 'Reader settings' })).not.toBeInTheDocument()
    const passage = screen.getByRole('region', { name: 'Scripture passage' })
    const header = screen.getByRole('heading', { name: 'Reference' }).closest('header')!
    expect(document.documentElement).not.toHaveClass('reference-scroll-locked')
    expect(fireEvent.wheel(passage, { cancelable: true, deltaY: 100 })).toBe(false)
    expect(fireEvent.touchMove(passage, { cancelable: true })).toBe(false)
    expect(fireEvent.keyDown(passage, { key: 'ArrowDown', cancelable: true })).toBe(false)
    expect(fireEvent.wheel(header, { cancelable: true, deltaY: 100 })).toBe(true)
    expect(fireEvent.touchMove(header, { cancelable: true })).toBe(true)
    expect(fireEvent.keyDown(header, { key: 'ArrowDown', cancelable: true })).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Choose passage' }))
    expect(fireEvent.wheel(screen.getByRole('dialog'), { cancelable: true, deltaY: 100 })).toBe(true)
    await user.click(screen.getByRole('button', { name: '← Back' }))
    await user.click(screen.getByRole('button', { name: 'Reader settings' }))
    const dialog = screen.getByRole('dialog', { name: 'Reader settings' })
    expect(fireEvent.wheel(dialog, { cancelable: true, deltaY: 100 })).toBe(true)
    await user.click(screen.getByRole('checkbox', { name: 'Lock toolbar' }))
    expect(fireEvent.wheel(passage, { cancelable: true, deltaY: 100 })).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Reader settings' }))
    await user.click(screen.getByRole('checkbox', { name: 'Lock toolbar' }))
    unmount()
    expect(fireEvent.wheel(document.body, { cancelable: true, deltaY: 100 })).toBe(true)
  })

  it('closes the settings modal on cancel, backdrop, or close button', async () => {
    const user = userEvent.setup()
    render(<ReferencePage target={null} themeMode="system" onThemeChange={vi.fn()} />)
    const open = screen.getByRole('button', { name: 'Reader settings' })
    await user.click(open)
    fireEvent(screen.getByRole('dialog', { name: 'Reader settings' }), new Event('cancel', { cancelable: true }))
    expect(screen.queryByRole('dialog', { name: 'Reader settings' })).not.toBeInTheDocument()
    expect(open).toHaveFocus()
    await user.click(open)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Reader settings' })).not.toBeInTheDocument()
    await user.click(open)
    fireEvent.click(screen.getByRole('dialog', { name: 'Reader settings' }))
    expect(screen.queryByRole('dialog', { name: 'Reader settings' })).not.toBeInTheDocument()
    await user.click(open)
    await user.click(screen.getByRole('button', { name: 'Close reader settings' }))
    expect(screen.queryByRole('dialog', { name: 'Reader settings' })).not.toBeInTheDocument()
  })

  it('keeps both dialogs open until their exit animations finish', async () => {
    const user = userEvent.setup()
    const animations: Array<{ cancel: ReturnType<typeof vi.fn>; onfinish: (() => void) | null }> = []
    Object.defineProperty(HTMLDialogElement.prototype, 'animate', {
      configurable: true,
      value: vi.fn(() => {
        const animation = { cancel: vi.fn(), onfinish: null }
        animations.push(animation)
        return animation
      }),
    })
    try {
      render(<ReferencePage target={null} themeMode="system" onThemeChange={vi.fn()} />)
      await screen.findByRole('heading', { name: 'John 15' })
      const settings = screen.getByRole('button', { name: 'Reader settings' })
      await user.click(settings)
      await user.selectOptions(screen.getByLabelText('Font size'), '2')
      expect(screen.getByRole('dialog', { name: 'Reader settings' })).toBeInTheDocument()
      expect(animations[0].cancel).toHaveBeenCalledOnce()
      fireEvent.keyDown(screen.getByRole('dialog', { name: 'Reader settings' }), { key: 'Escape' })
      expect(animations).toHaveLength(2)
      act(() => animations[1].onfinish?.())
      expect(screen.queryByRole('dialog', { name: 'Reader settings' })).not.toBeInTheDocument()
      expect(settings).toHaveFocus()
      expect(screen.getByRole('heading', { name: 'John 15' }).closest('article')).toHaveClass('reference-size-2')

      const picker = screen.getByRole('button', { name: 'Choose passage' })
      await user.click(picker)
      await user.click(screen.getByRole('button', { name: 'WEB' }))
      await user.click(await screen.findByRole('button', { name: 'John' }))
      await user.click(await screen.findByRole('button', { name: '16' }))
      await user.click(await screen.findByRole('button', { name: 'John 16:2' }))
      expect(screen.getByRole('dialog', { name: 'Choose verse' })).toBeInTheDocument()
      expect(screen.getByRole('heading', { name: 'John 15', hidden: true })).toBeInTheDocument()
      act(() => animations[3].onfinish?.())
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(await screen.findByRole('heading', { name: 'John 16' })).toBeInTheDocument()
      expect(picker).toHaveFocus()
    } finally {
      Reflect.deleteProperty(HTMLDialogElement.prototype, 'animate')
    }
  })

  it('closes reader dialogs immediately when reduced motion is requested', async () => {
    const user = userEvent.setup()
    const animate = vi.fn()
    Object.defineProperty(HTMLDialogElement.prototype, 'animate', { configurable: true, value: animate })
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })))
    try {
      render(<ReferencePage target={null} themeMode="system" onThemeChange={vi.fn()} />)
      await screen.findByRole('heading', { name: 'John 15' })
      await user.click(screen.getByRole('button', { name: 'Reader settings' }))
      await user.click(screen.getByRole('button', { name: 'Close reader settings' }))
      await user.click(screen.getByRole('button', { name: 'Choose passage' }))
      await user.click(screen.getByRole('button', { name: '← Back' }))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(animate).not.toHaveBeenCalled()
    } finally {
      Reflect.deleteProperty(HTMLDialogElement.prototype, 'animate')
    }
  })
})

describe('Reference parsing', () => {
  it.each([
    ['Psalm 23:1', 'Psalm chapter 23 verse 1'],
    ['John 3:16-18', 'John chapter 3 verse 16 through 18'],
    ['John 3:16–4:2', 'John chapter 3 verse 16 through chapter 4 verse 2'],
    ['Romans 8:9a', 'Romans chapter 8 verse 9 ay'],
    ['Romans 8:9b', 'Romans chapter 8 verse 9 bee'],
    ['Matthew 25:21 A', 'Matthew chapter 25 verse 21 ay'],
    ['1 Corinthians 13:3 (b)', '1 Corinthians chapter 13 verse 3 bee'],
    ['I Corinthians 13 : 12 (b)', 'I Corinthians chapter 13 verse 12 bee'],
    ['A personal note at 10:30', 'A personal note at 10:30'],
  ])('formats %s for speech without changing the displayed reference', (reference, expected) => {
    expect(formatSpokenReference(reference)).toBe(expected)
  })

  it('keeps weekly verse references in a consistent format', () => {
    for (const { reference } of weeklySchedule) {
      expect(reference).not.toMatch(/^(?:I{1,3})\s/)
      expect(reference).not.toMatch(/\d\s+\(?[A-Za-z]\)?,|\d\([A-Za-z]\),/)
      expect(reference).not.toMatch(/:\d+[A-Z],/)
      expect(reference).toMatch(/^[A-Z0-9]/)
    }
  })

  it('maps supported references and rejects unrecognized or partial input', () => {
    expect(parseReference('John 15:2-3')).toEqual({ chapterId: 'JHN.15', firstVerse: 2, lastVerse: 3, spansChapters: false })
    expect(parseReference('I Corinthians 13 : 12 (b)')).toEqual({ chapterId: '1CO.13', firstVerse: 12, lastVerse: 12, spansChapters: false })
    expect(parseReference('John 15:2-16:3')?.spansChapters).toBe(true)
    expect(parseReference('A personal thought')).toBeNull()
    expect(parseReference('John 15:2 and something else')).toBeNull()
  })

  it('extracts headings and verse markers as text without retaining scripts or HTML', () => {
    expect(parseChapterContent('<p class="s">Heading</p><p><span class="v" data-number="1">1</span>Safe <em>text</em><script>bad()</script></p>')).toEqual([
      { heading: true, parts: [{ verse: null, text: 'Heading' }] },
      { heading: false, parts: [{ verse: '1', text: '', number: '1' }, { verse: '1', text: 'Safe text' }] },
    ])
  })
})
