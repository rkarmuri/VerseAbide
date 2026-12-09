# Stage 2 validation results

**Historical snapshot:** At Stage 2, the isolated harness was assessed as not
ready for integration. Kokoro has since been selected and integrated; see
[AI voice implementation and testing](../../README.md) for current status.
The checks below were performed against the isolated built harness in the
integrated Chromium browser, not physical devices or a deployed Vercel
application. No production code, player, dependency manifest, schema or
deployment configuration was changed during those checks.

## 1. Network privacy

- On a fresh local origin, explicit opt-in activation produced one same-origin worker-script GET and 11 same-origin asset GETs. In the observed request metadata, these had empty request bodies and no scripture text, cookies or referrers. This was an isolated harness, not normal application traffic.
- With the verified bundle cached, initialization requested the same-origin worker script. During subsequent Heart and Michael generation and playback, the browser page request/WebSocket listeners observed no HTTP(S) or WebSocket requests; two local `blob:` reads served generated audio. Both audio elements played. This is limited to the observed Chromium instrumentation and window, not proof covering all browser channels, operating-system traffic, or another origin's service worker.
- The worker rejected calls to the five guarded network APIs; `navigator.sendBeacon` was absent in that worker. The code also blocks it if present.
- Separately, the app now uses bundled local Bible data for Reference and the same-origin `/api/esv` route for ESV text/audio; the unused remote FUMS script was removed. The legacy `/api/bible` handler remains in the repository but is not called by the current UI. Vercel Analytics remains mounted; the package uses `/_vercel/insights/script.js` in production and `https://va.vercel-scripts.com/v1/script.debug.js` in development. Actual deployed ESV and analytics payloads were not captured; request metadata and query parameters may contain references or search terms. An attempted locally routed app-shell capture timed out before navigation and is not counted as evidence.

The Vercel app response now sets `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` to support the explicitly requested two-thread mode. The former external FUMS script was removed because current UI paths use local Bible data and ESV only. Verify these headers and ESV audio, analytics, authentication, and any newly added cross-origin resources on a deployed preview before release.

## 2. Offline cold start

After warming the built harness, closing its test tab, taking its browser context offline and opening a fresh tab, navigation failed with `net::ERR_INTERNET_DISCONNECTED`. No offline shell was available. With an already loaded harness and initialized worker, both voices did generate and play offline. A force-closed production application and offline native fallback with absent assets were not verified.

## 3. Service workers

No application service-worker registration was found in the inspected source, and the local harness origin had no registered or controlling service worker. Therefore coexistence with a deployed or previously installed service worker, its updates, range/stream handling and worker-script routing were **not tested**. Existing local Kokoro versioned caches had distinct names; no app-shell cache was present in that browser origin.

## 4. Storage pressure

- Automated tests simulate quota errors, interrupted downloads, cancellation, bad replacements and IndexedDB transaction aborts while retaining the previous verified bundle.
- In Chromium, individually corrupting cached WASM, ONNX model, Heart voice and Misaki bytes produced hash errors during initialization before inference; restoring each original entry recovered the cache. Deleting the Michael voice produced a missing-asset error; restoring it allowed initialization again.
- Retrying activation of the same version while its cache entry was missing returned the missing-asset error instead of re-downloading. No automatic repair or native-fallback switch exists in the experimental harness. Actual browser quota exhaustion, full-cache eviction, and user-facing re-download/fallback recovery were not proven.

## 5. Physical mobile devices

Not executed. Android `adb` and the Xcode `xctrace` utility were unavailable; no physical iOS Safari or Android Chrome session was available. Device models, memory pressure, backgrounding, screen-lock behavior and platform WASM failures are unknown.

## 6. Playback resilience

A three-segment Psalm 23:1–3 passage generated one 657,644-byte WAV in about 23 seconds in this Chromium run. HTML audio playback, pause, seek to 3 seconds and resume were observed. The worker currently synthesizes and accumulates all segments before returning one WAV; there is no bounded-lookahead playback queue, segment skip, job cancellation or native-speech switching controller. Consequently those required resilience cases and overlap/orphan-job guarantees cannot pass as implemented. Heart and Michael generation and playback were observed separately, not as a seamless mid-passage voice switch.

## Validation and scope

- Stage 1 dual type checks and real signed-bundle update: see [STAGE1-GAP-CLOSURE.md](./STAGE1-GAP-CLOSURE.md).
- Final repository tests: 373 passed; lint and production build passed. Coverage was not rerun and thresholds were not changed.
- Stage 3 signing, notices/licensing, ONNX WASM provenance and formal security/release approvals were not executed.
- Changes in this phase were confined to the former combined Kokoro directory: `bundles.ts`, `pointer.ts`, `worker.ts`, `protocol.ts`, `controller.ts`, `network.ts`, `harness.html`, `harness.ts`, `stage1.test.ts`, `controller.test.ts`, `trust.ts`, `signed-test-bundle.json`, `signed-test-update.json`, `SECURITY.md`, `STAGE1-GAP-CLOSURE.md` and `STAGE2-VALIDATION.md`.
