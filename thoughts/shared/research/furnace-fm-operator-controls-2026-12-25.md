---
date: 2026-12-25
topic: FM operator controls, Furnace against the DEViLBOX editor
tags: [furnace, fm, opn, opm, opz, opl, opll, esfm, editor, controls]
status: complete
---

# FM operator controls: Furnace, the chip and our editor

Read from Furnace's own code: `src/gui/insEdit/insTabFM.cpp` (what is shown) and `src/engine/platform/`
`genesis.cpp`, `ym2203.cpp`, `arcade.cpp`, `tx81z.cpp`, `opl.cpp`, `opll.cpp`, `esfm.cpp` (what is written).
Our side: `OperatorCard` in `src/components/instruments/editors/FurnaceEditor.tsx` and `getChipParameterRanges` in
`src/lib/furnace/fmOperatorModel.ts`. "Same" means that Furnace shows it, the chip writes it and our editor shows it
with that range. Much of the original finding was already repaired in commit 33a64faad1.

## Our chips

| Furnace instrument | Our synths |
|---|---|
| OPN, OPN2 | OPN (YM2612), OPNA, OPNB, OPNBB, OPN2203 |
| OPM | OPM (YM2151) |
| OPZ | OPZ (YM2414) |
| OPL | OPL (played by an OPL3), OPL4, Y8950 (an OPL1 class chip). No synth of its own plays a bare OPL2 |
| OPLL | OPLL, VRC7 |
| ESFM | ESFM |

## Fields

| Field (config key) | OPN, OPN2 | OPM | OPZ | OPL3, OPL4 | OPL, Y8950 | OPLL | ESFM |
|---|---|---|---|---|---|---|---|
| Enabled | same | same | same | none | none | none | none |
| Total Level (`tl`) | 0-127 | 0-127 | 0-127 | 0-63 | 0-63 | 0-63, carrier 0-15 | 0-63 |
| Attack, Decay (`ar`, `dr`) | 0-31 | 0-31 | 0-31 | 0-15 | 0-15 | 0-15 | 0-15 |
| Sustain Rate (`d2r`) | 0-31 | 0-31 | 0-31 | none | none | none | none |
| Sustain Level, Release (`sl`, `rr`) | 0-15 | 0-15 | 0-15 (note 1) | 0-15 | 0-15 | 0-15 | 0-15 |
| Multiplier (`mult`) | 0-15 | 0-15 | 0-15 | 0-15 | 0-15 | 0-15 | 0-15 |
| Detune (`dt`) | -3 to +4 | -3 to +4 | -3 to +4 | none | none | none | ESFM block |
| Coarse Detune (`dt2`) | none | 0-3 | 0-3 | none | none | none | none |
| Rate Scaling (`rs`) | 0-3 | 0-3 | 0-3 | none | none | none | none |
| Amplitude Modulation (`am`) | same | same | same | same | same | same | same |
| SSG Envelope (`ssg`) | off + 8 shapes | none | see below | none | none | see Sustain | none |
| Level Follows Volume (`kvs`) | same | same | same | same | same | none | same |
| Waveform (`ws`) | none | none | 0-7 | 0-7 | none. **We showed 0-7: removed** | none (note 2) | 0-7 |
| Key Scale Level (`ksl`) | none | none | see below | 0-3. **We showed register bits: corrected** | as OPL3 | 0-3, in order | as OPL3 |
| Vibrato (`vib`) | none | none | none | same | same | same | same |
| Sustain (`sus`; OPLL `ssg` bit 3) | none | none | see below | same | same | same | same |
| Key Scale Rate (`ksr`) | none | see note 3 | see below | same | same | same | same |
| Amplitude, Vibrato Depth (`dam`, `dvb`) | none | none | see below | none | none | none | one bit. **We showed knobs: now switches** |

### OPZ: fields that mean something else there

| Name in our editor | Name in Furnace | Key | Range | Register | State before |
|---|---|---|---|---|---|
| Envelope Shift | EnvShift | `ksl` | 0-3 | C0h bits 6-7 | same |
| Reverb | Reverb | `dam` | 0-7 | C0h bits 0-2 | same |
| Fine Tune | Fine | `dvb` | 0-15 | 40h bits 0-3 | same |
| Fixed Frequency, Block, Number | Fixed, Block, FreqNum | `egt`, `dt`, `mult` and `dvb` | on/off, 0-7, 0-255 | 80h bit 5, 40h | same |
| Total Level Ramp | TL Ramp | `ksr` | on/off | 60h bit 7 | **missing, added** |
| Tremolo Sensitivity | Tremolo Sensitivity | `ssg` | 0-3 | A0h bits 5-6 | **missing, added** |
| Pitch Control (only with Fixed Frequency on) | Pitch control | `sus` | on/off | which macros write 40h | **missing, added** |

### Key scale level order

The OPL chips and ESFM hold the two bits swapped. Furnace shows 0, 1, 2, 3 in order of strength through
`kslMap = {0, 2, 1, 3}`; the stored value stays the register bits. Our knob showed the stored value, so step 1 was
stronger than step 2. The OPLL has no swap in Furnace.

### ESFM operator block

Delay, output level, modulation input, left, right, semitones, detune, fixed frequency and the noise mode were
already in the Operator Routing panel.

## Notes

1. `tx81z.cpp` limits the OPZ release to 1-15; Furnace's slider still offers 0.
2. The OPLL half sine bits are one switch for each operator, in the voice panel.
3. TL Ramp of the OPM exists only on the YM2164: Furnace shows it when the song's chip flag says so. Our OPM is a
   YM2151, so the field is not applicable.

## Two deliberate differences from Furnace

- **OPZ Pitch Control.** Furnace hides Block and FreqNum when it is on. The chip still starts from them until an
  operator macro moves the frequency, so we keep them visible.
- **OPLL preset (1-15).** Furnace hides the operators. The chip then uses only the carrier's level. We keep the
  operators visible and say so in a line above them, because the owner wants no control to hide.

## Proof

`src/test/audio/__tests__/fmOperatorRegisters.test.tsx` (17 of 17 on the new source): for each of eight synths, every
field in the table is present, no field of another chip is, and turning it changes the registers of that chip.

Exception: Furnace's OPZ register list holds one byte for the two registers at 40h and one for the two at C0h, so
Multiplier, Detune, Waveform, Fine Tune, Coarse Detune and Sustain Rate of the OPZ are proven by the rendered sound
(same file and `esfmDefaultSound.test.tsx`).
