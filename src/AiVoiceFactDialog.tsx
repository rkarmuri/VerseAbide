import { useEffect, useRef } from 'react'
import type { BibleFact } from './bibleFacts'
import { closeDialogElement, slideDialogIn, slideDialogOut } from './dialogMotion'
import './AiVoiceFactDialog.css'

type Props = {
  fact: BibleFact
  onSetup: () => void
  onDismiss: () => void
}

export default function AiVoiceFactDialog({ fact, onSetup, onDismiss }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || dialog.open) return
    if (typeof dialog.showModal === 'function') dialog.showModal()
    else dialog.setAttribute('open', '')
    slideDialogIn(dialog)
    dialog.querySelector<HTMLButtonElement>('[data-ai-fact-primary]')?.focus()
  }, [])

  function close(afterClose: () => void) {
    const dialog = dialogRef.current
    const finish = () => {
      closeDialogElement(dialog)
      afterClose()
    }
    if (dialog?.open) slideDialogOut(dialog, finish)
    else finish()
  }

  return (
    <dialog
      ref={dialogRef}
      className="ai-fact-dialog"
      aria-labelledby="ai-fact-title"
      aria-describedby="ai-fact-text"
      onCancel={(event) => { event.preventDefault(); close(onDismiss) }}
      onClick={(event) => { if (event.target === event.currentTarget) close(onDismiss) }}
    >
      <button type="button" className="ai-fact-close" aria-label="Close" onClick={() => close(onDismiss)}>
        <svg aria-hidden="true" viewBox="0 0 20 20"><path d="m5 5 10 10M15 5 5 15" /></svg>
      </button>
      <header className="ai-fact-heading">
        <svg className="ai-fact-book" aria-hidden="true" viewBox="0 0 64 48">
          <path d="M32 14v-9M20 16 15 8M44 16l5-8M10 22 3 18M54 22l7-4" />
          <path d="M6 28c8-3 18-3 26 3 8-6 18-6 26-3v16c-8-3-18-3-26 3-8-6-18-6-26-3z" />
          <path d="M32 31v16" />
        </svg>
        <h2 id="ai-fact-title">Did You Know?</h2>
        <p>A little discovery from God’s Word.</p>
      </header>
      <section className="ai-fact-card" aria-label="Bible fact">
        <span className="ai-fact-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M7 4h11a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM9 9h7M9 13h7M9 17h4" /></svg>
        </span>
        <div>
          <p id="ai-fact-text" className="ai-fact-text">{fact.text}</p>
          {fact.reference && (
            <span className="ai-fact-reference">
              <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 7c-2-2-5-3-9-2v13c4-1 7 0 9 2m0-13c2-2 5-3 9-2v13c-4-1-7 0-9 2m0-13v13" /></svg>
              {fact.reference}
            </span>
          )}
        </div>
      </section>
      <section className="ai-fact-setup">
        <span className="ai-fact-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M4 13v-2a8 8 0 0 1 16 0v2M4 12h3v7H5a1 1 0 0 1-1-1zm16 0h-3v7h2a1 1 0 0 0 1-1z" /></svg>
        </span>
        <div>
          <h3>Prepare Your AI Voice</h3>
          <p>Set up a high-quality, offline voice for the best listening experience in VerseAbide.</p>
        </div>
        <button type="button" className="ai-fact-primary" data-ai-fact-primary onClick={() => close(onSetup)}>
          <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3" /><path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1M7.7 16.3l-2.1 2.1" /></svg>
          Set up AI Voice
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 12h14m-6-6 6 6-6 6" /></svg>
        </button>
      </section>
      <footer className="ai-fact-actions">
        <button type="button" className="ai-fact-not-now" onClick={() => close(onDismiss)}>Not now</button>
        <button type="button" className="ai-fact-continue" onClick={() => close(onDismiss)}>Continue to VerseAbide</button>
      </footer>
    </dialog>
  )
}
