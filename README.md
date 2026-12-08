# VerseAbide

VerseAbide is a local-first scripture memorization app for collecting verses, listening, and practicing recall.

## Features

- Add verses manually or browse and save ESV verses.
- Organize and search your collection with folders and tags.
- Listen to ESV narration, a device voice, or an uploaded recording; repeat each verse and play folders as playlists with shuffle and repeat.
- Practice recalling verses, record your attempts, and track your progress.
- Explore and listen to the church's weekly scripture memory schedule.
- Read and highlight bundled WEB, ASV, KJV, and BSB chapters in Reference, customize the reading experience, and open the currently playing passage.
- Use responsive layouts on mobile, tablet, and desktop, with light, dark, or system appearance.

Verses, folders, tags, and existing practice history are stored in the browser's local storage; uploaded audio and practice recordings are stored separately in IndexedDB. Practice recordings expire after 30 days and are deleted while the app is open or the next time it opens; recall marks remain after audio is deleted. Copies downloaded to your device are not automatically deleted. The recall count includes verses already marked remembered in My Treasures, counted once per saved verse or weekly schedule entry. Microphone recording requires permission and a secure connection. Data is not synced between devices and can be lost if browser storage is cleared. Deleting a folder also deletes its verses.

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
