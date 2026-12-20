# VerseAbide

A local-first scripture memorization app: collect verses, listen to them, and practice recall.

## Features

- **My Treasures:** add verses manually or save ESV verses; organize them with folders and tags; mark favorites.
- **Listening:** ESV narration, device voice, an optional Kokoro AI voice, or your own uploaded recording. Repeat each verse, play folders as playlists with shuffle and repeat, and set the speed from 0.5× to 2×.
- **Preview before saving:** Bible-picker verses use ESV audio; manually entered verses use the selected device or AI voice.
- **Practice:** recall verses, record attempts, and track progress.
- **Study Verses:** the church's weekly memory schedule and selected Scripture collections for reading and listening, not Practice. Collection playback follows the current verse; manual scrolling can pause following. On mobile, full screen opens a passage-only reading modal.
- **Translation limits:** NASB is limited to 1,000 distinct verses; NLT, NKJV, and TLB to 500 each, including bundled and locally saved verses. Complete books are blocked. Playback and recording for NLT, NKJV, and TLB are disabled pending permission. Settings provides a usage view for these translations and ESV; its ESV gauge follows the saved-verse check and excludes bundled ESV. Percentage and other licensing conditions are not checked automatically.
- **Storage usage:** Settings shows approximate site storage, measured readable AI-cache response sizes, and estimates for My Treasures folders, bundled weekly content, and collections. Browser overhead, cache data, and local storage reporting vary, so these figures may not add up.
- **Reference:** read and highlight bundled WEB, ASV, KJV, and BSB chapters.
- **Responsive:** works on mobile, tablet, and desktop, with light, dark, or system appearance.

## Your data

Verses, folders, tags, and favorites are saved in the browser's local storage. Uploaded audio and practice recordings are saved in IndexedDB; recordings expire after 30 days. Nothing syncs between devices, clearing browser storage deletes your library, and deleting a folder also deletes its verses. Recording needs microphone permission and a secure connection.

## Run locally

Requires Node.js 20.19+ (20.x), 22.13+ (22.x), or 24+.

```sh
npm install
cp .env.example .env.local   # then fill in the keys below
npm run dev
```

| Variable | Used for |
| --- | --- |
| `ESV_API_KEY` | ESV verses and narration ([Crossway ESV API](https://api.esv.org/)) |
| `API_BIBLE_KEY` | Other translations ([API.Bible](https://scripture.api.bible/)) |

Manual entry, the bundled Study Verses, and Reference work without keys. Keep keys server-side: never commit `.env.local` or expose keys through `VITE_` variables. The `/api/bible` and `/api/esv` endpoints proxy the provider requests.

## Deploy

The app deploys to Vercel; set both keys in the project settings. `vercel.json` rewrites `/verses`, `/my-verses`, `/practice`, `/reference`, and `/settings` to the SPA. Other hosts need equivalent rewrites that leave `/api/*` alone.

## Kokoro AI voice (optional)

Users enable it in **Settings > Open voice setup**: choose Kokoro, download the ~121 MiB bundle once, prepare it, and pick Heart or Michael. Nothing downloads automatically, and device speech stays the default and fallback.

For longer verses, AI voice prepares the first two audio segments before playback to reduce interruptions; this can increase the initial wait.

After a successful preparation, returning users who prepare the same bundle from the Bible fact prompt are taken home with a ready message. Normal Settings setup stays on the Settings page. Existing installations establish this preparation history the first time they prepare the voice after this update.

- The bundle version comes from `VITE_KOKORO_BUNDLE_VERSION` (set to `kokoro-20261209-v1` in `.env.production`); other builds keep Kokoro disabled unless it is set.
- Bundle files are hosted in a public Vercel Blob store, and `vercel.json` rewrites `/experimental/kokoro-tts/` to it. The local `public/experimental/kokoro-tts/` copy is Git-ignored.
- The app checks the signed manifest and each file's size and SHA-256 before use, and runs inference in a worker.
- To publish a new bundle, set `KOKORO_SOURCE_DIR`, `KOKORO_OUTPUT_DIR`, `KOKORO_BUNDLE_VERSION`, and `KOKORO_SIGNING_KEY_FILE`, then run `npm run kokoro:bundle`. Upload the output to the Blob store under the new version with the same paths, and keep the private signing key outside the repo. Always use a new version and keep earlier ones available. Release checks are in the [AI voice notes](./src/ai-voice/README.md).

Code lives in [`src/ai-voice/kokoro/production/`](./src/ai-voice/kokoro/production/).

## Translation terms

ESV and API.Bible text have licensing and attribution requirements; check them for your use. Bundled Reference text comes from eBible.org (WEB, ASV, KJV) and [Berean Bible](https://berean.bible/terms.htm) (BSB). The app shows the applicable copyright notices. ESV storage is limited to 500 verses and half of any book. For manual entries, make sure your text and recordings comply with the publisher's permissions.

## Checks

```sh
npm test
npm run lint
npm run build
```
