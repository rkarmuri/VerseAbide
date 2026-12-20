import { readVerseAudioSizes } from './audioStorage'
import { readPracticeRecordingSizes } from './practiceStorage'

type Folder = { id: string; name: string }
type Scripture = { id: string; folderId: string | null; audioId: string | null }
type FolderUsage = { id: string; name: string; text: number; uploaded: number; practice: number; verses: number }

export function jsonBytes(value: object) {
  return new Blob([JSON.stringify(value)]).size
}

export async function readAiCacheUsage(signal: AbortSignal): Promise<number> {
  if (!('caches' in globalThis)) throw new Error('AI cache information is unavailable in this browser.')
  const names = (await caches.keys()).filter(name => name.startsWith('verseabide-kokoro-'))
  let bytes = 0
  for (const name of names) {
    signal.throwIfAborted()
    const cache = await caches.open(name)
    for (const request of await cache.keys()) {
      signal.throwIfAborted()
      const response = await cache.match(request)
      if (!response || response.type === 'opaque') throw new Error('An AI cache entry could not be measured.')
      if (!response.body) continue
      const reader = response.body.getReader()
      const cancel = () => { void reader.cancel().catch(error => console.warn('Could not cancel AI cache measurement.', error)) }
      signal.addEventListener('abort', cancel, { once: true })
      try {
        while (true) {
          signal.throwIfAborted()
          const result = await reader.read()
          if (result.done) break
          bytes += result.value.byteLength
        }
        signal.throwIfAborted()
      } finally {
        signal.removeEventListener('abort', cancel)
        reader.releaseLock()
      }
    }
  }
  return bytes
}

export async function estimateFolderUsage(folders: Folder[], scriptures: Scripture[]) {
  const [uploaded, practice] = await Promise.all([readVerseAudioSizes(), readPracticeRecordingSizes()])
  const groups = new Map<string, FolderUsage>()
  for (const folder of folders) {
    groups.set(folder.id, { id: folder.id, name: folder.name, text: jsonBytes(folder), uploaded: 0, practice: 0, verses: 0 })
  }
  const unfiled: FolderUsage = { id: '', name: 'Unfiled', text: 0, uploaded: 0, practice: 0, verses: 0 }
  const unavailable: FolderUsage = { id: '', name: 'Unavailable folders', text: 0, uploaded: 0, practice: 0, verses: 0 }
  const verseGroups = new Map<string, FolderUsage>()
  const audioGroups = new Map<string, FolderUsage>()
  for (const verse of scriptures) {
    const group = verse.folderId === null ? unfiled : groups.get(verse.folderId) ?? unavailable
    group.text += jsonBytes(verse)
    group.verses += 1
    verseGroups.set(verse.id, group)
    if (verse.audioId && !audioGroups.has(verse.audioId)) audioGroups.set(verse.audioId, group)
  }

  let otherUploaded = 0
  for (const audio of uploaded) {
    const group = audioGroups.get(audio.id)
    if (group) group.uploaded += audio.bytes
    else otherUploaded += audio.bytes
    audioGroups.delete(audio.id)
  }
  let otherPractice = 0
  for (const recording of practice) {
    const group = recording.source === 'treasures' ? verseGroups.get(recording.verseId) : undefined
    if (group) group.practice += recording.bytes
    else otherPractice += recording.bytes
  }
  return {
    folders: [...groups.values(), ...[unfiled, unavailable].filter(group => group.verses > 0)],
    otherUploaded,
    otherPractice,
    missingAudio: audioGroups.size,
  }
}
