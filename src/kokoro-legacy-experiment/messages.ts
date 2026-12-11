import type { KokoroErrorCode, KokoroVoice } from './types'

export type WorkerRequest =
  | { kind: 'initialize'; id: number }
  | { kind: 'generate'; id: number; text: string; voice: KokoroVoice; speed: number }

export type WorkerResponse =
  | { kind: 'initialized'; id: number }
  | { kind: 'generated'; id: number; audio: Blob; voice: KokoroVoice; milliseconds: number }
  | { kind: 'error'; id: number; code: KokoroErrorCode; message: string; fatal?: boolean }
