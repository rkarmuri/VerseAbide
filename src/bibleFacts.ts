export type BibleFact = { id: string; text: string; reference: string }

type RawEntry = { id?: unknown; fact?: unknown; highlight?: unknown; references?: unknown }

function toFact(entry: RawEntry): BibleFact | null {
  const text = typeof entry.fact === 'string' ? entry.fact : entry.highlight
  if (typeof entry.id !== 'string' || typeof text !== 'string' || !text.trim()) return null
  const references = Array.isArray(entry.references)
    ? entry.references.filter((item): item is string => typeof item === 'string')
    : []
  return { id: entry.id, text: text.trim(), reference: references.slice(0, 2).join(' · ') }
}

export function pickBibleFact(data: unknown, random: () => number = Math.random): BibleFact | null {
  if (!data || typeof data !== 'object') return null
  const { facts, highlights } = data as { facts?: unknown; highlights?: unknown }
  const entries = [facts, highlights]
    .flatMap((list) => (Array.isArray(list) ? list as RawEntry[] : []))
    .map(toFact)
    .filter((fact): fact is BibleFact => fact !== null)
  return entries.length ? entries[Math.min(entries.length - 1, Math.floor(random() * entries.length))] : null
}

export async function loadRandomBibleFact(): Promise<BibleFact | null> {
  const response = await fetch(`${import.meta.env.BASE_URL}bibles/bible_facts.json`)
  if (!response.ok) return null
  return pickBibleFact(await response.json())
}
