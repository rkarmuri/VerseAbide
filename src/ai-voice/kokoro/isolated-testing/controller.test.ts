// @vitest-environment node
import { webcrypto } from 'node:crypto'
import { beforeEach, expect, it, vi } from 'vitest'
import { ExperimentalController, splitPassage } from '../production/controller'
import type { Reply, Request } from '../production/protocol'
import { TEST_PUBLIC_KEY_SPKI } from './trust'

class FakeWorker {
  onmessage: ((event: MessageEvent<Reply>) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  onmessageerror: (() => void) | null = null
  requests: Request[] = []
  terminated = false

  constructor() { workers.push(this) }
  postMessage(request: Request) { this.requests.push(request) }
  terminate() { this.terminated = true }
  respond(reply: Reply) { this.onmessage?.(new MessageEvent('message', { data: reply })) }
}

let workers: FakeWorker[]
const fixture = { payload: 'test', signature: 'test' }
const timing = { phonemizeMs: 1, inferenceMs: 10, encodeMs: 2 }

beforeEach(() => {
  workers = []
  vi.stubGlobal('crypto', webcrypto)
  vi.stubGlobal('Worker', FakeWorker)
})

it('synthesizes the reference together with the start of the verse within the segment limit', () => {
  const text = `${'word '.repeat(50).trim()}. Another sentence.`
  const segments = splitPassage(text, 'John 3 verse 16')

  expect(segments[0].text).toMatch(/^John 3 verse 16\. word /)
  expect(segments.every(segment => segment.text.length <= 150)).toBe(true)
  expect(segments.map(segment => segment.text).join(' ')).toBe(`John 3 verse 16. ${text}`)
  expect(splitPassage('Example verse.', 'John 3 verse 16')).toEqual([
    { segmentId: 'segment-0', sequence: 0, text: 'John 3 verse 16. Example verse.' },
  ])
})

it('keeps short consecutive sentences in the same synthesis segment', () => {
  expect(splitPassage('The Lord is good. His love endures forever.')).toEqual([
    { segmentId: 'segment-0', sequence: 0, text: 'The Lord is good. His love endures forever.' },
  ])
})

it('splits a long passage at nearby punctuation instead of in the middle of a phrase', () => {
  const firstClause = `${'word '.repeat(20)}word,`
  const text = `${firstClause} ${'continuing '.repeat(12)}to the end.`
  const segments = splitPassage(text)
  expect(segments[0].text).toBe(firstClause)
  expect(segments.map(segment => segment.text).join(' ')).toBe(text)
  expect(segments.every(segment => segment.text.length <= 150)).toBe(true)
})

it('falls back to word boundaries when no nearby punctuation exists', () => {
  const text = 'word '.repeat(65).trim()
  const segments = splitPassage(text)
  expect(segments.map(segment => segment.text).join(' ')).toBe(text)
  expect(segments.every(segment => segment.text.length <= 150)).toBe(true)
  expect(() => splitPassage('a'.repeat(151))).toThrow('A word is too long to synthesize safely.')
})

it('keeps the initialized inference worker while a fresh download worker activates a replacement', async () => {
  const controller = new ExperimentalController(TEST_PUBLIC_KEY_SPKI, () => new Worker('fixture'))
  const initializing = controller.initialize()
  const first = workers[0]
  expect(first.requests[0]).toMatchObject({ kind: 'initialize', threads: 1 })
  first.respond({ id: first.requests[0].id, kind: 'ready', version: 'one' })
  await expect(initializing).resolves.toBe('one')

  const onTiming = vi.fn()
  const generated = controller.synthesize('job-one', { segmentId: 'segment-0', sequence: 0, text: 'Test' }, 'af_heart', onTiming)
  first.respond({ id: first.requests[1].id, kind: 'audio', jobId: 'job-one', segmentId: 'segment-0', sequence: 0, audio: new Blob(['audio']), timing })
  await expect(generated).resolves.toBeInstanceOf(Blob)
  expect(onTiming).toHaveBeenCalledWith(timing)

  const activating = controller.activate(fixture)
  const replacement = workers[1]
  expect(replacement).not.toBe(first)
  expect(first.terminated).toBe(false)
  replacement.respond({ id: replacement.requests[0].id, kind: 'activated', version: 'two' })
  await expect(activating).resolves.toBe('two')
  expect(replacement.terminated).toBe(true)
  expect(first.terminated).toBe(false)
  const stillPlayable = controller.synthesize('job-two', { segmentId: 'segment-0', sequence: 0, text: 'Again' }, 'am_michael')
  first.respond({ id: first.requests[2].id, kind: 'audio', jobId: 'job-two', segmentId: 'segment-0', sequence: 0, audio: new Blob(['audio']), timing })
  await expect(stillPlayable).resolves.toBeInstanceOf(Blob)
})

it('requests the selected thread count for a fresh inference worker', async () => {
  const controller = new ExperimentalController(TEST_PUBLIC_KEY_SPKI, () => new Worker('fixture'))
  const initializing = controller.initialize(2)
  const worker = workers[0]
  expect(worker.requests[0]).toMatchObject({ kind: 'initialize', threads: 2 })
  worker.respond({ id: worker.requests[0].id, kind: 'ready', version: 'one' })
  await expect(initializing).resolves.toBe('one')
})

it('reports download progress without settling bundle activation', async () => {
  const controller = new ExperimentalController(TEST_PUBLIC_KEY_SPKI, () => new Worker('fixture'))
  const onProgress = vi.fn()
  const activating = controller.activate(fixture, onProgress)
  const worker = workers[0]
  worker.respond({
    id: worker.requests[0].id,
    kind: 'download-progress',
    completedBytes: 12,
    totalBytes: 100,
    assetPath: 'data/model.onnx',
  })
  expect(onProgress).toHaveBeenCalledWith({
    id: worker.requests[0].id,
    kind: 'download-progress',
    completedBytes: 12,
    totalBytes: 100,
    assetPath: 'data/model.onnx',
  })
  worker.respond({ id: worker.requests[0].id, kind: 'activated', version: 'one' })
  await expect(activating).resolves.toBe('one')
})

it('cancels a download and retries using another fresh worker without terminating inference', async () => {
  const controller = new ExperimentalController(TEST_PUBLIC_KEY_SPKI, () => new Worker('fixture'))
  const initializing = controller.initialize()
  const inference = workers[0]
  inference.respond({ id: inference.requests[0].id, kind: 'ready', version: 'one' })
  await initializing
  const activating = controller.activate(fixture)
  const failed = workers[1]
  controller.cancelDownload()
  expect(failed.requests[1]).toMatchObject({ kind: 'cancel', targetId: failed.requests[0].id })
  failed.respond({ id: failed.requests[0].id, kind: 'error', name: 'AbortError', message: 'Cancelled' })
  await expect(activating).rejects.toMatchObject({ name: 'AbortError' })
  expect(failed.terminated).toBe(true)
  expect(inference.terminated).toBe(false)
  const retry = controller.activate(fixture)
  const fresh = workers[2]
  fresh.respond({ id: fresh.requests[0].id, kind: 'activated', version: 'two' })
  await expect(retry).resolves.toBe('two')
})

it('can initialize using an explicitly prepared worker without loading another worker', async () => {
  const controller = new ExperimentalController(TEST_PUBLIC_KEY_SPKI, () => new Worker('fixture'))
  const preparing = controller.prepare()
  const worker = workers[0]
  worker.respond({ id: worker.requests[0].id, kind: 'worker-ready' })
  await preparing
  const initializing = controller.initialize()
  expect(workers).toHaveLength(1)
  expect(worker.requests[1].kind).toBe('initialize')
  worker.respond({ id: worker.requests[1].id, kind: 'ready', version: 'one' })
  await expect(initializing).resolves.toBe('one')
})

it('does not report timings for an unrelated segment reply', async () => {
  const controller = new ExperimentalController(TEST_PUBLIC_KEY_SPKI, () => new Worker('fixture'))
  const initializing = controller.initialize()
  const worker = workers[0]
  worker.respond({ id: worker.requests[0].id, kind: 'ready', version: 'one' })
  await initializing
  const onTiming = vi.fn()
  const generated = controller.synthesize('job', { segmentId: 'segment-0', sequence: 0, text: 'Test' }, 'af_heart', onTiming)
  worker.respond({ id: worker.requests[1].id, kind: 'audio', jobId: 'other-job', segmentId: 'segment-0', sequence: 0, audio: new Blob(['audio']), timing })
  await expect(generated).rejects.toThrow('Unexpected audio reply.')
  expect(onTiming).not.toHaveBeenCalled()
})
