import releaseKey from './release-key.json'

export const RELEASE_PUBLIC_KEY_SPKI = releaseKey.publicKeySpki
export const RELEASE_BUNDLE_VERSION = import.meta.env.VITE_KOKORO_BUNDLE_VERSION?.trim() ?? ''

export function kokoroReleaseConfigured(): boolean {
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(RELEASE_BUNDLE_VERSION)
}
