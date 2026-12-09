export type KokoroVoice = 'af_heart' | 'am_michael'
export type KokoroErrorCode =
  | 'unavailable' | 'network' | 'quota' | 'corrupt' | 'cancelled'
  | 'busy' | 'invalid-input' | 'initialization' | 'generation' | 'storage'

export class KokoroError extends Error {
  readonly cause: unknown

  constructor(public readonly code: KokoroErrorCode, message: string, options?: { cause?: unknown }) {
    super(message)
    this.name = 'KokoroError'
    this.cause = options?.cause
  }
}

export type DownloadProgress = {
  file: string
  loaded: number
  total: number
}

export type KokoroStatus = {
  download: 'idle' | 'downloading' | 'ready' | 'error'
  initialization: 'idle' | 'initializing' | 'ready' | 'error'
  generation: 'idle' | 'generating' | 'error'
  progress: DownloadProgress | null
  error: KokoroError | null
}

export type GenerationResult = {
  audio: Blob
  voice: KokoroVoice
  milliseconds: number
}
