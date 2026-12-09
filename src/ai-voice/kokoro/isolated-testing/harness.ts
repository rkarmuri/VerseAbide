import fixture from './signed-test-bundle.json'
import update from './signed-test-update.json'
import { ExperimentalController, PlaybackController, type PlaybackStatus, type Segment, type Voice } from '../production/controller'
import type { ThreadCount } from '../production/protocol'
import { TEST_PUBLIC_KEY_SPKI } from './trust'

const status = document.querySelector<HTMLElement>('#status')!
const metrics = document.querySelector<HTMLElement>('#metrics')!
const log = document.querySelector<HTMLTextAreaElement>('#log')!
const events: string[] = []
function record(event: string): void {
  events.push(`${new Date().toISOString()} ${event}`)
  if (events.length > 200) events.shift()
  log.value = events.join('\n')
}
class TimedEngine extends ExperimentalController {
  override async synthesize(jobId: string, segment: Segment, voice: Voice): Promise<Blob> {
    const started = performance.now()
    try {
      const audio = await super.synthesize(jobId, segment, voice, timing => {
        record(`Segment ${segment.sequence + 1}; ${voice}; phonemize ${timing.phonemizeMs.toFixed(0)} ms; ONNX ${timing.inferenceMs.toFixed(0)} ms; WAV ${timing.encodeMs.toFixed(0)} ms`)
      })
      record(`Segment ${segment.sequence + 1}; ${voice}; synthesis ${(performance.now() - started).toFixed(0)} ms; audio ${((audio.size - 44) / 48000).toFixed(2)} s`)
      return audio
    } catch (error) {
      record(`Segment ${segment.sequence + 1}; ${voice}; synthesis failed after ${(performance.now() - started).toFixed(0)} ms`)
      throw error
    }
  }
}
const engine = new TimedEngine(TEST_PUBLIC_KEY_SPKI)
let current: PlaybackStatus = { mode: 'idle', sequence: 0, total: 0, ready: 0, inFlight: false, buffering: false, ttfaMs: null }
const playback = new PlaybackController(engine, document.querySelector<HTMLAudioElement>('#audio')!, window.speechSynthesis, state => {
  current = state
  status.textContent = state.message ? `${state.mode}: ${state.message}` : state.mode
  metrics.textContent = `Segment ${state.total ? state.sequence + 1 : 0}/${state.total}; ready queue ${state.ready}/2; synthesis ${state.inFlight ? 'active' : 'idle'}; ${state.buffering ? 'buffering' : 'not buffering'}; TTFA ${state.ttfaMs === null ? 'pending' : `${state.ttfaMs.toFixed(0)} ms`}`
  record(`${status.textContent}; ${metrics.textContent}`)
})

function voice(): Voice {
  const selected = document.querySelector<HTMLSelectElement>('#voice')!.value
  if (selected !== 'af_heart' && selected !== 'am_michael') throw new Error('Unsupported voice.')
  return selected
}

async function run(operation: () => void | Promise<void>): Promise<void> {
  try {
    await operation()
  } catch (error) {
    status.textContent = `Error: ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`
  }
}

document.querySelector<HTMLButtonElement>('#activate')!.onclick = () => {
  status.textContent = 'Downloading or verifying'
  const manifest = document.querySelector<HTMLSelectElement>('#bundle')!.value === 'update' ? update : fixture
  void run(async () => { status.textContent = `activated: ${await engine.activate(manifest)}` })
}
document.querySelector<HTMLButtonElement>('#cancel')!.onclick = () => engine.cancelDownload()
document.querySelector<HTMLButtonElement>('#prepare')!.onclick = () => {
  status.textContent = 'Preparing worker'
  void run(async () => { await engine.prepare(); status.textContent = 'Worker prepared' })
}
document.querySelector<HTMLButtonElement>('#initialize')!.onclick = () => {
  const initializeButton = document.querySelector<HTMLButtonElement>('#initialize')!
  const playButton = document.querySelector<HTMLButtonElement>('#play')!
  status.textContent = 'Initializing'
  const started = performance.now()
  void run(async () => {
    if (current.mode === 'playing' || current.mode === 'paused' || current.mode === 'native') {
      throw new Error('Stop playback before initializing another thread count.')
    }
    const value = document.querySelector<HTMLSelectElement>('#threads')!.value
    if (value !== '1' && value !== '2') throw new Error('Unsupported thread count.')
    const threads: ThreadCount = value === '2' ? 2 : 1
    initializeButton.disabled = true
    playButton.disabled = true
    try {
      const version = await engine.initialize(threads)
      document.querySelector<HTMLElement>('#init-time')!.textContent = `Initialization: ${(performance.now() - started).toFixed(0)} ms`
      status.textContent = `ready: ${version}; requested and effective ONNX threads ${threads}`
      record(`${status.textContent}; ${document.querySelector<HTMLElement>('#init-time')!.textContent}`)
    } finally {
      initializeButton.disabled = false
      playButton.disabled = false
    }
  })
}
document.querySelector<HTMLElement>('#isolation')!.textContent =
  `Cross-origin isolated: ${self.crossOriginIsolated}; SharedArrayBuffer: ${typeof SharedArrayBuffer !== 'undefined'}`
document.querySelector<HTMLButtonElement>('#play')!.onclick = () => {
  void run(() => playback.start(document.querySelector<HTMLTextAreaElement>('#text')!.value, voice()))
}
document.querySelector<HTMLButtonElement>('#pause')!.onclick = () => playback.pause()
document.querySelector<HTMLButtonElement>('#resume')!.onclick = () => playback.resume()
document.querySelector<HTMLButtonElement>('#stop')!.onclick = () => playback.stop()
document.querySelector<HTMLButtonElement>('#previous')!.onclick = () => { void run(() => playback.jump(current.sequence - 1)) }
document.querySelector<HTMLButtonElement>('#next')!.onclick = () => { void run(() => playback.jump(current.sequence + 1)) }
document.querySelector<HTMLButtonElement>('#jump')!.onclick = () => {
  void run(() => playback.jump(Number(document.querySelector<HTMLInputElement>('#segment')!.value) - 1))
}
document.querySelector<HTMLButtonElement>('#native')!.onclick = () => { void run(() => playback.handoffNative()) }
document.querySelector<HTMLSelectElement>('#voice')!.onchange = () => {
  if (current.total && current.mode !== 'idle' && current.mode !== 'ended') void run(() => playback.switchVoice(voice()))
}
document.addEventListener('visibilitychange', () => {
  document.querySelector<HTMLElement>('#visibility')!.textContent = `Page ${document.visibilityState}; observe audio and tab stability`
  record(`Page ${document.visibilityState}`)
})
