# WAM plugins: where it stands on 29 December 2026

Branch `worktree-wam-ours`, folder `.claude/worktrees/wam-ours`. Plan and table: `thoughts/shared/plans/2026-12-29-wam-host-or-port.md`.

Done: a (no contact at start), b (OB-Xd, Graphic EQ, two ping pong delays, Pedalboard, mapping table), c (Big Muff, TS-9, Stone Phaser, QuadraFuzz), d (Vox Amp 30, Disto Machine hosted in `public/wam/`).

Still on the foreign server, and still asking: `WAMPitchShifter`, `WAMTinySynth`, `WAMFaustFlute`, `WAMSynth101`.

## How a plugin changes over
- `src/lib/persistence/migrations/ownPlugins.ts` is the one table. `EFFECTS` for effects, `SYNTHS` plus `SYNTH_FOLDERS` for instruments (the folder name catches the generic `WAM` instrument that holds the address). One row per plugin; the notice, the entry points and the slot id are done.
- Then take the old type out: `python3 thoughts/shared/handoffs/road-2026-12-29/wam-rig/remove-wam-types.py WAMTinySynth` from the repository root. It edits about 25 files by pattern: read the diff. By hand after it: `EffectFactory.ts`, `drumpadXYMap.ts`, `nksTaxonomy.ts`, `agentTools.test.ts`, `pluginPermission.test.tsx`, `WAMEffectEditor.tsx`.

## Next steps
- **e. Pitch and Formant.** New effect on `public/signalsmith-stretch/SignalsmithStretch.mjs` (`semitones`, `formantSemitones`, `formantCompensation` in its schedule). See `src/engine/dj/DeckKeyLock.ts` for how the app runs it. Old ids `pitch_shift` and `formant_shift`, both -12 to 12, 1:1. The original is `pvscale(pvswarp(x, formant), pitch)` with 2048 points: pitch moves the formants along, and formant comes on top. Measure the direction and size before mapping. Old level correction: +2.3 dB. Pattern to copy: `effects/pedals.ts`, `registry/effects/pedals.ts`, `PedalEditor.tsx`.
- **f. TinySynth.** npm `webaudio-tinysynth` 1.1.3, Apache-2.0 (LICENSE read). Plain Web Audio, no build. The plugin always played program 1, Acoustic Grand Piano. The upstream file carries a GUI and a MIDI player that are not needed.
- **f. Faust Flute.** `fluteMIDI.dsp` in github.com/grame-cncm/faust, `examples/physicalModeling`: MIT; `process = pm.flute_ui_MIDI <: _, _;`. Compiled then with Faust 2.28.8 and physmodels.lib of that time (LGPL with exception): pin that version, today's library may sound different. No Faust compiler here; npm `@grame/faustwasm` 0.25.2 has one. Nine knobs, 16 voices. Reference: `packages/faustFlute/fluteMIDI.wasm`.
- **g. Synth-101** to the Lemus SH-101, when that branch is on the road branch. The plugin's knobs were never saved, so only its start sound needs a match: Range at 16' (it plays an octave low), saw 1, filterFreq 0.2, filterRes 0.05, filterEnv 0.15, decay 0.2, sustain 0.
- **h.** The generic plugin with a typed address stays and asks. When e to g are done: empty `WAM_SYNTH_PLUGINS`, drop `WAM_HOST`, and extend `noForeignContactAtStart.test.ts` to the plugin list.

## Rig
Sources: `git clone https://github.com/webaudiomodules/wam-examples`, commit 2179e50cf7bb. It is big: use `--filter=blob:none --no-checkout` and check out single folders. Run from the repository root.
- `tools/pedal-references.mjs <checkout>`: renders the Faust pedals; its `render()` runs any plugin of that kind.
- `WAM_EXAMPLES=<checkout> node .../obxf-partials.mjs`: OB-Xf against the OB-Xd plugin, level of 16 partials on three notes.
- `node .../hosted-in-chromium.mjs`: loads both hosted amps in Chromium, prints their level, missing files and foreign requests, and takes a picture of each panel (`OUT=<folder>`).

## Traps
- `.gitignore` skips `*.png` and `*.wav`; `public/wam/` has an exception.
- `git add` with one wrong path stages nothing. Look at `git show --stat` after a commit.
- mainline.i3s.unice.fr is blocked here: nothing was ever compared with the hosted files, only with the public repository.
- A phaser with moving coefficients must keep the original's filter form (direct form II), or it differs by -40 dB.
- Master presets with a pedal are measured offline now; a new preset needs a row in `masterPresetClaims.ts`.
