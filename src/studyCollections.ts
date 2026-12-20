import passages from './collectionPassages.json'

export type StudyCollection = {
  id: string
  title: string
  reference: string
  icon: string
  passage?: {
    reference: string
    chapter: string
    translation: 'NASB 1995'
    heading?: string
    superscription?: string
    verses: { number: number; text: string }[]
  }
}

export function collectionVerseId(collectionId: string, verse: number | 'amen') {
  return `collection:${collectionId}:${verse}`
}

export const studyCollections: StudyCollection[] = [
  { id: 'john-1', title: 'The Word Became Flesh', reference: 'John 1:1–18 · NASB 1995', icon: 'M12 7c-2-2-5-3-9-2v13c4-1 7 0 9 2m0-13c2-2 5-3 9-2v13c-4-1-7 0-9 2m0-13v13M12 2v3m-2-1.5h4', passage: { reference: 'John 1:1-18', chapter: 'John 1', translation: 'NASB 1995', verses: passages.john } },
  { id: 'psalm-139', title: 'Known, Loved, and Never Alone', reference: 'Psalm 139 · NASB 1995', icon: 'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z', passage: { reference: 'Psalm 139:1-24', chapter: 'Psalm 139', translation: 'NASB 1995', heading: 'God’s Omnipresence and Omniscience.', superscription: 'For the choir director. A Psalm of David.', verses: passages.psalm139 } },
  { id: 'romans-8', title: 'Life in the Spirit, Hope in Christ', reference: 'Romans 8 · NASB 1995', icon: 'M12 22c4.5 0 7-3 7-6.5 0-3-1.8-5.3-3.5-6.8.2 2-1 3.2-2 3.6.1-4-1.7-6.7-4.5-9.3.2 3.4-1 5.2-2.7 7.5C4.8 12.5 5 14 5 15.5 5 19 7.5 22 12 22Z', passage: { reference: 'Romans 8:1-39', chapter: 'Romans 8', translation: 'NASB 1995', heading: 'Deliverance from Bondage', verses: passages.romans8 } },
  { id: 'matthew-6', title: 'Seek His Kingdom. Trust His Care.', reference: 'Matthew 6:16–34 · NASB 1995', icon: 'm3 8 4 3 5-7 5 7 4-3-2 10H5L3 8Zm2 13h14', passage: { reference: 'Matthew 6:16-34', chapter: 'Matthew 6', translation: 'NASB 1995', verses: passages.matthew } },
  { id: 'psalm-38', title: 'A Heart That Cries Out for Mercy', reference: 'Psalm 38 · NASB 1995', icon: 'M12 21s-8-4.8-8-10a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 11c0 5.2-8 10-8 10ZM12 10v5m-2.5-2.5h5', passage: { reference: 'Psalm 38:1-22', chapter: 'Psalm 38', translation: 'NASB 1995', verses: passages.psalm } },
]
