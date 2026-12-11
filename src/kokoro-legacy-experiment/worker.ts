import { env } from '@huggingface/transformers'
import { KokoroTTS } from 'kokoro-js'
import { ASSETS, CACHE_NAME, MODEL_ID } from './assets'
import type { WorkerRequest, WorkerResponse } from './messages'

let model: KokoroTTS | null = null
let active: WorkerRequest | null = null

function send(message: WorkerResponse) {
  self.postMessage(message)
}

async function initialize() {
  const cache = await caches.open(CACHE_NAME)
  const binary = await cache.match(ASSETS.find(asset => asset.file === 'runtime/ort.wasm')!.key)
  const loader = await cache.match(ASSETS.find(asset => asset.file === 'runtime/ort.mjs')!.key)
  if (!binary || !loader) throw new Error('Kokoro runtime assets are missing.')

  // Kokoro 1.2.1 hard-codes this cache name; redirect only within this worker.
  const open = caches.open.bind(caches)
  caches.open = name => open(name === 'kokoro-voices' ? CACHE_NAME : name)
  const runtimeUrl = new URL('/kokoro-runtime.wasm', self.location.origin).href
  globalThis.fetch = async input => {
    const url = input instanceof Request ? input.url : String(input)
    if (url === runtimeUrl) {
      return new Response(await binary.clone().arrayBuffer(), { headers: { 'content-type': 'application/wasm' } })
    }
    throw new Error('Network access is disabled during Kokoro inference.')
  }
  env.allowLocalModels = true
  env.allowRemoteModels = false
  env.useBrowserCache = false
  env.useCustomCache = true
  env.customCache = cache
  const wasm = env.backends.onnx.wasm
  if (!wasm) throw new Error('ONNX Runtime WASM is unavailable.')
  const loaderUrl = URL.createObjectURL(new Blob([await loader.arrayBuffer()], { type: 'text/javascript' }))
  try {
    wasm.wasmPaths = { mjs: loaderUrl, wasm: runtimeUrl }
    wasm.numThreads = 1
    wasm.initTimeout = 120_000
    model = await KokoroTTS.from_pretrained(MODEL_ID, { dtype: 'q8', device: 'wasm' })
    const tokenizer = model.tokenizer
    model.tokenizer = new Proxy(tokenizer, {
      apply(target, thisArg, args) {
        const result = Reflect.apply(target, thisArg, [args[0], { truncation: false }])
        if (result.input_ids.dims.at(-1) > 512) throw new Error('Kokoro input exceeds the 512-token limit.')
        return result
      },
    })
  } finally {
    URL.revokeObjectURL(loaderUrl)
  }
}

self.addEventListener('message', async (event: MessageEvent<WorkerRequest>) => {
  const request = event.data
  active = request
  try {
    if (request.kind === 'initialize') {
      await initialize()
      send({ kind: 'initialized', id: request.id })
    } else {
      if (!model) throw new Error('Kokoro is not initialized.')
      const start = performance.now()
      const audio = await model.generate(request.text, { voice: request.voice, speed: request.speed })
      send({ kind: 'generated', id: request.id, audio: audio.toBlob(), voice: request.voice, milliseconds: performance.now() - start })
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    send({ kind: 'error', id: request.id, code: request.kind === 'initialize' ? 'initialization' : 'generation', message })
  } finally {
    active = null
  }
})

self.addEventListener('unhandledrejection', event => {
  if (!active) return
  const message = event.reason instanceof Error ? event.reason.message : String(event.reason)
  send({ kind: 'error', id: active.id, code: active.kind === 'initialize' ? 'initialization' : 'generation', message, fatal: true })
  event.preventDefault()
  self.close()
})
