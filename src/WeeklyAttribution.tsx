import { weeklyAttribution } from './scriptureAttribution'

export default function WeeklyAttribution({ reference }: { reference: string }) {
  const notice = weeklyAttribution(reference)
  if (!notice) return null
  const [before, after] = notice.split('The Lockman Foundation')
  return <>{before}<a href="https://www.lockman.org/" target="_blank" rel="noopener noreferrer">The Lockman Foundation</a>{after}</>
}
