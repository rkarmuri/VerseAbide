import { useEffect, useRef } from 'react'
import { closeDialogElement, slideDialogIn, slideDialogOut } from './dialogMotion'
import './AiVoiceReadyDialog.css'

type Props = {
  onDismiss: () => void
}

export default function AiVoiceReadyDialog({ onDismiss }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || dialog.open) return
    if (typeof dialog.showModal === 'function') dialog.showModal()
    else dialog.setAttribute('open', '')
    slideDialogIn(dialog)
    dialog.querySelector<HTMLButtonElement>('[data-ai-ready-primary]')?.focus()
  }, [])

  function close() {
    const dialog = dialogRef.current
    const finish = () => {
      closeDialogElement(dialog)
      onDismiss()
    }
    if (dialog?.open) slideDialogOut(dialog, finish)
    else finish()
  }

  return (
    <dialog
      ref={dialogRef}
      className="ai-ready-dialog"
      aria-labelledby="ai-ready-title"
      aria-describedby="ai-ready-description"
      onCancel={(event) => { event.preventDefault(); close() }}
      onClick={(event) => { if (event.target === event.currentTarget) close() }}
    >
      <button type="button" className="ai-ready-close" aria-label="Close AI voice celebration" onClick={close}>×</button>
      <div className="ai-ready-art" aria-hidden="true">
        <span className="ai-ready-spark ai-ready-spark-one">✦</span>
        <span className="ai-ready-spark ai-ready-spark-two">✦</span>
        <span className="ai-ready-spark ai-ready-spark-three">✧</span>
        <span className="ai-ready-orbit">
          <svg viewBox="0 0 64 64"><path d="M12 34v-4a20 20 0 0 1 40 0v4M12 32h7v16h-5a2 2 0 0 1-2-2zm40 0h-7v16h5a2 2 0 0 0 2-2zM26 35v6m6-11v16m6-12v8" /></svg>
        </span>
      </div>
      <p className="ai-ready-eyebrow">READY TO LISTEN</p>
      <h2 id="ai-ready-title">Your AI voice is ready!</h2>
      <p id="ai-ready-description">Congratulations! Explore VerseAbide with your AI voice and let Scripture accompany your day.</p>
      <button type="button" className="ai-ready-primary" data-ai-ready-primary onClick={close}>
        Explore VerseAbide <span aria-hidden="true">→</span>
      </button>
    </dialog>
  )
}
