const manualNotices: Record<string, string> = {
  NASB: 'NASB Scripture text © The Lockman Foundation.',
  NKJV: 'Scripture taken from the New King James Version®. Copyright © 1982 by Thomas Nelson. Used by permission. All rights reserved.',
  NLT: 'Scripture quotations are taken from the Holy Bible, New Living Translation, copyright © 1996, 2004, 2015 by Tyndale House Foundation. Used by permission of Tyndale House Publishers, Carol Stream, Illinois 60188. All rights reserved.',
  TLB: 'Scripture quotations marked (TLB) are taken from The Living Bible, copyright © 1971 by Tyndale House Foundation. Used by permission of Tyndale House Publishers, Carol Stream, Illinois 60188. All rights reserved.',
  NIV: 'Scripture quotations marked (NIV) are from the New International Version®. Copyright © 1973, 1978, 1984, 2011 by Biblica, Inc. Published by Zondervan. Used by permission. All rights reserved.',
  CSB: 'Christian Standard Bible® and CSB® are registered trademarks of Holman Bible Publishers. Copyright © 2017 by Holman Bible Publishers. Used by permission. All rights reserved.',
  NRSV: 'New Revised Standard Version, copyright © 1989 by the National Council of the Churches of Christ in the United States of America. Used by permission. All rights reserved worldwide.',
  NRSVUE: 'New Revised Standard Version Updated Edition, copyright © 2021 by the National Council of the Churches of Christ in the United States of America. Used by permission. All rights reserved worldwide.',
  AMP: 'Amplified Bible, copyright © 2015 by The Lockman Foundation. Used by permission. All rights reserved.',
  MSG: 'The Message, copyright © 1993, 2002, 2018 by Eugene H. Peterson. Published by NavPress. Used by permission of NavPress and Tyndale House Publishers. All rights reserved.',
  NET: 'NET Bible, copyright © 1996, 2019 by Biblical Studies Press, L.L.C. Used by permission. All rights reserved.',
  GNT: 'Good News Translation in Today’s English Version, Second Edition, copyright © 1992 by the American Bible Society. GOOD NEWS TRANSLATION™ is a trademark of the American Bible Society. Used by permission. All rights reserved.',
}

const manualTags: Record<string, string> = {
  NKJV: 'NKJV', NLT: 'NLT', TLB: 'TLB', NIV: 'NIV', CSB: 'CSB', NRSV: 'NRSV',
  NRSVUE: 'NRSVue', AMP: 'AMP', MSG: 'MSG', NET: 'NET', GNT: 'GNT',
}

export function manualAttribution(translation: string): string | undefined {
  return manualNotices[translation.trim().toUpperCase()]
}

export function manualTranslationTag(translation: string): string | undefined {
  return manualTags[translation.trim().toUpperCase()]
}

export function weeklyAttribution(reference: string): string | undefined {
  return /,\s*NASB\s*$/i.test(reference)
    ? 'NASB 1995 Scripture text © 1960, 1971, 1977, 1995 The Lockman Foundation. Used by permission. All rights reserved.'
    : undefined
}
