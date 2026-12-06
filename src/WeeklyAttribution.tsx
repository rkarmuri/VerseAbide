import { useState } from 'react'
import { weeklyAttribution } from './scriptureAttribution'

export default function WeeklyAttribution({ reference }: { reference: string }) {
  const notice = weeklyAttribution(reference)
  if (!notice) return null
  const [before, after] = notice.split('The Lockman Foundation')
  return <>{before}<a className="scripture-attribution-link" href="https://www.lockman.org/" target="_blank" rel="noopener noreferrer">The Lockman Foundation</a>{after}</>
}

export function WeeklyCardAttribution({ reference }: { reference: string }) {
  const [expanded, setExpanded] = useState(false)
  const notice = weeklyAttribution(reference)
  if (!notice) return null

  return (
    <div className="weekly-card-attribution">
      <button
        type="button"
        aria-label={`${expanded ? 'Hide' : 'Show'} copyright notice for ${reference}`}
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? 'Hide copyright notice' : `${notice.slice(0, 10)}...`}
      </button>
      <small className={expanded ? 'is-expanded' : ''}><WeeklyAttribution reference={reference} /></small>
    </div>
  )
}
