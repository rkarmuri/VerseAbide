export const REQUIRED_PATHS = [
  'data/model.onnx',
  'data/tokenizer.json',
  'data/af_heart.bin',
  'data/am_michael.bin',
  'data/misaki/spacy-tokenizer.json',
  'data/misaki/tagger.json',
  'data/misaki/us_gold.json',
  'data/misaki/us_silver.json',
  'data/misaki/bart-us.json',
  'data/misaki/bart-us.bin',
  'vendor/onnx/ort-wasm-simd-threaded.wasm',
] as const

export type Asset = { path: string; url: string; size: number; sha256: string }
export type Bundle = { version: string; assets: Asset[] }
export type SignedManifest = { payload: string; signature: string }

export class AssetVerificationError extends Error {}

function decodeBase64(value: string): ArrayBuffer {
  const decoded = atob(value)
  return Uint8Array.from(decoded, character => character.charCodeAt(0)).buffer
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export async function verifyManifest(
  envelope: SignedManifest,
  publicKey: string,
  origin: string,
): Promise<Bundle> {
  const payload = decodeBase64(envelope.payload)
  const key = await crypto.subtle.importKey('spki', decodeBase64(publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
  const valid = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, decodeBase64(envelope.signature), payload)
  if (!valid) throw new Error('Manifest signature verification failed.')
  const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload))
  if (!record(parsed) || typeof parsed.version !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(parsed.version) || !Array.isArray(parsed.assets)) {
    throw new Error('Invalid manifest.')
  }
  const version = parsed.version
  const assets: Asset[] = []
  for (const entry of parsed.assets) {
    if (!record(entry) || typeof entry.path !== 'string' || typeof entry.url !== 'string' ||
      typeof entry.size !== 'number' || !Number.isSafeInteger(entry.size) || entry.size <= 0 ||
      entry.size > 200_000_000 || typeof entry.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(entry.sha256) ||
      !REQUIRED_PATHS.some(path => path === entry.path)) throw new Error('Invalid manifest asset.')
    const url = new URL(entry.url, origin)
    if (url.origin !== origin || url.username || url.password || url.search || url.hash ||
      url.pathname !== `/experimental/kokoro-tts/${version}/${entry.path}`) {
      throw new Error('Asset URL must be an immutable same-origin bundle path.')
    }
    if (assets.some(asset => asset.path === entry.path)) throw new Error('Duplicate manifest asset.')
    assets.push({ path: entry.path, url: url.href, size: entry.size, sha256: entry.sha256 })
  }
  if (assets.length !== REQUIRED_PATHS.length) throw new Error('Manifest does not contain every required asset.')
  return { version, assets }
}

export async function verifyAsset(
  response: Response | undefined,
  asset: Asset,
  onProgress?: (receivedBytes: number) => void,
): Promise<ArrayBuffer> {
  if (!response?.ok) throw new AssetVerificationError(`Missing asset: ${asset.path}`)
  let data: ArrayBuffer
  if (!response.body) {
    data = await response.arrayBuffer()
    onProgress?.(data.byteLength)
  } else {
    const reader = response.body.getReader()
    const bytes = new Uint8Array(asset.size)
    let receivedBytes = 0
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (receivedBytes + value.byteLength > asset.size) {
          await reader.cancel().catch(() => undefined)
          throw new AssetVerificationError(`Incorrect size: ${asset.path}`)
        }
        bytes.set(value, receivedBytes)
        receivedBytes += value.byteLength
        onProgress?.(receivedBytes)
      }
    } finally {
      reader.releaseLock()
    }
    if (receivedBytes !== asset.size) throw new AssetVerificationError(`Incorrect size: ${asset.path}`)
    data = bytes.buffer
  }
  if (data.byteLength !== asset.size) throw new AssetVerificationError(`Incorrect size: ${asset.path}`)
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  const sha256 = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')
  if (sha256 !== asset.sha256) throw new AssetVerificationError(`Hash mismatch: ${asset.path}`)
  return data
}
