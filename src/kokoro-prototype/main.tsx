import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { Request, Response, Voice } from './messages'
import './prototype.css'

type ModelState = 'idle' | 'loading' | 'ready' | 'error'
type AudioState = 'empty' | 'generating' | 'ready' | 'playing' | 'paused'
type LogEntry = Extract<Response, { kind: 'request' }>

function formatBytes(bytes: number) {
  return `${(bytes / 1_000_000).toFixed(2)} MB`
}

export function Prototype() {
  const workerRef = useRef<Worker | null>(null)
  const audioRef = useRef<HTMLAudioElement>(null)
  const audioUrlRef = useRef<string | null>(null)
  const generationRef = useRef(0)
  const [modelState, setModelState] = useState<ModelState>('idle')
  const [audioState, setAudioState] = useState<AudioState>('empty')
  const [generationBusy, setGenerationBusy] = useState(false)
  const [cacheOnly, setCacheOnly] = useState(false)
  const [voice, setVoice] = useState<Voice>('af_heart')
  const [progress, setProgress] = useState('Not loaded')
  const [modelBytes, setModelBytes] = useState<number | null>(null)
  const [initialization, setInitialization] = useState<number | null>(null)
  const [generation, setGeneration] = useState<number | null>(null)
  const [generatedVoice, setGeneratedVoice] = useState<Voice | null>(null)
  const [requests, setRequests] = useState<LogEntry[]>([])
  const [message, setMessage] = useState('')

  function clearAudio() {
    const audio = audioRef.current
    if (audio) {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    }
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current)
    audioUrlRef.current = null
  }

  useEffect(() => {
    return () => {
      workerRef.current?.terminate()
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current)
    }
  }, [])

  function loadModel() {
    workerRef.current?.terminate()
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    workerRef.current = worker
    setModelState('loading')
    setProgress('Preparing model...')
    setMessage('')
    setRequests([])
    worker.onmessage = (event: MessageEvent<Response>) => {
      const result = event.data
      if (result.kind === 'request') {
        setRequests((current) => [...current, result])
      } else if (result.kind === 'progress') {
        const details = result.loaded === undefined ? result.status : `${formatBytes(result.loaded)}${result.total ? ` / ${formatBytes(result.total)}` : ''}`
        setProgress(`${result.file}: ${details}`)
        if (result.file === 'onnx/model_quantized.onnx' && result.loaded !== undefined) setModelBytes(result.loaded)
      } else if (result.kind === 'loaded') {
        setModelState('ready')
        setInitialization(result.milliseconds)
        setProgress('Model ready')
      } else if (result.kind === 'generated') {
        setGenerationBusy(false)
        if (result.id !== generationRef.current) return
        clearAudio()
        const url = URL.createObjectURL(result.audio)
        audioUrlRef.current = url
        if (audioRef.current) audioRef.current.src = url
        setGeneration(result.milliseconds)
        setGeneratedVoice(result.voice)
        setAudioState('ready')
        setMessage('Audio generated locally. Press Play to listen.')
      } else {
        if (result.operation === 'generate') setGenerationBusy(false)
        if (result.operation === 'generate' && result.id !== generationRef.current) return
        if (result.operation === 'load') setModelState('error')
        else setAudioState('empty')
        setMessage(`${result.operation} failed: ${result.message}`)
      }
    }
    worker.onerror = (event) => {
      setModelState('error')
      setAudioState('empty')
      setGenerationBusy(false)
      setMessage(`Worker error: ${event.message}`)
    }
    worker.postMessage({ kind: 'load', cacheOnly } satisfies Request)
  }

  function generate() {
    const worker = workerRef.current
    if (!worker) {
      setMessage('The model worker is unavailable. Reload the page and try again.')
      return
    }
    clearAudio()
    setAudioState('generating')
    setGenerationBusy(true)
    setGeneration(null)
    setGeneratedVoice(null)
    setMessage('Generating locally...')
    const id = ++generationRef.current
    worker.postMessage({ kind: 'generate', id, voice } satisfies Request)
  }

  async function play() {
    const audio = audioRef.current
    if (!audio) {
      setMessage('The audio player is unavailable.')
      return
    }
    try {
      await audio.play()
      setAudioState('playing')
      setMessage('')
    } catch (error) {
      setMessage(`Playback failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  function pause() {
    audioRef.current?.pause()
    setAudioState('paused')
  }

  function stop() {
    generationRef.current += 1
    clearAudio()
    setAudioState('empty')
    setMessage('Stopped. An in-progress generation result will be discarded.')
  }

  const memory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory
  return (
    <main>
      <h1>Kokoro feasibility prototype</h1>
      <p>Development only. q8 / WASM / one thread. Text is fixed and processed locally; model and voice assets may be fetched from Hugging Face.</p>
      <p>Sample: Hebrews 11:6 (King James Version, public domain).</p>
      <label><input type="checkbox" checked={cacheOnly} disabled={modelState === 'loading' || modelState === 'ready'} onChange={(event) => setCacheOnly(event.target.checked)} /> Block remote fetches (cache-only experiment)</label>
      <div className="controls">
        <button type="button" onClick={loadModel} disabled={modelState === 'loading' || modelState === 'ready'}>Load model</button>
        <label>Voice <select value={voice} onChange={(event) => {
          const value = event.target.value
          if (value === 'af_heart' || value === 'am_michael') setVoice(value)
          else setMessage('The selected voice is unavailable.')
        }} disabled={generationBusy}><option value="af_heart">Heart (American female)</option><option value="am_michael">Michael (American male)</option></select></label>
        <button type="button" onClick={generate} disabled={modelState !== 'ready' || generationBusy}>Generate</button>
        <button type="button" onClick={() => void play()} disabled={audioState !== 'ready' && audioState !== 'paused'}>Play / resume</button>
        <button type="button" onClick={pause} disabled={audioState !== 'playing'}>Pause</button>
        <button type="button" onClick={stop} disabled={audioState === 'empty'}>Stop</button>
      </div>
      <audio ref={audioRef} onEnded={() => setAudioState('ready')} onError={() => setMessage('The generated audio could not be played.')} />
      <p role="status">{message || `${modelState} / ${audioState}`}</p>
      <dl>
        <dt>Loading progress</dt><dd>{progress}</dd>
        <dt>Model bytes read</dt><dd>{modelBytes === null ? 'Not measured' : formatBytes(modelBytes)} (may be from cache)</dd>
        <dt>Initialization</dt><dd>{initialization === null ? 'Not measured' : `${(initialization / 1000).toFixed(2)} s`}</dd>
        <dt>Generation</dt><dd>{generation === null ? 'Not measured' : `${(generation / 1000).toFixed(2)} s (${generatedVoice})`}</dd>
        <dt>Main-page JS heap</dt><dd>{memory ? `${formatBytes(memory.usedJSHeapSize)}; excludes worker and native memory` : 'Not available'}</dd>
      </dl>
      <h2>Worker fetch log</h2>
      <p>Only worker fetch calls are shown; module and browser-internal requests require browser network tools. Cache hits do not appear.</p>
      <ul>{requests.map((request, index) => <li key={`${request.url}-${index}`}>{request.method} {request.url} — {request.status}{request.bytes ? ` (${request.bytes} bytes)` : ''}</li>)}</ul>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<Prototype />)
