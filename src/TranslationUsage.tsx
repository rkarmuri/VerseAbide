import { useEffect, useMemo, useRef, useState } from 'react'
import { closeDialogElement, slideDialogIn, slideDialogOut } from './dialogMotion'
import { countEsvStorage, ESV_STORAGE_LIMIT, isEsvTranslation } from './esv'
import { countTranslationVerses, translationLimits } from './translationLimits'
import InfoPoints, { type InfoPoint } from './InfoPoints'
import UsageRing from './UsageRing'
import weeklySchedule from './weeklySchedule.json'
import './TranslationUsage.css'

type Scripture = { reference: string; translation: string }
type TranslationCounts = ReturnType<typeof countTranslationVerses>

const restrictions: Record<'NASB' | 'NLT' | 'TLB' | 'NKJV' | 'ESV', InfoPoint[]> = {
  NASB: [
    { icon: 'book', text: 'No complete Bible book.' },
    { icon: 'percent', text: 'Scripture must not exceed 50% of the work.' },
    { icon: 'storage', text: 'Electronic retrieval is limited to 1,000 verses.' },
  ],
  NLT: [
    { icon: 'book', text: 'No complete Bible book.' },
    { icon: 'percent', text: 'Scripture must not exceed 25% of the work.' },
  ],
  TLB: [
    { icon: 'book', text: 'No complete Bible book.' },
    { icon: 'percent', text: 'Scripture must not exceed 25% of the work.' },
  ],
  NKJV: [
    { icon: 'book', text: 'No complete Bible book.' },
    { icon: 'percent', text: 'Scripture must be less than 25% of the work.' },
    { icon: 'info', text: 'Not for commentary or other Bible reference works.' },
  ],
  ESV: [{ icon: 'book', text: 'No more than half of any Bible book may be stored.' }],
}

const bundledEsvReferences = weeklySchedule
  .filter(verse => /,\s*ESV$/i.test(verse.reference))
  .map(verse => verse.reference.replace(/,\s*ESV$/i, ''))
const bundledEsv = countEsvStorage(bundledEsvReferences)

export default function TranslationUsage({
  scriptures,
  translationCounts,
}: {
  scriptures: Scripture[]
  translationCounts: TranslationCounts
}) {
  const [open, setOpen] = useState(false)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const openerRef = useRef<HTMLButtonElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const esv = useMemo(
    () => countEsvStorage(scriptures.filter(verse => isEsvTranslation(verse.translation)).map(verse => verse.reference)),
    [scriptures],
  )

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open) {
      dialog.classList.remove('is-closing')
      if (!dialog.open) {
        if (typeof dialog.showModal === 'function') dialog.showModal()
        else dialog.setAttribute('open', '')
      }
      slideDialogIn(dialog)
      closeButtonRef.current?.focus()
    } else {
      closeDialogElement(dialog)
    }
  }, [open])

  const close = () => {
    const dialog = dialogRef.current
    if (!dialog) return
    slideDialogOut(dialog, () => {
      closeDialogElement(dialog)
      setOpen(false)
      openerRef.current?.focus()
    })
  }

  const entries = (['NASB', 'NLT', 'TLB', 'NKJV'] as const).map(name => ({
    name,
    ...translationCounts[name],
    limit: translationLimits[name],
    overLimitBooks: translationCounts[name].completeBooks,
  }))
  const usage = [...entries, { name: 'ESV' as const, ...esv, limit: ESV_STORAGE_LIMIT }]

  return (
    <>
      <div className="settings-card">
        <button ref={openerRef} className="settings-row settings-row-link settings-action-button" type="button"
          aria-label="View translation usage" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
          <span className="settings-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 5h16v16H4zM4 9h16M8 3v4M16 3v4M8 13h8M8 17h6" /></svg></span>
          <span className="settings-action-copy"><strong>Translation usage</strong><span>Track verse counts and review important quotation restrictions.</span></span>
          <span className="settings-chevron" aria-hidden="true">›</span>
        </button>
      </div>
      <dialog
        ref={dialogRef}
        className="about-dialog translation-usage-dialog"
        aria-labelledby="translation-usage-title"
        onCancel={event => {
          event.preventDefault()
          close()
        }}
        onClick={event => {
          if (event.target === event.currentTarget) close()
        }}
        onKeyDown={event => {
          if (event.key === 'Escape') {
            event.preventDefault()
            close()
          }
        }}
      >
        <div className="about-dialog-content translation-usage-content">
          <div className="translation-usage-heading">
            <div>
              <h3 id="translation-usage-title">Translation usage</h3>
              <p>Counts help you track usage, but do not confirm copyright compliance.</p>
            </div>
            <button ref={closeButtonRef} type="button" className="button button-secondary button-small" onClick={close}>Close</button>
          </div>
          <div className="translation-usage-grid">
            {usage.map(({ name, count, limit, uncounted, overLimitBooks }) => {
              return (
                <article className="translation-usage-card" key={name}>
                  <div className="translation-usage-card-heading">
                    <h4>{name}</h4>
                    <UsageRing value={count} max={limit} label={`${name} verse usage`}
                      valueText={`${uncounted.length ? 'At least ' : ''}${count} of ${limit} verses`} />
                  </div>
                  <p className="translation-usage-count">
                    {uncounted.length > 0 ? 'At least ' : ''}{count} / {limit} verses
                  </p>
                  {count > limit && <p className="translation-usage-warning">Over the verse limit.</p>}
                  {overLimitBooks.length > 0 && (
                    <p className="translation-usage-warning">
                      {name === 'ESV' ? 'Over half of a book' : 'Complete book detected'}: {overLimitBooks.join(', ')}.
                    </p>
                  )}
                  {uncounted.length > 0 && (
                    <p className="translation-usage-warning">Could not count: {uncounted.join('; ')}.</p>
                  )}
                  <InfoPoints points={[
                    ...restrictions[name],
                    ...((name === 'NLT' || name === 'TLB' || name === 'NKJV')
                      ? [{ icon: 'audio' as const, text: 'Playback and recording are disabled until permission is confirmed.' }]
                      : []),
                  ]} />
                </article>
              )
            })}
          </div>
          <div className="translation-usage-notes">
            <h4>Important details</h4>
            <InfoPoints points={[
              { icon: 'book', text: "NASB, NLT, TLB and NKJV counts include bundled and saved verses and count each identifiable verse once. ESV counts saved references only, including overlaps and duplicates as the app's storage check does." },
              { icon: 'storage', text: `Bundled weekly ESV adds ${bundledEsv.uncounted.length ? 'at least ' : ''}${bundledEsv.count} verse occurrences outside the ESV gauge and storage check${bundledEsv.uncounted.length ? `; could not count: ${bundledEsv.uncounted.join('; ')}` : ''}.` },
              { icon: 'audio', text: 'NLT and TLB online Bible teaching has additional conditions, including a 50-verse recording limit, 25% of spoken content, attribution, and noncommercial use; other online-format policies may apply. Confirm NKJV downloadable playlist permission with the publisher.' },
              { icon: 'info', text: 'Percentages of a work, attribution, audio permissions, and other publisher conditions are not checked automatically. Verify the current publisher terms for your use.' },
            ]} />
          </div>
        </div>
      </dialog>
    </>
  )
}
