# AI voice implementation and testing

## Selected Kokoro implementation

The app imports the Stage 2B streaming runtime in
[kokoro/production/](./kokoro/production/). This is the code used by the app.
Its worker, signed-bundle verification, playback controller and app adapter
are the same implementation exercised by [isolated tests and the device
harness](./kokoro/isolated-testing/). Those tests import the production code;
they are not an alternative production implementation.
The signed bundle's existing `/experimental/kokoro-tts/<version>/` URL is a
delivery contract, not the location of the source code.

Kokoro is selected for the app. The production build selects the signed
`kokoro-20261209-v1` bundle, hosted in Vercel Blob; the app-origin rewrite
was verified in a deployed preview. Users explicitly download and
prepare it, then choose Heart or Michael; device speech remains the default
and fallback.

Once Kokoro is prepared, VerseAbide can generate the start of the selected
text-to-speech treasure or featured weekly verse ahead of playback while the
app is visible and idle. Heart is prepared first; if Michael is selected, it is
prepared afterward. In a weekly album the app prepares the first matching verse,
or a verse the user focuses or points to. Up to three generated starts are kept
in memory for the session, not stored as recordings. Preparation uses device
processing and battery; a verse played before its selected voice is ready can
still have an initial wait.
When Settings is opened from My Treasures or Weekly Verses, preparation of the
selected verse can continue there, including after changing the voice.

During Kokoro playlist playback, the player also prepares the next verse when
the current verse no longer needs the inference worker. Short verses, rapid
skips, or slower devices may not leave enough time to finish preparation.

## Test evidence and repeatability

- [Stage 2B validation](./kokoro/isolated-testing/STAGE2B-VALIDATION.md): desktop and physical
  iPhone observations, performance limitations, local checks and device-harness
  instructions. The integrated preview was tested on iPhone; Android and
  broader device and long-session checks remain incomplete.
- [Stage 2 validation](./kokoro/isolated-testing/STAGE2-VALIDATION.md),
  [Stage 1 report](./kokoro/isolated-testing/STAGE1-REPORT.md), and
  [Stage 1 gap closure](./kokoro/isolated-testing/STAGE1-GAP-CLOSURE.md): earlier evidence.
- The `*.test.ts` and `*.test.tsx` files in `isolated-testing/` are executed
  by `npm test`. The `harness.*`, `device.vite.config.mjs`, signed test
  fixtures, and historical dependency manifest/lockfile document the
  experiment; they do not provide release assets or a release signing key.
  The current harness uses the root project's dependencies.
- [Security](./kokoro/SECURITY.md) and
  [licensing review](./kokoro/LICENSING-REVIEW.md) describe the trust boundary,
  evidence, unresolved provenance and distribution risks.

The harness requires externally stored verified model files and a test-only
HTTPS certificate; neither is included in Git. Its fixture signing key is not
the release signing key. Keep all private keys and generated model bundles out
of Git. Follow the packaging and preview instructions in the project README
and validation report.

## Earlier experiments

- [Kokoro feasibility prototype](../../prototype/kokoro/) and
  [prototype worker](../kokoro-prototype/) tested an earlier browser path.
- [Legacy Kokoro service experiment](../kokoro-legacy-experiment/) is not the
  selected app runtime.
- [AI TTS evaluation](../../AI-TTS-EVALUATION.md) records candidate comparisons
  and historical findings. Legacy prototype dependencies are development-only
  but still have unresolved audit findings during a full install.

Before any push or deployment, review the entire change set, notify the owner
about the AI voice work, validate the deployed preview and physical-device
integration, establish signing-key custody, and record the release owner's
decision on the remaining risks and notices. This inventory is not release
approval or legal clearance.
