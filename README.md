# VerseAbide

VerseAbide is a local-first scripture memorization app for collecting verses, listening, and practicing recall.

## Features

- Add verses manually or browse NASB, NLT, and NKJV through API.Bible and ESV through Crossway. Available API.Bible translations depend on your API key.
- Organize verses with folders and tags. Search your library, filter by folder or tag, and customize folder names, descriptions, and icons.
- An empty My Treasures library introduces folders, tags, verses, and playlists; create a first folder or add a verse directly. Existing empty folders remain accessible.
- On laptop, desktop, and landscape tablets, My Treasures places folders, the verse list, and the selected verse side by side. On mobile, switch between All verses and playlists and use the verse list's playback and options controls. Folders show the same preview as All verses on tablet and desktop. Tablet and desktop users can switch between list and grid views; every verse offers playback and options to edit manual entries, move, copy, or delete.
- Listen using a device-provided voice or an uploaded recording (up to 25 MB), with adjustable playback speed.
- Play the featured weekly verse directly from its card; album verse controls play the selected verse and its visible queue.
- On mobile, swipe up on the player track to expand it or swipe down on its header to close it. The player can also be opened and closed with its buttons; on desktop it can be expanded to fill the window.
- Play folders as playlists and use shuffle and repeat. Use Edit in a folder's verse list to select and permanently delete verses, or Reorder to drag or use the arrow keys. Search limits the verses shown and selected; reordering preserves hidden verses in their positions. Edit folder details from the folder's options menu.
- The expanded player shows up to five upcoming verses at once; scroll the queue and drag or use arrow keys to change the current playback order without changing a saved folder.
- Practice with hide-and-reveal recall, or search and choose verses from My Treasures or Weekly Verses to listen and record a recall attempt (up to three minutes). Search filters the current source and weekly filters; selecting or clearing all affects only matching verses. Each selected verse starts hidden and can be revealed or hidden again. Preview or discard a take before saving it and marking the verse recalled; there is no scoring. Saving another take for the same verse replaces the old recording after confirmation.
- In Practice, manage recordings by listening, renaming, downloading, or deleting them, and view recalled verses by source or over time. Time-based progress uses the most recent recall date for each verse; older My Treasures recall marks without a known date count only in overall and source totals. Weeks run Sunday through Saturday in the device's local time.
- On laptop and desktop, Practice uses a dashboard with a sidebar and an inline recording area; mobile and tablet use the step-by-step flow.
- Navigate between Home, Weekly Verses, My Treasures, Practice, and Reference using the desktop navigation or mobile bottom bar. Open Settings using the header icon; Back returns to the previous destination. Weekly year albums show the church's 2023–2026 schedule, with level filters, search, sorting, and spoken playback of the supplied excerpts. Play all queues every level in the year, starting at week 1; Stop playing pauses that queue so it can be resumed. Album shuffle and loop controls share the player's settings. The player shows the level and date of weekly verses.
- Read Bible chapters in Reference with NASB selected by default and NKJV and NLT available when licensed for your API.Bible key. Use the passage picker to choose a translation, book, chapter, and verse. Vertical reading loads adjacent chapters as you scroll in either direction, including across books. In horizontal reading, swipe again at a chapter edge to continue into the next or previous chapter. On mobile, scrolling or swiping hides the reader controls, navigation, and player dock; tap the reading area to show them again without interrupting playback. Leaving Reference opens the destination at the top; returning during the same app session resumes the reading position. Chapter loading requires a network connection. Save verse highlights, reading text size, font, and scrolling direction on this device; existing chapter bookmarks are preserved. The passage picker and reader settings use matching panels with reduced-motion support. Reader settings close after a choice and include text size, app theme, and a temporary scroll lock that blocks scrolling gestures in the reader without locking the headers. Open the currently playing recognized passage with Go to reference; excerpts labeled (a), (b), etc. open the complete verse. The existing player continues independently, and Reference itself has no audio.
- The mobile bottom bar uses a glass-style selection that slides between destinations; reduced-motion settings disable the slide.
- Read the Home dashboard's three NASB foundations using API.Bible; a key with NASB access and a network connection are required to load their full text.
- Use the responsive mobile and desktop layouts. Choose light, dark, or system appearance in Settings.
- Settings also links to Practice, describes on-device recording retention and storage, and opens the player when one is available.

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

The keys are needed for their respective Bible providers; manual verse entry does not require them. Keep keys server-side: do not commit `.env.local` or put keys in `VITE_` variables. For Vercel deployments, configure both variables in the project settings. The `/api/bible` and `/api/esv` endpoints proxy provider requests. Vercel Web Analytics can be enabled in the project dashboard.

Vercel rewrites the application routes to the SPA for direct links and refreshes. Other hosting providers need equivalent rewrites for `/verses`, `/my-verses`, `/practice`, `/reference`, and `/settings`, without rewriting the API endpoints.

## Translation terms

API.Bible translations and the [ESV API](https://api.esv.org/) have licensing and attribution requirements; check the terms for your intended use. Reference requires a network connection to load chapters; loaded chapters remain in memory while the app is open but are not stored for offline reading. The app displays provider copyright notices and includes API.Bible usage reporting. ESV storage is limited to 500 verses and half of any book, and existing ESV references must be recognizable before another can be saved.

## Checks

```sh
npm test
npm run test:coverage
npm run lint
npm run build
```
