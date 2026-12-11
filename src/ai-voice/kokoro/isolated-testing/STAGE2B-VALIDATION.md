# Stage 2B validation

**Status: Kokoro selected and integrated; signed bundle hosted in Blob.** The Settings UI supports explicit bundle download with byte progress, local preparation and removal, Kokoro/native selection, playback controls and native fallback. The production build selects `kokoro-20261209-v1`; its Blob files and deployed-preview rewrite have been checked. Signing-key backup, custody and recovery planning remain open. Test manifests use the separate test-only Stage 2 identity.

## Deployed preview and integrated iPhone check

The Vercel preview downloaded and verified the signed bundle through the app-origin Blob rewrite. Electron/Chromium prepared the model with two threads and played generated audio for both voices; this was not an acoustic assessment. The tester then reported successful download and preparation, Heart and Michael playback, ESV reference followed by narration, pause/resume and screen lock on an iPhone 14 Pro (iOS version reported as 27.2.1). The tester clarified that a 2–3 second gap after the reference occurred with both Kokoro voices for manually added translations and weekly verses, not ESV. Kokoro now combines the reference with the beginning of the verse in its first bounded synthesis segment. On the iPhone preview, the tester reported a 3–4 second wait before the reference with both voices for manually added and weekly verses, and no long pause after the reference for the tested weekly verse, Philippians 1:20 NASB. These are uninstrumented observations, not measurements. Longer passages may still buffer between segments. Android, additional devices, acoustic repeatability, memory pressure and longer sessions remain untested.

Vercel Authentication had to be temporarily disabled for the preview tests: Kokoro's manifest and asset requests intentionally omit credentials, so protected previews redirect them to sign-in. Authentication was restored afterward and an unauthenticated request returned HTTP 302. This limitation affects testing with Vercel-protected previews; it is not evidence that a public production deployment was tested.

For the later playlist-preparation preview, the tester reported that the next verse played immediately without delays. After changing to Michael, the first verse initially took about 10 seconds; the subsequent settings-preparation change was reported as looking good, without a recorded timing. These are uninstrumented observations on one iPhone and do not establish an immediate start in all cases. Preview authentication was disabled again for testing; on 2026-12-10 an unauthenticated request to the preview root returned HTTP 200. Restore protection if the preview should not remain publicly accessible.

On 2026-12-10, the complete suite passed **446 tests** across 20 files, and lint and the production build passed. Vite reported a chunk-size warning. These are local checks and do not establish production deployment readiness by themselves.

An encrypted local signing-key image was reopened and verified against the original. An independent backup and a complete signing-key recovery exercise have not been verified.

On 2026-12-09, all 11 release inputs were checked against their recorded sizes and hashes before packaging. The locally prepared `kokoro-20261209-v1` manifest signature and all bundled paths, sizes and hashes were verified against the pinned public key. A local production-build preview served the manifest and model; in Electron/Chromium, Settings downloaded and verified the bundle, prepared it with one thread and played generated audio for both Heart and Michael. This was not an acoustic assessment, deployed preview or physical-device test. The complete test suite passed 415 tests on rerun, and lint and build passed; an unrelated folder-storage test failed on the preceding run.

The real 127,033,846-byte local asset set matched its recorded source manifest and was packaged into a temporary signed bundle; its signature, 11 asset hashes, sizes and immutable paths verified, and the temporary output was removed. After moving the runtime to its current source directory, the packager again signed the real asset set, all 11 output hashes, sizes and paths were checked, and the device harness build succeeded. The focused app, audio storage and Kokoro suites passed **261 tests**, with lint and the production build passing. Tests cover streamed byte progress and removal of Kokoro caches without deleting unrelated caches. Those checks were local; subsequent deployed-preview and physical-device observations are recorded above. Playback speed is user-selectable from 0.75× to 1.5×.

## Acceptance evidence

| Gate | Result and evidence |
| --- | --- |
| Streaming | **PASS, desktop experiment.** Integrated VS Code Electron/Chromium (`Chrome/150.0.7871.250`, Electron `43.8.13`) played the first segment of the 16-verse Psalm 91 sample before the passage finished. TTFA, measured from the play request to the audio `playing` event, was **9,066 ms**; the passage completed in approximately **148 s**. A short Psalm 23:1 run measured **4,824 ms**; a two-segment offline run measured **3,312 ms**. These measurements exceed the 1–3 s investigative target and are not mobile results. |
| Queue | **PASS in automated tests; observed desktop run stayed within the limit.** The player requests at most one segment at a time and holds at most two ready segments. Tests fill the queue, verify backpressure, then resume after playback consumes a segment. The 16-verse run observed a maximum ready queue of 0 because synthesis did not get ahead in that run; this is not evidence that every device can keep up without gaps. URLs for completed or invalidated segments are revoked. |
| Cancellation | **PARTIAL.** Automated tests exercise pause, stop, jump, voice switch, late stale replies and native handoff. In Chromium, pause retained a ready segment; resume, jump to segment 3 and Heart-to-Michael switching played; native handoff left the audio element paused with no source while `speechSynthesis.speaking` was true. The controller serializes requests and discards stale results. A currently running ONNX call cannot be forcibly interrupted: after stop or a switch it may continue until it yields, and the next job waits. Actual acoustic non-overlap and background behavior require device testing. |
| Cache repair | **PASS for tested cases.** Chromium detected a deleted Michael asset, then explicitly re-downloaded all 11 assets into a distinct repair cache and atomically reactivated the same version; the earlier verified version remained. Switching away and back reused both verified caches with zero asset requests. Automated tests cover same-size hash corruption, missing assets, corrupt manifests, eviction, failed downloads, quota errors, aborted transactions, retries and version collisions. Actual device quota exhaustion was not tested. |
| Offline | **PARTIAL.** With the built page and explicitly prepared worker already loaded online, Chromium initialized the verified cached bundle and completed two segments while its browser context was offline. The worker script must be available before going offline unless a separately approved app shell supplies it. **NOT TESTED (PWA shell out of scope)**: offline cold-start application-shell launch and native fallback from a cold offline launch. |
| Mobile | **PARTIAL.** A tester later confirmed that both voices played on iPhone Safari without tapping Resume after the first-play follow-up. Device and browser versions and the other mobile checks were not recorded. Physical Android Chrome remains **NOT TESTED (physical device unavailable)**. Android `adb` and Xcode `xctrace` were unavailable in the automated environment. |
| Memory | **PARTIAL.** The 16-segment desktop run completed without a tab crash and queue tests establish bounded retained audio URLs. Main-page Chromium `performance.memory.usedJSHeapSize` samples ranged approximately 3.82–4.45 MB, but exclude worker/WASM/native memory and are not a peak-memory measurement. No physical-device memory stability or long-duration growth claim is established. |

The full repository suite passed **405 tests** across 19 files with Vitest 4.1.12. Lint and production build passed. The root production dependency audit reports **0 vulnerabilities**; the full development dependency tree still has four high findings in legacy prototype dependencies. The latest coverage run passed the then-current 398 tests but failed the existing global 95% thresholds: **88.03% statements, 82.83% branches, 91.69% functions and 90.67% lines**. Its configured include list does not measure the Kokoro runtime. No coverage thresholds were changed.

## Integrated local app check

On 2026-12-09, a production app build configured with the local-only
`local-preview-v1` bundle was served on loopback with COOP/COEP headers. The
bundle was signed using the candidate release key and contains the actual
127,033,846-byte asset set. In VS Code's Electron/Chromium
(`Chrome/150.0.7871.250`, Electron `43.8.13`), the Settings UI downloaded and
verified the bundle, initialized the engine with two threads, and selected
Kokoro. For a manually entered short passage, both Heart and Michael produced
`blob:` audio that reached playback; this was not an acoustic quality test.
The confirmed removal action completed, and a subsequent playback request
reported that Kokoro was unavailable and switched to device speech.

This was a loopback-only static server, not a deployed Vercel preview: ESV
API/audio, Analytics, deployed headers and routes, phone behavior and live
asset hosting were not tested. The local bundle version is not a production
release or a published immutable asset. The server was stopped after testing.

After the spoken-reference change, a separate local app build was tested with
the same signed bundle in Electron/Chromium. Instrumentation observed
`Psalm 23 verse 1.` as the actual generation request for both Heart and
Michael, and generated audio reached playback. The displayed reference
remained `Psalm 23:1`. This confirms the text sent to Kokoro, not how it
sounds on every device; an acoustic assessment remains necessary.

## iPhone first-play follow-up

A tester reported that Heart and Michael sounded good in iPhone Safari. Before this follow-up, the first synthesized segment was blocked until **Resume** was tapped; subsequent segments continued. Device model and browser version were not recorded, and this does not establish the remaining physical-device gates.

The experimental player now starts a short silent WAV on the same audio element during the **Play passage** tap, before synthesis. Only actual segment playback counts toward TTFA. If the browser rejects playback, the player retains the generated audio and prompts for **Resume**. Automated playback/controller tests pass, including priming rejection and stale rejection cases. On retest, the tester reported that both voices played without tapping Resume. This is not proof of compatibility on other iOS versions or devices.

The tester also reported that pause/resume, segment skip, voice switching, screen lock and backgrounding worked, and native speech handoff worked without overlap. Buffering lasted 2–3 seconds during playback. These are tester observations, not instrumented timing or a total-memory measurement; the device model, iOS version, passage completion and repeatability were not recorded.

## Buffering investigation

The player synthesizes one segment at a time while the current segment plays, holding at most two ready segments. If the next segment is not ready when playback ends, the player waits. The earlier desktop run had a maximum ready queue of zero; this is a plausible explanation for the iPhone gaps, not a confirmed cause. The harness event log now records each segment's synthesis elapsed time and WAV duration without recording the verse text. Compare these with the timestamped buffering state, then test on the physical phone before changing synthesis or queue behavior. Timings include worker messaging and WAV generation; they do not separately measure media decoding or device memory.

In a subsequent physical iPhone Safari run shared by the tester, Heart completed all 16 segments. TTFA was 8,229 ms; segment synthesis totaled 141.59 seconds for 90.47 seconds of WAV audio, approximately 1.56 times real-time. Each segment took longer to synthesize than its own audio duration. The ready queue stayed empty until the last segment, and the logged wait for segments 2–15 ranged from about 0.5 to 5.5 seconds before the audio was assigned. These measurements support inference throughput falling behind playback as a cause of the gaps; they do not isolate model inference from phonemization or other worker overhead. Increasing queue capacity alone cannot correct a sustained throughput deficit, and larger initial buffering would delay playback. Device model and iOS version were not provided; Michael was not timed in this run.

For the next diagnostic run, the worker measures phonemization, ONNX session execution and WAV encoding separately with its monotonic clock. The harness logs those timings alongside end-to-end synthesis and audio duration; it does not log the passage text. Other work, including tensor preparation, worker messaging and audio playback, remains outside those three measurements. This instrumentation does not change the ONNX single-thread configuration or establish a performance improvement.

In the tester's 16-segment Heart profiling run, total end-to-end synthesis was 137.893 seconds; ONNX session execution accounted for 136.613 seconds (about 99.1%), phonemization 0.154 seconds, and WAV encoding 0.095 seconds. TTFA was 8,193 ms. The tester described buffering as very little; the log nevertheless shows waits between segments. The page was hidden during part of the run, which may affect timing. This is one iPhone, one voice and one passage, with the device and iOS version unspecified. The evidence identifies ONNX execution as the dominant measured cost, not a proven optimization or a result for Michael or other devices.

## Two-thread benchmark

The isolated preview adds COOP and COEP headers and allows choosing one thread (default) or two. Two-thread initialization requires cross-origin isolation and SharedArrayBuffer; it reports an error if ONNX Runtime falls back to one thread. A successful initialization logs the requested and effective count. Stop playback before reinitializing. A fresh worker is used and the prior inference worker is retained if initialization fails. Two-thread initialization has a 30-second ONNX startup timeout.

On the local integrated Chromium browser, the two-thread harness initialized and synthesized a short Heart segment; the final run reported 1,372 ms initialization and 1,760 ms ONNX inference for 2.02 seconds of audio. After stopping and reinitializing with one thread, the same short segment took 3,206 ms ONNX inference. These single desktop runs are not a controlled benchmark and do not establish iPhone speed, long-passage stability or acoustic quality. The page, worker script and model fixture responses had both isolation headers. Automated tests cover missing isolation, missing SharedArrayBuffer and ONNX's single-thread fallback. The pthread's additional execution context and script load do not have a complete network audit; see [SECURITY.md](../SECURITY.md).

In a subsequent iPhone Safari run, the tester reported no audible buffering. The log shows requested and effective threads of 2, all 16 Heart segments completed, and no buffering state after playback began. Initialization took 1,436 ms and TTFA was 5,045 ms. Summed segment synthesis was 86.149 seconds for 90.47 seconds of audio; ONNX accounted for 83.886 seconds. The ready queue reached two segments. Compared with the earlier one-thread profiling run, TTFA decreased from 8,193 ms (about 38%), summed synthesis from 137.893 seconds (about 38%), and ONNX execution from 136.613 seconds (about 39%). This is an encouraging single-run comparison, not a controlled benchmark: the prior run was partly hidden, visibility during the new run was not recorded, and device model and iOS version were not provided.

The tester then ran the same Heart passage at one thread. All 16 segments completed: TTFA was 8,204 ms, summed synthesis 140.256 seconds for 90.47 seconds of audio, and ONNX execution 137.955 seconds. The log shows buffering transitions at segments 2–15; the queue reached one ready segment at segment 16. The page was hidden for about 23 seconds during the run, so visibility differed and may affect the comparison. The earlier two-thread run was about 38.6% lower in summed synthesis time and 38.5% lower in TTFA, but these individual runs do not establish repeatability or causality.

In a two-thread Michael iPhone run, all 16 segments completed. Initialization was 1,236 ms, TTFA was 5,778 ms, and summed synthesis was 103.526 seconds for 102.61 seconds of audio, including 102.260 seconds of ONNX execution. The log shows a brief buffering state before segment 2 (approximately 136 ms until synthesis finished), and the ready queue later reached two. Audible buffering and page visibility were not reported. This single run is not evidence of performance on other devices or a comparison with Michael at one thread.

The tester subsequently reported that pause/resume, skipping, voice switching, and locking the screen and returning to Safari all looked good with two threads. This is a manual observation without a separate event log, device model, iOS version, memory measurements or repeatability evidence.

For further iPhone comparisons, restart the isolated preview after rebuilding it so the headers take effect, reload the page, select **2 (experimental)**, and initialize. Confirm the page reports isolation and SharedArrayBuffer as true and logs requested and effective threads as 2. If initialization fails, record the error rather than interpreting it as a two-thread measurement. Play the default Heart passage to completion with Safari visible where possible and share the log, TTFA and buffering observations. Note the device and OS version. A fresh one-thread run under the same conditions would provide a fairer comparison.

## Existing privacy and licensing evidence

The isolated Chromium capture in [STAGE2-VALIDATION.md](./STAGE2-VALIDATION.md) observed no HTTP(S) or WebSocket requests during generation, but did not cover all browser channels, operating-system traffic, or a controlling service worker. It is not a complete privacy approval. The signed asset identity and source findings support the candidate's provenance, but do not settle all redistribution rights or prove the ONNX WASM build. In particular, Misaki tagger training inputs, Kokoro voice/training-data permissions, actual WASM build inputs and applicable notices remain subject to qualified review. See the [licensing and redistribution review](../LICENSING-REVIEW.md); production signing and explicit release approval remain separate gates.

### Two-thread local traffic check

Using headless Chrome 158 on the Mac, a fresh browser context and a loopback-only HTTP preview with cross-origin isolation, a DevTools Protocol capture attached to the page, the inference worker and its `em-pthread` worker. An independent test worker's loopback fetch appeared in the capture as a positive control for worker request instrumentation. The harness origin had no controlling service worker. The capture covered DevTools HTTP(S), WebSocket and WebTransport events during explicit bundle activation, two-thread initialization and one short generated passage per voice. A page-level request interceptor blocked nonlocal requests; this modifies page behavior and did not intercept worker requests. Test input was a short public-domain verse, not user data.

Activation produced 11 loopback asset GETs and one worker-script GET; initialization produced two loopback worker-script GETs, including the pthread's script load. The captured request metadata showed no request bodies. During Heart and Michael generation and playback, the capture saw two local `blob:` audio reads and one loopback favicon GET, but no nonlocal HTTP(S), WebSocket or WebTransport events from the observed page or workers. Both voices synthesized and playback ended successfully. The main inference worker synchronously rejected calls to `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource` and `WebTransport` after initialization. The pthread target was attached for network events, but interactive evaluation of its network guards did not complete while it was running and is not counted as a pass.

In a separate follow-up using headless Chrome 158, a DevTools breakpoint paused the actual `em-pthread` worker immediately after the five network guards were installed. Calls to `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource` and `WebTransport` each synchronously threw the expected network-disabled error. `navigator.sendBeacon` was absent in this worker, so its guarded behavior was not tested. After the debugger resumed the worker, two-thread initialization completed and a short Heart passage synthesized and played to completion. The breakpoint and calls were diagnostic interventions; they do not prove the guards remain unchanged throughout the worker's lifetime.

This is limited evidence from one desktop browser and short passages, not a comprehensive traffic audit or an iPhone Safari test. It does not cover every browser API, OS-level traffic, a compromised origin, a controlling service worker, other devices, or production analytics and Bible API traffic. No claim of complete network isolation follows from these checks.

## Run the physical-device harness

1. Use a private local network and a **test-only HTTPS certificate** trusted by the phone, with a subject alternative name matching the local hostname or IP. Do not use a production signing key or expose this server publicly. iOS requires the test CA to be installed and explicitly trusted; Android must also trust the issuer. The desktop and phone must reach the same local origin.
2. The signed fixtures expect the previously verified 11 model, voice, Misaki and WASM files under a local fixture root, with the paths from their manifests. In this session the existing fixture root is the `public` directory of `files/kokoro-misaki-isolated` in the session workspace. The assets total **127,033,846 bytes (121.15 MiB)** before protocol overhead. They are not included in this repository. Do not download models from a CDN or upload passages.
3. From the VerseAbide project root, set these paths to your own local files, then build and start the isolated HTTPS preview:

   ```sh
   export KOKORO_FIXTURE_DIR="/path/to/verified/fixture/public"
   export KOKORO_HARNESS_OUT="/path/to/temporary/stage2b-build"
   export KOKORO_TLS_CERT="/path/to/test-only-cert.pem"
   export KOKORO_TLS_KEY="/path/to/test-only-key.pem"
   ./node_modules/.bin/vite build --config src/ai-voice/kokoro/isolated-testing/device.vite.config.mjs
   ./node_modules/.bin/vite preview --config src/ai-voice/kokoro/isolated-testing/device.vite.config.mjs
   ```

   The preview listens on port `18768` on local interfaces. Restrict access to a trusted network and stop it after testing. For this setup check, a temporary localhost-only certificate served both the harness and a fixture over HTTPS; the phone certificate and real devices were not tested. Install the root project dependencies before building; the harness imports the production runtime and uses its root dependencies.
4. Open `https://<certificate-host>:18768/src/ai-voice/kokoro/isolated-testing/harness.html` on the phone. Record device model, OS and browser version in the notes box. Click **Download or repair bundle** once, then **Initialize** and record initialization time. Download is opt-in. If the device lacks Web Locks, secure-context APIs, WebAssembly or speech synthesis, record the displayed failure.
5. Leave the default 16-verse passage selected. Click **Play passage** and copy the displayed TTFA, segment progression, ready-queue maximum, buffering observations and event log. The log includes per-segment synthesis time and audio duration; it does not include passage text. Note audible gaps and pronunciation; do not infer quality from generated bytes.
6. During playback, pause, wait for queued synthesis, resume, use next/previous and jump, change Heart to Michael and back, and hand off to native speech. Record whether old audio stops, whether voices overlap, whether the UI recovers and whether the browser blocks autoplay. Stop after the test. An in-flight ONNX call may finish after stop but its result must not play.
7. Test backgrounding and screen lock: note when audio stops/resumes, whether a tab is discarded, and any WebKit/Blink errors. Use the platform's remote inspector where available for worker/WASM memory and record observed peak, measurement method and limitations. The harness event log remains local; copy it and the notes manually.
8. For the limited offline test, while online click **Prepare worker for offline initialization**, then disconnect the device, click **Initialize**, and play multiple segments. Restore connectivity afterward. Do not interpret this as an offline cold-start/PWA test. Repeat independently on physical iOS Safari and physical Android Chrome, documenting results and failures.

## Remaining release boundaries

The earlier Stage 2B harness checks did not include production integration; the app integration and limited preview checks were performed later, as described above. Additional device and long-session checks, broader traffic validation, licensing/notices, ONNX binary provenance and signing-key custody and recovery remain open. A PWA shell is outside the current app's offline support.
