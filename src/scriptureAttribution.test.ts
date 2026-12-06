import { describe, expect, it } from 'vitest'
import { manualAttribution, manualTranslationTag, weeklyAttribution } from './scriptureAttribution'

describe('scripture attribution', () => {
  it.each([
    ['NKJV', '1982', 'Thomas Nelson', 'NKJV'],
    ['NLT', '1996, 2004, 2015', 'Tyndale House Foundation', 'NLT'],
    ['TLB', '1971', 'Tyndale House Foundation', 'TLB'],
    ['NIV', '1973, 1978, 1984, 2011', 'Biblica, Inc.', 'NIV'],
    ['CSB', '2017', 'Holman Bible Publishers', 'CSB'],
    ['NRSV', '1989', 'National Council of the Churches of Christ', 'NRSV'],
    ['NRSVue', '2021', 'National Council of the Churches of Christ', 'NRSVue'],
    ['AMP', '2015', 'The Lockman Foundation', 'AMP'],
    ['MSG', '1993, 2002, 2018', 'Eugene H. Peterson', 'MSG'],
    ['NET', '1996, 2019', 'Biblical Studies Press, L.L.C.', 'NET'],
    ['GNT', '1992', 'American Bible Society', 'GNT'],
  ])('provides the specified %s notice and inline tag', (translation, years, owner, tag) => {
    const notice = manualAttribution(` ${translation.toLowerCase()} `)
    expect(notice).toContain(years)
    expect(notice).toContain(owner)
    expect(notice).toContain('Used by permission')
    expect(notice).toContain('All rights reserved')
    expect(manualTranslationTag(translation)).toBe(tag)
  })

  it('leaves NASB and unknown translation handling unchanged', () => {
    expect(manualAttribution('NASB')).toContain('The Lockman Foundation')
    expect(manualTranslationTag('NASB')).toBeUndefined()
    expect(manualAttribution('WEB')).toBeUndefined()
    expect(manualTranslationTag('WEB')).toBeUndefined()
  })

  it('uses the supplied NKJV, NLT and TLB notices verbatim', () => {
    expect(manualAttribution('NKJV')).toBe('Scripture taken from the New King James Version®. Copyright © 1982 by Thomas Nelson. Used by permission. All rights reserved.')
    expect(manualAttribution('NLT')).toBe('Scripture quotations are taken from the Holy Bible, New Living Translation, copyright © 1996, 2004, 2015 by Tyndale House Foundation. Used by permission of Tyndale House Publishers, Carol Stream, Illinois 60188. All rights reserved.')
    expect(manualAttribution('TLB')).toBe('Scripture quotations marked (TLB) are taken from The Living Bible, copyright © 1971 by Tyndale House Foundation. Used by permission of Tyndale House Publishers, Carol Stream, Illinois 60188. All rights reserved.')
  })

  it('uses the 1995 attribution for NASB weekly verses only', () => {
    expect(weeklyAttribution('John 3:16, NASB')).toContain('1995')
    expect(weeklyAttribution('John 3:16, NASB')).toContain('All rights reserved.')
    expect(weeklyAttribution('John 3:16, ESV')).toBeUndefined()
  })
})
