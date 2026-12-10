# Kokoro licensing and redistribution review

**Status: research summary, not legal advice or a redistribution approval.** Kokoro is selected and integrated as an optional local voice, and the signed bundle is hosted in a public Blob store. Unresolved training-data and licensing questions are documented as release risks rather than the primary reason to stop engineering work. The product decision and public hosting do not constitute legal clearance. The findings below remain open and must be represented accurately in release documentation.

## Exact candidate reviewed

The Stage 2B signed test bundle contains the quantized Kokoro ONNX model, `af_heart` and `am_michael` voice vectors, the English Misaki JS data (spaCy tokenizer rules, tagger, US lexicons, BART configuration and weights), and `onnxruntime-web@1.31.1`'s threaded WASM. The hashes and asset list are in [signed-test-bundle.json](./isolated-testing/signed-test-bundle.json). This review is scoped to those assets and their declared upstreams; it is not an exhaustive dependency or binary SBOM.

## Findings

| Component | Available evidence | Open issue / release action |
| --- | --- | --- |
| Kokoro model and converted ONNX weights | The original [`hexgrad/Kokoro-82M` model card](https://huggingface.co/hexgrad/Kokoro-82M/blob/f3ff3571791e39611d31c381e3a41a3af07b4987/README.md) declares Apache-2.0 weights. The pinned [`onnx-community` conversion card](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/blob/1939ad2a8e416c0acfeecc08a694d14ef25f2231/README.md) also declares Apache-2.0. These declarations are evidence for the published model files, not a legal opinion about every component or downstream use. | Retain applicable license, copyright and attribution notices, identify the quantized/converted model and modifications, and have counsel review the exact distribution and use. Conversion/reproducibility and the complete dependency notices remain separate provenance gates. |
| Training-data disclosure | The original model card describes a few hundred hours of audio, including synthetic audio, and identifies CC BY Koniwa and SIWIS material in a table. It says the listed recordings were added to training after v0.19. | The card is not a complete dataset manifest, proof of permissions for every source, or a full chain of title for synthetic training audio. Obtain the data/source-specific rights and attribution analysis from the model publisher; counsel should assess implications for this use and distribution. |
| Heart and Michael voice vectors | The pinned [`VOICES.md`](https://huggingface.co/hexgrad/Kokoro-82M/blob/f3ff3571791e39611d31c381e3a41a3af07b4987/VOICES.md) identifies `af_heart` as American female and `am_michael` as American male, with quality/training-duration grades and short hashes. It does not identify a speaker, source recording, consent/release, or vector-specific license for these two voices. The converted model card lists the voice assets but does not add that missing provenance. | Do not infer identity, consent, or voice/personality/publicity rights from the Apache model-card declaration. Request written confirmation of source, consent/rights, permitted commercial use and redistribution for these exact vectors. Have counsel assess applicable voice/personality rights in target jurisdictions. |
| Misaki JS English implementation and data | The installed `misaki-js@0.2.0` package declares Apache-2.0 and ships `NOTICE` and `THIRD_PARTY_NOTICES.md`. The notice attributes the English G2P port and US lexicons to Apache-2.0 Misaki; BART fallback weights/configuration to an Apache-2.0 Hugging Face model; exported spaCy tokenizer rules to MIT spaCy; and the package's tagger to Apache-2.0. | Preserve the package license, notices, attribution and change notices for distributed source/object form. Confirm that the exact files and any combined bundle are covered by these notices and include the corresponding upstream notices in the eventual product. |
| Misaki tagger training corpus | The package notice and [`train-tagger.mjs`](https://github.com/CrealikaCom/misaki/blob/77b3faf88db8938089e4860adf46f9dad413541c/scripts/train-tagger.mjs) say the tagger reproduces spaCy labels on Project Gutenberg text. The script accepts an external JSONL training file; the npm package does not provide a complete per-work corpus manifest or a reproducible training corpus. | “Project Gutenberg” alone does not establish the rights, public-domain status or provenance of every training item in every territory. Obtain the exact corpus inventory, sources, jurisdictional rights analysis and reproducible export/training evidence. |
| eSpeak NG / GPL | The package's [`THIRD_PARTY_NOTICES.md`](https://github.com/CrealikaCom/misaki/blob/77b3faf88db8938089e4860adf46f9dad413541c/THIRD_PARTY_NOTICES.md) states that no eSpeak NG or other GPL code is part of `misaki-js`; it identifies GPL packages only in an evaluation script that is not shipped. The Stage 2B English path uses this JS package and does not bundle eSpeak executable code or dictionaries. | On current evidence, do not classify this English bundle as containing eSpeak/GPL code. Recheck if the phonemizer, languages, build inputs or data package change. This does not resolve rights in Kokoro's training data or synthesized voice identities. |
| ONNX Runtime Web and WASM | `onnxruntime-web@1.31.1` declares MIT. The npm tarball's registry signatures and lockfile integrity were verified, and its WASM matches the test bundle. A [commenter reports a byte-identical rebuild](https://github.com/microsoft/onnxruntime/discussions/34446#discussioncomment-20271117); this has not been reproduced locally. Upstream ONNX Runtime publishes an MIT license and `ThirdPartyNotices.txt`. | The installed npm package does not contain a top-level `LICENSE` or `ThirdPartyNotices.txt`; this does not prove that no notices are required. The actual WASM-linked dependency inventory, official build attestation and exact notice mapping are unresolved. Obtain the complete release notices/SBOM and include required attributions before redistribution. See [`SECURITY.md`](./SECURITY.md#onnx-wasm-provenance-follow-up). |

## Notice preparation inventory

**Draft only; not a distribution-ready notices package.** The current app build
does not contain these AI-voice license and notice files. Links below identify
available source material for assembling and reviewing the notices; linking to
them here is not a determination that distribution obligations are satisfied.

- **Kokoro model:** The [original model card](https://huggingface.co/hexgrad/Kokoro-82M/blob/f3ff3571791e39611d31c381e3a41a3af07b4987/README.md)
  and [ONNX conversion card](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/blob/1939ad2a8e416c0acfeecc08a694d14ef25f2231/README.md)
  declare Apache-2.0. Identify the exact model and conversion in the final
  notices and verify the applicable license and any change and attribution
  notices. A `LICENSE` file at the original model revision was not found.
- **Misaki JS 0.2.0:** Its published [license](https://unpkg.com/misaki-js@0.2.0/LICENSE),
  [NOTICE](https://unpkg.com/misaki-js@0.2.0/NOTICE), and
  [third-party notices](https://unpkg.com/misaki-js@0.2.0/THIRD_PARTY_NOTICES.md)
  identify the port, its changes and the bundled data. Its English tokenizer
  includes material identified under the [spaCy MIT license](https://unpkg.com/misaki-js@0.2.0/licenses/spacy.txt).
  Preserve the applicable full texts and notices in the eventual distribution.
- **ONNX Runtime Web 1.31.1:** The upstream release's
  [MIT license](https://github.com/microsoft/onnxruntime/blob/41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496/LICENSE)
  and [third-party notices](https://github.com/microsoft/onnxruntime/blob/41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496/ThirdPartyNotices.txt)
  are available. The upstream notice file covers more than the verified Web
  WASM dependency inventory; confirm which notices apply to the exact binary.

### ONNX Runtime attribution and dependency references

The optional voice feature uses ONNX Runtime Web 1.31.1, copyright Microsoft
Corporation, under the [MIT license](https://github.com/microsoft/onnxruntime/blob/41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496/LICENSE).
Its WASM embeds commit `41d4d61f1`; the corresponding source revision includes
the upstream [third-party notices](https://github.com/microsoft/onnxruntime/blob/41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496/ThirdPartyNotices.txt).

The [discussion response](https://github.com/microsoft/onnxruntime/discussions/34446#discussioncomment-20271117)
reports that Abseil, ONNX, Protocol Buffers and RE2 are compiled into its
matching WASM rebuild, with header-only dependencies including Eigen, Microsoft
GSL and SafeInt. The [dependency manifest at the embedded revision](https://github.com/microsoft/onnxruntime/blob/41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496/cmake/deps.txt)
lists their source revisions. The upstream third-party notice file contains
entries for Abseil, ONNX, Protocol Buffers, RE2, Eigen and SafeInt; review
GSL and all other applicable dependencies against their own license files and
the complete release build, rather than treating this list as an SBOM.

The discussion reports a matching rebuild, not an official attestation or
published SBOM. The references above do not supply the full license texts in
the app or establish that all distribution obligations have been satisfied.

Before public release, assemble and serve the applicable full license and notice
texts, check the exact files and dependencies in the release build and signed
bundle, and obtain the missing provenance and rights evidence described below.
The inventory is limited to the AI voice and is not an app-wide license audit.

### Draft attribution for review

The following is a starting point for the product's notices, not a substitute
for the full license texts, upstream notices or a review of the distributed
files:

- The optional voice feature uses a quantized ONNX conversion of
  [Kokoro-82M v1.0](https://huggingface.co/hexgrad/Kokoro-82M/tree/f3ff3571791e39611d31c381e3a41a3af07b4987),
  from the [ONNX conversion repository](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/tree/1939ad2a8e416c0acfeecc08a694d14ef25f2231).
  Both model cards declare Apache-2.0. The original model card identifies
  [Koniwa](https://github.com/koniwa/koniwa) (CC BY 3.0) and
  [SIWIS](https://datashare.ed.ac.uk/handle/10283/2353) (CC BY 4.0) as
  training data; consult its attribution section and verify applicable
  requirements before distribution.
- English phonemization uses [misaki-js 0.2.0](https://github.com/CrealikaCom/misaki-js),
  copyright 2026 Crealika, an Apache-2.0 JavaScript port of Misaki by hexgrad.
  Its published NOTICE describes changes and its third-party notices identify
  the lexicons, BART fallback, tokenizer and tagger.
- The tokenizer uses spaCy-derived material identified in the package as MIT
  licensed, with copyright attributed to ExplosionAI GmbH, spaCy GmbH and
  Matthew Honnibal. Preserve the full published spaCy license text.
- Inference uses [ONNX Runtime Web 1.31.1](https://github.com/microsoft/onnxruntime/tree/41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496),
  copyright Microsoft Corporation, under MIT. Preserve the full upstream MIT
  license and determine which upstream third-party notices apply to the WASM.

The referenced texts are not bundled in the app by this draft. Their inclusion
and the unresolved rights questions above still need to be addressed.

## Current risk posture and evidence needed

- **Engineering direction:** use the integrated optional, explicitly downloaded, local-inference design with native TTS fallback. Continue release-readiness work without treating the training-data questions alone as a categorical stop.
- **Release risk:** the available Apache/MIT declarations and model-card statements are useful evidence, but they do not establish provenance or consent for the selected voice vectors, complete training-data rights, obligations for the full compiled runtime, or a complete notices package. Preserve these as unresolved risks; do not describe them as settled or imply that the user’s direction is a legal opinion.
- Request from the relevant publishers: model and voice dataset manifests; source-recording licenses/releases and permission scope for vector creation, commercial use and redistribution; documentation for synthetic training inputs; precise CC BY material attribution requirements; exact tagger corpus inventory; and the ONNX WASM build/SBOM/notices tied to the shipped digest.
- Before public distribution, record the release owner’s explicit decision on these risks, include all notices supported by the available evidence, and seek qualified counsel review when feasible against the planned product, monetization, jurisdictions and distribution model. This review itself does not approve distribution.

The review cannot verify upstream claims independently where source manifests or rights documentation are not published. No inference about an individual speaker's identity or consent is made here.
