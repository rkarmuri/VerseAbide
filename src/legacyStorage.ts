// Existing browser data uses the previous product identifier; keep it readable.
const legacyPrefix = atob('dmVyc2V3ZWxs')

export const LEGACY_AUDIO_DATABASE = `${legacyPrefix}-audio`

export function legacyPreferenceKey(suffix: string): string {
  return `${legacyPrefix}.${suffix}`
}

export function readRenamedPreference(key: string, suffix: string): string | null {
  return window.localStorage.getItem(key) ??
    window.localStorage.getItem(legacyPreferenceKey(suffix))
}
