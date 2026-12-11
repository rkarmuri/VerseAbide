import { KokoroAssetManager } from './assetManager'
import type { WorkerRequest, WorkerResponse } from './messages'
import { KokoroError, type DownloadProgress, type GenerationResult, type KokoroStatus, type KokoroVoice } from './types'

type Pending = {
  id: number
  resolve: (response: WorkerResponse) => void
  reject: (error: KokoroError) => void
}

export class KokoroService {
  private readonly assets = new KokoroAssetManager()
  private worker: Worker | null = null
  private pending: Pending | null = null
  private sequence = 0
  private downloadController: AbortController | null = null
  private downloading: Promise<void> | null = null
  private removing = false
  private status: KokoroStatus = {
    download: 'idle', initialization: 'idle', generation: 'idle', progress: null, error: null,
  }

  getStatus(): KokoroStatus {
    return { ...this.status, progress: this.status.progress && { ...this.status.progress } }
  }

  async checkModel(): Promise<boolean> {
    const available = await this.assets.isAvailable()
    if (!this.downloading) this.status.download = available ? 'ready' : 'idle'
    return available
  }

  async downloadModel(onProgress?: (progress: DownloadProgress) => void): Promise<void> {
    if (this.downloading || this.removing || this.pending || this.status.initialization === 'initializing') throw new KokoroError('busy', 'Kokoro is busy.')
    const controller = new AbortController()
    this.downloadController = controller
    this.status.download = 'downloading'
    this.status.error = null
    this.status.progress = null
    const task = this.assets.download(progress => {
      this.status.progress = progress
      onProgress?.(progress)
    }, controller.signal)
    this.downloading = task
    try {
      await task
      this.status.download = 'ready'
    } catch (error) {
      const failure = this.asError(error, 'storage')
      this.status.download = failure.code === 'cancelled' ? 'idle' : 'error'
      this.status.error = failure
      throw failure
    } finally {
      this.downloading = null
      this.downloadController = null
    }
  }

  cancelDownload(): void {
    this.downloadController?.abort()
  }

  async initialize(): Promise<void> {
    if (this.status.initialization === 'ready') return
    if (this.pending || this.downloading || this.removing || this.status.initialization === 'initializing') throw new KokoroError('busy', 'Kokoro is busy.')
    this.status.initialization = 'initializing'
    this.status.error = null
    const sequence = ++this.sequence
    try {
      const available = await this.assets.isAvailable()
      if (sequence !== this.sequence) throw new KokoroError('cancelled', 'Kokoro initialization was cancelled.')
      if (!available) throw new KokoroError('unavailable', 'Download all Kokoro assets before initialization.')
      this.status.download = 'ready'
      const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
      this.worker = worker
      worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        if (this.worker !== worker) return
        const pending = this.pending
        if (!pending || event.data.id !== pending.id) return
        this.pending = null
        if (event.data.kind === 'error') {
          if (event.data.fatal) {
            this.worker?.terminate()
            this.worker = null
            this.status.initialization = 'error'
          }
          pending.reject(new KokoroError(event.data.code, event.data.message))
        } else pending.resolve(event.data)
      }
      worker.onerror = event => {
        if (this.worker !== worker) return
        const pending = this.pending
        const code = this.status.generation === 'generating' ? 'generation' : 'initialization'
        const error = new KokoroError(code, `Kokoro worker failed: ${event.message}`)
        this.worker?.terminate()
        this.worker = null
        this.pending = null
        this.status.initialization = 'error'
        this.status.error = error
        pending?.reject(error)
      }
      worker.onmessageerror = () => {
        if (this.worker !== worker) return
        const code = this.status.generation === 'generating' ? 'generation' : 'initialization'
        const error = new KokoroError(code, 'Kokoro worker sent an unreadable message.')
        this.worker?.terminate()
        this.worker = null
        this.status.initialization = 'error'
        this.status.error = error
        this.pending?.reject(error)
        this.pending = null
      }
      const response = await this.request({ kind: 'initialize', id: sequence })
      if (sequence !== this.sequence) throw new KokoroError('cancelled', 'Kokoro initialization was cancelled.')
      if (response.kind !== 'initialized') throw new KokoroError('initialization', 'Unexpected Kokoro worker response.')
      this.status.initialization = 'ready'
    } catch (error) {
      const failure = sequence !== this.sequence
        ? new KokoroError('cancelled', 'Kokoro initialization was cancelled.', { cause: error })
        : this.asError(error, 'initialization')
      if (sequence === this.sequence) {
        this.worker?.terminate()
        this.worker = null
        this.status.initialization = failure.code === 'cancelled' ? 'idle' : 'error'
        this.status.error = failure
      }
      throw failure
    }
  }

  async generate(text: string, voice: KokoroVoice, speed = 1): Promise<GenerationResult> {
    if (!text.trim() || !Number.isFinite(speed) || speed <= 0 || (voice !== 'af_heart' && voice !== 'am_michael')) {
      throw new KokoroError('invalid-input', 'Supply text, a supported voice, and a positive finite speed.')
    }
    if (this.pending || this.removing || this.downloading) throw new KokoroError('busy', 'Kokoro is busy.')
    if (!this.worker || this.status.initialization !== 'ready') throw new KokoroError('unavailable', 'Initialize Kokoro before generating audio.')
    this.status.generation = 'generating'
    this.status.error = null
    const id = ++this.sequence
    try {
      const response = await this.request({ kind: 'generate', id, text, voice, speed })
      if (id !== this.sequence) throw new KokoroError('cancelled', 'Kokoro generation was cancelled.')
      if (response.kind !== 'generated') throw new KokoroError('generation', 'Unexpected Kokoro worker response.')
      this.status.generation = 'idle'
      return { audio: response.audio, voice: response.voice, milliseconds: response.milliseconds }
    } catch (error) {
      const failure = this.asError(error, 'generation')
      if (id === this.sequence) {
        this.status.generation = failure.code === 'cancelled' ? 'idle' : 'error'
        this.status.error = failure
      }
      throw failure
    }
  }

  cancelGeneration(): void {
    if (this.status.generation === 'generating') this.stopWorker()
  }

  dispose(): void {
    this.cancelDownload()
    this.stopWorker()
  }

  async removeModel(): Promise<void> {
    if (this.removing) throw new KokoroError('busy', 'Kokoro model removal is already in progress.')
    this.removing = true
    this.dispose()
    try {
      let downloadFailure: KokoroError | null = null
      if (this.downloading) {
        try {
          await this.downloading
        } catch (error) {
          const failure = this.asError(error, 'storage')
          if (failure.code !== 'cancelled') downloadFailure = failure
        }
      }
      await this.assets.remove()
      this.status.download = 'idle'
      this.status.progress = null
      this.status.error = downloadFailure
      if (downloadFailure) throw downloadFailure
    } finally {
      this.removing = false
    }
  }

  private request(request: WorkerRequest): Promise<WorkerResponse> {
    return new Promise((resolve, reject) => {
      if (!this.worker) return reject(new KokoroError('unavailable', 'Kokoro worker is unavailable.'))
      this.pending = { id: request.id, resolve, reject }
      try {
        this.worker.postMessage(request)
      } catch (error) {
        this.pending = null
        reject(this.asError(error, request.kind === 'generate' ? 'generation' : 'initialization'))
      }
    })
  }

  private stopWorker(): void {
    ++this.sequence
    this.worker?.terminate()
    this.worker = null
    this.pending?.reject(new KokoroError('cancelled', 'Kokoro operation was cancelled.'))
    this.pending = null
    this.status.initialization = 'idle'
    this.status.generation = 'idle'
  }

  private asError(error: unknown, code: KokoroError['code']): KokoroError {
    return error instanceof KokoroError ? error : new KokoroError(code, error instanceof Error ? error.message : String(error), { cause: error })
  }
}
