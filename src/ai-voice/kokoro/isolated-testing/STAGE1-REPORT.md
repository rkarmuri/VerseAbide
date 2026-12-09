# Stage 1 review

**Historical snapshot:** This report describes the isolated Stage 1 state, not
the current app. Kokoro is now selected and integrated; see
[AI voice implementation and testing](../../README.md) for current status.

## Inspection and conflicts

- The native player is implemented in `src/App.tsx` and has no import of this module. The production build manifest and built JavaScript contain no experimental runtime entry or identifiers. The player and existing production dependency manifests were not changed.
- At the time, the production dependency graph contained ONNX Web `1.22.0-dev.20250409-89f8206ba4` and no Misaki. The isolated experiment had its own exact `misaki-js@0.2.0` and `onnxruntime-web@1.31.1` manifest and lockfile, without overrides. For current setup see [SECURITY.md](../SECURITY.md).
- The root TypeScript project scans `src`. The local ONNX declaration mirrors the package's re-export so that the production type-check also works when this isolated installation is absent. In that case it resolves types from the existing root dependency graph; install the isolated package to check this module against its intended runtime types.
- There was no existing manifest-signing key. The user selected a test-only identity. The fixture's signing private key was discarded, so new manifests cannot be signed with it. This is not a production release key.

## Stage 1 result

The worker verifies the signed manifest after its own script starts, verifies all required asset lengths and hashes, stages downloads on explicit request, and activates only a verified version using an IndexedDB transaction. It retains the previous bundle and detects missing or corrupt cached files. ONNX uses `proxy = false`, `numThreads = 1`, and verified WASM/model/voice/data snapshots. Initialization permanently disables the worker's common network APIs; a new worker is needed for another download.

The test harness is not a production screen. No large model or voice assets are included in this repository. No production player, production dependency manifest, existing user data or deployment was changed.

## Validation

- Full repository test suite: **370 passed**. Focused Stage 1 cases cover valid/modified signatures, wrong-size and hash-mismatched assets, same-origin restrictions, interrupted downloads, quota errors, IndexedDB transaction abort, immutable version collision, cached corruption/eviction and native playback when worker construction fails.
- Full lint and production build passed. Existing coverage thresholds were not changed; coverage was not measured in this stage. The production build still reports its existing large-chunk warning.
- The separately built experimental worker activated the signed test bundle and, with the integrated Chromium browser context offline after the page loaded, initialized and generated Heart (140,444 bytes) and Michael (168,044 bytes). This is not a physical Chrome or Safari test, nor an offline cold-start test of the application shell.
- The isolated npm audit reported zero findings; this is not a complete binary or supply-chain audit.

## Review blockers

The test-only key and ONNX WASM build provenance are not production-ready. No experimental service worker is installed. Disabling common worker network APIs and a successful offline test do not establish a comprehensive network sandbox or prove zero outbound traffic across every browser, application script and existing service worker. Validate actual application/worker/service-worker traffic and the separate API/analytics paths before any integration. Physical-device, storage-pressure, legal/notice and production-signing reviews remain open. Automatic native fallback switching is intentionally not implemented; native speech remains independent because the player does not import this module.

At the end of Stage 1, the instruction was to stop for review before Stage 2
or deployment. Subsequent Stage 2 work and app integration are documented
separately.
