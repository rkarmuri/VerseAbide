import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import App from '../../../App'
import { createExperimentalWorker } from '../production/protocol'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.localStorage.clear()
})

it('keeps native listening available when the experimental worker cannot start', async () => {
  vi.stubGlobal('Worker', class {
    constructor() { throw new Error('Experimental worker unavailable') }
  })
  expect(() => createExperimentalWorker()).toThrow('Experimental worker unavailable')
  const speak = vi.fn()
  vi.stubGlobal('speechSynthesis', {
    getVoices: () => [],
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    cancel: vi.fn(),
    speak,
  })
  vi.stubGlobal('SpeechSynthesisUtterance', class {
    voice = null
    lang = ''
    constructor(public text: string) {}
  })
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ data: [] }) })))
  window.history.replaceState(null, '', '/my-verses')
  window.localStorage.setItem('scripture-memory.scriptures.v1', JSON.stringify([{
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
  }]))
  const user = userEvent.setup()
  render(<App />)
  await user.click(screen.getByRole('button', { name: 'Browse all topics' }))
  await user.click(screen.getByRole('button', { name: /^Favorites/ }))
  await user.click(screen.getAllByRole('button', { name: /^All verses/ })[0])
  await user.click(screen.getByRole('button', { name: 'Listen' }))
  expect(speak).toHaveBeenCalledOnce()
  expect(speak.mock.calls[0][0].text).toBe('Psalm chapter 23 verse 1. The Lord is my shepherd.')
})
