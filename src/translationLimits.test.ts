import { describe, expect, it } from 'vitest'
import { countTranslationVerses, restrictedAudioMessage, validateTranslationChange } from './translationLimits'
import weeklySchedule from './weeklySchedule.json'

describe('translation limits', () => {
  it('counts unique verses across ranges, duplicates, aliases, and bundled verses', () => {
    const baseline = countTranslationVerses([])
    const result = countTranslationVerses([
      { translation: 'NKJV', reference: 'John 3:16-18' },
      { translation: 'New King James Version', reference: 'John 3:17, 19' },
      { translation: 'NKJV', reference: 'John 3:19a' },
      { translation: 'NASB 1995', reference: 'Colossians 3:16' },
      { translation: 'NLT', reference: 'Psalm 16:5a' },
      { translation: 'NLT', reference: 'Psalm 16:5a' },
    ])
    expect(result.NKJV.count).toBe(4)
    expect(result.NASB.count).toBe(baseline.NASB.count)
    expect(result.NLT.count).toBe(baseline.NLT.count + 1)
    expect(result.NASB.uncounted).toEqual([])
    expect(result.NLT.uncounted).toEqual([])
  })

  it('does not retain or count the removed 2023–2026 weekly verses', () => {
    expect(weeklySchedule.some((verse) => verse.year >= 2023 && verse.year <= 2026)).toBe(false)
    expect(countTranslationVerses([]).NLT.count).toBe(0)
  })

  it('counts bundled collection verses without counting saved duplicates again', () => {
    const baseline = countTranslationVerses([])
    expect(countTranslationVerses([{ translation: 'NASB', reference: 'John 1:1-18' }]).NASB.count).toBe(baseline.NASB.count)
    expect(countTranslationVerses([{ translation: 'NASB', reference: 'Psalm 38:1-22' }]).NASB.count).toBe(baseline.NASB.count)
    expect(countTranslationVerses([{ translation: 'NASB', reference: 'Psalm 139:1-24' }]).NASB.count).toBe(baseline.NASB.count)
    expect(countTranslationVerses([{ translation: 'NASB', reference: 'Romans 8:1-39' }]).NASB.count).toBe(baseline.NASB.count)
  })

  it('rejects additions above the limit while allowing an exact limit and repeated verses', () => {
    const existing = [{ translation: 'NKJV', reference: 'Genesis 1:1-19:32' }]
    const atLimit = [...existing, { translation: 'NKJV', reference: 'Genesis 20:1-10' }]
    expect(countTranslationVerses(existing).NKJV.count).toBe(490)
    expect(countTranslationVerses(atLimit).NKJV.count).toBe(500)
    expect(validateTranslationChange(existing, atLimit, 'NKJV', false)).toBeNull()
    expect(validateTranslationChange(atLimit, [...atLimit, { translation: 'NKJV', reference: 'Genesis 20:10' }], 'NKJV', false)).toBeNull()
    expect(validateTranslationChange(atLimit, [...atLimit, { translation: 'NKJV', reference: 'Genesis 20:11' }], 'NKJV', false)).toMatch(/limit is 500/)
  })

  it('detects a book completed across multiple references', () => {
    const first = [{ translation: 'NKJV', reference: 'Jude 1:1-24' }]
    const complete = [...first, { translation: 'NKJV', reference: 'Jude 1:25' }]
    expect(validateTranslationChange([], first, 'NKJV', false)).toBeNull()
    expect(validateTranslationChange(first, complete, 'NKJV', false)).toMatch(/complete Bible book/)
  })

  it('reports references it cannot count and prevents unchecked additions', () => {
    const saved = [{ translation: 'NLT', reference: 'Not a Bible reference' }]
    expect(countTranslationVerses(saved).NLT.uncounted).toEqual(['Not a Bible reference'])
    expect(validateTranslationChange([], saved, 'NLT', false)).toMatch(/Cannot verify/)
    expect(validateTranslationChange(saved, [{ translation: 'NLT', reference: 'John 3:16' }], 'NLT', true)).toBeNull()
  })

  it.each(['NLT', 'NKJV', 'TLB'])('blocks %s audio but permits NASB', (translation) => {
    expect(restrictedAudioMessage(translation)).toMatch(/unavailable until permission is confirmed/)
    expect(restrictedAudioMessage('NASB')).toBeNull()
  })
})
