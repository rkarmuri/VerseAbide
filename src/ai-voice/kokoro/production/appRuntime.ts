import { ExperimentalController, PlaybackController, type PlaybackStatus, type Voice } from './controller'
import type { SignedManifest } from './integrity'
import { activeBundle } from './pointer'
import { removeStoredBundles } from './bundles'
import type { DownloadProgress } from './protocol'
import { kokoroReleaseConfigured, RELEASE_BUNDLE_VERSION, RELEASE_PUBLIC_KEY_SPKI } from './releaseConfig'

export type KokoroPlaybackCallbacks = {
  onEnded: () => void
  onError: (error: Error) => void
}

function isSignedManifest(value: unknown): value is SignedManifest {
  return typeof value === 'object' && value !== null &&
    'payload' in value && typeof value.payload === 'string' &&
    'signature' in value && typeof value.signature === 'string'
}

function errorMessage(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error))
}

export class KokoroAppRuntime {
  private readonly engine = new ExperimentalController(RELEASE_PUBLIC_KEY_SPKI)
  private readonly playback: PlaybackController
  private callbacks: KokoroPlaybackCallbacks | null = null
  private initialization: Promise<void> | null = null
  private downloadAbort: AbortController | null = null
  private prepared = false
  private readonly audio: HTMLAudioElement

  constructor(private readonly onStatus: (status: PlaybackStatus) => void) {
    this.audio = document.createElement('audio')
    this.audio.preload = 'auto'
    this.audio.setAttribute('aria-hidden', 'true')
    this.audio.style.display = 'none'
    document.body.append(this.audio)
    this.playback = new PlaybackController(
      this.engine,
      this.audio,
      window.speechSynthesis,
      status => {
        this.onStatus(status)
        if (status.mode === 'ended') {
          const callbacks = this.callbacks
          this.callbacks = null
          callbacks?.onEnded()
        } else if (status.mode === 'error') {
          const callbacks = this.callbacks
          this.callbacks = null
          callbacks?.onError(new Error(status.message ?? 'Kokoro playback failed.'))
        }
      },
    )
  }

  async activeVersion(): Promise<string | null> {
    return (await activeBundle())?.version ?? null
  }

  async download(onProgress?: (progress: DownloadProgress) => void): Promise<string> {
    if (!kokoroReleaseConfigured()) {
      throw new Error('Kokoro is not configured for this release.')
    }
    if (this.downloadAbort) throw new Error('A Kokoro download is already running.')
    this.playback.clearPreparedAudio()
    const abort = new AbortController()
    this.downloadAbort = abort
    try {
      const path = `/experimental/kokoro-tts/${RELEASE_BUNDLE_VERSION}/manifest.json`
      const url = new URL(path, window.location.origin)
      const response = await fetch(url, {
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        signal: abort.signal,
      })
      if (!response.ok) throw new Error(`Kokoro manifest could not be loaded (${response.status}).`)
      if (response.redirected ||
          (response.url && new URL(response.url).href !== url.href)) {
        throw new Error('Kokoro manifest redirected unexpectedly.')
      }
      const manifest: unknown = await response.json()
      if (!isSignedManifest(manifest)) throw new Error('The Kokoro manifest is invalid.')
      const version = await this.engine.activate(manifest, onProgress)
      this.prepared = false
      this.initialization = null
      return version
    } finally {
      if (this.downloadAbort === abort) this.downloadAbort = null
    }
  }

  cancelDownload(): void {
    this.downloadAbort?.abort()
    this.engine.cancelDownload()
  }

  async removeModel(): Promise<void> {
    this.stop()
    this.playback.clearPreparedAudio()
    this.engine.dispose()
    this.prepared = false
    this.initialization = null
    await removeStoredBundles()
  }

  async prepare(): Promise<void> {
    if (this.prepared) return
    if (!this.initialization) {
      const threads = globalThis.crossOriginIsolated &&
        typeof SharedArrayBuffer !== 'undefined' ? 2 : 1
      this.initialization = this.engine.initialize(threads).then(() => {
        this.prepared = true
      }).catch(error => {
        this.initialization = null
        throw error
      })
    }
    await this.initialization
  }

  play(text: string, voice: Voice, callbacks: KokoroPlaybackCallbacks, spokenReference?: string): void {
    if (!this.prepared) {
      callbacks.onError(new Error('Prepare the downloaded Kokoro voice in Settings before playback.'))
      return
    }
    this.callbacks = null
    this.callbacks = callbacks
    try {
      this.playback.start(text, voice, spokenReference)
    } catch (error) {
      this.callbacks = null
      this.playback.stop()
      callbacks.onError(errorMessage(error))
    }
  }

  prewarm(text: string, voice: Voice, spokenReference?: string): void {
    if (this.prepared) this.playback.prewarm(text, 'af_heart', spokenReference, voice)
  }

  cancelPrewarm(): void {
    this.playback.cancelPrewarm()
  }

  prepareUpcoming(text: string, voice: Voice, spokenReference?: string): void {
    if (this.prepared) this.playback.prepareUpcoming(text, voice, spokenReference)
  }

  cancelUpcoming(): void {
    this.playback.cancelUpcoming()
  }

  pause(): void {
    this.playback.pause()
  }

  resume(): void {
    this.playback.resume()
  }

  setPlaybackRate(rate: number): void {
    this.playback.setPlaybackRate(rate)
  }

  setVolume(volume: number): boolean {
    this.audio.volume = volume
    return this.audio.volume === volume
  }

  stop(): void {
    this.callbacks = null
    this.playback.stop()
  }

  dispose(): void {
    this.cancelDownload()
    this.stop()
    this.playback.clearPreparedAudio()
    this.engine.dispose()
    this.audio.remove()
  }
}
