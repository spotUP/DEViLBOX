---
date: 2026-12-17
topic: Lace (LOOM-8 modal resonator) control inventory
status: 31 of 43 exposed - NOT DONE (12 missing rows)
---

# Lace parameter audit (2026-12-17)

Upstream: charlesvestal/fm1-loom (MPL-2.0), `synth.c` track params `tp_info` (line 6396), mono/legato/retrig note
handling (synth.c 4119-4160, 4230), presets `lace.py`. LOOM-8 runs on the FM-1: 4 knobs page through the
track params, PRESETS jog, SELECT, ALGO encoder, buttons FX/SEL/ENV/LFO/EDIT/GLO/HOME/SAVE/ARP/SEQ, screen,
27-key keybed, transport.

Editor = `src/components/instruments/controls/LaceControls.tsx`. Faceplate = `src/components/instruments/hardware/LaceHardwareUI.tsx`
(drawn SVG, eurorack parts). MIDI = `lace.<key>` via `routeLaceKnob` (parameterRouter.ts) + `LACE_NKS_PARAMETERS`.
WASM = `lace-wasm/src/lace_synth.c` (LP_NUM 29).

## Exposed rows (editor + faceplate + MIDI)

| # | Upstream | Config key | Status |
|---|----------|-----------|--------|
| 1 | engine (ALGO) | material | exposed (stepped, 9) |
| 2-4 | knobs 1-3 resonator page | bright, damp, position | exposed |
| 5-8 | exciter page X1..X4 | exciter (stepped 3), stretch, spread, hardness | exposed |
| 9-12 | amp ADSR | attack, decay, sustain, release | exposed |
| 13-14 | cutoff, reso | cutoff, resonance | exposed |
| 15 | filter type lp24/ladder/lp12/hp12/bp12/off | filterType | exposed (new DSP, all 6 types) |
| 16 | keytrack | keytrack | exposed (new) |
| 17 | fenv amount | filterEnv | exposed (new, velocity-scaled as upstream) |
| 18-21 | filter envelope ADSR | filterAttack/Decay/Sustain/Release | exposed (new) |
| 22 | low cut | lowCut | exposed (new, verbatim upstream low_cut) |
| 23 | mode poly/mono/legato/retrig | mode | exposed (new; stack/legato/retrig per synth.c) |
| 24 | octave | octave (-2..+2) | exposed (new) |
| 25 | porta | glide | exposed (new; mono modes only, see gaps) |
| 26 | mixer pan | pan | exposed (new; equal-power scaled by sqrt 2 so centre = unity: deviation from upstream) |
| 27 | volume | volume | exposed |
| 28 | FX I send | delaySend | exposed |
| 29 | FX II send | reverbSend | exposed |
| 30 | PRESETS jog | presets dropdown | exposed (CustomSelect in editor and faceplate side panel; MIDI n/a: program change) |
| 31 | keybed / gate | note on/off | exposed (keyboard, pattern, faceplate PLAY + gate jack) |

## Missing rows (NOT DONE)

| # | Upstream | Status |
|---|----------|--------|
| 32-37 | LFO type, rate, amount, target, control, shape (LFO button page) | missing: LFO not ported to lace_synth.c. Bowed Wire preset vibrato is lost. |
| 38-39 | mod envelope 1, mod envelope 2 | missing: not ported |
| 40-42 | character effect amount, tone, mix | missing: character FX stage not ported |
| 43 | bend range 0..8 | missing: pitch bend does not reach the worklet |

Also partial: glide in poly mode (upstream glides poly voices too; port glides mono/legato/retrig only).

## Not applicable

- Player/arp page (player, rate, pattern, range, hold, gate, style, glide, stereo), ARP and SEQ buttons: the DEViLBOX tracker and pattern own sequencing.
- Mixer level/follow/midi out: the DEViLBOX mixer and MIDI routing own these.
- HOME, SAVE, SEL, transport keys, screen: FM-1 navigation/storage; every page is laid out at once on the panel and the instrument is saved with the song.

## Count

31 of 43 applicable rows exposed. 12 missing (LFO x6, mod env x2, character FX x3, bend range).
