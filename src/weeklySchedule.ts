import weeklySchedule from './weeklySchedule.json'

export type WeeklyVerse = {
  id: string
  reference: string
  text: string
  date: string
  audience: string
  type: string
  year: number
  week: number
}

export const studySchedule: WeeklyVerse[] = weeklySchedule.filter((verse) => verse.year >= 2027)

export function formatScheduleDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number)
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    .format(new Date(year, month - 1, day))
}
