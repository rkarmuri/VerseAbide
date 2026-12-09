import type { SignedManifest } from './integrity'

export type SynthesisTiming = { phonemizeMs: number; inferenceMs: number; encodeMs: number }
export type ThreadCount = 1 | 2
export type DownloadProgress = { completedBytes: number; totalBytes: number; assetPath: string }

export type Request =
  | { id: string; kind: 'activate'; manifest: SignedManifest; publicKey: string }
  | { id: string; kind: 'cancel'; targetId: string }
  | { id: string; kind: 'cancel-job'; jobId: string }
  | { id: string; kind: 'prepare' }
  | { id: string; kind: 'initialize'; threads: ThreadCount; publicKey: string }
  | { id: string; kind: 'generate'; jobId: string; segmentId: string; sequence: number; text: string; voice: 'af_heart' | 'am_michael' }

export type Reply =
  | { id: string; kind: 'activated'; version: string }
  | { id: string; kind: 'worker-ready' }
  | { id: string; kind: 'ready'; version: string }
  | ({ id: string; kind: 'download-progress' } & DownloadProgress)
  | { id: string; kind: 'audio'; jobId: string; segmentId: string; sequence: number; audio: Blob; timing: SynthesisTiming }
  | { id: string; kind: 'error'; message: string; name: string }

export function createExperimentalWorker(): Worker {
  return new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'verseabide-kokoro-experimental' })
}
