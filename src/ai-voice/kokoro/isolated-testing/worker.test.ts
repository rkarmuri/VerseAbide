// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Request } from '../production/protocol'
import { TEST_PUBLIC_KEY_SPKI } from './trust'

const mocks = vi.hoisted(() => ({
  load: vi.fn(),
  create: vi.fn(),
  release: vi.fn(),
  phonemizeInput: vi.fn(),
  dictionary: vi.fn(),
  env: { wasm: { proxy: false, numThreads: 1, initTimeout: 0, wasmBinary: new Uint8Array() } },
}))

vi.mock('onnxruntime-web/wasm', () => ({
  env: mocks.env,
  InferenceSession: { create: mocks.create },
  Tensor: class { dispose() {} },
}))
vi.mock('misaki-js', () => ({
  createEnglishG2P: (files: { json: (name: string) => Promise<unknown> }) => async (accent: string) => {
    mocks.dictionary(await files.json(`${accent}_gold.json`))
    return (text: string) => {
      mocks.phonemizeInput(text)
      return 'a'
    }
  },
}))
vi.mock('../production/bundles', () => ({ loadActiveBundle: mocks.load, activateBundle: vi.fn() }))
vi.mock('../production/network', () => ({ disableNetwork: vi.fn() }))

let receive: (event: { data: Request }) => void
let post: ReturnType<typeof vi.fn>

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.stubGlobal('self', globalThis)
  vi.stubGlobal('name', '')
  vi.stubGlobal('location', { origin: 'https://example.test' })
  vi.stubGlobal('crossOriginIsolated', true)
  vi.stubGlobal('addEventListener', (_type: string, handler: typeof receive) => { receive = handler })
  post = vi.fn()
  vi.stubGlobal('postMessage', post)
  const bytes = new TextEncoder().encode('{"model":{"vocab":{}}}').buffer
  mocks.load.mockResolvedValue({
    bundle: { version: 'test' },
    data: new Map([
      ['data/tokenizer.json', bytes],
      ['data/misaki/us_gold.json', new TextEncoder().encode('{}').buffer],
      ['data/af_heart.bin', new ArrayBuffer(4)],
      ['data/am_michael.bin', new ArrayBuffer(4)],
      ['vendor/onnx/ort-wasm-simd-threaded.wasm', new ArrayBuffer(4)],
      ['data/model.onnx', new ArrayBuffer(4)],
    ]),
  })
  mocks.create.mockResolvedValue({
    run: vi.fn(async () => ({
      waveform: { data: new Float32Array([0]), dispose: mocks.release },
    })),
    release: mocks.release,
  })
  await import('../production/worker')
})

it('uses a Bible-specific Job pronunciation without changing the common word', async () => {
  mocks.load.mockResolvedValue({
    bundle: { version: 'test' },
    data: new Map([
      ['data/tokenizer.json', new TextEncoder().encode('{"model":{"vocab":{"a":1}}}').buffer],
      ['data/misaki/us_gold.json', new TextEncoder().encode('{}').buffer],
      ['data/af_heart.bin', new Float32Array(512).buffer],
      ['data/am_michael.bin', new Float32Array(512).buffer],
      ['vendor/onnx/ort-wasm-simd-threaded.wasm', new ArrayBuffer(4)],
      ['data/model.onnx', new ArrayBuffer(4)],
    ]),
  })
  receive({ data: { id: 'init', kind: 'initialize', threads: 1, publicKey: TEST_PUBLIC_KEY_SPKI } })
  await vi.waitFor(() => expect(post).toHaveBeenCalled())
  expect(post.mock.calls[0][0]).toMatchObject({ kind: 'ready' })

  post.mockClear()
  receive({ data: {
    id: 'speech',
    kind: 'generate',
    jobId: 'job-1',
    segmentId: 'segment-0',
    sequence: 0,
    text: 'The book of Job, not a job.',
    voice: 'af_heart',
  } })
  await vi.waitFor(() => expect(post).toHaveBeenCalled())
  expect(mocks.phonemizeInput).toHaveBeenCalledWith('The book of Jobe, not a job.')
  expect(mocks.dictionary).toHaveBeenCalledWith(expect.objectContaining({ jobe: 'ʤˈOb', live: 'lˈɪv' }))
  expect(post.mock.calls[0][0]).toMatchObject({ kind: 'audio' })
})

it('normalizes uppercase dictionary words in phrases while preserving acronyms and Job', async () => {
  mocks.load.mockResolvedValue({
    bundle: { version: 'test' },
    data: new Map([
      ['data/tokenizer.json', new TextEncoder().encode('{"model":{"vocab":{"a":1}}}').buffer],
      ['data/misaki/us_gold.json', new TextEncoder().encode('{"my":"x","friends":"x","live":"x","by":"x","faith":"x","NASA":"x","US":"x","us":"x","job":"x"}').buffer],
      ['data/af_heart.bin', new Float32Array(512).buffer],
      ['data/am_michael.bin', new Float32Array(512).buffer],
      ['vendor/onnx/ort-wasm-simd-threaded.wasm', new ArrayBuffer(4)],
      ['data/model.onnx', new ArrayBuffer(4)],
    ]),
  })
  receive({ data: { id: 'init', kind: 'initialize', threads: 1, publicKey: TEST_PUBLIC_KEY_SPKI } })
  await vi.waitFor(() => expect(post).toHaveBeenCalled())

  post.mockClear()
  receive({ data: {
    id: 'speech',
    kind: 'generate',
    jobId: 'job-1',
    segmentId: 'segment-0',
    sequence: 0,
    text: 'MY FRIENDS LIVE BY FAITH. NASA FBI US JOB. Job, not a job.',
    voice: 'af_heart',
  } })
  await vi.waitFor(() => expect(post).toHaveBeenCalled())
  expect(mocks.phonemizeInput).toHaveBeenCalledWith('my friends live by faith. NASA FBI US JOB. Jobe, not a job.')
  expect(post.mock.calls[0][0]).toMatchObject({ kind: 'audio' })
})

it('uses the living pronunciation for live in all capitalizations without changing lives', async () => {
  mocks.load.mockResolvedValue({
    bundle: { version: 'test' },
    data: new Map([
      ['data/tokenizer.json', new TextEncoder().encode('{"model":{"vocab":{"a":1}}}').buffer],
      ['data/misaki/us_gold.json', new TextEncoder().encode('{"live":{"DEFAULT":"lˈIv","VERB":"lˈɪv"},"lives":{"DEFAULT":"lˈIvz","VERB":"lˈɪvz"}}').buffer],
      ['data/af_heart.bin', new Float32Array(512).buffer],
      ['data/am_michael.bin', new Float32Array(512).buffer],
      ['vendor/onnx/ort-wasm-simd-threaded.wasm', new ArrayBuffer(4)],
      ['data/model.onnx', new ArrayBuffer(4)],
    ]),
  })
  receive({ data: { id: 'init', kind: 'initialize', threads: 1, publicKey: TEST_PUBLIC_KEY_SPKI } })
  await vi.waitFor(() => expect(post).toHaveBeenCalled())

  post.mockClear()
  receive({ data: {
    id: 'speech', kind: 'generate', jobId: 'job-1', segmentId: 'segment-0', sequence: 0,
    text: 'Live and live. LIVE. Their lives.', voice: 'af_heart',
  } })
  await vi.waitFor(() => expect(post).toHaveBeenCalled())
  expect(mocks.phonemizeInput).toHaveBeenCalledWith('Live and live. live. Their lives.')
  expect(mocks.dictionary).toHaveBeenCalledWith(expect.objectContaining({
    live: 'lˈɪv', lives: { DEFAULT: 'lˈIvz', VERB: 'lˈɪvz' },
  }))
  expect(post.mock.calls[0][0]).toMatchObject({ kind: 'audio' })
})

afterEach(() => vi.unstubAllGlobals())

it('rejects two threads without isolation before loading assets', async () => {
  vi.stubGlobal('crossOriginIsolated', false)
  receive({ data: { id: 'one', kind: 'initialize', threads: 2, publicKey: TEST_PUBLIC_KEY_SPKI } })
  await vi.waitFor(() => expect(post).toHaveBeenCalled())
  expect(post.mock.calls[0][0]).toMatchObject({ kind: 'error', message: expect.stringContaining('cross-origin isolation') })
  expect(mocks.load).not.toHaveBeenCalled()
})

it('rejects two threads without SharedArrayBuffer before loading assets', async () => {
  vi.stubGlobal('SharedArrayBuffer', undefined)
  receive({ data: { id: 'one', kind: 'initialize', threads: 2, publicKey: TEST_PUBLIC_KEY_SPKI } })
  await vi.waitFor(() => expect(post).toHaveBeenCalled())
  expect(post.mock.calls[0][0]).toMatchObject({ kind: 'error', message: expect.stringContaining('SharedArrayBuffer') })
  expect(mocks.load).not.toHaveBeenCalled()
})

it('rejects a runtime fallback rather than reporting two-thread readiness', async () => {
  mocks.create.mockImplementation(async () => {
    mocks.env.wasm.numThreads = 1
    return { release: mocks.release }
  })
  receive({ data: { id: 'two', kind: 'initialize', threads: 2, publicKey: TEST_PUBLIC_KEY_SPKI } })
  await vi.waitFor(() => expect(post).toHaveBeenCalled())
  expect(post.mock.calls[0][0]).toMatchObject({ kind: 'error', message: expect.stringContaining('requested thread count') })
  expect(mocks.release).toHaveBeenCalledOnce()
})
