// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ExperimentalController, PlaybackController, type PlaybackStatus, type Segment, type Voice } from '../production/controller'
import { KokoroAppRuntime } from '../production/appRuntime'
import { TEST_PUBLIC_KEY_SPKI } from './trust'

class FakeEngine extends ExperimentalController {
  requests: { jobId: string; segment: Segment; voice: Voice; resolve: (audio: Blob) => void; reject: (error: Error) => void }[] = []
  cancelled: string[] = []

  constructor() {
    super(TEST_PUBLIC_KEY_SPKI)
  }

  override synthesize(jobId: string, segment: Segment, voice: Voice): Promise<Blob> {
    return new Promise((resolve, reject) => this.requests.push({ jobId, segment, voice, resolve, reject }))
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
const passageSentences = ['First', 'Second', 'Third', 'Fourth'].map(
  label => `${label} ${'word '.repeat(26)}sentence.`,
)
const passage = passageSentences.join(' ')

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

it('applies volume to the Kokoro audio element', () => {
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  const runtime = new KokoroAppRuntime(() => {})
  const runtimeAudio = document.body.querySelector('audio')
  expect(runtimeAudio).not.toBeNull()
  expect(runtime.setVolume(0.4)).toBe(true)
  expect(runtimeAudio?.volume).toBe(0.4)
  runtime.dispose()
})

it('reports buffering until generated audio starts, but not during pause or preparation alone', async () => {
  vi.mocked(audio.play).mockImplementation(async () => {})
  player.prewarm('Example verse.', 'af_heart')
  expect(state).toMatchObject({ mode: 'idle', inFlight: true, buffering: false })
  player.start('Example verse.', 'af_heart')
  expect(state).toMatchObject({ mode: 'playing', buffering: true })
  engine.requests[0].resolve(new Blob(['audio']))
  await vi.waitFor(() => expect(audio.src).toBe('blob:test-0'))
  expect(state.buffering).toBe(true)
  player.pause()
  expect(state).toMatchObject({ mode: 'paused', buffering: false })
  player.resume()
  expect(state).toMatchObject({ mode: 'playing', buffering: true })
  audio.dispatchEvent(new Event('playing'))
  expect(state.buffering).toBe(false)
  player.stop()
  expect(state).toMatchObject({ mode: 'idle', buffering: false })
  player.start('Example verse.', 'af_heart')
  expect(engine.requests).toHaveLength(1)
  expect(state).toMatchObject({ mode: 'playing', buffering: true })
  audio.dispatchEvent(new Event('playing'))
  expect(state.buffering).toBe(false)
})

it('requests Heart preparation before the selected Michael voice', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  vi.spyOn(ExperimentalController.prototype, 'initialize').mockResolvedValue('test-version')
  const prewarm = vi.spyOn(PlaybackController.prototype, 'prewarm').mockImplementation(() => {})
  const runtime = new KokoroAppRuntime(() => {})
  await runtime.prepare()
  runtime.prewarm('Example verse.', 'am_michael', 'John 3 verse 16')
  expect(prewarm).toHaveBeenCalledWith('Example verse.', 'af_heart', 'John 3 verse 16', 'am_michael')
  runtime.dispose()
})

it.each(['af_heart', 'am_michael'] as const)('sends the reference and verse together to %s', (voice) => {
  player.start('Example verse.', voice, 'John 3 verse 16')
  expect(engine.requests[0]).toMatchObject({
    voice,
    segment: { text: 'John 3 verse 16. Example verse.' },
  })
})

it('plays an already prepared verse without synthesizing it again', async () => {
  player.prewarm('Example verse.', 'af_heart', 'John 3 verse 16')
  expect(engine.requests).toHaveLength(1)
  expect(audio.play).not.toHaveBeenCalled()
  engine.requests[0].resolve(new Blob(['prepared']))
  await vi.waitFor(() => expect(state).toMatchObject({ ready: 1, inFlight: false }))

  player.start('Example verse.', 'af_heart', 'John 3 verse 16')
  expect(audio.src).toBe('blob:test-0')
  expect(engine.requests).toHaveLength(1)
  expect(engine.cancelled).toHaveLength(0)
})

it('continues preparing the same verse if play is pressed before it is ready', async () => {
  player.prewarm('Example verse.', 'af_heart', 'John 3 verse 16')
  player.start('Example verse.', 'af_heart', 'John 3 verse 16')
  expect(engine.requests).toHaveLength(1)
  expect(engine.cancelled).toHaveLength(0)
  engine.requests[0].resolve(new Blob(['prepared']))
  await vi.waitFor(() => expect(audio.src).toBe('blob:test-0'))
})

it('discards a stale preparation when the selected verse or voice changes', async () => {
  player.prewarm('First verse.', 'af_heart', 'John 3 verse 16')
  const firstJob = engine.requests[0].jobId
  player.prewarm('Second verse.', 'am_michael', 'John 3 verse 17')
  expect(engine.cancelled).toContain(firstJob)
  engine.requests[0].resolve(new Blob(['stale']))
  await vi.waitFor(() => expect(engine.requests).toHaveLength(2))
  expect(engine.requests[1]).toMatchObject({
    voice: 'am_michael',
    segment: { text: 'John 3 verse 17. Second verse.' },
  })
  expect(audio.play).not.toHaveBeenCalled()
  player.cancelPrewarm()
  expect(engine.cancelled).toContain(engine.requests[1].jobId)
})

it('does not cancel playback when a preparation cleanup runs after play', async () => {
  player.prewarm('Example verse.', 'af_heart', 'John 3 verse 16')
  player.start('Example verse.', 'af_heart', 'John 3 verse 16')
  player.cancelPrewarm()
  expect(engine.cancelled).toHaveLength(0)
  engine.requests[0].resolve(new Blob(['prepared']))
  await vi.waitFor(() => expect(audio.src).toBe('blob:test-0'))
})

it('prepares Heart before Michael and plays the requested voice', async () => {
  player.prewarm('Example verse.', 'af_heart', 'John 3 verse 16', 'am_michael')
  expect(engine.requests[0].voice).toBe('af_heart')
  engine.requests[0].resolve(new Blob(['heart']))
  await vi.waitFor(() => expect(engine.requests).toHaveLength(2))
  expect(engine.requests[1].voice).toBe('am_michael')
  engine.requests[1].resolve(new Blob(['michael']))
  await vi.waitFor(() => expect(state).toMatchObject({ ready: 1, inFlight: false }))
  player.start('Example verse.', 'am_michael', 'John 3 verse 16')
  expect(audio.src).toBe('blob:test-1')
  expect(engine.requests).toHaveLength(2)
  player.stop()
  player.start('Example verse.', 'af_heart', 'John 3 verse 16')
  expect(audio.src).toBe('blob:test-2')
  expect(engine.requests).toHaveLength(2)
})

it('adds Michael to an in-progress Heart preparation without restarting it', async () => {
  player.prewarm('Example verse.', 'af_heart', 'John 3 verse 16')
  player.prewarm('Example verse.', 'af_heart', 'John 3 verse 16', 'am_michael')
  expect(engine.requests).toHaveLength(1)
  expect(engine.cancelled).toHaveLength(0)
  engine.requests[0].resolve(new Blob(['heart']))
  await vi.waitFor(() => expect(engine.requests).toHaveLength(2))
  expect(engine.requests[1].voice).toBe('am_michael')
})

it('prioritizes requested playback over an unfinished Heart preparation', async () => {
  player.prewarm('Example verse.', 'af_heart', 'John 3 verse 16', 'am_michael')
  const heartJob = engine.requests[0].jobId
  player.start('Example verse.', 'am_michael', 'John 3 verse 16')
  expect(engine.cancelled).toContain(heartJob)
  engine.requests[0].resolve(new Blob(['stale']))
  await vi.waitFor(() => expect(engine.requests).toHaveLength(2))
  expect(engine.requests[1].voice).toBe('am_michael')
  engine.requests[1].resolve(new Blob(['michael']))
  await vi.waitFor(() => expect(audio.src).toBe('blob:test-0'))
})

it('plays cached Heart while Michael preparation is still running', async () => {
  player.prewarm('Example verse.', 'af_heart', 'John 3 verse 16', 'am_michael')
  engine.requests[0].resolve(new Blob(['heart']))
  await vi.waitFor(() => expect(engine.requests).toHaveLength(2))
  const michaelJob = engine.requests[1].jobId
  player.start('Example verse.', 'af_heart', 'John 3 verse 16')
  expect(engine.cancelled).toContain(michaelJob)
  expect(audio.src).toBe('blob:test-1')
  engine.requests[1].resolve(new Blob(['stale']))
  await vi.waitFor(() => expect(state.inFlight).toBe(false))
})

it('reuses cached audio for the same voice and clears it when requested', async () => {
  player.prewarm('Example verse.', 'af_heart', 'John 3 verse 16')
  engine.requests[0].resolve(new Blob(['prepared']))
  await vi.waitFor(() => expect(state.ready).toBe(1))
  player.cancelPrewarm()
  player.prewarm('Example verse.', 'af_heart', 'John 3 verse 16')
  expect(engine.requests).toHaveLength(1)
  player.clearPreparedAudio()
  player.prewarm('Example verse.', 'af_heart', 'John 3 verse 16')
  expect(engine.requests).toHaveLength(2)
})

it('reuses the generated first segment when replaying the same verse', async () => {
  player.start('Example verse.', 'am_michael', 'John 3 verse 16')
  engine.requests[0].resolve(new Blob(['first']))
  await vi.waitFor(() => expect(audio.src).toBe('blob:test-0'))
  audio.dispatchEvent(new Event('ended'))
  expect(state.mode).toBe('ended')

  player.start('Example verse.', 'am_michael', 'John 3 verse 16')
  expect(audio.src).toBe('blob:test-1')
  expect(engine.requests).toHaveLength(1)
  audio.dispatchEvent(new Event('ended'))
  player.start('Example verse.', 'am_michael', 'John 3 verse 16')
  expect(audio.src).toBe('blob:test-2')
  expect(engine.requests).toHaveLength(1)
})

it('prepares the upcoming verse during playback and reuses it on advance', async () => {
  player.start('First verse.', 'af_heart', 'John 3 verse 16')
  player.prepareUpcoming('Next verse.', 'af_heart', 'John 3 verse 17')
  expect(engine.requests).toHaveLength(1)
  engine.requests[0].resolve(new Blob(['first']))
  await vi.waitFor(() => expect(engine.requests).toHaveLength(2))
  expect(engine.requests[1].segment.text).toBe('John 3 verse 17. Next verse.')
  engine.requests[1].resolve(new Blob(['next']))
  await vi.waitFor(() => expect(state.inFlight).toBe(false))
  audio.dispatchEvent(new Event('ended'))
  player.start('Next verse.', 'af_heart', 'John 3 verse 17')
  expect(audio.src).toBe('blob:test-1')
  expect(engine.requests).toHaveLength(2)
})

it('continues an unfinished upcoming verse when playback advances to it', async () => {
  player.start('First verse.', 'af_heart')
  player.prepareUpcoming('Next verse.', 'af_heart')
  engine.requests[0].resolve(new Blob(['first']))
  await vi.waitFor(() => expect(engine.requests).toHaveLength(2))
  const upcomingJob = engine.requests[1].jobId
  audio.dispatchEvent(new Event('ended'))
  player.start('Next verse.', 'af_heart')
  expect(engine.cancelled).not.toContain(upcomingJob)
  engine.requests[1].resolve(new Blob(['next']))
  await vi.waitFor(() => expect(audio.src).toBe('blob:test-1'))
  expect(engine.requests).toHaveLength(2)
})

it('generates current verse segments before preparing an upcoming verse', async () => {
  player.start(passageSentences.slice(0, 2).join(' '), 'af_heart')
  player.prepareUpcoming('Next verse.', 'af_heart')
  engine.requests[0].resolve(new Blob(['first']))
  await vi.waitFor(() => expect(engine.requests).toHaveLength(2))
  expect(engine.requests[1].segment.text).toBe(passageSentences[1])
  engine.requests[1].resolve(new Blob(['second']))
  await vi.waitFor(() => expect(engine.requests).toHaveLength(3))
  expect(engine.requests[2].segment.text).toBe('Next verse.')
})

it('discards an upcoming verse when the queue changes', async () => {
  player.start('First verse.', 'af_heart')
  player.prepareUpcoming('Next verse.', 'af_heart')
  engine.requests[0].resolve(new Blob(['first']))
  await vi.waitFor(() => expect(engine.requests).toHaveLength(2))
  player.cancelUpcoming()
  expect(engine.cancelled).toContain(engine.requests[1].jobId)
  engine.requests[1].resolve(new Blob(['stale']))
  await vi.waitFor(() => expect(state.inFlight).toBe(false))
  audio.dispatchEvent(new Event('ended'))
  player.start('Next verse.', 'af_heart')
  expect(engine.requests).toHaveLength(3)
})

it('prepares the selected voice and reports a background failure without stopping playback', async () => {
  player.start('First verse.', 'am_michael')
  player.prepareUpcoming('Next verse.', 'am_michael')
  engine.requests[0].resolve(new Blob(['first']))
  await vi.waitFor(() => expect(engine.requests).toHaveLength(2))
  expect(engine.requests[1].voice).toBe('am_michael')
  engine.requests[1].reject(new Error('Synthesis failed'))
  await vi.waitFor(() => expect(state.message).toContain('Synthesis failed'))
  expect(state.mode).toBe('playing')
  expect(audio.src).toBe('blob:test-0')
})

it('cancels upcoming work when playback stops and ignores its result', async () => {
  player.start('First verse.', 'af_heart')
  player.prepareUpcoming('Next verse.', 'af_heart')
  engine.requests[0].resolve(new Blob(['first']))
  await vi.waitFor(() => expect(engine.requests).toHaveLength(2))
  player.stop()
  expect(engine.cancelled).toContain(engine.requests[1].jobId)
  engine.requests[1].resolve(new Blob(['stale']))
  await vi.waitFor(() => expect(state.inFlight).toBe(false))
  player.start('Next verse.', 'af_heart')
  expect(engine.requests).toHaveLength(3)
})

it('reports a preparation failure and allows a later playback attempt', async () => {
  player.prewarm('Example verse.', 'af_heart', 'John 3 verse 16')
  engine.requests[0].reject(new Error('Synthesis failed'))
  await vi.waitFor(() => expect(state).toMatchObject({ mode: 'error', message: 'Synthesis failed' }))
  player.start('Example verse.', 'af_heart', 'John 3 verse 16')
  await vi.waitFor(() => expect(engine.requests).toHaveLength(2))
})

it('bounds prepared audio and regenerates an evicted verse', async () => {
  for (const text of ['First.', 'Second.', 'Third.', 'Fourth.']) {
    player.prewarm(text, 'af_heart')
    const request = engine.requests[engine.requests.length - 1]
    request.resolve(new Blob([text]))
    await vi.waitFor(() => expect(state).toMatchObject({ ready: 1, inFlight: false }))
  }
  player.prewarm('First.', 'af_heart')
  expect(engine.requests).toHaveLength(5)
})

it('buffers the first two segments before playback and applies backpressure while paused', async () => {
  player.start(passage, 'af_heart')
  expect(audio.play).toHaveBeenCalledOnce()
  expect(audio.src).toMatch(/^data:audio\/wav;base64,/)
  expect(state.ttfaMs).toBeNull()
  expect(engine.requests).toHaveLength(1)
  expect(engine.requests[0].segment).toMatchObject({ segmentId: 'segment-0', sequence: 0 })
  engine.requests[0].resolve(new Blob(['first']))
  await vi.waitFor(() => expect(engine.requests).toHaveLength(2))
  expect(audio.src).toMatch(/^data:audio\/wav;base64,/)
  expect(state).toMatchObject({ mode: 'playing', buffering: true, ttfaMs: null })
  engine.requests[1].resolve(new Blob(['second']))
  await vi.waitFor(() => expect(engine.requests).toHaveLength(3))
  expect(audio.src).toBe('blob:test-0')
  expect(state.ttfaMs).not.toBeNull()
  player.pause()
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

it('keeps buffered audio paused and reports a later segment failure', async () => {
  player.start(passage, 'af_heart')
  engine.requests[0].resolve(new Blob(['first']))
  await vi.waitFor(() => expect(engine.requests).toHaveLength(2))
  player.pause()
  engine.requests[1].resolve(new Blob(['second']))
  await vi.waitFor(() => expect(state).toMatchObject({ mode: 'paused', ready: 2, inFlight: false }))
  expect(engine.requests).toHaveLength(2)
  expect(audio.src).toMatch(/^data:audio\/wav;base64,/)
  player.resume()
  expect(audio.src).toBe('blob:test-0')
  await vi.waitFor(() => expect(engine.requests).toHaveLength(3))
  engine.requests[2].reject(new Error('Synthesis failed'))
  await vi.waitFor(() => expect(state).toMatchObject({ mode: 'error', message: 'Synthesis failed' }))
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
