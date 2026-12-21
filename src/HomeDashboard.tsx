import { useEffect, useState, type MouseEvent } from 'react'
import { homeFoundationReferences } from './translationLimits'
import './HomeDashboard.css'

type HomePath = '/verses' | '/my-verses' | '/practice' | '/reference' | '/settings'

export type HomeFoundationVerse = {
  id: string
  reference: string
  text: string
}

type Props = {
  onNavigate: (event: MouseEvent<HTMLAnchorElement>, path: HomePath) => void
  onPlayFoundation: (verse: HomeFoundationVerse) => void
  playingFoundationId: string | null
  featureIcons: Record<Exclude<HomePath, '/settings'>, string>
}

const foundations = [
  {
    id: 'COL.3.16',
    reference: homeFoundationReferences.colossians,
    text: 'Let the word of Christ richly dwell within you, with all wisdom teaching and admonishing one another with psalms and hymns and spiritual songs, singing with thankfulness in your hearts to God.',
    theme: 'Let the word dwell richly',
    description: 'Let Christ’s word shape your wisdom, worship, and life together.',
    art: 'olive',
    path: 'M12 53C23 43 34 31 51 9M24 40C12 40 9 31 10 26c8 1 13 6 14 14Zm11-13C24 26 22 17 24 11c7 3 11 8 11 16Zm1 0c11-1 16-8 16-16-9 2-14 8-16 16ZM23 41c10 2 17-2 20-10-9-1-16 3-20 10Z',
  },
  {
    id: 'JHN.15.7',
    reference: homeFoundationReferences.john,
    text: 'If you abide in Me, and My words abide in you, ask whatever you wish, and it will be done for you.',
    theme: 'Abide in His words',
    description: 'Return to His words and let them remain with you.',
    art: 'vine',
    path: 'M32 17c0-7 5-11 11-11M32 17c-8-7-15-6-20-4 3 8 10 11 20 9m0-5c8-7 15-6 20-4-3 8-10 11-20 9M25 25a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm11 0a5 5 0 1 0 0 10 5 5 0 0 0 0-10ZM20 34a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm11 0a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm11 0a5 5 0 1 0 0 10 5 5 0 0 0 0-10ZM25 43a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm11 0a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z',
  },
  {
    id: 'PSA.119.11',
    reference: homeFoundationReferences.psalm,
    text: 'Your word I have treasured in my heart,\nThat I may not sin against You.',
    theme: 'Keep His word in your heart',
    description: 'Keep Scripture close as you seek to live faithfully.',
    art: 'book',
    path: 'M32 52c-5-7-13-9-25-8V13c12-1 20 1 25 8v31Zm0 0c5-7 13-9 25-8V13c-12-1-20 1-25 8v31ZM13 20c6 0 10 1 14 4M13 27c6 0 10 1 14 4m10-7c4-3 8-4 14-4m-14 11c4-3 8-4 14-4',
  },
] as const

const explore = [
  {
    path: '/my-verses',
    title: 'My Treasures',
    description: 'Save, organize, and revisit meaningful Scripture in your personal collection.',
    action: 'Go to My Treasures',
  },
  {
    path: '/verses',
    title: 'Study Verses',
    description: 'Explore weekly memory verses. Read-and-listen collections are coming soon.',
    action: 'Explore Study Verses',
  },
  {
    path: '/practice',
    title: 'Practice',
    description: 'Build a rhythm of Scripture memory with listening, recall, and practice.',
    action: 'Go to Practice',
  },
  {
    path: '/reference',
    title: 'Reference',
    description: 'Read surrounding chapters and explore the wider context of a verse.',
    action: 'Open Reference',
  },
] as const

function HomeDashboard({ onNavigate, onPlayFoundation, playingFoundationId, featureIcons }: Props) {
  const [slide, setSlide] = useState(0)
  const [focused, setFocused] = useState(false)
  const [reducedMotion] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false)
  const [touchStart, setTouchStart] = useState<number | null>(null)
  useEffect(() => {
    if (reducedMotion || focused) return
    const timer = window.setInterval(() => setSlide((index) => (index + 1) % explore.length), 7000)
    return () => window.clearInterval(timer)
  }, [reducedMotion, focused])

  function moveSlide(step: number) {
    setSlide((index) => (index + step + explore.length) % explore.length)
  }

  return (
    <div className="home-dashboard">
      <section className="home-hero" aria-labelledby="home-hero-title">
        <div className="home-hero-intro">
          <p className="home-kicker">Your Scripture memory companion</p>
          <h1 id="home-hero-title">Welcome to VerseAbide</h1>
          <p>Explore Scripture, save meaningful verses, and practice at your own pace.</p>
        </div>
        <div
          className="home-carousel"
          role="region"
          aria-label="Explore VerseAbide"
          aria-roledescription="carousel"
          onFocus={(event) => setFocused(event.target.matches(':focus-visible'))}
          onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false) }}
          onTouchStart={(event) => setTouchStart(event.touches[0].clientX)}
          onTouchEnd={(event) => {
            if (touchStart === null) return
            const delta = event.changedTouches[0].clientX - touchStart
            setTouchStart(null)
            if (Math.abs(delta) > 50) moveSlide(delta < 0 ? 1 : -1)
          }}
        >
          <div className="home-carousel-row">
            <button type="button" className="home-carousel-arrow" aria-label="Previous feature" onClick={() => moveSlide(-1)}>
              <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m15 6-6 6 6 6" /></svg>
            </button>
            <div className="home-carousel-slides" aria-live={focused || reducedMotion ? 'polite' : 'off'}>
              {explore.map((item, index) => (
                <div className={`home-carousel-slide${index === slide ? '' : ' is-hidden'}`} aria-hidden={index !== slide} key={item.path}>
                  <div className="home-carousel-title">
                    <svg className="home-carousel-icon" aria-hidden="true" viewBox="0 0 24 24"><path d={featureIcons[item.path]} /></svg>
                    <h2>{item.title}</h2>
                  </div>
                  <p>{item.description}</p>
                  <a className="home-primary-link" href={item.path} onClick={(event) => onNavigate(event, item.path)}>
                    {item.action} <span aria-hidden="true">→</span>
                  </a>
                  <div className="home-carousel-dots" role="group" aria-label="Choose a feature">
                    {explore.map((option, optionIndex) => (
                      <button type="button" key={option.path} aria-label={`Show ${option.title}`} aria-current={optionIndex === slide} onClick={() => setSlide(optionIndex)} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <button type="button" className="home-carousel-arrow" aria-label="Next feature" onClick={() => moveSlide(1)}>
              <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" /></svg>
            </button>
          </div>
        </div>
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
                <button className="home-foundation-play" type="button" aria-label={`${playingFoundationId === foundation.id ? 'Pause' : 'Play'} ${foundation.reference} (NASB)`} onClick={() => onPlayFoundation(foundation)}>
                  <span aria-hidden="true">{playingFoundationId === foundation.id ? 'Ⅱ' : '▶'}</span> {playingFoundationId === foundation.id ? 'Pause verse' : 'Read verse'}
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>

      <aside className="home-reference-guide" aria-labelledby="home-reference-title">
        <h3 id="home-reference-title">Read verses in context</h3>
        <p>In the audio player, choose <strong>Go to reference</strong> to open the surrounding chapter. If the verse’s translation is unavailable in Reference, it opens in WEB.</p>
        <p>To reduce API calls, Reference uses free public-domain translations: WEB (default), ASV, KJV, and BSB. For NASB, NLT, NKJV, and other translations, explore <a href="https://www.bible.com/" target="_blank" rel="noopener noreferrer">YouVersion</a>, <a href="https://www.biblegateway.com/" target="_blank" rel="noopener noreferrer">Bible Gateway</a>, <a href="https://www.olivetree.com/" target="_blank" rel="noopener noreferrer">Olive Tree</a>, or <a href="https://biblehub.com/" target="_blank" rel="noopener noreferrer">Bible Hub</a>.</p>
      </aside>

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
