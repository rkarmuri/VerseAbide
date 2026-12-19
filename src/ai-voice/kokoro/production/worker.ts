import * as ort from 'onnxruntime-web/wasm'
import { createEnglishG2P } from 'misaki-js'
import { activateBundle, loadActiveBundle } from './bundles'
import { disableNetwork } from './network'
import type { Reply, Request, SynthesisTiming, ThreadCount } from './protocol'

type State = {
  session: ort.InferenceSession
  phonemize: (text: string) => string
  vocab: Record<string, number>
  voices: Map<string, Float32Array>
}

let state: State | undefined
let busy = false
let networkDisabled = false
let download: { id: string; controller: AbortController } | undefined
let generation: { jobId: string; cancelled: boolean } | undefined

function required(data: Map<string, ArrayBuffer>, path: string): ArrayBuffer {
  const value = data.get(path)
  if (!value) throw new Error(`Missing verified asset: ${path}`)
  return value
}

async function initialize(threads: ThreadCount, publicKey: string): Promise<string> {
  if (threads !== 1 && threads !== 2) throw new Error('Unsupported thread count.')
  if (threads === 2 && (!self.crossOriginIsolated || typeof SharedArrayBuffer === 'undefined')) {
    throw new Error('Two-thread inference requires cross-origin isolation and SharedArrayBuffer.')
  }
  state = undefined
  const { bundle, data } = await loadActiveBundle(publicKey, self.location.origin)
  if (!networkDisabled) {
    disableNetwork()
    networkDisabled = true
  }
  const json = (path: string): unknown => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(required(data, path)))
  const gold = json('data/misaki/us_gold.json')
  if (typeof gold !== 'object' || gold === null || Array.isArray(gold)) {
    throw new Error('Invalid English pronunciation dictionary.')
  }
  const phonemize = await createEnglishG2P({
    json: async name => {
      if (name === 'us_gold.json') return { ...gold, jobe: 'ʤˈOb', live: 'lˈɪv' }
      return json(`data/misaki/${name}`)
    },
    binary: async name => required(data, `data/misaki/${name}`),
  })('us')
  const tokenizer: unknown = json('data/tokenizer.json')
  if (!tokenizer || typeof tokenizer !== 'object' || !('model' in tokenizer) ||
      !tokenizer.model || typeof tokenizer.model !== 'object' || !('vocab' in tokenizer.model) ||
      !tokenizer.model.vocab || typeof tokenizer.model.vocab !== 'object') throw new Error('Invalid tokenizer.')
  const vocab: Record<string, number> = {}
  for (const [character, id] of Object.entries(tokenizer.model.vocab)) {
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 0) throw new Error('Invalid tokenizer vocabulary.')
    vocab[character] = id
  }
  const voices = new Map<string, Float32Array>()
  for (const voice of ['af_heart', 'am_michael']) voices.set(voice, new Float32Array(required(data, `data/${voice}.bin`)))
  ort.env.wasm.proxy = false
  ort.env.wasm.numThreads = threads
  if (threads === 2) ort.env.wasm.initTimeout = 30000
  ort.env.wasm.wasmBinary = new Uint8Array(required(data, 'vendor/onnx/ort-wasm-simd-threaded.wasm'))
  const session = await ort.InferenceSession.create(required(data, 'data/model.onnx'), { executionProviders: ['wasm'] })
  if (ort.env.wasm.numThreads !== threads) {
    await session.release()
    throw new Error('ONNX Runtime could not initialize with the requested thread count.')
  }
  state = {
    session,
    phonemize: text => phonemize(text
      .replace(/\b[A-Z]+(?:[ \t]+[A-Z]+)+\b/g, phrase => phrase.replace(/\b[A-Z]{2,}\b/g, word => (
        word !== 'JOB' && !Object.prototype.hasOwnProperty.call(gold, word) && Object.prototype.hasOwnProperty.call(gold, word.toLowerCase())
          ? word.toLowerCase()
          : word
      )))
      .replace(/\bLIVE\b/g, 'live')
      .replace(/\bJob\b/g, 'Jobe')),
    vocab,
    voices,
  }
  return bundle.version
}

function encodeWav(samples: Float32Array): Blob {
  const bytes = new ArrayBuffer(44 + samples.length * 2)
  const view = new DataView(bytes)
  const write = (offset: number, value: string) => [...value].forEach((character, i) => view.setUint8(offset + i, character.charCodeAt(0)))
  write(0, 'RIFF')
  view.setUint32(4, bytes.byteLength - 8, true)
  write(8, 'WAVE')
  write(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, 24000, true)
  view.setUint32(28, 48000, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  write(36, 'data')
  view.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(44 + i * 2, sample < 0 ? sample * 32768 : sample * 32767, true)
  }
  return new Blob([bytes], { type: 'audio/wav' })
}

async function generate(text: string, voice: string, job: { cancelled: boolean }): Promise<{ audio: Blob; timing: SynthesisTiming }> {
  const current = state
  if (!current) throw new Error('Initialize the experimental engine first.')
  const style = current.voices.get(voice)
  if (!style) throw new Error('Unsupported voice.')
  const phonemizeStarted = performance.now()
  const characters = [...current.phonemize(text)]
  const phonemizeMs = performance.now() - phonemizeStarted
  if (!characters.length || characters.length > 509) throw new Error('Speech segment exceeds the Kokoro input limit or is empty.')
  const unknown = characters.filter(character => !Object.prototype.hasOwnProperty.call(current.vocab, character))
  if (unknown.length) throw new Error(`Unsupported phonemes: ${[...new Set(unknown)].join(' ')}`)
  const ids = characters.map(character => current.vocab[character])
  if ((ids.length + 1) * 256 > style.length) throw new Error('Voice style does not cover this segment.')
  const inputs = {
    input_ids: new ort.Tensor('int64', BigInt64Array.from([0, ...ids, 0].map(BigInt)), [1, ids.length + 2]),
    style: new ort.Tensor('float32', style.slice(ids.length * 256, (ids.length + 1) * 256), [1, 256]),
    speed: new ort.Tensor('float32', new Float32Array([1]), [1]),
  }
  try {
    const inferenceStarted = performance.now()
    const { waveform } = await current.session.run(inputs)
    const inferenceMs = performance.now() - inferenceStarted
    try {
      if (job.cancelled) throw new DOMException('Synthesis cancelled.', 'AbortError')
      if (!(waveform.data instanceof Float32Array)) throw new Error('Invalid Kokoro audio output.')
      const encodeStarted = performance.now()
      const audio = encodeWav(waveform.data)
      const encodeMs = performance.now() - encodeStarted
      return { audio, timing: { phonemizeMs, inferenceMs, encodeMs } }
    } finally {
      waveform.dispose()
    }
  } finally {
    for (const input of Object.values(inputs)) input.dispose()
  }
}

if (self.name.startsWith('em-pthread')) {
  disableNetwork()
} else globalThis.addEventListener('message', (event: MessageEvent<Request>) => {
  const request = event.data
  const reply = (message: Reply) => globalThis.postMessage(message, { transfer: [] })
  if (request.kind === 'cancel') {
    if (download?.id === request.targetId) download.controller.abort()
    return
  }
  if (request.kind === 'cancel-job') {
    if (generation?.jobId === request.jobId) generation.cancelled = true
    return
  }
  if (busy) {
    reply({ id: request.id, kind: 'error', name: 'BusyError', message: 'Another operation is running.' })
    return
  }
  busy = true
  void (async () => {
    try {
      if (request.kind === 'activate') {
        if (networkDisabled) throw new Error('Create a new experimental worker to download another bundle.')
        const controller = new AbortController()
        download = { id: request.id, controller }
        const version = await activateBundle(
          request.manifest,
          request.publicKey,
          self.location.origin,
          controller.signal,
          progress => reply({ id: request.id, kind: 'download-progress', ...progress }),
        )
        state = undefined
        reply({ id: request.id, kind: 'activated', version })
      } else if (request.kind === 'prepare') {
        reply({ id: request.id, kind: 'worker-ready' })
      } else if (request.kind === 'initialize') {
        reply({ id: request.id, kind: 'ready', version: await initialize(request.threads, request.publicKey) })
      } else if (request.kind === 'generate') {
        const job = { jobId: request.jobId, cancelled: false }
        generation = job
        const { audio, timing } = await generate(request.text, request.voice, job)
        if (job.cancelled) throw new DOMException('Synthesis cancelled.', 'AbortError')
        reply({ id: request.id, kind: 'audio', jobId: request.jobId, segmentId: request.segmentId, sequence: request.sequence, audio, timing })
      } else {
        throw new Error('Unknown experimental worker request.')
      }
    } catch (error) {
      reply({ id: request.id, kind: 'error', name: error instanceof Error ? error.name : 'Error', message: error instanceof Error ? error.message : String(error) })
    } finally {
      download = undefined
      generation = undefined
      busy = false
    }
  })()
})
