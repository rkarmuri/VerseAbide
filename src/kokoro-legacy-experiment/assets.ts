import wasmUrl from '../../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.wasm?url'
import loaderSource from '../../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.mjs?raw'

export const MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX'
export const REVISION = '1939ad2a8e416c0acfeecc08a694d14ef25f2231'
export const CACHE_NAME = 'verseabide-kokoro-q8-1939ad2a-v1'
const base = `https://huggingface.co/${MODEL_ID}/resolve`

export type Asset = {
  file: string
  url: string
  key: string
  size: number
  sha256: string
  contents?: string
}

function modelAsset(file: string, size: number, sha256: string): Asset {
  return { file, size, sha256, url: `${base}/${REVISION}/${file}`, key: `${base}/main/${file}` }
}

export const ASSETS: readonly Asset[] = [
  modelAsset('config.json', 44, 'df34b4f930b23447cd4dc410fabfb42eb3f24e803e6c3f97d618fb359380a36f'),
  modelAsset('tokenizer.json', 3497, '77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34'),
  modelAsset('tokenizer_config.json', 113, 'be1cb066d6ef6b074b3f15e6a6dd21ac88ff3cdaedf325f0aaed686c70f75d20'),
  modelAsset('onnx/model_quantized.onnx', 92361116, 'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478'),
  modelAsset('voices/af_heart.bin', 522240, 'd583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b'),
  modelAsset('voices/am_michael.bin', 522240, '1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1'),
  { file: 'runtime/ort.wasm', url: wasmUrl, key: 'https://verseabide.invalid/kokoro/ort.wasm', size: 21596019, sha256: 'c46655e8a94afc45338d4cb2b840475f88e5012d524509916e505079c00bfa39' },
  { file: 'runtime/ort.mjs', url: '', contents: loaderSource, key: 'https://verseabide.invalid/kokoro/ort.mjs', size: 44484, sha256: '08fb86ec433c78bfb032c5d84a68b8e8e5a8d81268fa39e24314179a5767a5b9' },
]
