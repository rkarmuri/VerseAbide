import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorkerRequest, WorkerResponse } from './messages'
import { KokoroError } from './types'

const mocks = vi.hoisted(() => ({
  isAvailable: vi.fn(),
  download: vi.fn(),
  remove: vi.fn(),
}))
vi.mock('./assetManager', () => ({
  KokoroAssetManager: class {
    isAvailable = mocks.isAvailable
    download = mocks.download
    remove = mocks.remove
  },
}))

import { KokoroService } from './service'

class MockWorker {
  static current: MockWorker
  onmessage: ((event: MessageEvent<WorkerResponse>) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  postMessage = vi.fn<(request: WorkerRequest) => void>()
  terminate = vi.fn()
  constructor() { MockWorker.current = this }
  respond(response: WorkerResponse) { this.onmessage?.(new MessageEvent('message', { data: response })) }
}

describe('Kokoro service', () => {
  beforeEach(() => {
    vi.stubGlobal('Worker', MockWorker)
    mocks.isAvailable.mockReset().mockResolvedValue(true)
    mocks.download.mockReset().mockResolvedValue(undefined)
    mocks.remove.mockReset().mockResolvedValue(undefined)
  })
  afterEach(() => vi.unstubAllGlobals())

  async function ready() {
    const service = new KokoroService()
    const initializing = service.initialize()
    await vi.waitFor(() => expect(MockWorker.current?.postMessage).toHaveBeenCalled())
    const request = MockWorker.current.postMessage.mock.calls[0][0]
    MockWorker.current.respond({ kind: 'initialized', id: request.id })
    await initializing
    return service
  }

  it('reports missing assets and initialization failures', async () => {
    const service = new KokoroService()
    mocks.isAvailable.mockResolvedValueOnce(false)
    await expect(service.initialize()).rejects.toMatchObject({ code: 'unavailable' })
    expect(service.getStatus().initialization).toBe('error')
    const initializing = service.initialize()
    await vi.waitFor(() => expect(MockWorker.current?.postMessage).toHaveBeenCalled())
    const id = MockWorker.current.postMessage.mock.calls[0][0].id
    MockWorker.current.respond({ kind: 'error', id, code: 'initialization', message: 'bad model' })
    await expect(initializing).rejects.toThrow('bad model')
    expect(MockWorker.current.terminate).toHaveBeenCalled()
  })

  it('generates a WAV Blob with the requested voice and speed', async () => {
    const service = await ready()
    const promise = service.generate('A verse', 'am_michael', 1.2)
    const request = MockWorker.current.postMessage.mock.lastCall?.[0]
    expect(request).toMatchObject({ kind: 'generate', text: 'A verse', voice: 'am_michael', speed: 1.2 })
    if (!request) throw new Error('Missing request')
    const audio = new Blob(['wav'], { type: 'audio/wav' })
    MockWorker.current.respond({ kind: 'generated', id: request.id, audio, voice: 'am_michael', milliseconds: 42 })
    await expect(promise).resolves.toEqual({ audio, voice: 'am_michael', milliseconds: 42 })
    expect(service.getStatus().generation).toBe('idle')
  })

  it('surfaces inference errors and rejects invalid input', async () => {
    const service = await ready()
    await expect(service.generate('', 'af_heart')).rejects.toMatchObject({ code: 'invalid-input' })
    const promise = service.generate('verse', 'af_heart')
    const request = MockWorker.current.postMessage.mock.lastCall?.[0]
    if (!request) throw new Error('Missing request')
    MockWorker.current.respond({ kind: 'error', id: request.id, code: 'generation', message: 'inference failed' })
    await expect(promise).rejects.toThrow('inference failed')
    expect(service.getStatus().generation).toBe('error')
  })

  it('terminates and rejects pending inference on cancellation and ignores stale results', async () => {
    const service = await ready()
    const worker = MockWorker.current
    const promise = service.generate('verse', 'af_heart')
    const request = worker.postMessage.mock.lastCall?.[0]
    if (!request) throw new Error('Missing request')
    service.cancelGeneration()
    await expect(promise).rejects.toMatchObject({ code: 'cancelled' })
    expect(worker.terminate).toHaveBeenCalled()
    worker.respond({ kind: 'generated', id: request.id, audio: new Blob(), voice: 'af_heart', milliseconds: 1 })
    expect(service.getStatus()).toMatchObject({ initialization: 'idle', generation: 'idle' })
    await expect(service.generate('verse', 'af_heart')).rejects.toMatchObject({ code: 'unavailable' })
  })

  it('discards a result delivered just before cancellation', async () => {
    const service = await ready()
    const worker = MockWorker.current
    const promise = service.generate('verse', 'af_heart')
    const request = worker.postMessage.mock.lastCall?.[0]
    if (!request) throw new Error('Missing request')
    worker.respond({ kind: 'generated', id: request.id, audio: new Blob(), voice: 'af_heart', milliseconds: 1 })
    service.cancelGeneration()
    await expect(promise).rejects.toMatchObject({ code: 'cancelled' })
    expect(service.getStatus()).toMatchObject({ initialization: 'idle', generation: 'idle' })
  })

  it('does not become ready when disposed immediately after initialization replies', async () => {
    const service = new KokoroService()
    const initializing = service.initialize()
    await vi.waitFor(() => expect(MockWorker.current?.postMessage).toHaveBeenCalled())
    const request = MockWorker.current.postMessage.mock.calls[0][0]
    MockWorker.current.respond({ kind: 'initialized', id: request.id })
    service.dispose()
    await expect(initializing).rejects.toMatchObject({ code: 'cancelled' })
    expect(service.getStatus().initialization).toBe('idle')
  })

  it('ignores a late error from a terminated worker', async () => {
    const service = await ready()
    const oldWorker = MockWorker.current
    service.dispose()
    const initializing = service.initialize()
    await vi.waitFor(() => expect(MockWorker.current).not.toBe(oldWorker))
    const newWorker = MockWorker.current
    oldWorker.onerror?.(new ErrorEvent('error', { message: 'late error' }))
    const request = newWorker.postMessage.mock.calls[0][0]
    newWorker.respond({ kind: 'initialized', id: request.id })
    await initializing
    expect(newWorker.terminate).not.toHaveBeenCalled()
    expect(service.getStatus().initialization).toBe('ready')
  })

  it('cancels initialization before asset verification completes', async () => {
    let finish!: (value: boolean) => void
    mocks.isAvailable.mockReturnValue(new Promise<boolean>(resolve => { finish = resolve }))
    const service = new KokoroService()
    const initializing = service.initialize()
    await expect(service.downloadModel()).rejects.toMatchObject({ code: 'busy' })
    service.dispose()
    finish(true)
    await expect(initializing).rejects.toMatchObject({ code: 'cancelled' })
    expect(service.getStatus().initialization).toBe('idle')
  })

  it('tracks download progress and removes only managed assets', async () => {
    mocks.download.mockImplementation(async (progress: (value: object) => void) => {
      progress({ file: 'model', loaded: 1, total: 2 })
    })
    const service = new KokoroService()
    const progress = vi.fn()
    await service.downloadModel(progress)
    expect(progress).toHaveBeenCalledWith({ file: 'model', loaded: 1, total: 2 })
    expect(service.getStatus().download).toBe('ready')
    await service.removeModel()
    expect(mocks.remove).toHaveBeenCalledOnce()
    expect(service.getStatus().download).toBe('idle')
  })

  it('reports download errors', async () => {
    mocks.download.mockRejectedValue(new KokoroError('quota', 'Storage full'))
    const service = new KokoroService()
    await expect(service.downloadModel()).rejects.toMatchObject({ code: 'quota' })
    expect(service.getStatus().download).toBe('error')
  })

  it('aborts downloads when disposed and removes assets after the download settles', async () => {
    mocks.download.mockImplementation((_progress: unknown, signal: AbortSignal) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new KokoroError('cancelled', 'cancelled')))
    }))
    const service = new KokoroService()
    const download = service.downloadModel()
    const rejection = expect(download).rejects.toMatchObject({ code: 'cancelled' })
    await service.removeModel()
    await rejection
    expect(mocks.remove).toHaveBeenCalledOnce()
    expect(service.getStatus().download).toBe('idle')
  })

  it('resets the worker after a fatal generation failure', async () => {
    const service = await ready()
    const worker = MockWorker.current
    const promise = service.generate('verse', 'af_heart')
    const request = worker.postMessage.mock.lastCall?.[0]
    if (!request) throw new Error('Missing request')
    worker.respond({ kind: 'error', id: request.id, code: 'generation', message: 'worker failure', fatal: true })
    await expect(promise).rejects.toMatchObject({ code: 'generation' })
    expect(worker.terminate).toHaveBeenCalled()
    await expect(service.generate('verse', 'af_heart')).rejects.toMatchObject({ code: 'unavailable' })
  })
})
