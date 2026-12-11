# ONNX Runtime Web 1.31.1 WASM licensing and attribution audit

**Audit-only report.** This is an evidence inventory, not legal advice or a
redistribution approval. No production code, package manifest, lockfile,
runtime version, Kokoro implementation, or production asset was changed.

The upstream sources examined are pinned to ONNX Runtime commit
`41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496`. The maintainer's response is in
[Microsoft ONNX Runtime Discussion #34446](https://github.com/microsoft/onnxruntime/discussions/34446).

## Executive summary

- **VERIFIED — runtime variant:** the app imports `onnxruntime-web/wasm`, not
  the package root import. It sets `ort.env.wasm.wasmBinary` to the verified
  `vendor/onnx/ort-wasm-simd-threaded.wasm` bytes before session creation.
  The selected file is the non-JSEP SIMD+threads WASM. `wasmPaths` is not
  explicitly configured.
- **VERIFIED — JS entry:** the installed package's default ESM resolution for
  `onnxruntime-web/wasm` is `dist/ort.wasm.bundle.min.mjs`. The
  `dist/ort.wasm.min.mjs` alternative is behind the package-specific
  `onnxruntime-web-use-extern-wasm` export condition; the project does not set
  that condition. The bundled loader's source map lists ORT common/WASM code
  and the generated `ort-wasm-simd-threaded.mjs` source. The explicit
  `wasmBinary` value selects the separately verified WASM bytes rather than a
  default-path/JSEP binary.
- **VERIFIED — upstream release notices:** the official Linux x64 1.31.1
  release archive contains `LICENSE`, `ThirdPartyNotices.txt`, and
  `GIT_COMMIT_ID`. Its notice file is byte-identical to the one at the pinned
  source commit, and its full commit ID matches.
- **PARTIALLY VERIFIED — linked dependencies:** the maintainer identifies
  Abseil, ONNX, protobuf and RE2 as compiled into the browser WASM, with Eigen,
  GSL and SafeInt as header-only dependencies. The cited exact source archives
  match their `cmake/deps.txt` SHA-1 pins. There is no published SBOM, and the
  file-level binary-to-source mapping has not been independently generated.
- **NOT TESTED — complete file-level scan and local rebuild:** ScanCode was not
  installed; no equivalent full file-level scanner completed. Our own
  independent reproduction of the binary and `.mjs` was not run. A maintainer
  reports a byte-identical rebuild, but that is not our reproduction or a
  published build attestation.
- **Recommendation:** retain the complete upstream ThirdPartyNotices file,
  and provide ONNX Runtime's MIT `LICENSE`, Emscripten 4.0.23 `LICENSE`, the
  matching musl `COPYRIGHT`, verified file-level supplemental notices, and
  Eigen's exact source/patch information. Do not describe the resulting
  inventory as complete or cleared until the outstanding scan and release
  review are resolved.

## Actual runtime variant used by VerseAbide

**VERIFIED.**

| Question | Finding |
|---|---|
| Imported package entry | `onnxruntime-web/wasm`, in [`production/worker.ts`](../production/worker.ts#L1). |
| Runtime package version | Root [`package.json`](../../../../package.json#L19) pins `1.31.1`; the installed package and the retained historical package both report `1.31.1`. The root `package-lock.json` records the npm tarball integrity and MIT declaration. |
| API JavaScript loader | Node ESM resolution of `onnxruntime-web/wasm` resolves to `node_modules/onnxruntime-web/dist/ort.wasm.bundle.min.mjs`. The package export maps this as the default ESM entry; the external-loader `ort.wasm.min.mjs` is selected only when the custom `onnxruntime-web-use-extern-wasm` condition is enabled. No such condition is configured in the project. |
| Binary passed to ORT | [`production/worker.ts`](../production/worker.ts#L53-L57) sets `ort.env.wasm.wasmBinary` directly from the verified bundle path `vendor/onnx/ort-wasm-simd-threaded.wasm`. The path is also listed in [`production/integrity.ts`](../production/integrity.ts#L1-L13). |
| Exact WASM | `ort-wasm-simd-threaded.wasm`, size 14,848,852 bytes, SHA-256 `4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d`, as recorded in [`signed-test-bundle.json`](./signed-test-bundle.json). |
| JSEP? | **No.** The source import is `/wasm`, and the provided file is the non-JSEP filename. The package root import has a different default entry and must not be used to infer which binary this implementation loads. |
| Explicit WASM path? | `wasmPaths` is not set by the inspected worker. Instead, the `wasmBinary` option supplies verified bytes directly, taking precedence over the default path lookup. |
| Emscripten companion | The chosen bundled loader source map contains `ort-wasm-simd-threaded.mjs` as generated loader source. The loader bundle creates the pthread worker from its own module URL. No separate `wasmPaths.mjs` override is set. This is distinct from the binary selection above. |

Relevant source evidence:

- [`production/worker.ts`](../production/worker.ts#L1-L4): import.
- [`production/worker.ts`](../production/worker.ts#L53-L57): runtime configuration and session creation.
- [`production/integrity.ts`](../production/integrity.ts#L1-L13): required binary path.
- [`package-lock.json`](../../../../package-lock.json): root dependency version and integrity.
- [`isolated-testing/historical-dependencies/package-lock.json`](./historical-dependencies/package-lock.json#L108-L126): retained isolated 1.31.1 package entries.

## Binary provenance evidence

**PARTIALLY VERIFIED.**

- **VERIFIED — local candidate identity:** the signed test bundle manifest
  records 14,848,852 bytes and SHA-256
  `4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d`.
  The installed historical npm package's
  `dist/ort-wasm-simd-threaded.wasm` hashes to the same value.
- **PARTIALLY VERIFIED — source commit:** the existing project provenance
  record reports the embedded build-info commit as
  `41d4d61f1`; it identifies the full commit
  `41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496`. See
  [`SECURITY.md`](../SECURITY.md#onnx-wasm-provenance-follow-up). This audit
  did not rerun `strings` against the binary.
- **PARTIALLY VERIFIED — external rebuild:** the commenter in Discussion
  #34446 says they rebuilt both `ort-wasm-simd-threaded.wasm` and
  `ort-wasm-simd-threaded.mjs` byte-identically using the release pipeline
  and Emscripten 4.0.23. This is the maintainer's reported reproduction, not
  an official attestation.
- **NOT TESTED — our independent reproduction:** no rebuild was run in this
  audit. No claim is made that our environment reproduced either binary.
- **VERIFIED — attestation gap:** the upstream response says no build
  attestation or SBOM was published for this artifact. A matching hash and
  maintainer-reported rebuild strengthen identity evidence but do not bind the
  npm artifact to a published build attestation.

## Upstream release notice verification

**VERIFIED.**

The official
[`onnxruntime-linux-x64-1.31.1.tgz`](https://github.com/microsoft/onnxruntime/releases/download/v1.31.1/onnxruntime-linux-x64-1.31.1.tgz)
release artifact was downloaded only to inspect the requested release
metadata and notice files. It was not used as, or substituted for, a
production runtime asset.

| Evidence | Result |
|---|---|
| Release archive SHA-256 | `c849e36a1ef3e22d4ff217b9d1ce4a3cf5b9467b975610913ae959ad5b16bdc9`, matching the GitHub release API asset digest. |
| Archive `GIT_COMMIT_ID` | `41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496` (41 bytes including newline). |
| Archive `ThirdPartyNotices.txt` | 338,088 bytes; byte-identical to the raw file at the exact source commit. SHA-256 `143764b952fdb1a7c69ce653bfba74a7744d6a8a573bfb73e235fba356c83de3`. |
| Archive `LICENSE` | 1,073 bytes; byte-identical to the raw file at the exact source commit. SHA-256 `2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c`. |
| Pinned `cmake/deps.txt` | 8,219 bytes; SHA-256 `ff3ae70274f3f4e1c8dec41acde16fffa2b904965e390795f771100b20646c2c`. |

The maintainer's statement that this release archive carries the exact
source-commit notices and commit ID is therefore **verified** for the archive
checked.

## Required licence and attribution files

The statuses below describe evidence and inventory work, not a legal
determination about obligations.

| Status | Material to include or provide | Evidence / qualification |
|---|---|---|
| **VERIFIED** | ONNX Runtime [`LICENSE`](https://github.com/microsoft/onnxruntime/blob/41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496/LICENSE), MIT, copyright Microsoft Corporation. | Exact source-commit file verified; release archive copy has the same SHA-256 above. |
| **VERIFIED** | Complete ONNX Runtime [`ThirdPartyNotices.txt`](https://github.com/microsoft/onnxruntime/blob/41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496/ThirdPartyNotices.txt). | Full 338,088-byte file verified against the official release archive. Keep the whole file as the simple option; do not strip unrelated project notices. |
| **VERIFIED** | Emscripten 4.0.23 [`LICENSE`](https://github.com/emscripten-core/emscripten/blob/7a5d93b50f6a3a35e85a0d2fc9e667b8498e6aed/LICENSE). | Emscripten tag `4.0.23` resolves to commit `7a5d93b50f6a3a35e85a0d2fc9e667b8498e6aed`. File SHA-256 `620a78084fc7ca97c0b5dea9abf891f3ffcadfdbf305276f099c9c4e12fc1d86`. Retain the complete file, including its embedded Node.js and other notices. |
| **VERIFIED** | Emscripten 4.0.23 `system/lib/libc/musl/COPYRIGHT`. | Exact commit path verified. SHA-256 `f9bc4423732350eb0b3f7ed7e91d530298476f8fec0c6c427a1c04ade22655af`. |
| **PARTIALLY VERIFIED** | File-level notices for components compiled into the WASM. | The pinned protobuf archive contains `third_party/utf8_range/LICENSE` (MIT; SHA-256 `02de69b64fc36d9e938f418e52723e42f0b2b226d58a9cb3c8dcbdf7059f5074`). The pinned RE2 archive's `util/rune.cc` includes a Lucent Technologies copyright and licence notice (SHA-256 `81b413e5bc96c1260cab55c8847076d407b84a6533f6916a6638bd59a4b1cbc1`). These are concrete examples, not a complete list. Preserve the relevant full notice text in a supplemental file in addition to the upstream notice file. |
| **PARTIALLY VERIFIED** | Exact Eigen 3.4 source archive and patch information. | See [Eigen source and patch disclosure](#eigen-source-and-patch-disclosure). The exact archive and patch files were verified, but a full file-level scan was not completed. |
| **PARTIALLY VERIFIED** | npm JavaScript loader and sources. | The root source map for `ort.wasm.bundle.min.mjs` lists ONNX Runtime common/WASM sources and generated Emscripten loader source. It does not show third-party source modules in that map. This is not a substitute for a complete licence scan of the shipped application JavaScript or npm dependency graph. |

The npm `onnxruntime-web@1.31.1` package itself has no top-level `LICENSE` or
`ThirdPartyNotices.txt`; this was also recorded in
[`LICENSING-REVIEW.md`](../LICENSING-REVIEW.md). Do not rely on the npm
package contents alone for the complete browser bundle notices.

## File-level notice scan results

**NOT TESTED — complete scanner run.**

- ScanCode was not available (`python3 -m scancode` reported that the module
  is not installed). No other file-level licence scanner was available in the
  environment. No scanner completed over the full pinned source archives.
- **VERIFIED — archive identity spot checks:** these exact source archives
  were downloaded from the URLs in the pinned `cmake/deps.txt`, and each
  archive SHA-1 matched the manifest value:

  | Dependency | Pinned version/source | Verified archive SHA-1 |
  |---|---|---|
  | Abseil | `20250814.0` | `a9eb1d648cbca4d4d788737e971a6a7a63726b07` |
  | Eigen | commit `1d8b82b0740839c0de7f1242a3585e3390ff5f33` | `05b19b49e6fbb91246be711d801160528c135e34` |
  | ONNX | `v1.22.0` | `2b2cd58ac7a26df5371266149e0c76776330cdf1` |
  | Protocol Buffers | `33.6` | `051fee744fcca04dab37eb009d49aa3e9546acda` |
  | RE2 | `2024-07-02` | `646e1728269cde7fcef990bf4a8e87b047882e88` |
  | Microsoft GSL | `v4.2.1` | `1094e3bb7a8af763dcb136ccd676e6e75e614eec` |
  | SafeInt | `3.0.28` | `23f252040ff6cb9f1fd18575b32fa8fb5928daac` |

- **VERIFIED — targeted source inspection:** archive roots contained the
  projects' expected `LICENSE` files; ONNX also has a `NOTICE`, and protobuf
  contains a separate utf8_range MIT licence. The RE2 `util/rune.cc` header
  carries a Lucent notice. These spot checks do not establish complete
  per-file coverage.
- **NOT VERIFIED — completeness:** no statement in this report should be read
  as a complete file-level inventory or complete SBOM. The full upstream
  ThirdPartyNotices file remains the recommended base while the full scan is
  outstanding.

## Eigen source and patch disclosure

**VERIFIED — exact pins and patch files; PARTIALLY VERIFIED — WASM applicability.**

- `cmake/deps.txt` pins Eigen to
  [`eigen-1d8b82b0740839c0de7f1242a3585e3390ff5f33.zip`](https://github.com/eigen-mirror/eigen/archive/1d8b82b0740839c0de7f1242a3585e3390ff5f33/eigen-1d8b82b0740839c0de7f1242a3585e3390ff5f33.zip),
  SHA-1 `05b19b49e6fbb91246be711d801160528c135e34`. The exact archive hash
  was checked and its root `LICENSE` is present. Eigen is identified as
  MPL-2.0 in the upstream notice file.
- [`cmake/external/eigen.cmake`](https://github.com/microsoft/onnxruntime/blob/41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496/cmake/external/eigen.cmake)
  applies both patches to the fetched Eigen source:
  - [`s390x-build.patch`](https://github.com/microsoft/onnxruntime/blob/41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496/cmake/patches/eigen/s390x-build.patch)
    — SHA-256 `6d41f4504f665bc591336c668a1aa16ffc5e0f02fe9c2f9c46c6f5660b54c849`.
  - [`s390x-build-werror.patch`](https://github.com/microsoft/onnxruntime/blob/41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496/cmake/patches/eigen/s390x-build-werror.patch)
    — SHA-256 `a1a7b0ca8382cb00542587b6bc725f59abd59ad5bb491825f7876ad6e344ef0b`.
- Both patch contents target s390x-specific Eigen files. They are applied to
  the fetched source as part of the ONNX Runtime CMake setup, but this audit
  did not compile or independently inspect the exact WASM build tree to
  establish whether any patched code is linked into this WASM.
- **Recommended source information:** preserve the exact archive URL, pinned
  commit and archive SHA-1, the MPL-2.0 license, and both patch files with the
  notice materials. Make the exact patched Eigen source available by a
  documented means if required after legal review; do not treat a pointer to
  the unpatched archive alone as proof that the corresponding source
  obligations have been satisfied.

## Applicable versus unrelated dependencies

**PARTIALLY VERIFIED.** The following mapping follows the maintainer response
and exact pinned dependency manifest; no published build SBOM was found.

| Component | Browser WASM assessment | Evidence / limitations |
|---|---|---|
| Abseil | **PARTIALLY VERIFIED — included** | Maintainer identifies it as compiled into the WASM; exact pinned archive SHA-1 verified. |
| ONNX | **PARTIALLY VERIFIED — included** | Maintainer identifies it as compiled into the WASM; exact pinned archive SHA-1 verified. |
| Protocol Buffers | **PARTIALLY VERIFIED — included** | Maintainer identifies it as compiled into the WASM; exact pinned archive SHA-1 verified. Its archive has a separate utf8_range MIT notice. |
| RE2 | **PARTIALLY VERIFIED — included** | Maintainer identifies it as compiled into the WASM; exact pinned archive SHA-1 verified. `util/rune.cc` has a Lucent notice. |
| Eigen | **PARTIALLY VERIFIED — header-only dependency** | Maintainer identifies it as header-only; exact archive and patches verified. Full file-level/MPL source review remains open. |
| Microsoft GSL | **PARTIALLY VERIFIED — header-only dependency** | Maintainer identifies it as header-only; exact archive SHA-1 verified. |
| SafeInt | **PARTIALLY VERIFIED — header-only dependency** | Maintainer identifies it as header-only; exact archive SHA-1 verified. |
| Emscripten / musl | **PARTIALLY VERIFIED — toolchain/runtime material** | Maintainer identifies generated Emscripten JS and musl-based libc as relevant; exact Emscripten 4.0.23 license and musl copyright files were verified. |
| DNNL, CUTLASS, TensorRT / onnx-TensorRT | **NOT APPLICABLE to this browser WASM, based on maintainer response** | They are other ONNX Runtime project/build components, not identified as part of this WebAssembly build. Their notices remain in the full upstream file; do not remove them from the proposed bundle just to make it shorter. |
| Other projects represented in the full notices | **NOT VERIFIED individually for this WASM** | The complete notice file is project-wide. No complete source-to-binary mapping or SBOM is available in this audit. |

## Missing evidence

- **NOT TESTED:** a successful ScanCode (or equivalent) scan over every exact
  pinned dependency archive and all compiled-in files.
- **NOT TESTED:** our independent reproduction of the exact WASM and
  `ort-wasm-simd-threaded.mjs` at the pinned source commit/toolchain.
- **NOT VERIFIED:** an official attestation or SBOM linking the npm/runtime
  hash, actual build job, full resolved dependency set, generated companion
  files and applicable notices.
- **NOT VERIFIED:** a complete file-level licence mapping for all compiled
  code, including possible nested or file-local notices beyond the two
  verified examples.
- **NOT VERIFIED:** a final distribution package containing these notices
  alongside the actual shipped WASM and JavaScript loader. The existing npm
  package lacks the top-level ONNX Runtime license and notice files.
- **NOT VERIFIED:** whether the final application bundling and delivery
  pipeline preserves the exact expected JS loader/export condition and makes
  the notice bundle discoverable to recipients.

## Recommended notice bundle structure

**PARTIALLY VERIFIED — proposed contents; not yet assembled or legally approved.**

Retain the complete ONNX Runtime ThirdPartyNotices file rather than pruning
entries. A review-ready bundle should include at least:

```text
third-party/onnxruntime/1.31.1/
  LICENSE
  ThirdPartyNotices.txt
  emscripten/4.0.23/
    LICENSE
    system/lib/libc/musl/COPYRIGHT
  supplemental-file-notices/
    protobuf-utf8-range-MIT.txt
    re2-rune-cc-Lucent-notice.txt
  eigen/
    source-reference.txt
    s390x-build.patch
    s390x-build-werror.patch
    MPL-2.0-source-availability.txt
```

The file names above describe the intended bundle structure, not files created
by this audit. The supplemental notices must be copied from verified source
texts without alteration and checked against the eventual distribution.
`source-reference.txt` should identify the exact Eigen archive URL, pinned
commit and SHA-1, and where the exact patched source can be obtained. Include
the complete upstream notice file even though some of its entries are not
applicable to this browser target.

## Remaining release risks

- **PARTIALLY VERIFIED:** the evidence ties the candidate hash to an npm
  package and an embedded source-commit string; it does not provide an official
  build attestation or our own reproducible build.
- **NOT TESTED:** complete file-level notice scan and final notice bundle
  integration.
- **NOT VERIFIED:** recipient-accessible source for patched Eigen and final
  source-availability mechanism.
- **NOT VERIFIED:** legal assessment of the eventual distribution, notice
  placement, and any source availability obligations. This report makes no
  legal conclusion and does not clear the bundle for distribution.
