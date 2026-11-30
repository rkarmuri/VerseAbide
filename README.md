# VerseWell

A local-first app for memorizing Scripture through listening and recall practice.

On iPhone or iPad, use Safari's **Share > Add to Home Screen** to add VerseWell with its own icon. Safari and the home-screen app may have separate local libraries.

## Features

- Choose NASB, NLT, or NKJV verses from API.Bible, or ESV verses from Crossway, by book, chapter, and verse. Add your own scripture and organize verses with folders and tags.
- Search and filter available translations and books, including by testament, before choosing a chapter and verse.
- Choose books in a compact abbreviated grid or a full-name list, with both testament sections expanded by default and collapsible.
- On mobile, browse translations in a compact list before continuing to the book picker.
- Bible selections advance automatically; use Back to change a selection before saving.
- Start over clears the verse form, including its folder, tags, voice selection, and audio.
- Choose a chapter from a numbered grid; on mobile, the translation and book appear in a compact informational bar. Use Back to return to books.
- Choose a verse from a numbered grid, preview it, and review it before saving. On mobile, the translation, book, and chapter appear in an informational bar; use Back to change the chapter or return to verses from review.
- Listen before adding from the verse selection and review steps, or while entering a verse manually.
- Enter a verse and any translation manually, then review it before saving. On mobile, the entry form includes compact folder, tag, voice, and audio controls.
- ESV storage is limited to 500 verses and half of any book. Existing ESV references must be recognizable before another ESV verse can be saved.
- NKJV numbered book names and references use Arabic numerals, such as **1 John** instead of **I John**.
- Create folders beside the library search, add an optional description, and choose from 35 categorized icons for each folder and playlist, including a Holy Spirit dove and other biblical symbols. Choose a folder next to **All verses**, or select a tag in the verse sidebar, to filter the verse list. On laptops and larger screens, the sidebar shows four and a half verse rows at a time and scrolls for more. On mobile, tags appear below the verse-list heading and are hidden in folder views. Use a folder's menu to rename or delete it; deleting a folder also deletes its verses.
- A folder opens as a playlist. On laptops and larger screens, the playlist shows up to five verses at a time and scrolls for more. On mobile, the playlist replaces the sidebar verse list while a folder is selected. Click a verse to play it, and drag a verse's handle (or focus the handle and use the up and down arrow keys) to reorder it; surrounding verses animate into place unless reduced motion is enabled. The custom order is saved per folder and does not change All verses. Each verse's **...** menu offers **Edit verse** (manually added verses only), **Move to another folder**, **Remove from this folder**, **Copy verse / reference**, and **Delete verse**.
- Use the playlist header to toggle shuffle and repeat. Select the folder name or its folder-menu Rename option to edit the name and optional description in a modal; descriptions appear in the playlist, not on folder tiles. Shuffle and repeat share the player controls' state.
- Removing a verse from a folder or deleting a verse from the library requires confirmation. Removing it from a folder keeps it in All verses; deleting it permanently removes its recording and practice history too.
- Use **Organize** on a verse to edit its folder and tags in a modal.
- On mobile, select a verse from the library to open a collapsible bottom sheet for listening and recall. Open the full player from the sheet for voice and speed settings. Both panels open and close with motion unless reduced motion is enabled.
- Listen with English voices, adjustable speed, or an audio recording from your device (up to 25 MB).
- Available voices depend on the browser and device. On Android, install English voices in the device's text-to-speech settings and use **Refresh voices** if they do not appear; Chrome may not expose every installed voice.
- Practice with hide-and-reveal recall, progress tracking, and playlist controls.
- Open the player from the bottom bar to see the current verse and adjust voice, playback speed beside the reference, shuffle, and repeat. Speed changes apply immediately; browser-generated speech restarts the current verse. Voice changes apply on the next listen.
- On laptop, choose a voice and playback speed directly in the bottom player. Recording time and volume are available for uploaded recordings, not browser-generated speech.
- Choose light, dark, or system appearance.
- Keep saved verses and recordings in browser storage. API.Bible requests are sent through a server-side proxy so the API key is not exposed in the browser.
- Includes API.Bible copyright notices and required fair-use usage reporting.
- Shows ESV attribution and links to Crossway's copyright notice alongside ESV verses.

## Verses for memorization and resisting temptation (NASB 1995)

References are from NASB 1995; summaries below describe each passage without reproducing its copyrighted text.
Use NASB 1995 when adding these references in the app.

- **Psalm 119:9** — Connects a person's conduct with attention to God's word.
- **Psalm 119:11** — Describes keeping God's word in the heart as help against sin.
- **Matthew 4:4** — Jesus answers temptation by relying on God's word.
- **Ephesians 6:17** — Presents God's word as spiritual armor.
- **1 Corinthians 10:13** — Teaches that God provides a way to endure temptation.

## Run locally

Requires Node.js 20.19+, 22.13+, or 24+.

```sh
npm install
cp .env.example .env.local
# Add your rotated API.Bible key to API_BIBLE_KEY in .env.local
# Add your Crossway ESV API token to ESV_API_KEY in .env.local
npm run dev
```

The `.env.local` file is ignored by Git. Never add API keys to `VITE_` variables or client-side source. For deployment, configure `API_BIBLE_KEY` and `ESV_API_KEY` as server-side environment variables in Vercel. The app's `/api/bible` and `/api/esv` functions proxy the respective providers.

Vercel Web Analytics collects page-view data for the deployed app. Enable Web Analytics in the Vercel project dashboard and redeploy to activate it.

The API.Bible Starter plan's licensed translations are for non-commercial use. Confirm the plan and translation terms match how you intend to publish VerseWell.
Crossway's ESV API has its own [terms of use](https://api.esv.org/), including non-commercial use, attribution, request limits, and limits on stored and displayed verses. Review those terms for your deployment.

## Checks

```sh
npm test
npm run test:coverage
npm run lint
npm run build
```

The coverage check requires at least 95% overall statement and branch coverage
across the app, Bible client and proxy, and audio storage modules.
