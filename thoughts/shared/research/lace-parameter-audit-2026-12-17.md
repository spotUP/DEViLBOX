---
date: 2026-12-17
topic: Lace (LOOM-8 modal resonator) control inventory
status: 43 of 43 exposed - DONE (pump LFO type not applicable)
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

## Rows closed 2026-12-17 (were missing)

| # | Upstream | Status |
|---|----------|--------|
| 32-37 | LFO type, rate, amount, target, control, shape (LFO button page) | exposed: lace_synth.c LP_LTYPE..LP_LVOL (:49), lfo_note :186, voice_mod :570; editor LaceControls.tsx:160 LFO section; faceplate LaceHardwareUI.tsx:63; MIDI lace.lfo* synthParameterMaps.ts:1138 via routeLaceKnob parameterRouter.ts:404. Upstream's overloaded control knob split into lfoFade + lfoVolume (wobble tremolo). Bowed Wire wobble restored: lacePresets.ts:70. Pump type not applicable: it ducks on other tracks' hits, no track bus in a single instrument. Synced rates assume 120 BPM (unverified against host tempo). |
| 38-39 | mod envelope 1, mod envelope 2 | exposed: LP_ME1TARGET..LP_ME2LOOP, menv_step + mod_to in voice_mod :570; editor LaceControls.tsx:170 (target, A/D/S/R, amount, loop Toggle); faceplate LaceHardwareUI.tsx:67; MIDI lace.menv1*/menv2* synthParameterMaps.ts. |
| 40-42 | character effect amount, tone, mix | exposed: LP_CTYPE..LP_CMIX, char_prep + efx_char_stage lace_synth.c:672; editor LaceControls.tsx:178; faceplate LaceHardwareUI.tsx:64; MIDI lace.char*. |
| 43 | bend range 0..8 | exposed: LP_BEND :63, lace_set_bend :317 (worklet 'bend' message, LaceSynth.pitchBend :329 picked up by pitchWheel.ts); editor Voice select LaceControls.tsx:156; faceplate Pitch Wheel LaceHardwareUI.tsx:68; MIDI lace.bendRange synthParameterMaps.ts:1164. Poly glide: glide now applies in every voice mode (new voice glides from the last key). |

Also partial: glide in poly mode (upstream glides poly voices too; port glides mono/legato/retrig only).

## Not applicable

- Player/arp page (player, rate, pattern, range, hold, gate, style, glide, stereo), ARP and SEQ buttons: the DEViLBOX tracker and pattern own sequencing.
- Mixer level/follow/midi out: the DEViLBOX mixer and MIDI routing own these.
- HOME, SAVE, SEL, transport keys, screen: FM-1 navigation/storage; every page is laid out at once on the panel and the instrument is saved with the song.

## Count

43 of 43 applicable rows exposed. Not applicable: pump LFO type. Unverified: by ear in the browser.
