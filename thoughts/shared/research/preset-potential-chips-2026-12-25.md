---
date: 2026-12-25
author: presetchips agent
status: census by count complete for the MAME chips and the Furnace chips; 13 chips measured; 1 chip finished; rest open
topic: Do the presets of the sound chip synths show what each chip can do
ledger: thoughts/spot/todos.md row PRESETS-FULL-POTENTIAL
---

# Preset potential of the sound chip synths (2026-12-25)

Owner, 2026-12-25: "it's important that all our synths have presets that shows the full potential of the synth/chip".
Yardstick: the Apple Sound Chip set (`src/engine/asc/ascPresets.ts`, 41 presets, test `ascPresetsDiffer.test.ts`).

## How it was counted and measured

- **Counts** come from the structure that builds the preset list, not from a text search: a script imported
  `MAME_CHIP_PRESETS` (`src/constants/mameChipPresets.ts`) and `CHIP_SYNTH_DEFS` (`src/constants/chipParameters.ts`) and
  counted presets per `synthType`, and per chip which declared knobs no preset moves. Same for `FURNACE_PRESETS` plus
  `FURNACE_CHIP_PRESETS`, per `chipType`.
- **Sound** was measured offline through the real worklet and the shipped WASM (`public/mame/*.wasm`):
  `src/engine/mame/__tests__/chipPresetProbe.test.ts` (prints only; run with `CHIP_PRESET_PROBE=1`, and
  `PROBE_ONLY=<stem,stem>` for some chips). Per preset: level and peak of a C-4 held for 1 s. Per pair of presets: the
  distance of spectrum (96 partials) and envelope (40 steps); below 0.3 counts as alike. Per knob: the distance between
  its lowest and highest value; 0.00 means the engine does not hear the knob from the preset path.
- Verdicts: **GOOD** = the set shows the chip. **THIN** = presets exist but leave most of the chip unheard, or are
  alike. **NONE** = no preset, or one preset that sets nothing.
- Not measured: the Furnace chips, the SID, Hively and klystrack banks, the speech chips and the sample chips. Their
  verdicts below come from counts and from which fields the presets set.

## MAME chips

| Chip | Presets | Verdict | What the presets never show, and what was measured |
|------|---------|---------|-----------------------------------------------------|
| Apple Sound Chip (ASC) | 41 | GOOD | Owner passed. Yardstick. |
| Fairlight (MAMECMI) | 81 | GOOD | Owner passed. |
| Casio FZ (FZPCM) | 8 | GOOD (passed) | Only `wave` moves. Owner passed; do not change. |
| MSM5232 | 8 | GOOD (passed) | 26 group knobs never moved. Owner passed; do not change. |
| **Ensoniq ES5503** | 1, now 18 | **GOOD (this round)** | Was one preset that set nothing. See "Finished" below. |
| TMS36XX | 8 | THIN | Only `stop_enable` moves. `decay_rate` 0.00 apart from the preset path. Peaks up to 1.355 at the chip output. Piano and Percussive are identical in a held note. Names "Piano/Banjo/Organ" are programs Full Organ / Flute 8' / Principal. A set of 14 was drafted and withdrawn: with `decay_rate` dead every sound is an organ stop mix. |
| Curtis CEM3394 | 1 | NONE | The one preset sets only volume. **Too quiet: level 0.027 as the product plays it (ES5503: 0.45), about 24 dB low.** One voice, no envelope. A set of 14 was drafted and withdrawn: 26 of 105 pairs alike; the chip gives about 7 distinct held sounds. `mixer_balance` is only a level (there is no external input). Level first, then a set of 7. |
| TR707 | 1 | NONE | 13 knobs, none moved. Not measured. |
| UPD933 (Casio CZ chip) | 8 | THIN, engine fault | **Every knob except volume is dead for presets**: `setParameter` only touches voices that sound, every key press applies the built-in program again, and the knobs are 0..1 where the C++ expects 0..127 and 0..63. **Pad and Bell are silent (0.000), Strings 0.006**; the others are at most 0.068. Needs a C++ repair and a WASM build before any preset work. |
| SN76477 | 5 | THIN, engine fault | **"SN76477 Siren" is silent.** Dead from the preset path: `vco_freq`, `noise_freq`, `decay_time`, `one_shot_time`, `noise_filter_freq`, `amplitude`, `enable`, `vco_mode`. |
| Astrocade | 8 | THIN, engine fault | Dead: `vibrato_speed`, `noise_am`, `noise_mod`, `noise_vol`, `master_freq`. 3 pairs alike. Never moved: volume, master_freq, stereo_width. |
| TIA | 8 | THIN, engine fault | Only `audc_mode` moves. Dead: `audf_fine`, `detune`, `poly_reset`. Pure Square and Pure Alt are identical; 4 pairs alike. |
| UPD931 | 11 | THIN | Speech, Robot and Organ are identical (0.00); Tone and Strings are identical. `key_scaling` dead. Piano, Reed, Bell, Bass and Lead are quiet (0.02 to 0.04). `mode_a` never moved. |
| YMF271 | 8 | THIN | No pair alike. Dead in the test: `d2r`, `detune`, `lfo_freq`, `lfo_wave`, `pms`, `ams`. Never moved: volume, multiple, detune. |
| YMOPQ | 8 | THIN | 3 pairs alike. Organ is quiet (0.033). Nearly dead: `feedback` 0.07, `lfo_rate` 0, `lfo_am_sens` 0, `reverb` 0.04. |
| VASynth | 8 | THIN | Oscillator knobs live. `filter_cutoff` nearly dead (0.03), `filter_res` 0.13, `filter_env_depth` 0.21. |
| SNKWave | 8 | THIN | Only `waveform` moves; 6 of 28 pairs alike; lowest against highest waveform is 0.18 apart. The engine has little range: a small set is the honest size. |
| PS1SPU | 6 | THIN | 11 of 25 knobs never moved (noise, pitch modulation, the modulator group). Not measured. |
| RolandGP | 14 | THIN | Never moved: filter mode, resonance, curves, reverb settings. Not measured. |
| MAMERSA | 16 | THIN | Only `preset` moves. Not measured. |
| ZSG2, KS0164, SWP00, SWP20 | 5, 5, 6, 5 | THIN | Only volume moves. Not measured. |
| SCSP | 3 | THIN | Not measured. |
| ICS2115, K054539, C352, RF5C400 | 1 each | NONE | One preset each. Not measured. |
| MAMEAICA, MAMESWP30, MultiPCM | 0 | NONE | No preset. |
| CZ101 | own bank | not judged | `CZ101_PRESET_BANK` in `src/engine/cz101/cz101Presets.ts`; not counted here. |
| Speech: MEA8000 14, SP0250 14, Votrax 14, TMS5220 10, S14001A 16, VLM5030 16, HC55516 16 | | not judged | Counts only. A speech chip is judged on words, not on the distance measure used here. |

MAME chips judged: 4 GOOD from before, 1 GOOD this round, 17 THIN (21 chips with the four grouped ones), 9 NONE.

## Furnace chips

Counted from `FURNACE_PRESETS` and `FURNACE_CHIP_PRESETS` together. Almost every preset uses only a volume macro
(type 0); only 15 presets of OPNB and OPNBB use macro types 0 to 3; OPM, OPN, OPL and OPLL presets have no macro at all.
Arpeggio, duty, wave and pitch macros, the chips' hardware envelopes and sweeps are close to unheard.

| Group | Chips and preset counts | Verdict |
|-------|-------------------------|---------|
| Wide | OPNB 70, OPNBB 71 | GOOD by count; not measured |
| Medium | OPLL 16, SID6581 14, SID8580 12 | THIN (no macros; filter and ring/sync use not checked) |
| Small | GB 8, NES 7, OPL 7, C64 6, OPN 5, OPM 3, PSG 3, TIA 3, AMIGA 3, AY 2, PCE 2, VRC6 2, SNES 2, VIC 2, GBA 2 | THIN |
| One preset | N163, VERA, SCC, FDS, SAA, ESFM, OPZ, MMC5, PET, PCSPKR, ZXBEEPER, NDS, VB, SWAN, Lynx, T6W28, OPN2203, OPNA, OPL4, VRC7 | NONE (20 chips) |
| One bare preset: only `chipType`, no macro, wave or operator | AY8930, BUBBLE, DAVE, ES5506, GA20, K007232, K053260, MSM5232, NAMCO, PCMDAC, POKEMINI, POKEY, PONG, POWERNOISE, PV1000, RF5C68, SCVTONE, SM8521, SU, SUPERVISION, TED, UPD1771, X1_010, Y8950, YMZ280B, Furnace | NONE (26 chips) |

Furnace: 2 GOOD by count, 18 THIN, 46 NONE.

Other banks, counted only: GoatTracker SID presets about 50 (text count of `name:`, not from the structure), Hively 15.
klystrack and `src/constants/factoryPresets/sidPresets.ts` not counted.

## Finished this round: Ensoniq ES5503

- `src/engine/es5503/es5503Presets.ts`: 17 new presets beside "ES5503 Default" (unchanged: energy and zero crossings
  of its held C-4 are pinned in the test). All eight waves, the table sizes of 2, 4 and 8 waves per cycle, the sync and
  amplitude pair, the swap pair, one shot, 32 oscillators, slow and fast attack and release are each heard in at least
  one preset.
- Not built: Triangle Keys, Pulse Clavinet, Sync Saw, Single Oscillator Organ (each within 0.3 of another preset).
  Keys, piano and plucked sounds: **the engine has attack and release only, no decay**, so a held key never fades.
- **Pitch fault found, engine default:** the pitch register has 16 bits, and with the default resolution 7 and
  8 oscillators it is full at F-4 (`noteOn`, `ES5503Synth.cpp` line 340: 349.2 Hz x 256 x 65536 / 89488 = 65470).
  Measured: a sine at C-6 has 0.00 of its sound on the key with resolution 7 and 1.00 with resolution 4. The new presets
  set the resolution (4 for 8 oscillators, 2 for 32) and are on the key at C-4 and C-5. **"ES5503 Default" and a new
  instrument still play every key above F-4 at one pitch.** Repair: in `noteOn`, lower the resolution until the register
  fits (or default 4), then a WASM build. Not done here.
- Swap presets sound an octave below the key: the two oscillators take turns, one cycle each. The test says so.
- **Levels:** one key 0.36 to 0.45 as the product plays it (Default 0.45), peak below 0.66. Four keys reach 2.45, as
  "ES5503 Default" already did: the engine does not clamp and the product gain for this chip is about +4 dB. No new
  preset is louder than that. Whether 2.45 before the master is acceptable is a level question for the chip, not for
  the presets.
- Test: `src/engine/mame/__tests__/chipPresetsDiffer.test.ts`, one row per finished chip.

## Next batches, in order

1. **Engine repairs first (opus, C++ and one WASM build per chip):** UPD933 (dead knobs, silent presets), SN76477
   (silent Siren, 8 dead knobs), Astrocade (5 dead knobs), TIA (3 dead knobs), ES5503 pitch register, CEM3394 level,
   TMS36XX `decay_rate` and peaks above 1. Presets for these chips wait for the repair: a parameter the engine ignores
   must not be worked round.
2. **MAME sets on live engines (fable):** YMF271, YMOPQ, VASynth, UPD931 (also remove the identical ones by giving them
   their own sound under the same name only if the owner agrees), SNKWave (small set), TR707.
3. **Furnace FM (fable, skill furnace-fm):** OPM, OPN, OPL, OPZ, ESFM, OPNA, OPN2203, OPL4, VRC7, Y8950: operator sets
   with macros.
4. **Furnace pulse and wavetable chips (fable):** NES, GB, AY, AY8930, PCE, SCC, N163, FDS, VRC6, MMC5, SAA, POKEY, TED,
   VIC, PET, NAMCO, X1_010, SM8521, SWAN, Lynx, VB, T6W28, BUBBLE: duty, arpeggio, wave and envelope macros.
5. **Furnace SID (fable):** SID6581, SID8580, C64: filter, ring modulation, sync, pulse width macros.
6. **Sample chips (needs a decision on samples):** ICS2115, K054539, C352, RF5C400, MAMEAICA, MAMESWP30, MultiPCM, SCSP,
   ZSG2, KS0164, SWP00, SWP20, ES5506, GA20, K007232, K053260, RF5C68, YMZ280B, PCMDAC, SNES, AMIGA, NDS, GBA, PS1SPU,
   RolandGP, MAMERSA. Each one first needs to be measured.
7. **Speech chips:** judged on words; own brief.
8. **Counts still owed:** klystrack, Hively, GoatTracker and the SID factory bank, from their structures.
