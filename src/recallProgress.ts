import weeklySchedule from './weeklySchedule.json'
import { practiceKey, type PracticeRecall, type PracticeSource } from './practiceStorage'
import type { WeeklyVerse } from './weeklySchedule'

export type PracticeTreasure = {
  id: string
  reference: string
  translation: string
  text: string
  rememberedCount: number
  lastRememberedAt?: string
  copyright?: string
  isManual?: boolean
  folderId?: string | null
}

export type RecallEntry = {
  id: string
  verseId: string
  source: PracticeSource
  reference: string
  recalledAt: number | null
  weekly?: WeeklyVerse
}

export function recalledVerses(treasures: PracticeTreasure[], recalls: PracticeRecall[]): RecallEntry[] {
  const marks = new Map(recalls.map((recall) => [recall.id, recall]))
  const personal: RecallEntry[] = treasures.flatMap((verse) => {
    const mark = marks.get(practiceKey('treasures', verse.id))
    if (!mark && verse.rememberedCount <= 0) return []
    const rememberedAt = verse.lastRememberedAt ? Date.parse(verse.lastRememberedAt) : NaN
    const dates = [mark?.recalledAt, rememberedAt].filter((date): date is number => typeof date === 'number' && Number.isFinite(date))
    return [{
      id: practiceKey('treasures', verse.id), verseId: verse.id, source: 'treasures',
      reference: verse.reference, recalledAt: dates.length ? Math.max(...dates) : null,
    }]
  })
  const weeklyById = new Map(weeklySchedule.map((verse) => [verse.id, verse]))
  const weekly: RecallEntry[] = recalls.filter((mark) => mark.source === 'weekly').map((mark) => {
    const verse = weeklyById.get(mark.verseId)
    return {
      id: mark.id, verseId: mark.verseId, source: 'weekly',
      reference: verse?.reference ?? 'Weekly verse no longer available',
      recalledAt: Number.isFinite(mark.recalledAt) ? mark.recalledAt : null, weekly: verse,
    }
  })
  return [...personal, ...weekly].sort((a, b) => (b.recalledAt ?? -1) - (a.recalledAt ?? -1))
}
