# VerseAbide AI TTS evaluation

**Research date:** 2026-12-07  
**Current decision:** Kokoro has been selected and integrated as an optional
local voice, with device speech as the default and fallback. The selected
implementation and remaining release work are described in
[AI voice implementation and testing](./src/ai-voice/README.md).

This report preserves the original candidate research and test observations;
it is not a security guarantee or a record of production deployment. The
comparisons refer to the specific versions and configurations tested.

## Summary comparison

Sizes use decimal MB. A model file is not a complete first-use download: voice,
phonemizer, runtime and application assets may also be needed.

| Criteria | Kokoro 82M | Phonon 31M | Kitten 2 Nano | Kitten 0.8 Nano + WebGPU | Piper LJSpeech medium |
| --- | --- | --- | --- | --- | --- |
| License | Model and `kokoro-js`: Apache 2.0; third-party terms apply | 31M weights/default voice: Apache 2.0; runtime: MIT OR Apache 2.0 | Model, voice packs and bundled G2P: Apache 2.0; browser frontend not selected | Model: Apache 2.0; **published** browser package 0.1.1: MIT; eSpeak-derived material needs review | Dataset is public domain; explicit weight grant needs verification; browser wrapper metadata says MIT; phonemizer obligations need review |
| Model size | Tested q8 ONNX: 92.36 MB; tested complete Phase A asset set: 115.05 MB | Tested cached model/config/voice/metadata: 65.05 MB, plus roughly 5.1 MB WASM and JS | English int8 ONNX: 17.36 MB; int4: 8.83 MB; English voices: 5.22 MB; G2P/runtime extra | ONNX: 24.37 MB; voice pack: 3.28 MB; runtime/phonemizer extra | ONNX: 63.53 MB; config and runtime/phonemizer extra |
| Security | Production dependency audit: 0 findings; full development tree: 4 high findings remain in legacy prototype dependencies | npm audit clean; Rust advisory matches in shipped notices, applicability to WASM not established | ONNX Runtime Web 1.31.1 npm graph: 0 findings; compiled components and the missing browser frontend not audited | Package 0.1.1 plus phonemizer 1.2.1: npm audit 0 findings; bundled/native components and provenance not independently audited | Wrapper 1.0.5 plus ONNX Runtime Web 1.31.1: npm audit 0 findings; external phonemizer and compiled components not audited |
| Maintenance | Model and package are older; `kokoro-js` 1.2.1 last modified 2025-05 | Runtime release 0.8.1 on 2026-12-04 | KittenML repository active; model revision last modified 2026-11-18 | Community runtime repository active in 2026; npm 0.1.1 last modified 2026-03-22 | Official Piper release 1.9.0 on 2026-12-03; selected community wrapper repository last pushed 2024-08 and its npm release was modified 2026-08 |
| Chrome | Headless Chrome 158 prototype generated audio | VS Code Electron Chromium 150 generated audio; standalone Chrome not separately verified | Model-specific browser execution untested | Maintainer claims Chrome 113+ with WebGPU; not independently tested | ONNX Runtime Web supports WASM in Chrome; this wrapper/voice combination untested |
| Safari | User confirmed audible prototype and Phase A service playback | User reported the prototype works well in Safari | Model-specific browser execution untested | Maintainer claims Safari 26+ with WebGPU; not independently tested; older Safari lacks this path | ONNX Runtime Web supports WASM in Safari; this wrapper/voice combination untested |
| Offline | Model/voice cache-only generation tested with remote worker requests blocked; app shell still served locally; Safari network isolation unverified | Cached model and generation tested with external requests blocked in Electron, local server still required; Safari offline untested | Possible with a self-hosted/cached complete frontend, not demonstrated | Maintainer claims cached operation; full restart with all assets offline untested | Wrapper documents OPFS model cache and configurable local WASM; full offline startup untested |
| Voice quality | User previously reported Safari prototype sounded much better than the system voice; not a controlled comparison of the three passages | Three passages generated; user said Safari worked well, but did not provide passage-by-passage quality ratings | Not listened to | Not listened to | Not listened to |
| Recommendation | **Selected and integrated** as an optional local voice; bundle and rewrite tested on a deployed preview | **NO-GO** | **Research only**; potential POC after frontend/security review | **Research only**; conditional POC after license/security review | **Research only**; lower-priority POC only after rights and wrapper review |

Model file sizes above are the published Hugging Face object sizes or measured
cached assets, not measurements of end-to-end network transfer for the new
candidates. Their actual total downloads, peak memory and first-load times have
not been measured.

## Completed evaluation: Kokoro 82M

- [Official model and license](https://huggingface.co/hexgrad/Kokoro-82M),
  [official source](https://github.com/hexgrad/kokoro), and
  [`kokoro-js` package](https://www.npmjs.com/package/kokoro-js). The model
  card identifies Apache 2.0 weights and describes training data including
  CC BY material; preserve applicable attribution and investigate each voice
  asset's provenance before redistribution.
- Evaluated browser path: `kokoro-js@1.2.1` ->
  `@huggingface/transformers@3.5.1` -> ONNX Runtime Web plus phonemizer.
  The npm install tree also includes `sharp` and `onnxruntime-node` -> `tar`;
  browser mappings omit those native modules from browser inference but do
  not stop npm from installing them in the build environment.
- An earlier 2026-12-04 audit snapshot found **12 affected packages** in the
  full installation: 3 critical, 4 high and 5 moderate. After moving the
  prototype-only packages to development dependencies, upgrading Vitest, and
  applying available nonbreaking fixes, the current production-only audit
  reports **0 vulnerabilities**. The full development tree still reports **4
  high findings** in the legacy `kokoro-js` / Transformers prototype chain,
  `sharp`, and `tar`; these packages remain installed for legacy prototype
  source and are not part of the production dependency set. This reduces
  shipped runtime exposure but does not make the build/CI installation clean.
  The advisories are not proof of an exploitable browser path.
- Kokoro is integrated as an optional, explicitly downloaded local voice with
  device speech fallback. A production bundle version is configured and the
  bundle is hosted in Blob and tested on a deployed preview and an iPhone.
  Broader device checks, signing-key custody and release-risk decisions remain
  outstanding; this evaluation is not legal clearance.
- The prototype generated Heart and Michael in Chromium; the user confirmed
  audible Safari playback and cache reuse in the Phase A harness. Full
  offline application launch and Safari network isolation were not verified.
- The legacy `kokoro-js` prototype path is not the selected integration. Its
  unresolved development dependencies should not be mistaken for an audited
  runtime or ignored when assessing build/CI exposure. The selected Stage 2B
  path and its remaining validation are documented in
  [AI voice testing](./src/ai-voice/README.md).

## Completed evaluation: Phonon 31M

- [Official model](https://huggingface.co/gradium/phonon-31m-en),
  [runtime](https://github.com/gradium-ai/xn-ptts), and
  [voice catalog](https://huggingface.co/gradium/phonon-voices). Phonon 31M
  is from Gradium, not Google AI Edge. The model card licenses its weights,
  tokenizer and default voice under Apache 2.0; the separate catalog is marked
  Apache 2.0. The runtime is MIT OR Apache 2.0 and ships third-party notices.
- `phonon-tts@0.8.1` has no npm transitive dependencies. Its npm audit on
  2026-12-07 returned zero findings, but its WASM incorporates Rust crates.
  An OSV check of 141 unique crate/version pairs extracted from the package's
  notice inventory returned:
  - `serde_json@1.0.149`: [RUSTSEC-2026-0649](https://rustsec.org/advisories/RUSTSEC-2026-0649.html)
    and [RUSTSEC-2026-0650](https://rustsec.org/advisories/RUSTSEC-2026-0650.html),
    fixed in 1.0.157.
  - `crossbeam-epoch@0.9.18`: [RUSTSEC-2026-0204](https://rustsec.org/advisories/RUSTSEC-2026-0204.html),
    fixed in 0.9.20.
  - `memmap2@0.9.10`: [RUSTSEC-2026-0186](https://rustsec.org/advisories/RUSTSEC-2026-0186.html),
    an unsoundness advisory fixed in 0.9.11.
  - `paste@1.0.15`: [RUSTSEC-2024-0436](https://rustsec.org/advisories/RUSTSEC-2024-0436.html),
    an unmaintained-package notice, not an exploit finding.
- Those are version matches against the shipped inventory, not proof that the
  affected functions are reachable or exploitable in the published WASM.
  Rust standard library, build tools and exact binary provenance were not
  independently audited; the advisories above did not provide CVSS scores.
- The isolated CPU/WASM prototype generated the three requested passages in
  Electron Chromium. Pause/resume and cached model generation with external
  requests blocked worked there. The user reported it worked well in Safari;
  that does not establish Safari offline behavior.
- **Reconsider only if** an updated published runtime fixes the applicable
  dependencies or a documented binary/feature-level review establishes their
  non-applicability, followed by independent advisory, provenance, privacy,
  Chrome/Safari, offline and listening reviews.

## Alternative research

The following is a **research-priority shortlist**, not a ranking of models
that have passed the requirements. None is approved for production. A future
proof of concept requires separate approval and must stay isolated.

### 1. Kitten TTS 2 Nano: investigate an ONNX/WASM frontend

- [Model card](https://huggingface.co/KittenML/kitten-tts-2-nano),
  [official repository](https://github.com/KittenML/KittenTTS), and
  [small-model documentation](https://github.com/KittenML/KittenTTS/blob/main/docs/kitten-tts-2-tiny.md).
  The model card explicitly licenses models, voice packs and bundled G2P files
  under Apache 2.0. Dataset provenance and individual voice consent are not
  established by that license statement.
- Published English int8 ONNX is **17,364,795 bytes**, int4 is **8,832,023
  bytes**, and the English voice pack is **5,224,846 bytes**. The official
  English frontend also describes a 3,418,388-byte lexicon and a 3,011,692-byte
  G2P model, as well as a downloaded spaCy component. The exact assets needed
  by a future browser frontend are unknown; these are not total downloads.
- The official example is Python/ONNX, not a demonstrated browser frontend.
  A browser implementation would need compatible model operators, voice-pack
  reading, normalization and G2P, without sending text to a service.
  [ONNX Runtime Web](https://onnxruntime.ai/docs/get-started/with-javascript/web.html)
  documents WASM support in Chrome and Safari, but that does not establish
  compatibility with this graph or frontend. WebGPU is not assumed to be a
  Safari fallback.
- A lockfile-only audit of `onnxruntime-web@1.31.1` resolved 18 npm packages
  and returned **0 npm findings** on 2026-12-07. It does not cover the compiled
  C/C++/WASM dependency graph or a yet-unselected phonemizer/frontend.
- **POC candidate only after** a browser-compatible frontend and auditable
  build are identified, model/voice rights checked, and compiled components
  reviewed. The voice quality, browser and offline criteria remain untested.

### 2. Kitten TTS 0.8 Nano: community WebGPU runtime

- [Official model card](https://huggingface.co/KittenML/kitten-tts-nano-0.8-int8)
  and [community browser runtime](https://github.com/svenflow/kitten-tts-webgpu).
  The official model repository declares Apache 2.0; it does not separately
  explain the voice embeddings' or training datasets' provenance in its card.
- The exact published `kitten-tts-webgpu@0.1.1` package and its
  [source revision](https://github.com/svenflow/kitten-tts-webgpu/tree/1e65d24b54ef9f5538b130c41ce0185abdccf630)
  state MIT; the current repository's license has since changed to Apache
  2.0. Do not treat either statement as resolving all bundled material.
  The runtime credits GPL-3.0 eSpeak-derived dictionary/rules and uses the
  `phonemizer` dependency with an eSpeak WASM path. Have qualified counsel
  review redistribution and the actual published bundle.
- The pinned source references the **24,369,971-byte** ONNX file and
  **3,278,902-byte** voice pack at mutable `main` URLs. Together they are
  **27,648,873 bytes**, before JavaScript, phonemizer and other assets; pin and
  verify the assets before any POC.
- Lockfile-only npm audit of `kitten-tts-webgpu@0.1.1` and
  `phonemizer@1.2.1`: **0 npm findings**, two packages. This does not inspect
  embedded WASM, eSpeak components, compiled libraries or model data. The
  source's "no WASM inference" claim does not mean there is no WASM
  phonemizer. Its maintainer claims Chrome 113+ and Safari 26+ with WebGPU,
  cached offline use and 500-character guidance; none was independently
  verified here. No CPU fallback is documented.
- **Conditional POC candidate**, after the license and compiled-component
  review. The strict Safari/WebGPU requirement, dependency transparency,
  runtime provenance and pronunciation need particular attention.

### 3. Piper: public-domain LJSpeech voice with a browser wrapper

- [Piper source](https://github.com/OHF-Voice/piper1-gpl),
  [LJSpeech medium card](https://huggingface.co/rhasspy/piper-voices/blob/main/en/en_US/ljspeech/medium/MODEL_CARD),
  and [community web wrapper](https://github.com/mintplex-labs/piper-tts-web).
  The voice was trained from scratch on the public-domain LJSpeech dataset;
  the model file is **63,531,379 bytes** plus its **4,972-byte** config.
  This is not a complete download measurement.
- Piper's official [licensing guidance](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/LICENSING.md)
  states the current engine is GPL-3.0-or-later and makes **no independent
  license grant over voice weights**. Dataset rights are not by themselves a
  verified grant over the model. Review the exact trainer grant and
  redistribution obligations. In particular, the wrapper's documented
  default `en_US-hfc_female-medium` uses non-commercial recordings; do not
  use it as a commercial default. Other voices, including lessac-derived
  voices, require their own provenance checks.
- Published wrapper `@mintplex-labs/piper-tts-web@1.0.5` declares MIT and
  `onnxruntime-web` as a peer; it is not the official GPL Piper engine. Its
  source references external ONNX and Piper phonemizer WASM/data URLs and
  describes configurable local paths. The selected wrapper fetches a separate
  Hugging Face mirror, so confirm the exact voice, revision, hashes, model
  card, phonemizer license, compatibility and source of all assets rather than
  assuming they match the official repository.
- A lockfile-only audit of that wrapper with `onnxruntime-web@1.31.1`
  resolved 19 npm packages and returned **0 npm findings** on 2026-12-07.
  External WASM/data, ONNX Runtime's compiled dependencies, and wrapper build
  dependencies are outside that audit. The wrapper's old source and
  peer/runtime compatibility are additional risks.
- **Lower-priority conditional POC** only if model rights, phonemizer terms,
  compatible maintained browser runtime and binary dependency inventory are
  resolved. Chrome/Safari and offline behavior for the selected combination
  remain unverified.

### Excluded: Supertonic 3

[Supertonic 3](https://huggingface.co/supertone-oss-archive/supertonic-3)
has OpenRAIL-M model terms with use restrictions and an MIT example runtime.
The [official source](https://github.com/supertone-inc/supertonic) is archived:
the maintainers say development, support and security patches have ended.
The four published ONNX graphs total **398,075,273 bytes** before voices and
runtime. Its browser example uses ONNX Runtime Web, but this exact combination,
voice/dataset rights, npm tree and compiled components were not independently
audited. This does not satisfy the maintenance or preferred size criteria;
it is **not recommended for a POC**.

## Voice evaluation still required

No new candidate was synthesized or listened to in this research-only phase.
The prior Kokoro listening test used a different passage; the Phonon Safari
report does not provide detailed ratings. Therefore no claim can be made that
any candidate correctly pronounces the requested passages or provides peaceful
narration.

For each candidate and voice, use the same authorized or public-domain text
for **Psalm 23:1-4**, **John 15:7**, and **Colossians 3:16**, with the same
playback settings. Have listeners score accuracy/omissions, pronunciation,
naturalness, punctuation pauses, clarity and peacefulness. The three passages
do not adequately exercise biblical proper names; add a separate agreed
name-pronunciation set. Record failures and device/browser/voice details.

## Gate before any production reconsideration

1. Select exact model, voices, frontend and runtime versions; verify all
   licenses, voice rights, training provenance and required notices.
2. Obtain or build a complete component inventory, including transitive npm,
   compiled C/C++/Rust/WASM, phonemizers and build tools. Independently check
   current advisories, versions, applicability and package/build provenance.
   No unresolved critical or high findings; investigate other advisories too.
3. Use a separately approved isolated POC, not the production app. Pin and
   integrity-check every asset; measure complete first-use transfer, peak
   memory, load and generation time.
4. Verify actual Chrome and Safari versions/devices, graceful native-TTS
   fallback, play/pause, cancellation and repeated generation.
5. Block all external requests after caching and test a fresh offline launch,
   cache eviction, quota and recovery. Confirm private text never leaves the
   device, including worker, frontend and telemetry paths.
6. Complete the listening comparison above and obtain explicit approval before
   considering any integration. Preserve native TTS regardless of outcome.

## Audit methodology and limitations

New npm graphs were resolved with `npm install --package-lock-only
--ignore-scripts --no-audit` in separate session directories, then checked
with `npm audit`; no candidate packages were installed in the app. A clean
npm result is not a complete supply-chain audit, a compiled-binary audit, or
proof of safety. No Cargo audit, binary SBOM, new model download, browser
execution or human listening was performed for the new candidates. Published
sizes and browser claims are cited above and must be measured independently.
