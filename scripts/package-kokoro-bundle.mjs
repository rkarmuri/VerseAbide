import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto'
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const requiredPaths = [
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
]

function requiredEnv(name) {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`${name} must be set.`)
  return value
}

async function assertRegularFile(root, relativePath) {
  let current = root
  const parts = relativePath.split('/')
  for (const [index, part] of parts.entries()) {
    current = join(current, part)
    const info = await lstat(current)
    if (info.isSymbolicLink()) throw new Error(`Symlinks are not allowed in bundle inputs: ${relativePath}`)
    if (index < parts.length - 1 ? !info.isDirectory() : !info.isFile()) {
      throw new Error(`Invalid bundle input: ${relativePath}`)
    }
  }
  return current
}

async function packageBundle() {
  const version = requiredEnv('KOKORO_BUNDLE_VERSION')
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(version)) {
    throw new Error('KOKORO_BUNDLE_VERSION must be a safe immutable version identifier.')
  }

  const sourceRoot = resolve(requiredEnv('KOKORO_SOURCE_DIR'))
  const outputRoot = resolve(requiredEnv('KOKORO_OUTPUT_DIR'))
  const privateKeyPath = resolve(requiredEnv('KOKORO_SIGNING_KEY_FILE'))
  const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  if (privateKeyPath === projectRoot || privateKeyPath.startsWith(`${projectRoot}${sep}`)) {
    throw new Error('Keep the private signing key outside the repository.')
  }
  const sourceInfo = await lstat(sourceRoot)
  if (sourceInfo.isSymbolicLink() || !sourceInfo.isDirectory()) {
    throw new Error('KOKORO_SOURCE_DIR must be a real directory, not a symlink.')
  }
  if (outputRoot === sourceRoot || outputRoot.startsWith(`${sourceRoot}${sep}`) ||
      sourceRoot.startsWith(`${outputRoot}${sep}`)) {
    throw new Error('Keep the output directory separate from the asset source directory.')
  }
  const keyFile = await readFile(privateKeyPath)
  const privateKey = createPrivateKey({
    key: keyFile,
    ...(process.env.KOKORO_SIGNING_KEY_PASSPHRASE
      ? { passphrase: process.env.KOKORO_SIGNING_KEY_PASSPHRASE }
      : {}),
  })
  if (privateKey.asymmetricKeyType !== 'ec' ||
      privateKey.asymmetricKeyDetails?.namedCurve !== 'prime256v1') {
    throw new Error('The manifest key must be an ECDSA P-256 private key.')
  }

  const releaseKeyPath = new URL('../src/ai-voice/kokoro/production/release-key.json', import.meta.url)
  const releaseKey = JSON.parse(await readFile(releaseKeyPath, 'utf8'))
  const publicKeyObject = createPublicKey(privateKey)
  const publicKey = publicKeyObject
    .export({ type: 'spki', format: 'der' })
    .toString('base64')
  if (publicKey !== releaseKey.publicKeySpki) {
    throw new Error('The signing key does not match the public key pinned in the app.')
  }

  await mkdir(outputRoot, { recursive: true })
  const versionPath = join(outputRoot, version)
  const stagingPath = join(outputRoot, `.${version}.staging-${process.pid}`)
  const outputPrefix = resolve(outputRoot) + sep
  if (!versionPath.startsWith(outputPrefix) || !stagingPath.startsWith(outputPrefix)) {
    throw new Error('The output path is invalid.')
  }
  try {
    await lstat(versionPath)
    throw new Error(`Bundle version ${version} already exists; versions are immutable.`)
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }

  try {
    await mkdir(stagingPath)
  } catch (error) {
    throw new Error(`Could not create a fresh staging directory for ${version}.`, { cause: error })
  }

  try {
    const assets = []
    for (const path of requiredPaths) {
      const sourcePath = await assertRegularFile(sourceRoot, path)
      const data = await readFile(sourcePath)
      if (!data.length || data.length > 200_000_000) {
        throw new Error(`Invalid asset size for ${path}.`)
      }
      const targetPath = join(stagingPath, path)
      await mkdir(join(targetPath, '..'), { recursive: true })
      await writeFile(targetPath, data, { flag: 'wx' })
      assets.push({
        path,
        url: `/experimental/kokoro-tts/${version}/${path}`,
        size: data.length,
        sha256: createHash('sha256').update(data).digest('hex'),
      })
    }

    const payload = Buffer.from(JSON.stringify({ version, assets }))
    const signature = sign('sha256', payload, { key: privateKey, dsaEncoding: 'ieee-p1363' })
    if (!verify('sha256', payload, { key: publicKeyObject, dsaEncoding: 'ieee-p1363' }, signature)) {
      throw new Error('The generated manifest signature could not be verified.')
    }
    const envelope = {
      payload: payload.toString('base64'),
      signature: signature.toString('base64'),
    }
    await writeFile(join(stagingPath, 'manifest.json'), `${JSON.stringify(envelope, null, 2)}\n`, { flag: 'wx' })
    await rename(stagingPath, versionPath)
    console.log(`Created signed Kokoro bundle ${version} at ${versionPath}`)
  } catch (error) {
    await rm(stagingPath, { recursive: true, force: true })
    throw error
  }
}

packageBundle().catch(error => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
