# Stage 1 gap closure

**Historical snapshot:** These checks predate the current Kokoro app
integration; see [AI voice implementation and testing](../../README.md).

## Type checks

The commands below record the original layout and are historical; the runtime and tests have since moved into `production/` and `isolated-testing/`.

Commands were run from the project root using Node `20.19.3` and the existing root TypeScript compiler.

1. With isolated dependencies installed, exclude the fallback ONNX declaration from the explicit input:

   ```sh
   node node_modules/typescript/bin/tsc --ignoreConfig --noEmit --target ES2020 --module ESNext --moduleResolution bundler --lib ES2020,DOM,DOM.Iterable --strict --skipLibCheck src/ai-voice/kokoro/worker.ts src/ai-voice/kokoro/misaki-js.d.ts --traceResolution
   ```

   Exit 0, no TypeScript errors. Resolution selected the isolated `onnxruntime-web/types.d.ts@1.31.1`, isolated `onnxruntime-common/dist/esm/index.d.ts@1.31.1` and `misaki-js/src/index.js@0.2.0`. Misaki ships JavaScript with JSDoc rather than TypeScript declarations: the input includes the local declaration for its used API, whose signature was compared with the package's `src/index.js`. This does not constitute a complete type-check of Misaki's implementation.

2. With the isolated `src/ai-voice/kokoro/node_modules` temporarily moved out and restored immediately afterward:

   ```sh
   node node_modules/typescript/bin/tsc --noEmit -p tsconfig.app.json
   ```

   Output: `root tsc exit: 0`; no TypeScript errors. The isolated dependencies were restored and the root check also passed with them present.

## Lifecycle and failure checks

The harness controller retains its initialized inference worker while a fresh download worker handles each explicit activation request. Cancellation is cooperative so staging cleanup can finish; an activation already committed cannot be cancelled retroactively. Reinitialization uses a fresh inference worker and replaces the old one only on success.

In integrated Chromium, the worker initialized `stage1-test-v1`, rejected `fetch`, generated Heart audio (140,444 bytes), and stayed alive while a fresh worker reactivated the already-cached signed fixture. The fresh worker exited, and the original inference worker generated Heart audio again. `XMLHttpRequest`, `WebSocket`, `EventSource` and `WebTransport` were also observed blocked; `navigator.sendBeacon` was absent in that worker.

Automated tests cover a transient interrupted download followed by retry, mid-download cancellation, a hash-invalid replacement, quota failure and aborted activation, with the old verified bundle retained. Controller tests use simulated worker replies to check fresh-worker separation, cancellation, retry and uninterrupted inference-worker ownership. Full suite: **373 passed**; lint and the production build passed. No coverage run was performed.

After the original key blocker was reported, the user approved a replacement **test-only** identity. Two manifests were signed after verifying all 11 local asset hashes; the private key was discarded. In integrated Chromium, the first signed version downloaded all 11 assets and initialized. The locked worker generated Heart audio. A fresh worker then downloaded all 11 assets for the second version and activated it; IndexedDB reported `stage2-test-v2` and both versioned caches remained. The original worker generated Heart audio again. Explicit reinitialization retired the old worker, initialized version 2 and generated Michael audio (168,044 bytes). The two versions contain identical model bytes; this validates versioned update mechanics, not a model change.

On another fresh local origin, a three-segment recording continued playing during the 11-asset download and activation of version 2: playback advanced from 0.04 to 1.47 seconds and remained unpaused.

No production integration, automatic download or deployment was performed
during these Stage 1 checks.
