// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Request } from '../production/protocol'
import { TEST_PUBLIC_KEY_SPKI } from './trust'

const mocks = vi.hoisted(() => ({
  load: vi.fn(),
  create: vi.fn(),
  release: vi.fn(),
  env: { wasm: { proxy: false, numThreads: 1, initTimeout: 0, wasmBinary: new Uint8Array() } },
}))

vi.mock('onnxruntime-web/wasm', () => ({
  env: mocks.env,
  InferenceSession: { create: mocks.create },
}))
vi.mock('misaki-js', () => ({ createEnglishG2P: () => async () => () => '' }))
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
      ['data/af_heart.bin', new ArrayBuffer(4)],
      ['data/am_michael.bin', new ArrayBuffer(4)],
      ['vendor/onnx/ort-wasm-simd-threaded.wasm', new ArrayBuffer(4)],
      ['data/model.onnx', new ArrayBuffer(4)],
    ]),
  })
  mocks.create.mockResolvedValue({ release: mocks.release })
  await import('../production/worker')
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
