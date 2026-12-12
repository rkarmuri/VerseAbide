import { bcv_parser } from 'bible-passage-reference-parser'
import * as english from 'bible-passage-reference-parser/esm/lang/en.js'
import { esvBooks } from './esv'

const apiBookIds = (
  'GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL ' +
  'MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV'
).split(' ')
const bookAbbreviations = (
  'Gen Exo Lev Num Deu Jos Jud Rth 1Sa 2Sa 1Ki 2Ki 1Ch 2Ch Ezr Neh Est Job Psa Pro Ecc Sng Isa Jer Lam Ezk Dan Hos Joe Amo Obd Jon Mic Nah Hab Zep Hag Zec Mal ' +
  'Mat Mrk Luk Jhn Act Rom 1Co 2Co Gal Eph Php Col 1Th 2Th 1Ti 2Ti Tit Phm Heb Jas 1Pe 2Pe 1Jn 2Jn 3Jn Jude Rev'
).split(' ')
const abbreviationByBookId = new Map(
  esvBooks().flatMap((book, index) => [
    [book.id.toUpperCase(), bookAbbreviations[index]],
    [apiBookIds[index], bookAbbreviations[index]],
  ]),
)
const testamentBookIds = {
  'Old Testament': new Set([...esvBooks().slice(0, 39).map((book) => book.id.toUpperCase()), ...apiBookIds.slice(0, 39)]),
  'New Testament': new Set([...esvBooks().slice(39).map((book) => book.id.toUpperCase()), ...apiBookIds.slice(39)]),
}

export function bookAbbreviation(id: string): string | undefined {
  return abbreviationByBookId.get(id.toUpperCase())
}

export function bookTestament(id: string): 'Old Testament' | 'New Testament' | 'Other books' {
  const normalized = id.toUpperCase()
  if (testamentBookIds['Old Testament'].has(normalized)) return 'Old Testament'
  if (testamentBookIds['New Testament'].has(normalized)) return 'New Testament'
  return 'Other books'
}

const parser = new bcv_parser(english)
parser.set_options({ osis_compaction_strategy: 'bcv' })

export type ReferenceTarget = {
  chapterId: string
  firstVerse: number
  lastVerse: number
  spansChapters: boolean
}

export function parseReference(reference: string): ReferenceTarget | null {
  const text = reference.trim().replace(/(\d)\s*(?:\([a-z]\)|[a-d])\s*$/i, '$1')
  parser.parse(text)
  const parsed = parser.osis_and_indices()
  if (parsed.length !== 1 || parsed[0].indices[0] !== 0 || parsed[0].indices[1] !== text.length) return null
  const invalid = parser.parsed_entities().some((entity) =>
    entity.entities.some((item) =>
      'valid' in item ? !item.valid.valid : item.entities.some((part) => !part.valid.valid),
    ),
  )
  const match = !invalid && /^(\d?[A-Za-z]+)\.(\d+)\.(\d+)(?:-(\d?[A-Za-z]+)\.(\d+)\.(\d+))?$/.exec(parsed[0].osis)
  if (!match) return null
  const bookIndex = esvBooks().findIndex((book) => book.id === match[1])
  if (bookIndex < 0) return null
  const spansChapters = Boolean(match[4] && (match[4] !== match[1] || match[5] !== match[2]))
  return {
    chapterId: `${apiBookIds[bookIndex]}.${match[2]}`,
    firstVerse: Number(match[3]),
    lastVerse: spansChapters ? Number.MAX_SAFE_INTEGER : Number(match[6] ?? match[3]),
    spansChapters,
  }
}

// A lone letter followed by a period is treated as an initial and its pause is dropped, so spell the letter out.
const spokenPartLetters: Record<string, string> = {
  a: 'ay', b: 'bee', c: 'see', d: 'dee', e: 'ee', f: 'eff', g: 'gee', h: 'aitch',
}

export function formatSpokenReference(reference: string): string {
  if (!parseReference(reference)) return reference
  return reference
    .replace(/\s*[-–—]\s*/g, ' through ')
    .replace(/(\d+)\s*:\s*(\d+)(?:\s*\(?([a-h])\)?(?![a-z]))?/gi, (_match, chapter: string, verse: string, part?: string) =>
      `chapter ${chapter} verse ${verse}${part ? ` ${spokenPartLetters[part.toLowerCase()] ?? part}` : ''}`,
    )
}

export type ReadingBlock = {
  heading: boolean
  parts: Array<{ verse: string | null; text: string; number?: string }>
}

// Convert provider HTML to text segments rather than inserting untrusted HTML.
export function parseChapterContent(html: string): ReadingBlock[] {
  const template = document.createElement('template')
  template.innerHTML = html
  const blocks: ReadingBlock[] = []
  let verse: string | null = null
  const children = Array.from(template.content.children)
  for (const element of children) {
    if (['SCRIPT', 'STYLE', 'IFRAME'].includes(element.tagName)) continue
    const heading = Array.from(element.classList).some((name) => /^s\d*$|^ms\d*$/.test(name))
    const block: ReadingBlock = { heading, parts: [] }
    const visit = (node: Node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent ?? ''
        if (text) {
          const currentVerse = heading ? null : verse
          const previous = block.parts[block.parts.length - 1]
          if (previous && !previous.number && previous.verse === currentVerse) previous.text += text
          else block.parts.push({ verse: currentVerse, text })
        }
        return
      }
      if (!(node instanceof Element) || ['SCRIPT', 'STYLE', 'IFRAME'].includes(node.tagName)) return
      if (node.classList.contains('v') && node.hasAttribute('data-number')) {
        const number = node.getAttribute('data-number') ?? ''
        verse = number
        block.parts.push({ verse, text: '', number })
        return
      }
      for (const child of Array.from(node.childNodes)) visit(child)
    }
    visit(element)
    if (block.parts.some((part) => part.text.trim() || part.number)) blocks.push(block)
  }
  return blocks
}
