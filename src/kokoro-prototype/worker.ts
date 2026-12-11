import { env } from '@huggingface/transformers'
import { KokoroTTS } from 'kokoro-js'
import wasmUrl from '../../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.wasm?url'
import mjsUrl from '../../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.mjs?url'
import type { Request, Response } from './messages'

const modelId = 'onnx-community/Kokoro-82M-v1.0-ONNX'
const verse = 'Hebrews 11:6. But without faith it is impossible to please him: for he that cometh to God must believe that he is, and that he is a rewarder of them that diligently seek him.'
let model: KokoroTTS | null = null
let cacheOnly = false
const originalFetch = globalThis.fetch.bind(globalThis)

function send(message: Response) {
  self.postMessage(message)
}

globalThis.fetch = async (input, init) => {
  const request = new globalThis.Request(input, init)
  const url = new URL(request.url)
  const allowed = request.method === 'GET' &&
    (url.origin === self.location.origin ||
      (url.origin === 'https://huggingface.co' && url.pathname.startsWith(`/${modelId}/resolve/`)))
  if (!allowed || (cacheOnly && url.origin !== self.location.origin)) {
    send({ kind: 'request', url: url.href, method: request.method, status: 'blocked', bytes: null })
    throw new Error('Prototype network policy blocked this request.')
  }
  try {
    const response = await originalFetch(request)
    send({ kind: 'request', url: url.href, method: request.method, status: response.status, bytes: response.headers.get('content-length') })
    return response
  } catch (error) {
    send({ kind: 'request', url: url.href, method: request.method, status: 'failed', bytes: null })
    throw error
  }
}

const wasm = env.backends.onnx.wasm
if (!wasm) throw new Error('ONNX Runtime WASM is unavailable.')
wasm.wasmPaths = {
  mjs: new URL(mjsUrl, self.location.origin).href,
  wasm: new URL(wasmUrl, self.location.origin).href,
}
wasm.numThreads = 1

self.addEventListener('message', async (event: MessageEvent<Request>) => {
  const request = event.data
  try {
    if (request.kind === 'load') {
      cacheOnly = request.cacheOnly
      const start = performance.now()
      model = await KokoroTTS.from_pretrained(modelId, {
        dtype: 'q8',
        device: 'wasm',
        progress_callback: (progress) => {
          if (!('file' in progress)) return
          send({
            kind: 'progress',
            file: progress.file,
            status: progress.status,
            ...(progress.status === 'progress' ? { loaded: progress.loaded, total: progress.total } : {}),
          })
        },
      })
      send({ kind: 'loaded', milliseconds: performance.now() - start })
      return
    }

    if (!model) throw new Error('Load the model before generating audio.')
    const start = performance.now()
    const audio = await model.generate(verse, { voice: request.voice })
    send({ kind: 'generated', id: request.id, voice: request.voice, milliseconds: performance.now() - start, audio: audio.toBlob() })
  } catch (error) {
    send({
      kind: 'error',
      operation: request.kind,
      ...(request.kind === 'generate' ? { id: request.id } : {}),
      message: error instanceof Error ? error.message : String(error),
    })
  }
})
