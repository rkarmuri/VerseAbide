import { manualAttribution, manualTranslationTag } from './scriptureAttribution'

export function ManualAttribution({ translation }: { translation: string }) {
  const notice = manualAttribution(translation)
  if (!notice) return null
  return <>{notice}{translation.trim().toUpperCase() === 'AMP' && <> <a className="scripture-attribution-link" href="https://www.lockman.org/" target="_blank" rel="noopener noreferrer">www.Lockman.org</a></>}</>
}

export function ManualTranslationTag({ translation, bracketed = true }: { translation: string; bracketed?: boolean }) {
  const tag = manualTranslationTag(translation)
  if (!tag) return null
  const label = bracketed ? `(${tag})` : tag
  return <>{bracketed && ' '}{tag === 'NET' ? <a href="https://netbible.com/" target="_blank" rel="noopener noreferrer">{label}</a> : label}</>
}
