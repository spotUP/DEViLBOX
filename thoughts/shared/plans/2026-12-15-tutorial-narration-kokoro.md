---
date: 2026-12-15
topic: Tutorial narration with Kokoro-82M, rendered at build time
status: plan (no code yet)
owner-decision: Kokoro-82M (Apache-2.0) narration, rendered at build time to small Opus clips, shipped as static files; no model in the browser
---

# Tutorial narration with Kokoro-82M

## 0. Finish line (whole plan)

The guided tour speaks every non-DECtalk step with a Kokoro clip loaded from
`public/tour/narration/`, falls back to DECtalk per step when a clip is missing,
stale or undecodable, and the render script re-renders only steps whose text
changed. Interactive steps (wait for the user) are a separate later phase.

## 1. How narration works today

There is ONE tour, and it already pre-renders, with DECtalk (WebAssembly, in a worker).

- Engine: `src/engine/tour/TourEngine.ts`
  - DECtalk worker `/dectalk/DECtalk.worker.js`, `getWorker()` at :22-36, `synthesizeWav(text, voice, rate)` at :38-44 returns WAV bytes.
  - `PHONEME_MAP` + `phonemize()` at :52-104: spelled-out forms for acronyms (DEViLBOX, HVSC, TB-303, MIDI ...) plus DECtalk-only fixes ("myuzik", "instr ument").
  - Defaults: `DEFAULT_VOICE = 0` (Paul), `DEFAULT_RATE = 220` wpm, `DEFAULT_POST_DELAY = 1000` at :112-114.
  - `start()` :136: `Tone.start()`, then builds the speech FX chain (gain -> dry + convolver reverb + feedback delay, all into Tone.Destination's input so the VJ analyser drives the Kraftwerk head mouth) at :159-199.
  - Pre-render loop :201-221: for every `TOUR_SCRIPT` step, `synthesizeWav` -> `decodeAudioData` -> `preRendered[]` (`{ step, buffer | null, duration }`); progress goes to `store.setPreRendering(true, (i+1)/n)`. A failed step gets `buffer: null` (silent step, subtitle still shown).
  - Playback `playAllSteps()` :364-422: per step `setStep(...)` (subtitle + spotlight), head on/off, `await step.action()`, 300 ms settle, `waitIfPaused()`, duck music, `playBuffer(buffer)` :425, unduck, `postDelay`. Fully linear and timed.
- Step data (single source): `src/engine/tour/tourScript.ts`
  - `TourStep` interface :12-27 (`id`, `narration`, `action?`, `postDelay?`, `voice?`, `rate?`, `spotlight?`, `showHead?`).
  - `export const TOUR_SCRIPT: TourStep[]` :537. 81 steps, all `narration` values are single-quoted string literals; 634 words / 3,716 characters in total (counted with a regex over the file; roughly 4-5 minutes of speech).
  - The file imports `useUIStore` and `useSpeechActivityStore` (:9-10) and holds `action` closures, so it cannot be imported cleanly from Node.
  - DECtalk-referential steps, which must stay DECtalk: `speech-meta` :1317 ("this voice? DECtalk ... Stephen Hawking"), `speech-betty` :1323 (`voice: 1`), `speech-harry` :1330 (`voice: 2`), `speech-paul-back` :1337 (`voice: 0`). Further `showHead: true` steps at :1352, :1358 (Kraftwerk head act).
- Store: `src/stores/useTourStore.ts` - `isPreRendering`, `preRenderProgress` (:22-23), `setPreRendering` (:34).
- Overlay: `src/components/tour/TourOverlay.tsx` :199-203 shows "Preparing tour narration... N%" while `isPreRendering`.
- Entry points: `NavBar.tsx` :72-74 (`getTourEngine().start()`), `App.tsx` :619-621 (stop on exit).

## 2. Build-time render script

- **Location:** `tools/render-tour-narration.ts`, run with `nice -n 19 npx tsx tools/render-tour-narration.ts` (same convention as the other `tools/*.ts` checkers). Add a `## Commands` row in `CLAUDE.md`: "Render tour narration (Kokoro, resumable; `--only <stepId>`, `--force`)".
- **Reading step text (single source, no app refactor):** parse `src/engine/tour/tourScript.ts` with the TypeScript compiler API (`typescript` is already a devDependency), find the `TOUR_SCRIPT` array literal, and read `id`, `narration`, `voice`, plus the new `narrator` field from each object literal. Any `narration` that is not a plain string literal is a hard error naming the step id (today all 81 are literals). Importing the module in Node is rejected because of the store imports and closures.
- **Which steps:** every step with non-empty narration and no `narrator: 'dectalk'`. New optional field on `TourStep`: `narrator?: 'kokoro' | 'dectalk'` (default `'kokoro'`). Set `'dectalk'` on the four `speech-*` steps; the `showHead` steps are an owner decision (D3).
- **Pronunciation:** move the acronym rows of `PHONEME_MAP` (DEViLBOX, Modland, HVSC, TB-303, TR-808/909, DX7, NKS, BPM, VJ, DJ, EQ, FX, CC ...) into a pure module `src/engine/tour/spokenForms.ts` imported by both `TourEngine` (DECtalk) and the script, so one table feeds both narrators. The DECtalk-only respellings ("myuzik", "instr ument", "comma door") stay in `TourEngine.ts`. Only add Kokoro-specific respellings after listening; do not pre-guess them.
- **Voice:** one narrator voice for the whole tour, owner pick (D1). Candidates from the Kokoro-82M v1.0 voice list: `af_heart` (American female, the model card's top-graded voice, recommended), `af_bella`, `bf_emma` (British female), `am_michael` / `bm_george` (male, lower graded). Speed 1.0 to start; the current DECtalk pace is 220 wpm, so try 1.1 if it drags.
- **Output format:** mono, Kokoro's native 24 kHz, encoded with ffmpeg (`/opt/homebrew/bin/ffmpeg` has `libopus`) as Opus in WebM: `-c:a libopus -b:a 32k -application voip -ac 1`. WebM rather than Ogg because Safari decodes Opus-in-WebM through `decodeAudioData` on more versions than Opus-in-Ogg (unverified per Safari version; the runtime fallback covers a decode failure). Expected size: ~4-5 min at 32 kbit/s, about 1-1.2 MB for all clips.
- **File naming and resumability:** `public/tour/narration/<hash16>.webm`, `hash16` = first 16 hex chars of SHA-256 over `model file name + dtype + voice + speed + spokenText` (spokenText = narration after `spokenForms`). Changed text, voice or model gives a new hash and a new render; an existing file is skipped. A manifest `public/tour/narration/manifest.json` maps `stepId -> { file, text, durationSec }` and is rewritten each run; clips no longer referenced are listed and deleted by the script only with `--prune` (owner's machine, explicit). `--only <stepId>` re-renders one step, `--force` ignores existing files.
- **Commit or generate in CI:** recommend COMMIT the clips (D4). Reasons: ~1 MB total and only changed clips churn; CI then needs no 90-330 MB model download or onnxruntime on every deploy; the voice heard locally is the voice shipped. CI only verifies: a small check (part of the script, `--check`) that fails if any Kokoro step's manifest `text` differs from `tourScript.ts`, so a text edit without a re-render is caught instead of silently falling back.
- **CPU render time (estimate, not measured):** Kokoro-82M fp32 on onnxruntime CPU is typically several times faster than real time on an Apple Silicon laptop, so the whole tour (~4-5 min of audio) should take roughly 1-2 minutes on the owner's Mac; a 4-vCPU GitHub `ubuntu-latest` runner would be about 2-3x slower plus the model download. Measure on the first run (phase P1) and replace these numbers.
- **Measured 2026-12-15 (P1, commit 03fa95f0c8):** `kokoro-js` 1.2.1 with `onnxruntime-node` 1.21.0: the prebuilt darwin-arm64 binary loads and runs on Node v26.13.1 (no build from source). `af_heart.bin` ships inside the `kokoro-js` package (`node_modules/kokoro-js/voices/`), so only config.json, tokenizer.json, tokenizer_config.json and onnx/model.onnx (325,532,232 bytes) were downloaded, by hand, into `tools/.cache/kokoro/`. One step (`welcome`, 3.8 s of audio): 4.0 s inside the script including model load, 9.1 s wall with tsx start; clip 15,267 bytes (~32 kbit/s as planned). Kokoro steps: 57 of 81 (20 steps have empty narration, 4 are DECtalk). Full-tour render time and total size: pending (render queued in buildq; result `/private/tmp/claude-501/s/530334445417/scratchpad/kokoro-render.rc`, log `.rc.log`).

## 3. Runtime

- `TourEngine.start()` fetches `/tour/narration/manifest.json` once (missing file = empty manifest).
- Pre-render loop (:201-221) per step: if `narrator !== 'dectalk'` and the manifest entry exists and `entry.text === step.narration`, `fetch(entry.file)` -> `decodeAudioData`; otherwise, or on any fetch/decode error, the existing `synthesizeWav` DECtalk path. The DECtalk worker is then only spun up when a step actually needs it.
- Playback is unchanged: the decoded clip is an `AudioBuffer` like today, goes through the same `playBuffer` -> gain -> reverb/delay -> Tone.Destination chain, so ducking and the Kraftwerk head analyser keep working. Owner question D5: keep the reverb/delay FX on the Kokoro voice (they suit the robot voice, maybe not a natural one); recommended default: dry for Kokoro steps, FX kept on DECtalk steps.
- Keep the "Preparing tour narration" pre-render and its progress bar: it is the one existing load path, and with ~80 small fetches plus decodes it will show for a moment only. No lazy per-step loading (would add a second path for no gain at this size).
- `rate` / `voice` overrides on steps stay DECtalk-only fields; doc comments on `TourStep` updated to say so.

## 4. Kokoro runtime for the script

**Pick: `kokoro-js` on Node** (npm, Apache-2.0, by the transformers.js author), which runs the ONNX export through `@huggingface/transformers` with `onnxruntime-node` on CPU.

Reasons:
- Same language and runner as every other `tools/*.ts` script (`npx tsx`), no second toolchain in the repo.
- The Python `kokoro` package pins an older Python range (it required `<3.13` when last checked; unverified for the current release), and this machine runs Python 3.15.2, so it would need a separate interpreter + venv, plus `misaki`, `torch` (~hundreds of MB) and spaCy models.
- The same ONNX model family is already used in-app (`onnxruntime-web` in `package.json` :140), so the team knows the stack.

Install (needs owner OK, devDependency only, never in the browser bundle): `kokoro-js` (pulls `@huggingface/transformers`, `onnxruntime-node`, and a WebAssembly espeak-ng phonemizer). Check before installing that `onnxruntime-node` has a prebuilt binary for Node 26 on darwin-arm64.

**Model files (NOT downloaded; owner permission needed, build machine only).** Source: Hugging Face repo `onnx-community/Kokoro-82M-v1.0-ONNX` (ONNX export of `hexgrad/Kokoro-82M`, Apache-2.0). `kokoro-js` fetches these into its cache on first `KokoroTTS.from_pretrained(...)`; to keep the location explicit, set the transformers.js cache dir to a git-ignored `tools/.cache/kokoro/`.
- `config.json`, `tokenizer.json`, `tokenizer_config.json` (small)
- ONE model file, by dtype:
  - `onnx/model.onnx` (fp32, ~326 MB) - recommended: best quality, size only costs the build machine
  - `onnx/model_fp16.onnx` (~163 MB)
  - `onnx/model_quantized.onnx` (q8, ~92 MB) - fallback if disk or download size matters
- `voices/<voice>.bin` for the chosen voice(s) only (~0.5 MB each), e.g. `voices/af_heart.bin`
Sizes are from memory of the repo listing; confirm on the repo page before download.

## 5. Interactive tutorials

Current state: not interactive. `TourStep` (tourScript.ts :12-27) has no wait condition; `playAllSteps` (TourEngine.ts :364-422) advances on audio end + `postDelay`; `spotlight` only highlights; the user can pause/stop but never acts. Missing for "interactive", as a later phase, list only:
- a step field for a completion condition (click on a selector, a store predicate such as "view is dj", or a key press) and a wait in `playAllSteps` that resolves on it, with a timeout and a "Skip" control;
- a spotlight that lets clicks through to the highlighted element only;
- a hint/re-prompt narration line when the user waits too long (one more Kokoro clip per such step);
- more than one tour (a tour registry: tracker basics, DJ, DrumPad ...) and a picker; today `TOUR_SCRIPT` is the only one;
- progress persistence per tour (localStorage key, versioned per the project's schema rule).

## 6. Phases

- **P0 - Owner decisions + permission** (this plan). Finish: D1-D6 answered and written below; permission to install `kokoro-js` and download the listed model files.
- **P1 - Render script.** `tools/render-tour-narration.ts`, `spokenForms.ts` split, `narrator` field on the four `speech-*` steps, manifest, `--only`, `--force`, `--check`, `--prune`. Finish: all Kokoro steps rendered, a second run renders 0 clips, editing one narration re-renders exactly 1, render time measured and written into section 2.
- **P2 - Runtime playback.** Manifest fetch + clip decode + DECtalk fallback in the pre-render loop; dry/FX per D5. Finish: on `http://localhost:5174/?quiet` the tour plays Kokoro clips, the `speech-*` steps still speak DECtalk, deleting one clip makes only that step fall back to DECtalk; `npm run type-check` passes; owner listens (human check).
- **P3 - CI guard.** `--check` step in `.github/workflows/deploy.yml` (no model download). Finish: a deliberate text edit without re-render fails CI locally reproduced; clean tree passes.
- **P4 - Interactive tutorials** (separate plan). Finish for this plan: the list in section 5 turned into its own plan after owner go-ahead.

## 7. Owner decisions to ask (AskUserQuestion, recommended first)

- **D1 voice:** `af_heart` (Recommended) / `bf_emma` / `am_michael` / pick after hearing 3 sample lines rendered in P1.
- **D2 which tours:** the existing guided tour only now (Recommended; it is the only tour) / also wait for the interactive tours of P4.
- **D3 Kraftwerk head steps (`showHead`):** Kokoro except the four DECtalk-referential `speech-*` steps (Recommended) / DECtalk for every `showHead` step (robot voice with the robot head).
- **D4 clips:** commit the ~1 MB of clips + CI text check (Recommended) / render in CI each deploy (model download + 2-3 min per deploy).
- **D5 speech FX on Kokoro:** dry (Recommended) / keep the current reverb + echo.
- **D6 model precision:** fp32 `model.onnx` ~326 MB on the build machine (Recommended) / q8 `model_quantized.onnx` ~92 MB.
