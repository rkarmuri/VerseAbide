import { manualAttribution, manualTranslationTag } from './scriptureAttribution'

export function ManualAttribution({ translation }: { translation: string }) {
  const notice = manualAttribution(translation)
  if (!notice) return null
  return <>{notice}{translation.trim().toUpperCase() === 'AMP' && <> <a className="scripture-attribution-link" href="https://www.lockman.org/" target="_blank" rel="noopener noreferrer">www.Lockman.org</a></>}</>
}

export function ManualTranslationTag({ translation }: { translation: string }) {
  const tag = manualTranslationTag(translation)
  if (!tag) return null
  return <> {tag === 'NET' ? <a href="https://netbible.com/" target="_blank" rel="noopener noreferrer">(NET)</a> : `(${tag})`}</>
}
