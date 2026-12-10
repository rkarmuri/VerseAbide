# VerseAbide

VerseAbide is a local-first scripture memorization app for collecting verses, listening, and practicing recall.

## Features

- Add verses manually or browse and save ESV verses.
- Organize and search your collection with folders and tags.
- Mark saved or weekly verses with the heart in the player or from Player Settings. Find and play them in the Favorites playlist in My Treasures, or select Favorites in Practice.
- Listen to ESV narration, a device voice, or an uploaded recording; repeat each verse and play folders as playlists with shuffle and repeat. Choose playback speed from 0.5× to 2×.
- Recognized references are expanded for spoken playback, for example “Psalm 23 verse 1,” while the displayed reference stays unchanged.
- Saved Bible-added ESV verses speak the reference using the selected voice before playing ESV narration. Uploaded recordings and manually added verses retain their existing playback behavior.
- Optionally download and prepare a signed Kokoro voice bundle for local playback; device speech remains the default and fallback.
- Practice recalling verses, record your attempts, and track your progress.
- Explore and listen to the church's weekly scripture memory schedule. Filter by level, promises, or commands; use the dropdown on mobile. Playing a verse uses the filtered list, while Play all plays the entire album.
- Read and highlight bundled WEB, ASV, KJV, and BSB chapters in Reference, customize the reading experience, and open the currently playing passage.
- Use responsive layouts on mobile, tablet, and desktop, with light, dark, or system appearance.

Verses, folders, tags, favorites, and existing practice history are stored in the browser's local storage; uploaded audio and practice recordings are stored separately in IndexedDB. Practice recordings expire after 30 days and are deleted while the app is open or the next time it opens; recall marks remain after audio is deleted. Copies downloaded to your device are not automatically deleted. The recall count includes verses already marked remembered in My Treasures, counted once per saved verse or weekly schedule entry. Microphone recording requires permission and a secure connection. Data is not synced between devices and can be lost if browser storage is cleared. Deleting a folder also deletes its verses.

Playback continues when navigating between destinations. Refreshing or closing the page stops playback.

## Add to your home screen

- **iPhone or iPad:** Open VerseAbide in Safari, then choose **Share > Add to Home Screen**. Safari and the home-screen app may have separate libraries.
- **Android:** Open VerseAbide in Chrome, tap the three-dot menu, and choose **Add to Home screen**, then follow the prompts to add a shortcut.

These shortcuts do not provide offline support.

## Run locally

Requires Node.js 20.19 or later in the 20.x series, 22.13 or later in the 22.x series, or 24+.

```sh
npm install
cp .env.example .env.local
```

Add your API.Bible key as `API_BIBLE_KEY` and your Crossway ESV API token as `ESV_API_KEY` in `.env.local`, then start the app:

```sh
npm run dev
```

The Home verses are bundled and do not require an API.Bible key; the ESV key is used to fetch ESV verses and narration. Manual entry and bundled Reference translations do not require a key. Keep keys server-side: do not commit `.env.local` or put keys in `VITE_` variables. For Vercel deployments, configure both variables in the project settings. The `/api/bible` and `/api/esv` endpoints proxy provider requests. Vercel Web Analytics can be enabled in the project dashboard.

Vercel rewrites the application routes to the SPA for direct links and refreshes. Other hosting providers need equivalent rewrites for `/verses`, `/my-verses`, `/practice`, `/reference`, and `/settings`, without rewriting the API endpoints.

### Optional Kokoro local voice

Kokoro is the selected optional AI voice and is integrated into the app. The production build selects `kokoro-20261209-v1` in `.env.production`; the matching signed bundle must be deployed on the same origin. Other builds remain disabled unless `VITE_KOKORO_BUNDLE_VERSION` is set. When enabled, users follow the numbered instructions in Settings and open voice setup to select the Kokoro engine, download and prepare the bundle, and choose Heart or Michael. Download progress is shown, no model is downloaded automatically, and the local bundle can be removed from voice setup. Device speech remains the default and fallback. Playback speed applies to device speech, Kokoro audio, and saved recordings.

The signed bundle is hosted in a public Vercel Blob store under `kokoro-20261209-v1/`. `vercel.json` rewrites `/experimental/kokoro-tts/` requests to that store without changing the app-origin URLs in the signed manifest. The local bundle under `public/experimental/kokoro-tts/` is ignored by Git; commit `.env.production` and `vercel.json`, not the large assets. Vercel environment variables can override `.env.production`, so ensure the production variable matches the hosted version. Do not overwrite or remove a published version while clients may still need it. The Blob assets, rewrite and integrated playback were checked on a deployed preview; broader device testing remains.

To package a new release, provide `KOKORO_SOURCE_DIR`, `KOKORO_OUTPUT_DIR`, `KOKORO_BUNDLE_VERSION`, and `KOKORO_SIGNING_KEY_FILE`, then run `npm run kokoro:bundle`. Upload the manifest and all assets to the Blob store under the new version, preserving their paths and without random filename suffixes. Use a new immutable version, keep earlier versions available, and update the app's bundle version only after verifying the hosted files. Keep the private signing key outside the repository and establish secure backup and custody before release. Validate the deployed preview and record outstanding risk and notice decisions before promoting it.

The bundle includes the ONNX model, tokenizer, both voices, Misaki phonemizer resources, and matching WASM runtime. The app verifies the signed manifest and each asset's size and SHA-256 digest before use. Inference runs in a worker with remote model access disabled. Browser storage eviction, memory pressure, content-security policy, secure-context requirements, and device compatibility may prevent use. This does not provide an offline application shell.

The app's optional player uses [Kokoro production code](./src/ai-voice/kokoro/production/). The separate [isolated testing folder](./src/ai-voice/kokoro/isolated-testing/) contains tests, fixtures and the device harness, not a second production runtime. For earlier prototypes, evidence and release checks, see [AI voice testing](./src/ai-voice/README.md).

### Kokoro feasibility prototype

The earlier prototype is separate from the app integration. With development dependencies installed, run `npm run dev` and open `/prototype/kokoro/` on the local Vite server. Loading the model downloads approximately 92 MB plus runtime and voice assets from Hugging Face. The sample text is processed locally. The cache-only checkbox blocks remote worker fetches for an experiment, but does not establish offline application support.

## Translation terms

API.Bible translations and the [ESV API](https://api.esv.org/) have licensing and attribution requirements; check the terms for your intended use. Reference translations are shipped with the app and loaded on demand, but this does not provide offline support. WEB, ASV, and KJV are sourced from eBible.org; BSB is sourced from [Berean Bible](https://berean.bible/terms.htm). The app displays applicable copyright notices, including the NASB notice for the bundled Home verses. ESV storage is limited to 500 verses and half of any book, and existing ESV references must be recognizable before another can be saved.

Manual entries use edition-specific notices when their translation abbreviations match the supported translations. The app does not enforce the other publishers' quotation limits; users must ensure their text and recordings comply with applicable permissions. For non-commercial NET ministry recordings, include a spoken credit to Biblical Studies Press, L.L.C.

## Checks

```sh
npm test
npm run test:coverage
npm run lint
npm run build
```
