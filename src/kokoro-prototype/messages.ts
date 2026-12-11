export type Voice = 'af_heart' | 'am_michael'

export type Request =
  | { kind: 'load'; cacheOnly: boolean }
  | { kind: 'generate'; id: number; voice: Voice }

export type Response =
  | { kind: 'progress'; file: string; status: string; loaded?: number; total?: number }
  | { kind: 'request'; url: string; method: string; status: number | 'blocked' | 'failed'; bytes: string | null }
  | { kind: 'loaded'; milliseconds: number }
  | { kind: 'generated'; id: number; voice: Voice; milliseconds: number; audio: Blob }
  | { kind: 'error'; operation: 'load' | 'generate'; id?: number; message: string }
