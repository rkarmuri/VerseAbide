// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ExperimentalController, PlaybackController, type PlaybackStatus, type Segment, type Voice } from '../production/controller'
import { TEST_PUBLIC_KEY_SPKI } from './trust'

class FakeEngine extends ExperimentalController {
  requests: { jobId: string; segment: Segment; voice: Voice; resolve: (audio: Blob) => void }[] = []
  cancelled: string[] = []

  constructor() {
    super(TEST_PUBLIC_KEY_SPKI)
  }

  override synthesize(jobId: string, segment: Segment, voice: Voice): Promise<Blob> {
    return new Promise(resolve => this.requests.push({ jobId, segment, voice, resolve }))
  }

  override cancelSynthesis(jobId: string): void {
    this.cancelled.push(jobId)
  }
}

let engine: FakeEngine
let audio: HTMLAudioElement
let player: PlaybackController
let state: PlaybackStatus
let cancel: ReturnType<typeof vi.fn>
let speak: ReturnType<typeof vi.fn>
let revoke: ReturnType<typeof vi.fn>
let nextUrl: number
const passage = 'First sentence. Second sentence. Third sentence. Fourth sentence.'

beforeEach(() => {
  engine = new FakeEngine()
  audio = document.createElement('audio')
  vi.spyOn(audio, 'play').mockImplementation(async () => { audio.dispatchEvent(new Event('playing')) })
  vi.spyOn(audio, 'pause').mockImplementation(() => {})
  cancel = vi.fn()
  speak = vi.fn()
  vi.stubGlobal('speechSynthesis', { cancel, speak })
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} })
  nextUrl = 0
  vi.stubGlobal('URL', Object.assign(URL, {
    createObjectURL: vi.fn(() => `blob:test-${nextUrl++}`),
    revokeObjectURL: vi.fn(),
  }))
  revoke = vi.mocked(URL.revokeObjectURL)
  player = new PlaybackController(engine, audio, window.speechSynthesis, value => { state = value })
})

afterEach(() => {
  player.stop()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('applies playback speed and rejects unsupported rates', () => {
  player.setPlaybackRate(1.25)
  expect(audio.playbackRate).toBe(1.25)
  expect(() => player.setPlaybackRate(Number.NaN)).toThrow('Playback rate must be between 0.5 and 2.')
})

it.each(['af_heart', 'am_michael'] as const)('sends the reference and verse together to %s', (voice) => {
  player.start('Example verse.', voice, 'John 3 verse 16')
  expect(engine.requests[0]).toMatchObject({
    voice,
    segment: { text: 'John 3 verse 16. Example verse.' },
  })
})

it('plays the first segment before completion and applies backpressure while paused', async () => {
  player.start(passage, 'af_heart')
  expect(audio.play).toHaveBeenCalledOnce()
  expect(audio.src).toMatch(/^data:audio\/wav;base64,/)
  expect(state.ttfaMs).toBeNull()
  expect(engine.requests).toHaveLength(1)
  expect(engine.requests[0].segment).toMatchObject({ segmentId: 'segment-0', sequence: 0 })
  engine.requests[0].resolve(new Blob(['first']))
  await vi.waitFor(() => expect(engine.requests).toHaveLength(2))
  expect(audio.src).toBe('blob:test-0')
  expect(state.ttfaMs).not.toBeNull()
  player.pause()
  engine.requests[1].resolve(new Blob(['second']))
  await vi.waitFor(() => expect(engine.requests).toHaveLength(3))
  engine.requests[2].resolve(new Blob(['third']))
  await vi.waitFor(() => expect(state.ready).toBe(2))
  expect(engine.requests).toHaveLength(3)
  expect(state.mode).toBe('paused')
  expect(engine.cancelled).toHaveLength(0)
  player.resume()
  audio.dispatchEvent(new Event('ended'))
  await vi.waitFor(() => expect(engine.requests).toHaveLength(4))
  expect(audio.src).toBe('blob:test-1')
  expect(revoke).toHaveBeenCalledWith('blob:test-0')
  expect(state.ready).toBeLessThanOrEqual(2)
})

it('serializes voice changes and skip, discards stale results, and stops before native handoff', async () => {
  player.start(passage, 'af_heart')
  engine.requests[0].resolve(new Blob(['first']))
  await vi.waitFor(() => expect(engine.requests).toHaveLength(2))
  const oldJob = engine.requests[1].jobId
  player.switchVoice('am_michael')
  expect(engine.cancelled).toContain(oldJob)
  expect(revoke).toHaveBeenCalledWith('blob:test-0')
  expect(engine.requests).toHaveLength(2)
  engine.requests[1].resolve(new Blob(['stale']))
  await vi.waitFor(() => expect(engine.requests).toHaveLength(3))
  expect(engine.requests[2]).toMatchObject({ voice: 'am_michael', segment: { sequence: 0 } })
  expect(engine.requests[2].jobId).not.toBe(oldJob)
  player.jump(2)
  engine.requests[2].resolve(new Blob(['stale-voice']))
  await vi.waitFor(() => expect(engine.requests).toHaveLength(4))
  expect(engine.requests[3].segment.sequence).toBe(2)
  engine.requests[3].resolve(new Blob(['third']))
  await vi.waitFor(() => expect(audio.src).toBe('blob:test-1'))
  await vi.waitFor(() => expect(engine.requests).toHaveLength(5))
  player.handoffNative()
  expect(audio.pause).toHaveBeenCalled()
  expect(revoke).toHaveBeenCalledWith('blob:test-1')
  expect(speak).toHaveBeenCalledOnce()
  expect(state.mode).toBe('native')
  engine.requests[4].resolve(new Blob(['stale-after-native']))
  await vi.waitFor(() => expect(state.inFlight).toBe(false))
  expect(audio.src).toBe('')
  expect(engine.requests).toHaveLength(5)
})

it('stops, clears queued audio and ignores a late worker result', async () => {
  player.start(passage, 'af_heart')
  engine.requests[0].resolve(new Blob(['first']))
  await vi.waitFor(() => expect(engine.requests).toHaveLength(2))
  engine.requests[1].resolve(new Blob(['second']))
  await vi.waitFor(() => expect(engine.requests).toHaveLength(3))
  player.stop()
  expect(revoke).toHaveBeenCalledWith('blob:test-0')
  expect(revoke).toHaveBeenCalledWith('blob:test-1')
  expect(state).toMatchObject({ mode: 'idle', ready: 0, sequence: 0 })
  engine.requests[2].resolve(new Blob(['late']))
  await vi.waitFor(() => expect(state.inFlight).toBe(false))
  expect(engine.requests).toHaveLength(3)
  expect(audio.src).toBe('')
})

it('finishes at the last segment and releases its audio URL', async () => {
  player.start('One sentence.', 'af_heart')
  engine.requests[0].resolve(new Blob(['first']))
  await vi.waitFor(() => expect(audio.src).toBe('blob:test-0'))
  audio.dispatchEvent(new Event('ended'))
  expect(state).toMatchObject({ mode: 'ended', sequence: 0, total: 1, ready: 0 })
  expect(revoke).toHaveBeenCalledWith('blob:test-0')
})

it('retains a playback error until the user resumes', async () => {
  vi.mocked(audio.play)
    .mockResolvedValueOnce()
    .mockRejectedValueOnce(new Error('Playback requires a gesture'))
  player.start('One sentence.', 'af_heart')
  engine.requests[0].resolve(new Blob(['first']))
  await vi.waitFor(() => expect(state).toMatchObject({ mode: 'paused', message: 'Playback requires a gesture' }))
  player.resume()
  await vi.waitFor(() => expect(state.mode).toBe('playing'))
  expect(state.message).toBeUndefined()
})

it('retains synthesized audio when gesture-time priming fails and resumes on a tap', async () => {
  vi.mocked(audio.play).mockRejectedValueOnce(new Error('Playback blocked'))
  player.start('One sentence.', 'af_heart')
  await vi.waitFor(() => expect(state).toMatchObject({ mode: 'paused', message: expect.stringContaining('Tap Resume') }))
  engine.requests[0].resolve(new Blob(['first']))
  await vi.waitFor(() => expect(state.ready).toBe(1))
  expect(state.ttfaMs).toBeNull()
  player.resume()
  await vi.waitFor(() => expect(audio.src).toBe('blob:test-0'))
  expect(state.mode).toBe('playing')
})

it('ignores a late priming rejection after a segment has started or playback stops', async () => {
  let rejectPrime: (error: Error) => void = () => { throw new Error('Priming did not start.') }
  vi.mocked(audio.play).mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectPrime = reject }))
  player.start('One sentence.', 'af_heart')
  engine.requests[0].resolve(new Blob(['first']))
  await vi.waitFor(() => expect(audio.src).toBe('blob:test-0'))
  rejectPrime(new Error('Interrupted'))
  await Promise.resolve()
  expect(state.mode).toBe('playing')

  player.stop()
  expect(audio.getAttribute('src')).toBeNull()
})
