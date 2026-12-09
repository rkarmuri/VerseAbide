import { createReadStream, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../../../..')
const fixtureRoot = process.env.KOKORO_FIXTURE_DIR
const output = process.env.KOKORO_HARNESS_OUT
const cert = process.env.KOKORO_TLS_CERT
const key = process.env.KOKORO_TLS_KEY
if (!fixtureRoot || !output || !cert || !key) {
  throw new Error('Set KOKORO_FIXTURE_DIR, KOKORO_HARNESS_OUT, KOKORO_TLS_CERT and KOKORO_TLS_KEY.')
}

const allowed = new Map()
for (const filename of ['signed-test-bundle.json', 'signed-test-update.json']) {
  const envelope = JSON.parse(readFileSync(join(here, filename), 'utf8'))
  const bundle = JSON.parse(Buffer.from(envelope.payload, 'base64').toString('utf8'))
  for (const asset of bundle.assets) {
    if (typeof asset.path !== 'string' || asset.path.includes('..') ||
        typeof asset.url !== 'string' || !asset.url.startsWith(`/experimental/kokoro-tts/${bundle.version}/`)) {
      throw new Error('Invalid test fixture path.')
    }
    allowed.set(asset.url, join(fixtureRoot, asset.path))
  }
}

function serveFixtures(server) {
  server.middlewares.use((request, response, next) => {
    response.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
    response.setHeader('Cross-Origin-Embedder-Policy', 'require-corp')
    const path = allowed.get(request.url)
    if (!path) return next()
    try {
      const size = statSync(path).size
      response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': size })
      const stream = createReadStream(path)
      stream.on('error', error => response.destroy(error))
      stream.pipe(response)
    } catch (error) {
      next(error)
    }
  })
}

const https = { cert: readFileSync(cert), key: readFileSync(key) }
export default {
  root,
  build: {
    outDir: resolve(output),
    rollupOptions: { input: join(here, 'harness.html') },
  },
  preview: { host: '0.0.0.0', port: 18768, strictPort: true, https },
  plugins: [{ name: 'local-kokoro-test-assets', configurePreviewServer: serveFixtures }],
}
