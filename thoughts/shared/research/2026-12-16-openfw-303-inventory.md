---
date: 2026-12-16
topic: TB-303-style synths in open M-VAVE FM-1 / SMK-37 firmwares (OPENFW-303 phase A)
---
# Open-firmware 303 inventory

Method: `gh repo list` for charlesvestal, zvenson, fc79, hugelton, JonET; `gh search repos` (fm1, firmwarehub, fm-1 firmware); `gh search code bass303`; recursive tree grep `303|acid|tb3|x0x` over 23 FM-1 firmware repos. Headers read via `gh api` (copies in scratchpad/o303, not in repo). The firmware hub page itself was not fetched (no source repo for it found by gh search; `firmwarehub` hits are unrelated projects).

Licence note: DEViLBOX is GPL-3.0-or-later. GPL-3.0-only files can be combined; the combined binary is then distributable under GPL-3.0 (v3 satisfies both). The earlier eval (2026-12-15-fm1-firmware-port-eval.md) called this "not usable"; the caller's brief rules it compatible. Each port keeps its SPDX header and LICENSE file.

## Distinct engines (4)

| # | Repo / file | Licence | Engine | Covered in DEViLBOX? |
|---|---|---|---|---|
| 1 | charlesvestal/fm1-x0x `firmware/src/dsp/bass303.c/.h` (62 KB) | GPL-3.0-only (Portions (C) 2026 Kerem Kilic; Optimist perf passes) | X0X's C port of Open303 (Robin Schmidt, MIT): TeeBee filter (TB_303 mode), mip-mapped saw/square 303 tables, 4x oversampling, decay/accent envelopes, slide, Devilfish ranges (schwung-303), Soft/RAT drive | Sound family covered by DB303 (Open303 C++); this is a separate C implementation |
| 1a | charlesvestal/fm1-loom `app/dsp/bass303.c/.h` (43 KB, "acid") | GPL-3.0-only (repo MPL-2.0, these files GPL) | Same X0X engine, Optimist render passes, LOOM-8's Devilfish knobs + pitch multiplier per voice | **PORTED FIRST** (OPENFW-303 phase B) |
| 1b | copies of 1: w0ts/optimist + charlesvestal/optimist `firmware/src/engines/acid/acid_dsp.c`; cmlarsen/fm1-rocket-os `firmware/src/dsp/bass303.c`; charlesvestal/e16-sdk-examples `apps/x0x/core/bass303.c` (OXI E16, not FM-1); chmess/fm1-keyboard-academy + fatcatstudios-hub/vesper-fm1 `third_party/synth/bass303.*` (GPL-3.0-only WITH linking exception); AveyCole/FM13DS `forks/{loom,x0x}` (3DS port) | GPL-3.0-only | Same engine, no new DSP | Skip: duplicates of 1/1a |
| 2 | eldontyrellcorp/Mini-Tone `firmware/src/eng_tb303.c` (8 KB) | GPL-3.0-only, (C) 2026 Stephane Schmitz | Own design: saw / lopsided square, ZDF 4-pole ladder tapped between pole 3 and 4, soft clip, decay env on cutoff, accent sweep build-up, drive, PW | Not covered as an engine (new filter model) |
| 3 | joakimeriksson/fm1-dock `modules/atek303/atek303/dsp/atek_voice.c` (29 KB) + acid_pattern.c + fx.c | GPL-3.0-or-later (C) 2026 Javier (Animatek); Open303 parts MIT | "ATEK303": second, independent C port of Open303 (OS=4) with its own pattern generator and FX | Open303 family = DB303; separate implementation |
| 4 | jazzyrhythmer/jazzy `source/rhythmer/firmware/src/eng_acid.c` -> hortator_acid.c (DeadActive/hortator 44c9ad4, GPL-3.0-only) | GPL-3.0-only (+ MIT Mutable filter helpers) | "Hortator Acid": fixed-point native acid synth, own osc/ladder/envelope/glide; TB-3PO generator separate | Not covered |

Not synths (sequencers only): TB-3PO in fm1-x0x, optimist, jazzy (`tb3po.c`), charlesvestal/schwung-tb3po. charlesvestal/schwung-303 is for Ableton Move (Open303 + GuitarML), not FM-1; it is the reference 1/1a cite.

Repos scanned with no 303: GRiMMBIENT/grimm, zvenson/dxsloop, zvampler, hugelton/Felucca, Felucca-Engines, fc79/drumtonic, beashoko/april-os, du-song/fm1-sizhu, charlesvestal/fm1-ctl, melodee, Quixotic7/PurpleMonkeyFM1, konsumer/foma, genkigenki/fm1-to-smk37.

## DFD ACID ENGINE (owner 2026-12-16: "dfd acid engine is a 303 as well")

- Repo: github.com/drophlex/DFD-ACID-ENGINE-VIBE (Polaris Sound Lab, "Dark Funk Durcal Design"), pushed 2026-12-10.
  Firmware Hub card: repo-root `fmhub.json` (no numeric hub id; the hub keys it by repo). `dfd-acid-engine/firmware.json`:
  name "DFD ACID ENGINE", version 1.2.5, stage 960x540. It is a native Vibe for the VIBE FM platform and a VIBE Box
  Challenge entry, not a stock firmware.
- Licence: GPL-3.0-or-later (header of engine/dfd_acid.h, firmware.json, repo licence). Compatible with DEViLBOX.
- Engine file: `engine/dfd_acid.h` (one C++ header, 39833 bytes, no libc, namespace dfd) for every build (WASM, VST3/AU,
  tests). Glue: `dfd-acid-engine/acid_engine.cpp/.h`, `dfd-acid-engine/main.c` (55590 bytes, VIBE UI).
- What it is: monophonic acid voice (band-limited saw/square, sub, noise; resonant 4-pole ladder with drive and gain
  compensation; accent, slide, tie), 1x/2x/4x oversampling, effect chain (crush, ring, stutter, dynamic filter,
  chorus/flanger/phaser, compressor, delay, reverb), leveler + look-ahead limiter, 4096-step sequencer with generator
  (16 styles x 32 variations), DIRTY LAB, GROWL formant, sidechain from IN 1. UI pages GEN/SOUND/VOICE/DIRTY/FX/SEQ.

### Rank against loom acid (bass303.c)

| | loom bass303 | DFD ACID ENGINE |
|---|---|---|
| Source + licence | clear, GPL-3.0-only | clear, GPL-3.0-or-later |
| 303 model | Open303 (Robin Schmidt): TB-303 filter/envelope model, accent and slide laws of the hardware | own 4-pole ladder, not a 303 circuit model |
| Completeness | voice only, 16 pots + Devilfish-style extras | voice + FX + sequencer + generator: a whole groovebox |
| Port size | small C, done in this session | 40 KB C++ header + sequencer and FX params |

Decision (agent, flagged to owner): loom acid ported first. It is the closer 303 (an Open303 model) and its source and
licence are clear. DFD is the more complete machine, but most of that is sequencer and effects, which DEViLBOX already
has, and its filter is a generic ladder. DFD gets its own ledger row as the next 303 port (voice + DIRTY LAB/FX as
synth parameters; its sequencer/generator as an open question for the owner).
