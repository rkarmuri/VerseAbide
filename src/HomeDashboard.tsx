import { type MouseEvent } from 'react'
import './HomeDashboard.css'

type HomePath = '/verses' | '/my-verses' | '/practice' | '/reference' | '/settings'

type Props = {
  onNavigate: (event: MouseEvent<HTMLAnchorElement>, path: HomePath) => void
}

const foundations = [
  {
    id: 'COL.3.16',
    reference: 'Colossians 3:16',
    text: 'Let the word of Christ richly dwell within you, with all wisdom teaching and admonishing one another with psalms and hymns and spiritual songs, singing with thankfulness in your hearts to God.',
    theme: 'Let the word dwell richly',
    description: 'Let Christ’s word shape your wisdom, worship, and life together.',
    art: 'olive',
    path: 'M12 53C23 43 34 31 51 9M24 40C12 40 9 31 10 26c8 1 13 6 14 14Zm11-13C24 26 22 17 24 11c7 3 11 8 11 16Zm1 0c11-1 16-8 16-16-9 2-14 8-16 16ZM23 41c10 2 17-2 20-10-9-1-16 3-20 10Z',
  },
  {
    id: 'JHN.15.7',
    reference: 'John 15:7',
    text: 'If you abide in Me, and My words abide in you, ask whatever you wish, and it will be done for you.',
    theme: 'Abide in His words',
    description: 'Return to His words and let them remain with you.',
    art: 'vine',
    path: 'M32 17c0-7 5-11 11-11M32 17c-8-7-15-6-20-4 3 8 10 11 20 9m0-5c8-7 15-6 20-4-3 8-10 11-20 9M25 25a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm11 0a5 5 0 1 0 0 10 5 5 0 0 0 0-10ZM20 34a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm11 0a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm11 0a5 5 0 1 0 0 10 5 5 0 0 0 0-10ZM25 43a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm11 0a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z',
  },
  {
    id: 'PSA.119.11',
    reference: 'Psalm 119:11',
    text: 'Your word I have treasured in my heart,\nThat I may not sin against You.',
    theme: 'Keep His word in your heart',
    description: 'Keep Scripture close as you seek to live faithfully.',
    art: 'book',
    path: 'M32 52c-5-7-13-9-25-8V13c12-1 20 1 25 8v31Zm0 0c5-7 13-9 25-8V13c-12-1-20 1-25 8v31ZM13 20c6 0 10 1 14 4M13 27c6 0 10 1 14 4m10-7c4-3 8-4 14-4m-14 11c4-3 8-4 14-4',
  },
] as const

const explore = [
  {
    path: '/verses',
    title: 'Weekly Verses',
    description: 'Explore our church’s weekly Scripture memory schedule.',
    action: 'Explore Weekly Verses',
    art: 'branch',
    icon: 'M12 7c-2-2-5-3-9-2v13c4-1 7 0 9 2m0-13c2-2 5-3 9-2v13c-4-1-7 0-9 2m0-13v13',
  },
  {
    path: '/my-verses',
    title: 'My Treasures',
    description: 'Save, organize, and revisit verses in your personal collection.',
    action: 'Go to My Treasures',
    art: 'stars',
    icon: 'M6 3h12v18l-6-4-6 4z',
  },
  {
    path: '/practice',
    title: 'Practice',
    description: 'Listen, record your recall, and return to Scripture at your own pace.',
    action: 'Go to Practice',
    art: 'sound',
    icon: 'M4 13v-2a8 8 0 0 1 16 0v2M4 12h3v7H5a1 1 0 0 1-1-1zm16 0h-3v7h2a1 1 0 0 0 1-1z',
  },
  {
    path: '/reference',
    title: 'Reference',
    description: 'Read the surrounding chapter and explore the context of a verse.',
    action: 'Open Reference',
    art: 'book',
    icon: 'M12 7c-2-2-5-3-9-2v13c4-1 7 0 9 2m0-13c2-2 5-3 9-2v13c-4-1-7 0-9 2m0-13v13',
  },
] as const

const rhythms = [
  { title: 'Listen', description: 'Hear God’s Word and return to it throughout the day.', icon: 'M4 13v-2a8 8 0 0 1 16 0v2M4 12h3v7H5a1 1 0 0 1-1-1zm16 0h-3v7h2a1 1 0 0 0 1-1z' },
  { title: 'Reflect', description: 'Spend time with what Scripture means in your life.', icon: 'M12 21v-9M12 15C7 15 4 12 4 7c5 0 8 2 8 6M12 12c0-4 3-6 8-6 0 5-3 8-8 8' },
  { title: 'Keep Close', description: 'Gather the verses that speak to you.', icon: 'm12 3 9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5' },
  { title: 'Live It', description: 'Carry God’s Word into your thoughts and actions.', icon: 'M12 20 4 12C-1 7 6 1 12 7c6-6 13 0 8 5z' },
] as const

function HomeDashboard({ onNavigate }: Props) {
  return (
    <div className="home-dashboard">
      <section className="home-hero" aria-labelledby="home-hero-title">
        <p className="home-kicker">A life rooted in God’s Word</p>
        <h1 id="home-hero-title">Let His Word live in you.</h1>
        <p>Listen to His Word. Reflect on it. Carry it into your everyday life.</p>
        <a className="home-primary-link" href="/my-verses" onClick={(event) => onNavigate(event, '/my-verses')}>
          Begin your journey <span aria-hidden="true">→</span>
        </a>
      </section>

      <aside className="home-reference-guide home-ai-guide" aria-labelledby="home-ai-title">
        <h2 id="home-ai-title">About the optional AI voice</h2>
        <p>When available, open <a href="/settings" aria-label="Open AI voice settings" onClick={(event) => onNavigate(event, '/settings')}>Settings</a> → Open voice setup, choose Kokoro and a voice, download the model once, and prepare it each time you open VerseAbide.</p>
        <p>Play a verse or playlist to listen. For ESV audio and uploaded recordings, AI reads the reference; the recording reads the verse.</p>
        <p>AI may mispronounce words. Audio can take time to generate and use battery or warm your device; check the written verse.</p>
      </aside>

      <section className="home-section home-foundations" aria-labelledby="home-foundations-title">
        <p className="home-kicker">The heart of VerseAbide</p>
        <h2 id="home-foundations-title">Three truths for a life with God’s Word</h2>
        <p className="home-section-intro">Keep Scripture present, let it shape you, and live it out each day.</p>
        <div className="home-foundation-list">
          {foundations.map((foundation) => (
            <article className="home-foundation" key={foundation.id}>
              <div className={`home-foundation-art home-foundation-art-${foundation.art}`} aria-hidden="true">
                <svg viewBox="0 0 64 64"><path d={foundation.path} /></svg>
              </div>
              <div className="home-foundation-copy">
                <p className="home-kicker">{foundation.theme}</p>
                <h3>{foundation.reference}</h3>
                <p>{foundation.description}</p>
                <details>
                  <summary aria-label={`Read ${foundation.reference} (NASB)`}>Read verse (NASB)</summary>
                  <blockquote>{foundation.text}</blockquote>
                  <p className="home-attribution">Scripture quotations taken from the (NASB®) New American Standard Bible®, Copyright © 1960, 1971, 1977, 1995 by The Lockman Foundation. Used by permission. All rights reserved. <a href="https://www.lockman.org" target="_blank" rel="noopener noreferrer">www.lockman.org</a></p>
                </details>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="home-section home-explore" aria-labelledby="home-explore-title">
        <p className="home-kicker">Find your place</p>
        <h2 id="home-explore-title">Explore VerseAbide</h2>
        <p className="home-section-intro">Choose how you want to engage with God’s Word today.</p>
        <div className="home-explore-grid">
          {explore.map((item) => (
            <a className="home-explore-card" href={item.path} key={item.path} onClick={(event) => onNavigate(event, item.path)}>
              <svg className={`home-explore-decoration home-explore-decoration-${item.art}`} aria-hidden="true" viewBox="0 0 170 150">
                {item.art === 'branch' ? (
                  <>
                    <path className="home-explore-stem" d="M167 2c-20 27-43 45-77 65-27 16-43 36-54 70" />
                    <path d="M146 24c-10-10-21-13-34-12 8 11 19 17 30 18M128 40c-5-13-12-20-24-25 3 13 9 23 19 29M111 53c-12-6-25-6-37-1 11 8 23 10 34 8M94 67c-4-13-11-22-23-27 1 14 7 24 17 31M75 82c-13-5-26-3-37 3 12 7 23 7 35 3M59 100c-3-13-10-22-22-29 1 14 6 25 15 32M46 118c-12-4-23-1-33 7 12 5 22 4 31-2" />
                  </>
                ) : item.art === 'stars' ? (
                  <path d="m105 12 8 25 25 8-25 8-8 25-8-25-25-8 25-8zm-52 51 5 15 15 5-15 5-5 15-5-15-15-5 15-5zm86 24 4 12 12 4-12 4-4 12-4-12-12-4 12-4z" />
                ) : item.art === 'book' ? (
                  <path d="M84 105c-12-12-26-16-48-15V31c22-1 36 3 48 15m0 59c12-12 26-16 48-15V31c-22-1-36 3-48 15m0 0v59M48 47c10 0 18 2 25 6m-25 7c10 0 18 2 25 6m22-13c7-4 15-6 25-6m-25 19c7-4 15-6 25-6" />
                ) : (
                  <path d="M52 56v25m17-39v53m17-69v85m17-65v45m17-34v23m17-14v8" />
                )}
              </svg>
              <svg className="home-explore-hills" aria-hidden="true" viewBox="0 0 400 130" preserveAspectRatio="none">
                <path d="M0 77C75 57 142 83 203 77c72-7 121-47 197-51v104H0Z" />
                <path d="M0 63c78-10 145 6 210 28 70 24 128 25 190 17v22H0Z" />
              </svg>
              <svg className="home-explore-icon" aria-hidden="true" viewBox="0 0 24 24"><path d={item.icon} /></svg>
              <div className="home-explore-copy">
                <h3>{item.title}</h3>
                <p>{item.description}</p>
                <span>{item.action} <span aria-hidden="true">→</span></span>
              </div>
            </a>
          ))}
        </div>
        <div className="home-reference-guide">
          <h3>Read verses in context</h3>
          <p>In the audio player, choose <strong>Go to reference</strong> to open the surrounding chapter. If the verse’s translation is unavailable in Reference, it opens in WEB.</p>
          <p>To reduce API calls, Reference uses free public-domain translations: WEB (default), ASV, KJV, and BSB. For NASB, NLT, NKJV, and other translations, explore <a href="https://www.bible.com/" target="_blank" rel="noopener noreferrer">YouVersion</a>, <a href="https://www.biblegateway.com/" target="_blank" rel="noopener noreferrer">Bible Gateway</a>, <a href="https://www.olivetree.com/" target="_blank" rel="noopener noreferrer">Olive Tree</a>, or <a href="https://biblehub.com/" target="_blank" rel="noopener noreferrer">Bible Hub</a>.</p>
        </div>
      </section>

      <section className="home-section home-rhythm" aria-labelledby="home-rhythm-title">
        <p className="home-kicker">A daily rhythm with Scripture</p>
        <h2 id="home-rhythm-title">Listen. Reflect. Keep Close. Live It.</h2>
        <div className="home-rhythm-grid">
          {rhythms.map((item) => (
            <article className="home-rhythm-card" key={item.title}>
              <svg aria-hidden="true" viewBox="0 0 24 24"><path d={item.icon} /></svg>
              <h3>{item.title}</h3>
              <p>{item.description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="home-closing" aria-labelledby="home-closing-title">
        <div className="home-closing-art" aria-hidden="true" />
        <div>
          <h2 id="home-closing-title">More than remembering words. Living by them.</h2>
          <p>Let Scripture return to your thoughts, guide your heart, and become part of how you live.</p>
          <span className="home-kicker">VerseAbide</span>
        </div>
      </section>
    </div>
  )
}

export default HomeDashboard
