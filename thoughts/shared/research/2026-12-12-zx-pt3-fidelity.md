---
date: 2026-12-12
topic: ZX 128 PT3 export fidelity (furnaceToPt3)
status: in progress, NOT done (owner rule: not done until every feature is 1:1)
---

# ZX PT3 export fidelity

Route: `exportZxFurnaceAyTap` -> `furnaceToPt3` (src/lib/export/zx/pt3Song.ts) -> `packPt3Tap`.
Measured with `tools/zx-pt3-check.ts --only <name>` (results in test-data/zx-pt3-check.json).

## Per-song before / after

| Song | Before | After (this change) | Remaining cause |
|---|---|---|---|
| AY-3-8910_Jam | pass by threshold; ch A noise 198/1249 bad; ch C pitch 10 + vol 168 of 732 bad (f1105 ref 133.5 Hz got 59.1 Hz); lossy: 04 dropped | ch A noise 198; ch C pitch 8 (f1105 ref 133.5 Hz got 198.6 Hz), vol 168; lossy: only "vibrato cycle does not fit 64 frames" (65 notes) | ch C f1104-1110 arp phase (effect 00 stage vs macro tick) undiagnosed; ch C vol and ch A noise undiagnosed; vibrato needs samples > 64 frames |
| AyMate | fail: ch C pitch 674/1189, env 1209/1209 | fail: ch B pitch 4, ch C pitch 33 (f64 -49c), env 1209/1209 | auto-env num/den macro: first value used, Furnace holds the released value |
| Drifting in Colour | fail: ch A 437, B 156, C 231, env 467 | not re-measured | 04 (now baked), EC/ED, release tails, > 15 ornaments, pitch macro dropped for space |
| Flat Wave Society | fail: ch A 49, B 64, C 53 | not re-measured | 03 portamento, 04, E5, edge notes |
| Second_Addition | fail: 22429 bytes > 16 KB | not re-measured | module size cap |
| Vectrex_Torture | fail: ch A 955, B 1014, env | not re-measured | 20/21/25/26 (AY envelope/noise commands), 04, E5, 03 |
| remark_music | fail: ch A pitch 176; ch B pitch 89 + vol 133 + onlyRef 222; ch C pitch 351 | fail: ch A pitch 0, noise 16, env 17; ch B pitch 73 (f1242 +342c), vol 15, onlyRef 198; ch C 0 | hardware envelope macros 4/6/7/8, 03, ch B silent frames |
| vibe_zone | fail: ch B pitch 47; ch C noise 312 | fail: ch B pitch 34 (f824 +37c); ch C noise 312 | macro > 64 frames (player limit), E0, noise macro |
| cardboardmywater, demoscenetypebeat | pass | pass expected (no 04/00+arp-macro paths), not re-measured | - |

Before: 3/10 pass. After: not counted (re-measure blocked, see below).

## Feature table (Furnace AY -> PT3), 1:1 measured on real songs?

| Feature | State | 1:1 measured? |
|---|---|---|
| Notes, instrument change | converted | yes (Jam ch A/B pitch 0 bad) |
| Volume macro (incl. release tail) | baked into sample volume | partly: Jam ch C vol 168 bad |
| Arp macro | ornament | yes alone; with 00 effect now summed (this change), Jam ch C 8 frames still bad |
| 00 arp effect | ornament (summed with macro, this change) | no (Jam f1105) |
| Pitch macro | sample tone offset | partly: dropped when 31 samples full |
| Wave macro (tone/noise/env mask) | sample masks | yes on Jam ch B |
| Noise freq macro | sample noise offset | no: Jam ch A noise 198 bad |
| Envelope / buzzer (auto-env 7/8) | envelope period | no: AyMate env 1209 bad (held value) |
| 0A volume slide | baked | yes (regression test exists) |
| 01/02 slides, E1/E2 | glissando | measured on Jam only |
| 03 portamento | not converted | no |
| 04 vibrato, E4 fine, E5 pitch | baked into sample tone offsets (this change) | no: phase drifts when loop + cycle > 64 frames |
| 05 vol slide + vibrato | not converted | no |
| EC note cut / ED note delay | not converted | no |
| 20/21/25/26 AY envelope + noise commands | not converted | no |
| continuousVibrato compat flag | not parsed by FurnaceSongParser | no |

## Root causes found

1. 04 vibrato dropped. Fix: bake `((depth*vibTable[pos]*fine)>>4)/15` into the sample tone offsets, sample unrolled to a whole vibrato cycle (pt3Song.ts `vibPitch`, `sampleBytes`). Regression test added.
2. 00 arp effect replaced the instrument arp macro. Furnace (ay.cpp calcArp) sums them. Fix: `arpWithMacro` builds one ornament of macro + effect stage. Regression test added. Jam ch C pitch bad 10 -> 8, still wrong at f1105.

## PT3 player limit that blocks 1:1

public/zx/pt3player.asm ~904-917 computes the sample position as `PsInSm*4` in 8 bits, so a sample holds max 64 frames.
A vibrato cycle plus loop over 64 frames drifts. Fix needs a 16-bit offset in the player, a rebuild through buildq, and new player.json hash. Not done.

## Blockers this run

`node_modules/.bin/tsx` disappeared mid-run (npx tried to fetch tsx 4.23.16, 404). Worked around with the cached npx tsx; Drifting, Flat Wave, Second_Addition, Vectrex not re-measured.
vitest not run: other sessions had vitest running.
