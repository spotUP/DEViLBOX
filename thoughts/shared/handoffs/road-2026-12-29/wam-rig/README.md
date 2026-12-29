# WAM plugins: where it stands on 29 December 2026

Branch `worktree-wam-ours`, folder `.claude/worktrees/wam-ours`. Plan and table: `thoughts/shared/plans/2026-12-29-wam-host-or-port.md`.

Done: a (no contact at start), b (OB-Xd, Graphic EQ, two ping pong delays, Pedalboard, mapping table), c (Big Muff, TS-9, Stone Phaser, QuadraFuzz), d (Vox Amp 30, Disto Machine hosted in `public/wam/`).

Done on `fable/port-last-plugins`: e (Pitch and Formant, `src/engine/effects/pitchFormant.ts`), f (TinySynth and Faust Flute, packages in `src/packages/tiny-synth` and `src/packages/faust-flute`), g (Synth-101 plays on the Lemus SH-101), h (the plugin list holds only the two amps on our own site).

Nothing in the app names the foreign server any more, but for the conversion table. The generic `WAM` instrument with a typed address stays and asks.

## How a plugin changes over
- `src/lib/persistence/migrations/ownPlugins.ts` is the one table. `EFFECTS` for effects, `SYNTHS` plus `SYNTH_FOLDERS` for instruments (the folder name catches the generic `WAM` instrument that holds the address). One row per plugin; the notice, the entry points and the slot id are done.
- Then take the old type out: `python3 thoughts/shared/handoffs/road-2026-12-29/wam-rig/remove-wam-types.py WAMTinySynth` from the repository root. It edits about 25 files by pattern: read the diff. By hand after it: `EffectFactory.ts`, `drumpadXYMap.ts`, `nksTaxonomy.ts`, `agentTools.test.ts`, `pluginPermission.test.tsx`, `WAMEffectEditor.tsx`.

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
