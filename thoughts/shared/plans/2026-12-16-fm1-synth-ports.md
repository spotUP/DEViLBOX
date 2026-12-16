---
date: 2026-12-16
topic: Port plan for thefirmwarehub.com FM-1 synth engines into DEViLBOX
status: plan, awaiting owner decisions
related:
  - thoughts/shared/research/2026-12-15-fm1-firmware-port-eval.md
  - braids-wasm/ (template sibling, LOOM-8 Braids port)
---

# FM-1 synth engines in DEViLBOX: port plan

The owner wants the thefirmwarehub.com FM-1 firmware synths playable in DEViLBOX, starting with fm1-dub
(https://github.com/sbegueria/fm1-dub, page https://thefirmwarehub.com/firmware/dub/). This is a plan only. All
source facts below were read through `gh api` (contents and git trees); nothing was cloned or downloaded.

House rules that shape the design: playback is the vendored original C source compiled to WASM, one path per
engine, never a TypeScript re-implementation. Every synth is usable standalone (create, edit, play) and not only
from a loaded module. Knobs use `@components/controls/Knob` with `paramKey` (docs/CONTROL_PATTERNS.md).

## 1. fm1-dub (DUB-1)

### Source and licence

- Repo `sbegueria/fm1-dub`, default branch `main`, head `d6a40fdb2285069521ea5cda0a9e8c1b08286b55` at the time
  of writing. GitHub reports `GPL-3.0`.
- `LICENSE` is the plain GPL v3 text ("GNU GENERAL PUBLIC LICENSE Version 3, 29 June 2007").
- `LICENSING.md`, verbatim opening: "DUB-1 is free software under the GNU General Public License, version 3 only
  (`GPL-3.0-only`...)". It forks AMB-1 (charlesvestal/fm1-amb) as AMB-1 was before 0.9 (then GPL-3.0-only), on
  the Felucca platform via X0X and FoMni. The Dattorro plate comes from FoMni. Every file in
  `firmware/src/{app,dsp}` carries `SPDX-License-Identifier: GPL-3.0-only`. Trademarks (M-VAVE, FM-1, Felucca,
  Hugelton) belong to their owners.
- Important change since the 2026-12-15 research: the parent fm1-amb is now MPL-2.0. Its LICENSING.md says AMB-1's
  own code (engine, UI, pieces, and `dsp/amb.c` with the FoMni Dattorro plate) was relicensed by its author, and
  only AMB-1 0.9 and earlier stay GPL. DUB-1's own additions remain GPL-3.0-only by sbegueria.

### Is GPL-3.0-only a blocker for DEViLBOX?

No. DEViLBOX `package.json` declares `GPL-3.0-or-later` and the root LICENSE is GPL v3. "Or later" code may be
distributed under v3, so a combined build containing GPL-3.0-only files is a valid GPL v3 work. The cost is
narrow: the shipped combination can never move to a future GPL v4 while DUB-1 is inside, and DEViLBOX's own
files keep their "or later" grant. Obligations: ship the corresponding source (already true, the repo is
public), keep the SPDX headers and LICENSE file in the vendored tree, and credit the authors. MPL-2.0 code
(loom, amb, chordism, ctl, ocarina, boardwalk) is GPL-compatible through MPL section 3.3, unless a file carries
the "Incompatible With Secondary Licenses" notice; `fm1-amb/app/dsp/amb.c` has none. Check that notice per file
when vendoring each MPL engine.

### What the engine is

DUB-1 is a generative dub-techno machine, not a note-playable synth. It plays itself from an internal clock and
an arrangement: 4 FM chord-stab voices (`EN_NPAD`), 4 FM ping loops at 13/17/23/29 eighths (`EN_NLOOP`), an FM
bass, a 5-piece drum kit (kick, shaker, open hat, rim, clap), crackle and noise, a long tape-style echo (about
5.6 s of buffer), the Dattorro plate, a "cloud" (grain-style blur after JIANT), sidechain duck, DJ filter, sirens
and throws. It has 13 modes or scales, 7 chord voices, 5 ping voices, 5 bass voices, 5 kits and 8 built-in
pieces (`en_piece`). You steer it with parameters, the scale pool, play, next, freeze, seed, regrow, mute masks
and macros. It can follow external MIDI clock through `en_clock`. The voice functions (`fm_note`, `drum_hit`,
`render_stabs`, `render_bass`, `render_bells`, `render_drums`, `render_crackle`) are `static`: there is no
public note-on.

### DSP and hardware split

DSP (vendor these, unchanged):

- `firmware/src/dsp/amb.c` (7509 lines, one compilation unit; includes only `amb.h` and `fastmath.h`)
- `firmware/src/dsp/amb.h` (614 lines, the public `en_*` API and the param enum)
- `firmware/src/dsp/fastmath.h` (215 lines)
- `web/app/amb_api.c`: upstream's own engine-only web wrapper. It exports `app_init`, `app_set`, `app_pool`,
  `app_play`, `app_next`, `app_freeze`, `app_seed`, `app_regrow`, `app_panic`, `app_render(n <= 1024, gain_q12)`
  into float `out_l`/`out_r` (int32 / 8388608), `app_state`, `app_nparams`, `app_param_name/lo/hi/def/text`,
  `app_chord_name`, `app_npieces`, `app_piece_name`, `app_piece_par`, `app_piece_pool`, `app_mode_pool`,
  `app_nmodes`, `app_note_name`, `app_loop_len`, `app_drum_n`. This is almost exactly the shim DEViLBOX needs.

Hardware layer (not needed): `firmware/hal/*`, `firmware/loader/*`,
`firmware/src/{usb,storage,ota,lcd,gfx,libc,main,midi_uart,announce}.c`, and
`firmware/src/app/{ui.c,project.c,setwire.c,cues.c,container.c,panel.c,plat_fm1.c,main_fm1.c,plat.h}`.
`host/amb_host.c` is the full-app simulator; `host/en_render.c` is the engine-only WAV renderer CLI (useful as the
reference for the host test).

### Hardware dependencies to shim

Almost none, because upstream already builds the engine for the host:

- `-DEN_HOST` turns `EN_COLD` / `EN_POOL` section attributes into nothing; `BARRIER` stays an asm memory clobber
  (harmless under clang/emcc).
- `en_midi_out` is the only external symbol; `amb_api.c` stubs it. Keep the stub (MIDI out param `P_MIDI` is
  hidden in the DEViLBOX UI).
- Float only, no libm, static buffers. Upstream links with `-sINITIAL_MEMORY=8388608 -sSTACK_SIZE=262144`.
- Fixed rate: `EN_SR` is a constant 44100.0f. DEViLBOX contexts usually run at 48 kHz. This is the one real gap.
  Fix in the C shim (our own file, not upstream): render 44.1 kHz blocks into a small ring and resample to the
  context rate with a 4-point cubic (Hermite) interpolator, ratio 44100 / sampleRate. A polyphase filter is not
  needed at a 0.92 ratio for this material; upgrade only if the spectrum test shows aliasing above -60 dB.
  Do not patch `EN_SR` to a variable: the delay lengths, clock and table sizes are built on it.
- Upstream renders with `-ffp-contract=off` for bit-matching the firmware. Keep the flag.

### Parameter list (from the `PARAMS` table, amb.c line 40; name, range, default)

Main page knobs (these get panel knobs):

- Levels: Chord 0..100 (70), Pings (35), Bass (60), Drums (65)
- Arrangement: Density 0..100 (30), Vary (82), Change 0..6 (4), Hits (50)
- Space: Echo (55), Echo time 0..5 (1), Reverb (35), Feedback (60)
- Tone: Cutoff (45), Decay (35), Ping tone (40), Motion (50)
- Global: Tune -50..50, Tempo 40..122 default, Root 0..11 (5), Mode (Dorian, 13 modes), Ping octave -2..2,
  Chord voice, Bass octave -1..1, Groove 0..9 (1), Fifth (20), Swing (10), Hats (50), Stabs 1..9 (3), Crackle
  (35), Duck (50), Size (55), Cloud (30), Ping voice, Bass voice, Kit
- MIDI out 0..1 (hidden)

Sound pages (-50..50 unless noted): Attack 0..100, Colour, Resonance, Env amount, Tone, Ratio, Ping length, Bend,
Bite, Shape, Gate, Glide, Kick tune -12..12, Kick length, Punch, Hat tone.

FM pages: Chord / Ping / Bass algorithm 0..9, ratio, feedback, depth.

Deep pages: chord slots (Root 1-8, Kind 1-8, Type 1-8, Play), drum pattern words (steps, accent, chance, Accent,
Drum play), noise, Throws, Wet, Notes, Hats level, Chord wet, Kick density, Blur, Echo tone, Width, LFO rate /
wave / drift, per-part vary / echo / plate / filter, kick level / echo / plate / filter, Song mode, Intro, Main,
Outro, Looseness, Drift, Throws at, Sweep pace, Drum sounds, 55 step-data words, DJ filter, Chord glide, Noise
glide. Total `P_NPARAMS` is about 200.

The UI reads names, ranges, defaults and value text from the engine at runtime (`app_param_*`), so the
TypeScript side never hard-codes the table; only the panel layout lists which indices go on which page.

## 2. Census of the other FM-1 repos

Licences are GitHub's SPDX ids, cross-checked against LICENSING.md where noted. Effort: S under 2 days, M 3-5
days, L more than a week (each includes WASM build, synth class, registration, panel, presets, host test).

| Repo | Licence | Engine | DSP files (size) | Effort | Notes |
| --- | --- | --- | --- | --- | --- |
| sbegueria/fm1-dub | GPL-3.0-only | generative dub techno | `dsp/amb.c` 413 KB | M | phase 1 |
| charlesvestal/fm1-amb | MPL-2.0 (since 0.9) | generative ambient (Music for Airports) | `app/dsp/amb.c` 64 KB, `web/app/amb_api.c` | S | same API as dub; shares the whole dub shim |
| charlesvestal/fm1-loom | MPL-2.0 | LOOM-8 groovebox, 14 engines | `app/dsp/synth.c` 7278 lines | M per engine group | Braids already ported; lace (modal), tartan (Chordism), tulle (grain), knit/rayon/jacquard/bellows left. `bass303.c`, `d909.c` are GPL-3.0-only |
| charlesvestal/fm1-chordism | MPL-2.0 | chord engine, one key in, chord out | `app/dsp/chd.c` 90 KB, `chd_presets.h` 24 KB | M | note-playable; good second engine |
| charlesvestal/fm1-monk | GPL-3.0 (MIT AND GPL-3.0-only) | MonkSynth FOF vocal | `monk.c` 839 lines | S | port from upstream MIT JonET/monksynth instead, no GPL question |
| charlesvestal/fm1-ctl | MPL-2.0 | General MIDI sound set | `app/dsp/gm.c` 6 KB, `app/engine.c` 12 KB | S | small; overlaps existing GM (FluidSynth); low value |
| charlesvestal/fm1-ocarina | MPL-2.0 | ocarina voice | `app/dsp/oca.c` 4 KB | S | tiny mono voice |
| charlesvestal/fm1-boardwalk | MPL-2.0 | music games, arcade sounds | `app/dsp/bw.c` 23 KB | S | game-bound; low value as an instrument |
| charlesvestal/fm1-x0x | GPL-3.0 | 909, 808, two 303s (TB-3PO), breakbeat | `drum808.c` 71 KB, `bass303.c` 62 KB, `drum909.c` 34 KB, `fxbus.c` 41 KB | L | overlaps DB303 and existing drum machines; GPL-3.0-only |
| charlesvestal/fm1-fomni | GPL-3.0 | Omnichord-style chord harp | `dsp/omni.c` 26 KB, `om_drums.h` 139 KB | M | GPL-3.0-only |
| charlesvestal/fm1-polly | GPL-3.0 | QY70-style arranger | `app/dsp/arr.c` 118 KB, `styles.h` 164 KB | L | repo marked private in its description; ask before use |
| charlesvestal/fm1-ripple | MPL-2.0 | Lua / Faust / Pd host | n/a | n/a | a host, not an engine |
| charlesvestal/fm1-radio, fm1-mocky, fm1-velocity, fm1-reader, fm1-base | various | not engines | n/a | n/a | skip |

GPL-3.0-only flags: dub, x0x, fomni, polly, monk (via its firmware glue), loom `bass303.c` / `d909.c`. As argued
in section 1, none of these blocks shipping in DEViLBOX (GPL-3.0-or-later distributed as v3). They only pin the
combined build to GPL v3.

## 3. Port design (fm1-dub; later engines copy it)

Template sibling: Braids (`braids-wasm/`, `src/engine/braids/BraidsSynth.ts`, commits 9798ab4bca, ba83994239,
3dfc67c633).

### Directory and build

```
fm1dub-wasm/
  upstream/            amb.c amb.h fastmath.h amb_api.c LICENSE LICENSING.md, unchanged
  upstream/SOURCE.txt  repo URL + commit d6a40fdb22... + file list
  src/fm1dub_shim.c    resampler + DEViLBOX-facing exports (our code)
  test/fm1dub_host_test.c
  CMakeLists.txt       modelled on braids-wasm/CMakeLists.txt
public/fm1dub/Fm1Dub.js  Fm1Dub.wasm  Fm1Dub.worklet.js
```

Compile flags: `-O2 -ffp-contract=off -std=gnu99 -DEN_HOST`. Link: `MODULARIZE`, `EXPORT_NAME=createFm1Dub`,
`INITIAL_MEMORY=8388608`, `STACK_SIZE=262144`, `ALLOW_MEMORY_GROWTH`, `ENVIRONMENT=web,worker`,
`FILESYSTEM=0`. Build through buildq as every WASM build:
`~/.claude/bin/buildq --purpose "<session>: fm1dub wasm" --result <scratchpad>/fm1dub.rc -- nice -n 19 cmake --build fm1dub-wasm/build -- -j3`.

### C shim API (`fm1dub_shim.c`)

The engine is a singleton (static state in amb.c), so one instance per worklet node; the shim refuses a second
create in the same module instance. Exports:

- `fm1dub_create(float sampleRate)` / `fm1dub_destroy()` : calls `app_init`, sets the resample ratio.
- `fm1dub_process(float *outL, float *outR, int n)` : pulls 44.1 kHz blocks from `app_render`, resamples to n
  frames at the context rate.
- `fm1dub_set_param(int i, int v)`, `fm1dub_get_param(int i)`, plus re-exports of `app_nparams`,
  `app_param_name/lo/hi/def/text`.
- Transport and performance: `fm1dub_play(int on)`, `fm1dub_next()`, `fm1dub_freeze(int on)`,
  `fm1dub_seed(uint32)`, `fm1dub_regrow()`, `fm1dub_panic()`, `fm1dub_mute(int mask)`, `fm1dub_pool(uint32)`.
- Pieces: `fm1dub_npieces()`, `fm1dub_piece_name(i)`, `fm1dub_load_piece(i)` (wraps `app_piece_par` +
  `app_piece_pool`).
- `fm1dub_state()` for the panel (step, bar, chord name) at about 30 Hz.

### Note model (decision D2)

Recommended: generator instrument. A tracker note-on with this instrument calls `play(1)` and sets Root to
`note % 12`; note-off (or note cut) calls `play(0)`; velocity scales output gain. Tempo follows the tracker BPM
through `P_TEMPO` on every BPM change (clamped to 40..EN_TEMPO_HI). Later, beat-accurate sync can use `en_clock`
with 24 PPQN ticks from the worklet clock. No engine change. Standalone use: the panel has Play, Next, Freeze,
Seed and Regrow buttons, so the synth runs without a song.

### TypeScript and registration

- `src/engine/fm1dub/Fm1DubSynth.ts`: copy of the BraidsSynth pattern (implements `DevilboxSynth`, output
  `GainNode`, `audioWorklet.addModule(baseUrl + 'fm1dub/Fm1Dub.worklet.js')` once, fetch wasm + js, the same js
  patching, `AudioWorkletNode(ctx, 'fm1dub-processor', { outputChannelCount: [2] })`, `init` message with
  `wasmBinary`, `jsCode`, `sampleRate`, `ready` flushes pending param writes, `connectKeepalive`).
- synthType `'Fm1Dub'`, UI name "DUB-1 Dub Techno Machine".
- Registration points (each one Braids has today):
  - `src/types/instrument/base.ts:206` SynthType union
  - `src/types/instrument/defaults.ts:322` config field `fm1dub?: Fm1DubConfig` and `DEFAULT_FM1DUB`
  - `src/midi/performance/synthParameterMaps.ts:1102, 1694` NKS map for the main-page knobs
  - `src/constants/synthCategories/pluginSynths.ts:141` category, plus
    `src/constants/__tests__/synthCategoriesDerived.test.ts:29`
  - `src/stores/useInstrumentStore.ts:964, 1109, 1301`
  - `src/components/tracker/SynthControlsRouter.tsx:27, 99, 397`
  - `src/components/instruments/editors/UnifiedInstrumentEditor.tsx:199`
  - `src/components/instruments/editors/SynthTypeDispatcher.tsx:59, 134, 664, 2964`
  - `src/engine/ToneEngine.ts:2119, 2782, 3766`
  - `src/engine/InstrumentFactory.ts:100, 430`
  - `src/engine/perChannelNativeSynths.ts:40` (singleton engine: one per channel is wrong; register as a
    shared instance and say so in a comment)
  - `src/engine/factories/volumeNormalization.ts:38` (value from the host test)
  - `src/engine/factories/CommunitySynthFactory.ts:43, 913` (`createFm1Dub`)

### Editor panel

`src/components/instruments/controls/Fm1DubControls.tsx`, sibling of `BraidsControls.tsx`. Maximized editor
(no minimal editor). Tabs: Main (the 16 main knobs in four groups), Voices (voice pickers via `CustomSelect`,
octave, groove, stabs, kit), Sound, FM, Arrangement (song mode, intro / main / outro, chord slots), Drums (step
words as a 16-step grid). Transport row: Play, Next, Freeze, Seed, Regrow, Panic with `Button`; part mutes with
`Toggle`; piece picker with `CustomSelect`. Every continuous value is a `Knob` with `paramKey`
`fm1dub.<paramName>`, following the `useRef` config pattern. Value text comes from `app_param_text`. Tokens and
compact typography only.

### Presets

The 8 built-in pieces from `en_piece` become the factory presets, read from the engine at runtime (names from
`app_piece_name`), so nothing is copied into TypeScript. User presets save the full param vector plus pool and
seed in the instrument config.

### Test (one level and spectrum test per engine)

`fm1dub-wasm/test/fm1dub_host_test.c`, native, modelled on `braids_host_test.cc` and upstream `en_render.c`: for
each of the 8 pieces, load the piece, `play(1)`, render 20 s at 48 kHz through the shim (so the resampler is in
the path), and print peak and RMS in dBFS for `volumeNormalization`. Fail on silence (RMS under -60 dBFS), on
clipping (peak above 0 dBFS), and on aliasing: a 16384-point Hann FFT of a stab-only render (mute mask leaves
chord only) must show no energy above 20 kHz within 60 dB of the main peak. Then one in-app check over the
DEViLBOX MCP: create the instrument, play a note, `get_instrument_level` above -40 dB, `stop`.

## 4. Phasing

| Phase | Content | Shared shim work | Size |
| --- | --- | --- | --- |
| 1 | fm1-dub end to end: vendor, shim + resampler, WASM build, synth class, every registration point, maximized panel, pieces as presets, host test, MCP check | builds the generator-instrument pattern and the 44.1 kHz resampler | M (4-5 days) |
| 2 | fm1-amb (AMB-1, MPL-2.0): same `en_*` / `app_*` API, reuse the phase 1 shim and panel layout with its own param pages | none new | S (1-2 days) |
| 3 | Note-playable engines from loom (MPL-2.0): lace (modal), tartan (Chordism), tulle (grain); plus fm1-chordism | a shared FM-1 note shim beside the Braids one (voice alloc, 44.1 kHz resample, `plat_*` stubs for 17 call sites, `.pool` section off) | M per engine group, L for all |
| 4 | MonkSynth from upstream MIT JonET/monksynth (not the FM-1 copy) | none; standard note synth | S |
| 5 | Optional, owner call: fomni chord harp, ocarina, x0x drums (808), ctl GM set | GPL-3.0-only for fomni and x0x | M each; x0x L |

Polly stays out until its author confirms it is public. Boardwalk, ripple, radio, mocky, velocity, reader and
base are not instruments.

## 5. Decisions for the owner

- D1 Licence route. Recommended: ship GPL-3.0-only engines inside DEViLBOX as normal; the combined build is
  distributed under GPL v3, which "or later" allows. Alternatives: ask sbegueria to relicense DUB-1 as MPL-2.0
  the way Charles Vestal did for AMB-1, or load GPL-3.0-only engines as a separate optional download.
- D2 Note model for generators (dub, amb). Recommended: generator instrument (note-on starts the machine in that
  root, tempo follows BPM, panel transport for standalone use). Alternative: patch the vendored engine to export
  its static voices as note-playable sub-synths (fork-level change, more work, drifts from upstream).
- D3 Tempo sync depth. Recommended: `P_TEMPO` follows BPM in phase 1; `en_clock` beat lock only if the owner
  hears drift. Alternative: `en_clock` from the start.
- D4 Order after dub. Recommended: amb (cheap, same shim), then loom lace / tartan and chordism, then Monk.
  Alternative: note-playable engines first, amb later.
- D5 Credit and naming. Recommended: UI names "DUB-1 Dub Techno Machine" and "AMB-1 Ambient Machine", an about
  line crediting the authors and firmware page, no M-VAVE or FM-1 branding in labels.

## 6. Owner answers (2026-12-16)

- D1: ship under GPL v3 (recommended route).
- D2: "we dont need to start with this generator we can start with one synth of fx". The DUB-1 generator is not
  phase 1. The owner then picked fm1-chordism (chord synth) as the first port.
- D3: not asked; the recommended default stands (`P_TEMPO` follows BPM; `en_clock` only if drift is heard).
- D4: AMB-1, then LOOM-8 + Chordism, then Monk (recommended order).
- D5: UI names "DUB-1 Dub Techno Machine" / "AMB-1 Ambient Machine", author credit, no M-VAVE or FM-1 branding.

Revised phase 1: fm1-chordism as a note-playable synth on the shared FM-1 note shim from phase 3 (voice
allocation, 44.1 kHz resample, `plat_*` stubs), with braids-wasm as the template. The DUB-1 generator and AMB-1
move after it; the order in D4 then applies.
