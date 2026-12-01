# VerseAbide

VerseAbide is a local-first scripture memorization app for collecting verses, listening, and practicing recall.

## Features

- Add verses manually or browse NASB, NLT, and NKJV through API.Bible and ESV through Crossway. Available API.Bible translations depend on your API key.
- Organize verses with folders and tags. Search your library, filter by folder or tag, and customize folder names, descriptions, and icons.
- Listen using a device-provided voice or an uploaded recording (up to 25 MB), with adjustable playback speed.
- Play folders as playlists, reorder verses by dragging or keyboard, and use shuffle and repeat.
- Practice with hide-and-reveal recall and track practice progress.
- Use the responsive mobile and desktop layouts and choose light, dark, or system appearance.

Verses, folders, tags, and practice history are stored in the browser's local storage; uploaded audio is stored in IndexedDB. Data is not synced between devices and can be lost if browser storage is cleared. Deleting a folder also deletes its verses.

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

The keys are needed for their respective Bible providers; manual verse entry does not require them. Keep keys server-side: do not commit `.env.local` or put keys in `VITE_` variables. For Vercel deployments, configure both variables in the project settings. The `/api/bible` and `/api/esv` endpoints proxy provider requests. Vercel Web Analytics can be enabled in the project dashboard.

## Translation terms

API.Bible translations and the [ESV API](https://api.esv.org/) have licensing and attribution requirements; check the terms for your intended use. The app displays provider copyright notices and includes API.Bible usage reporting. ESV storage is limited to 500 verses and half of any book, and existing ESV references must be recognizable before another can be saved.

## Checks

```sh
npm test
npm run test:coverage
npm run lint
npm run build
```
