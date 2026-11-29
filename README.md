# VerseWell

A local-first app for memorizing Scripture through listening and recall practice.

## Features

- Choose NASB, NLT, or NKJV verses from API.Bible by book, chapter, and verse, or add your own scripture; organize them with folders and tags.
- Listen with English voices, adjustable speed, or an audio recording from your device (up to 25 MB).
- Practice with hide-and-reveal recall, progress tracking, and playlist controls.
- Choose light, dark, or system appearance.
- Keep saved verses and recordings in browser storage. API.Bible requests are sent through a server-side proxy so the API key is not exposed in the browser.
- Includes API.Bible copyright notices and required fair-use usage reporting.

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
npm run dev
```

The `.env.local` file is ignored by Git. Never add the API key to a `VITE_` variable or client-side source. For deployment, configure `API_BIBLE_KEY` as a server-side environment variable in Vercel. The app's `/api/bible` function proxies the API.Bible requests.

The API.Bible Starter plan's licensed translations are for non-commercial use. Confirm the plan and translation terms match how you intend to publish VerseWell.

## Checks

```sh
npm test
npm run test:coverage
npm run lint
npm run build
```

The coverage check requires at least 95% overall statement and branch coverage
across the app, Bible client and proxy, and audio storage modules.
