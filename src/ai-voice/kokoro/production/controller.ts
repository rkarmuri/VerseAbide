import { createExperimentalWorker, type DownloadProgress, type Reply, type Request, type SynthesisTiming, type ThreadCount } from './protocol'
import type { SignedManifest } from './integrity'
import { silentAudio } from '../../../silentAudio'

type Operation = Exclude<Request, { kind: 'cancel' | 'cancel-job' }>
export type Voice = 'af_heart' | 'am_michael'
export type Segment = { segmentId: string; sequence: number; text: string }

class WorkerClient {
  private readonly pending = new Map<string, {
    resolve: (reply: Reply) => void
    reject: (error: Error) => void
    onProgress?: (progress: DownloadProgress) => void
  }>()

  constructor(private readonly worker: Worker) {
    worker.onmessage = (event: MessageEvent<Reply>) => {
      const request = this.pending.get(event.data.id)
      if (!request) return
      if (event.data.kind === 'download-progress') {
        request.onProgress?.(event.data)
        return
      }
      this.pending.delete(event.data.id)
      if (event.data.kind === 'error') {
        const error = new Error(event.data.message)
        error.name = event.data.name
        request.reject(error)
      } else {
        request.resolve(event.data)
      }
    }
    worker.onerror = event => this.fail(new Error(`Experimental worker failed: ${event.message || 'Worker script could not be loaded.'}`))
    worker.onmessageerror = () => this.fail(new Error('Experimental worker sent an unreadable message.'))
  }

  request(request: Operation, onProgress?: (progress: DownloadProgress) => void): Promise<Reply> {
    return new Promise((resolve, reject) => {
      this.pending.set(request.id, { resolve, reject, onProgress })
      try {
        this.worker.postMessage(request)
      } catch (error) {
        this.pending.delete(request.id)
        reject(error)
      }
    })
  }

  cancel(targetId: string): void {
    this.worker.postMessage({ id: crypto.randomUUID(), kind: 'cancel', targetId } satisfies Request)
  }

  cancelJob(jobId: string): void {
    this.worker.postMessage({ id: crypto.randomUUID(), kind: 'cancel-job', jobId } satisfies Request)
  }

  dispose(): void {
    this.worker.terminate()
    this.fail(new Error('Experimental worker was terminated.'))
  }

  private fail(error: Error): void {
    for (const request of this.pending.values()) request.reject(error)
    this.pending.clear()
  }
}

export class ExperimentalController {
  private inference?: WorkerClient
  private prepared?: WorkerClient
  private downloading?: { client: WorkerClient; id: string }
  private inferenceBusy = false

  constructor(
    private readonly publicKey: string,
    private readonly createWorker: () => Worker = createExperimentalWorker,
  ) {
    if (!publicKey) throw new Error('A Kokoro manifest verification key is required.')
  }

  async activate(manifest: SignedManifest, onProgress?: (progress: DownloadProgress) => void): Promise<string> {
    if (this.downloading) throw new Error('A bundle download is already running.')
    const client = new WorkerClient(this.createWorker())
    const id = crypto.randomUUID()
    this.downloading = { client, id }
    try {
      const result = await client.request({ id, kind: 'activate', manifest, publicKey: this.publicKey }, onProgress)
      if (result.kind !== 'activated') throw new Error('Unexpected bundle activation reply.')
      return result.version
    } finally {
      this.downloading = undefined
      client.dispose()
    }
  }

  cancelDownload(): void {
    if (this.downloading) this.downloading.client.cancel(this.downloading.id)
  }

  dispose(): void {
    this.cancelDownload()
    this.downloading?.client.dispose()
    this.downloading = undefined
    this.inference?.dispose()
    this.inference = undefined
    this.prepared?.dispose()
    this.prepared = undefined
  }

  async prepare(): Promise<void> {
    if (this.inferenceBusy) throw new Error('An inference operation is already running.')
    this.inferenceBusy = true
    let client: WorkerClient | undefined
    try {
      client = new WorkerClient(this.createWorker())
      const result = await client.request({ id: crypto.randomUUID(), kind: 'prepare' })
      if (result.kind !== 'worker-ready') throw new Error('Unexpected worker preparation reply.')
      this.prepared?.dispose()
      this.prepared = client
      client = undefined
    } finally {
      client?.dispose()
      this.inferenceBusy = false
    }
  }

  async initialize(threads: ThreadCount = 1): Promise<string> {
    if (this.inferenceBusy) throw new Error('An inference operation is already running.')
    this.inferenceBusy = true
    let client: WorkerClient | undefined
    try {
      client = this.prepared ?? new WorkerClient(this.createWorker())
      this.prepared = undefined
      const result = await client.request({ id: crypto.randomUUID(), kind: 'initialize', threads, publicKey: this.publicKey })
      if (result.kind !== 'ready') throw new Error('Unexpected initialization reply.')
      this.inference?.dispose()
      this.inference = client
      client = undefined
      return result.version
    } finally {
      client?.dispose()
      this.inferenceBusy = false
    }
  }

  cancelSynthesis(jobId: string): void {
    this.inference?.cancelJob(jobId)
  }

  async synthesize(jobId: string, segment: Segment, voice: Voice, onTiming?: (timing: SynthesisTiming) => void): Promise<Blob> {
    if (!this.inference) throw new Error('Initialize the experimental engine first.')
    if (this.inferenceBusy) throw new Error('An inference operation is already running.')
    this.inferenceBusy = true
    try {
      const result = await this.inference.request({ kind: 'generate', id: crypto.randomUUID(), jobId, ...segment, voice })
      if (result.kind !== 'audio' || result.jobId !== jobId ||
          result.segmentId !== segment.segmentId || result.sequence !== segment.sequence) {
        throw new Error('Unexpected audio reply.')
      }
      onTiming?.(result.timing)
      return result.audio
    } finally {
      this.inferenceBusy = false
    }
  }
}

export function splitPassage(text: string, spokenReference?: string): Segment[] {
  const sentences: string[] = text.match(/[^.!?\n]+[.!?]*|[.!?]+/g) ?? []
  if (spokenReference?.trim()) {
    const reference = `${spokenReference.trim()}.`
    if (sentences.length) sentences[0] = `${reference} ${sentences[0]}`
    else sentences.push(reference)
  }
  const words = sentences.flatMap(sentence => sentence.trim().split(/\s+/).filter(Boolean))
  const chunks: string[] = []
  for (let start = 0; start < words.length;) {
    let end = start
    let length = 0
    while (end < words.length && length + words[end].length + (end > start ? 1 : 0) <= 150) {
      length += words[end].length + (end > start ? 1 : 0)
      end++
    }
    if (end === start) throw new Error('A word is too long to synthesize safely.')
    if (end < words.length) {
      for (let i = end - 1; i > start; i--) {
        if (words.slice(start, i + 1).join(' ').length < 90) break
        if (/[.!?,;:—][\])"'”’]*$/u.test(words[i])) {
          end = i + 1
          break
        }
      }
    }
    chunks.push(words.slice(start, end).join(' '))
    start = end
  }
  if (!chunks.length) throw new Error('Enter text to synthesize.')
  return chunks.map((chunk, sequence) => ({ segmentId: `segment-${sequence}`, sequence, text: chunk }))
}

export type PlaybackStatus = {
  mode: 'idle' | 'playing' | 'paused' | 'native' | 'ended' | 'error'
  sequence: number
  total: number
  ready: number
  inFlight: boolean
  buffering: boolean
  ttfaMs: number | null
  message?: string
}


export class PlaybackController {
  private readonly maxLookahead = 2
  private segments: Segment[] = []
  private voice: Voice = 'af_heart'
  private jobId = ''
  private next = 0
  private current = 0
  private mode: PlaybackStatus['mode'] = 'idle'
  private ready = new Map<number, string>()
  private readonly preparedAudio = new Map<string, Blob>()
  private active?: { sequence: number; url: string; started: boolean }
  private inFlight = false
  private prewarming = false
  private nextPrewarm?: { text: string; voice: Voice; spokenReference?: string }
  private upcoming?: { key: string; segment: Segment; voice: Voice; jobId: string; started: boolean }
  private startedAt = 0
  private ttfaMs: number | null = null
  private message?: string

  constructor(
    private readonly engine: ExperimentalController,
    private readonly audio: HTMLAudioElement,
    private readonly speech: SpeechSynthesis | undefined,
    private readonly onStatus: (status: PlaybackStatus) => void,
  ) {
    audio.onplaying = () => {
      if (!this.active) return
      this.active.started = true
      this.message = undefined
      if (this.mode === 'playing' && this.ttfaMs === null) this.ttfaMs = performance.now() - this.startedAt
      this.publish()
    }
    audio.onended = () => {
      if (!this.active || this.mode !== 'playing') return
      this.releaseActive()
      this.current++
      if (this.current >= this.segments.length) {
        this.current = this.segments.length - 1
        this.mode = 'ended'
      } else {
        this.playReady()
        this.pump()
      }
      this.publish()
    }
    audio.onerror = () => {
      if (this.active) this.fail(new Error('Audio playback failed.'))
    }
  }

  start(text: string, voice: Voice, spokenReference?: string): void {
    const segments = splitPassage(text, spokenReference)
    if (this.prewarming && this.voice === voice &&
        segments.length === this.segments.length &&
        segments.every((segment, index) => segment.text === this.segments[index].text)) {
      this.prewarming = false
      this.nextPrewarm = undefined
      this.mode = 'playing'
      this.startedAt = performance.now()
      this.ttfaMs = null
      this.primeAudio(this.jobId)
      this.playReady()
      this.pump()
      this.publish()
      return
    }
    const upcoming = this.upcoming
    if (upcoming?.started && upcoming.key === this.cacheKey(segments[0], voice)) {
      this.upcoming = undefined
      this.stop()
      this.segments = segments
      this.voice = voice
      this.current = 0
      this.next = 1
      this.jobId = upcoming.jobId
      this.mode = 'playing'
      this.startedAt = performance.now()
      this.ttfaMs = null
      this.primeAudio(this.jobId)
      this.publish()
      return
    }
    this.stop()
    this.segments = segments
    this.voice = voice
    this.current = 0
    this.beginEpoch('playing', true)
  }

  prewarm(text: string, voice: Voice, spokenReference?: string, followUpVoice?: Voice): void {
    if (this.mode === 'playing' || this.mode === 'paused' || this.mode === 'native') return
    const segments = splitPassage(text, spokenReference)
    const nextPrewarm = followUpVoice && followUpVoice !== voice
      ? { text, voice: followUpVoice, spokenReference }
      : undefined
    if (this.prewarming && this.voice === voice &&
        segments.length === this.segments.length &&
        segments.every((segment, index) => segment.text === this.segments[index].text)) {
      this.nextPrewarm = nextPrewarm
      if (this.ready.has(0)) this.continuePrewarming()
      return
    }
    this.invalidate()
    this.segments = segments
    this.voice = voice
    this.current = 0
    this.next = 0
    this.jobId = crypto.randomUUID()
    this.mode = 'idle'
    this.prewarming = true
    this.nextPrewarm = nextPrewarm
    const cached = this.preparedAudio.get(this.cacheKey(segments[0], voice))
    if (cached) {
      this.next = 1
      this.ready.set(0, URL.createObjectURL(cached))
      this.publish()
      this.continuePrewarming()
      return
    }
    this.pump()
  }

  cancelPrewarm(): void {
    if (this.prewarming) this.invalidate()
  }

  clearPreparedAudio(): void {
    this.cancelPrewarm()
    this.cancelUpcoming()
    this.preparedAudio.clear()
  }

  prepareUpcoming(text: string, voice: Voice, spokenReference?: string): void {
    if (this.mode !== 'playing' && this.mode !== 'paused') return
    const segment = splitPassage(text, spokenReference)[0]
    const key = this.cacheKey(segment, voice)
    if (this.upcoming?.key === key) return
    this.cancelUpcoming()
    if (this.preparedAudio.has(key)) return
    this.upcoming = { key, segment, voice, jobId: crypto.randomUUID(), started: false }
    this.pump()
  }

  cancelUpcoming(): void {
    if (this.upcoming?.started) this.engine.cancelSynthesis(this.upcoming.jobId)
    this.upcoming = undefined
  }

  pause(): void {
    if (this.mode !== 'playing') return
    this.mode = 'paused'
    this.audio.pause()
    this.publish()
  }

  resume(): void {
    if (this.mode !== 'paused') return
    this.mode = 'playing'
    this.message = undefined
    if (this.active) this.playAudio(this.active.url, this.jobId)
    else this.playReady()
    this.pump()
    this.publish()
  }

  stop(): void {
    this.invalidate()
    this.speech?.cancel()
    this.mode = 'idle'
    this.current = 0
    this.message = undefined
    this.publish()
  }

  setPlaybackRate(rate: number): void {
    if (!Number.isFinite(rate) || rate < 0.5 || rate > 2) {
      throw new Error('Playback rate must be between 0.5 and 2.')
    }
    this.audio.playbackRate = rate
  }

  jump(sequence: number): void {
    if (!Number.isInteger(sequence) || sequence < 0 || sequence >= this.segments.length) throw new Error('Invalid segment.')
    const mode = this.mode === 'paused' ? 'paused' : 'playing'
    this.invalidate()
    this.speech?.cancel()
    this.current = sequence
    this.beginEpoch(mode)
  }

  switchVoice(voice: Voice): void {
    if (voice === this.voice) return
    if (!this.segments.length) throw new Error('Start a passage before switching voice.')
    const mode = this.mode === 'paused' ? 'paused' : 'playing'
    this.invalidate()
    this.speech?.cancel()
    this.voice = voice
    this.beginEpoch(mode)
  }

  handoffNative(): void {
    if (!this.segments.length || this.current >= this.segments.length) throw new Error('Start a passage before using native speech.')
    if (!this.speech || typeof SpeechSynthesisUtterance === 'undefined') throw new Error('Native speech is unavailable in this browser.')
    const text = this.segments.slice(this.current).map(segment => segment.text).join(' ')
    this.invalidate()
    this.speech.cancel()
    this.mode = 'native'
    this.message = undefined
    this.speech.speak(new SpeechSynthesisUtterance(text))
    this.publish()
  }

  private beginEpoch(mode: 'playing' | 'paused', prime = false): void {
    this.jobId = crypto.randomUUID()
    this.next = this.current
    this.mode = mode
    this.message = undefined
    this.startedAt = performance.now()
    this.ttfaMs = null
    if (prime) this.primeAudio(this.jobId)
    if (this.current === 0) {
      const cached = this.preparedAudio.get(this.cacheKey(this.segments[0], this.voice))
      if (cached) {
        this.next = 1
        this.ready.set(0, URL.createObjectURL(cached))
        this.playReady()
      }
    }
    this.pump()
    this.publish()
  }

  private invalidate(): void {
    if (this.jobId) this.engine.cancelSynthesis(this.jobId)
    this.cancelUpcoming()
    this.jobId = ''
    this.prewarming = false
    this.nextPrewarm = undefined
    this.audio.pause()
    this.releaseActive()
    this.audio.removeAttribute('src')
    for (const url of this.ready.values()) URL.revokeObjectURL(url)
    this.ready.clear()
  }

  private releaseActive(): void {
    if (!this.active) return
    this.audio.removeAttribute('src')
    URL.revokeObjectURL(this.active.url)
    this.active = undefined
  }

  private playAudio(url: string, jobId: string): void {
    void this.audio.play().catch(error => {
      if (this.jobId !== jobId || this.active?.url !== url) return
      this.mode = 'paused'
      this.publish(error instanceof Error ? error.message : String(error))
    })
  }

  private primeAudio(jobId: string): void {
    this.audio.src = silentAudio
    void this.audio.play().catch(error => {
      if (this.jobId !== jobId || this.audio.getAttribute('src') !== silentAudio || this.mode !== 'playing') return
      this.mode = 'paused'
      this.publish(`Audio could not start: ${error instanceof Error ? error.message : String(error)}. Tap Resume to try again.`)
    })
  }

  private playReady(): void {
    if (this.mode !== 'playing' || this.active) return
    if (this.current === 0 && this.segments.length > 1 && !this.ready.has(1)) return
    const url = this.ready.get(this.current)
    if (!url) return
    this.ready.delete(this.current)
    this.active = { sequence: this.current, url, started: false }
    this.audio.src = url
    this.playAudio(url, this.jobId)
  }

  private pump(): void {
    if (this.inFlight || !this.jobId ||
        (!this.prewarming && this.mode !== 'playing' && this.mode !== 'paused')) return
    if (this.prewarming && this.next > 0) return
    if (this.next >= this.segments.length) {
      this.pumpUpcoming()
      return
    }
    if (this.next > this.current + this.maxLookahead ||
        this.ready.size >= this.maxLookahead) return
    const segment = this.segments[this.next++]
    const jobId = this.jobId
    this.inFlight = true
    this.publish()
    void this.engine.synthesize(jobId, segment, this.voice).then(audio => {
      if (jobId !== this.jobId) return
      if (segment.sequence === 0) {
        this.rememberAudio(this.cacheKey(segment, this.voice), audio)
      }
      this.ready.set(segment.sequence, URL.createObjectURL(audio))
      this.playReady()
      this.continuePrewarming()
    }).catch(error => {
      if (jobId === this.jobId) this.fail(error)
    }).finally(() => {
      this.inFlight = false
      this.pump()
      this.publish()
    })
  }

  private pumpUpcoming(): void {
    const upcoming = this.upcoming
    if (!upcoming || upcoming.started || this.prewarming) return
    upcoming.started = true
    this.inFlight = true
    this.publish()
    void this.engine.synthesize(upcoming.jobId, upcoming.segment, upcoming.voice).then(audio => {
      if (this.upcoming !== upcoming && this.jobId !== upcoming.jobId) return
      this.rememberAudio(upcoming.key, audio)
      if (this.jobId === upcoming.jobId) {
        this.ready.set(0, URL.createObjectURL(audio))
        this.playReady()
      } else {
        this.upcoming = undefined
      }
    }).catch(error => {
      if (this.jobId === upcoming.jobId) {
        this.fail(error)
      } else if (this.upcoming === upcoming) {
        this.upcoming = undefined
        this.publish(`Kokoro could not prepare the next verse: ${error instanceof Error ? error.message : String(error)}`)
      }
    }).finally(() => {
      this.inFlight = false
      this.pump()
      this.publish()
    })
  }

  private rememberAudio(key: string, audio: Blob): void {
    this.preparedAudio.delete(key)
    this.preparedAudio.set(key, audio)
    if (this.preparedAudio.size > 3) {
      const oldest = this.preparedAudio.keys().next().value
      if (oldest !== undefined) this.preparedAudio.delete(oldest)
    }
  }

  private cacheKey(segment: Segment, voice: Voice): string {
    return JSON.stringify([voice, segment.text])
  }

  private continuePrewarming(): void {
    if (!this.prewarming || !this.nextPrewarm) return
    const { text, voice, spokenReference } = this.nextPrewarm
    this.nextPrewarm = undefined
    this.prewarm(text, voice, spokenReference)
  }

  private fail(error: unknown): void {
    this.invalidate()
    this.mode = 'error'
    this.publish(error instanceof Error ? error.message : String(error))
  }

  private publish(message?: string): void {
    if (message !== undefined) this.message = message
    this.onStatus({
      mode: this.mode, sequence: this.current, total: this.segments.length,
      ready: this.ready.size, inFlight: this.inFlight, buffering: this.mode === 'playing' && !this.active?.started,
      ttfaMs: this.ttfaMs, message: this.message,
    })
  }
}
