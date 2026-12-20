import { useEffect, useRef, useState } from 'react'
import { closeDialogElement, slideDialogIn, slideDialogOut } from './dialogMotion'
import { estimateFolderUsage, jsonBytes, readAiCacheUsage } from './storageMetrics'
import InfoPoints from './InfoPoints'
import UsageRing from './UsageRing'
import { studyCollections } from './studyCollections'
import weeklySchedule from './weeklySchedule.json'
import './StorageUsage.css'

type Folder = { id: string; name: string }
type Scripture = { id: string; folderId: string | null; audioId: string | null }
type FolderUsage = Awaited<ReturnType<typeof estimateFolderUsage>>
type Result<T> = { value: T; error?: never } | { value?: never; error: string }

const weeklyContentBytes = jsonBytes(weeklySchedule)
const collectionContentBytes = jsonBytes(studyCollections)

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KiB', 'MiB', 'GiB', 'TiB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`
}

function failure(reason: unknown) {
  return reason instanceof Error ? reason.message : 'Storage information could not be read.'
}

export default function StorageUsage({ folders, scriptures }: { folders: Folder[]; scriptures: Scripture[] }) {
  const [open, setOpen] = useState(false)
  const [site, setSite] = useState<Result<StorageEstimate> | null>(null)
  const [breakdown, setBreakdown] = useState<Result<FolderUsage> | null>(null)
  const [aiCache, setAiCache] = useState<Result<number> | null>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const openerRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const dialog = dialogRef.current
    if (!dialog) return
    dialog.classList.remove('is-closing')
    if (!dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal()
      else dialog.setAttribute('open', '')
    }
    slideDialogIn(dialog)
    closeRef.current?.focus()
    let active = true
    const controller = new AbortController()
    const estimate = navigator.storage?.estimate
      ? navigator.storage.estimate()
      : Promise.reject(new Error('Site storage estimates are not available in this browser.'))
    void estimate.then(
      value => { if (active) setSite({ value }) },
      error => { if (active) setSite({ error: failure(error) }) },
    )
    void estimateFolderUsage(folders, scriptures).then(
      value => { if (active) setBreakdown({ value }) },
      error => { if (active) setBreakdown({ error: failure(error) }) },
    )
    void readAiCacheUsage(controller.signal).then(
      value => { if (active) setAiCache({ value }) },
      error => { if (active) setAiCache({ error: failure(error) }) },
    )
    return () => { active = false; controller.abort() }
  }, [open, folders, scriptures])

  const close = () => {
    const dialog = dialogRef.current
    if (!dialog) return
    slideDialogOut(dialog, () => {
      closeDialogElement(dialog)
      setOpen(false)
      setSite(null)
      setBreakdown(null)
      setAiCache(null)
      openerRef.current?.focus()
    })
  }

  const libraryTotal = breakdown?.value
    ? breakdown.value.folders.reduce((total, folder) => total + folder.text + folder.uploaded + folder.practice, 0)
      + breakdown.value.otherUploaded + breakdown.value.otherPractice
    : 0
  const siteUsage = site?.value?.usage
  const siteQuota = site?.value?.quota

  return (
    <>
      <button ref={openerRef} className="settings-row settings-row-link settings-action-button" type="button"
        aria-label="View storage usage" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <span className="settings-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><ellipse cx="12" cy="5" rx="7" ry="3" /><path d="M5 5v14c0 1.7 3.1 3 7 3s7-1.3 7-3V5M5 10c0 1.7 3.1 3 7 3s7-1.3 7-3M5 15c0 1.7 3.1 3 7 3s7-1.3 7-3" /></svg></span>
        <span className="settings-action-copy"><strong>Storage usage</strong><span>Your data stays on this device and does not sync. View estimated storage.</span></span>
        <span className="settings-chevron" aria-hidden="true">›</span>
      </button>
      <dialog ref={dialogRef} className="about-dialog storage-usage-dialog" aria-labelledby="storage-usage-title"
        onCancel={event => { event.preventDefault(); close() }}
        onKeyDown={event => { if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); close() } }}
        onClick={event => { if (event.target === event.currentTarget) close() }}>
        <div className="about-dialog-heading">
          <div><h2 id="storage-usage-title">Storage usage</h2></div>
          <button ref={closeRef} type="button" className="voice-setup-close" aria-label="Close storage usage" onClick={close}>×</button>
        </div>
        <div className="about-dialog-content storage-usage-content">
          <InfoPoints points={[
            { icon: 'storage', text: 'Data is stored in this browser on this device and does not sync. Clearing browser data may remove it.' },
            { icon: 'audio', text: 'Practice recordings expire after 30 days.' },
          ]} />
          <h3>Browser estimate</h3>
          {!site && <p role="status">Checking site storage...</p>}
          {site?.error && <p role="status">{site.error}</p>}
          {site?.value && (
            <div className="storage-stat">
              <div><strong>{typeof siteUsage === 'number' ? `${formatBytes(siteUsage)} used` : 'Usage is unavailable'}</strong>
                <p>{typeof siteQuota === 'number' ? `Estimated browser quota: ${formatBytes(siteQuota)}` : 'Browser quota unavailable'}.</p></div>
              {typeof siteUsage === 'number' && siteUsage >= 0 && typeof siteQuota === 'number' && siteQuota > 0 && (
                <UsageRing value={siteUsage} max={siteQuota} label="Browser storage usage" valueText={`${formatBytes(siteUsage)} used of ${formatBytes(siteQuota)} estimated quota`} />
              )}
            </div>
          )}
          <InfoPoints points={[
            { icon: 'info', text: 'Browser figures are approximate, can include cached AI models and other site data, and may not include local storage. The quota is not reserved space.' },
          ]} />
          <h3>AI model and bundled content</h3>
          <div className="storage-stat-grid">
            <div className="storage-stat">
              <div><strong>AI model cache</strong>
                {!aiCache && <p role="status">Measuring cache...</p>}
                {aiCache?.error && <p role="status">{aiCache.error}</p>}
                {typeof aiCache?.value === 'number' && <p>{formatBytes(aiCache.value)} of cached response data</p>}
                {typeof aiCache?.value === 'number' && typeof siteUsage === 'number' && siteUsage > 0 && aiCache.value <= siteUsage && <p>Approximate share of site usage</p>}
              </div>
              {typeof aiCache?.value === 'number' && typeof siteUsage === 'number' && siteUsage > 0 && aiCache.value <= siteUsage && (
                <UsageRing value={aiCache.value} max={siteUsage} label="AI cache share of browser estimate"
                  valueText={`${formatBytes(aiCache.value)} of ${formatBytes(siteUsage)} estimated site usage`} />
              )}
            </div>
            <div className="storage-stat"><div><strong>Weekly verses</strong><p>{formatBytes(weeklyContentBytes)} estimated source data</p></div></div>
            <div className="storage-stat"><div><strong>Collections</strong><p>{formatBytes(collectionContentBytes)} estimated bundled content</p></div></div>
          </div>
          <InfoPoints points={[
            { icon: 'storage', text: 'AI cache size counts readable cached response data, including model assets and any staging data; browser storage overhead is excluded.' },
            { icon: 'book', text: 'Weekly verses and collection content are bundled with the app, not separate storage folders. Their serialized content sizes are estimates, not measured disk usage.' },
          ]} />
          <h3>My Treasures folders</h3>
          <InfoPoints points={[
            { icon: 'storage', text: 'Folder estimates combine serialized verse and folder data with linked uploaded and practice audio. They exclude browser overhead and may not add up to the site estimate.' },
            { icon: 'percent', text: 'Folder circles show each folder’s share of the estimated library data and recordings shown below, not of the browser quota.' },
          ]} />
          {!breakdown && <p role="status">Checking folder sizes...</p>}
          {breakdown?.error && <p role="status">Folder sizes are unavailable: {breakdown.error}</p>}
          {breakdown?.value && (
            <>
              {breakdown.value.missingAudio > 0 && <p role="status">Some linked uploaded audio could not be found; folder sizes may be incomplete.</p>}
              {breakdown.value.folders.length === 0 ? <p>No folders or unfiled verses yet.</p> : (
                <ul className="storage-usage-folders">
                  {breakdown.value.folders.map((folder, index) => (
                    <li key={`${folder.id}:${index}`} className="storage-stat">
                      <div><strong>{folder.name}</strong><p>{formatBytes(folder.text + folder.uploaded + folder.practice)} estimated</p>
                        <p>{folder.verses} {folder.verses === 1 ? 'verse' : 'verses'} · Data {formatBytes(folder.text)} · Uploaded audio {formatBytes(folder.uploaded)} · Practice audio {formatBytes(folder.practice)}</p></div>
                      {libraryTotal > 0 && <UsageRing value={folder.text + folder.uploaded + folder.practice} max={libraryTotal}
                        label={`${folder.name} share of estimated library storage`} valueText={`${formatBytes(folder.text + folder.uploaded + folder.practice)} of ${formatBytes(libraryTotal)} estimated library storage`} />}
                    </li>
                  ))}
                </ul>
              )}
              <h3>Other recordings</h3>
              <div className="storage-stat">
                <div><p>Unlinked uploaded audio: {formatBytes(breakdown.value.otherUploaded)}<br />Weekly or unlinked practice audio: {formatBytes(breakdown.value.otherPractice)}</p></div>
                {libraryTotal > 0 && <UsageRing value={breakdown.value.otherUploaded + breakdown.value.otherPractice} max={libraryTotal}
                  label="Other recordings share of estimated library storage" valueText={`${formatBytes(breakdown.value.otherUploaded + breakdown.value.otherPractice)} of ${formatBytes(libraryTotal)} estimated library storage`} />}
              </div>
            </>
          )}
        </div>
      </dialog>
    </>
  )
}
