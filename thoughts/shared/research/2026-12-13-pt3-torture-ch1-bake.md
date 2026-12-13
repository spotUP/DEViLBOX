---
date: 2026-12-13
topic: PT3 exporter - Vectrex_Torture ch1 out of tune (f2082-2111)
status: fixed (residual noted)
---

# Vectrex_Torture ch1: slide played too slow in the PT3 export

## Symptom
zx-pt3-check, 2400 frames: ch1 had 39 pitchBad frames. Around f2082-2111 the export played 127/128 -> 117 Hz
where Furnace plays 124 -> 114 Hz.

## What plays there
Not a bent sample. Note C3 (Furnace nv 36, PT3 n 24) with a 01/02 slide under non-linear pitch
(linearPitch 0). The exporter turns it into PT3 glissando, one row = 6 frames.

Raw ch1 periods: the reference (Furnace at 1.5 MHz) rises about +3.9 per frame, 688 at f2064 to 868 at f2111.
The ideal ZX value is ref * 1773400 / 1500000, about +4.65 per frame. The export rose +5 per frame and stalled
for 4-5 frames at a time (863, 873, 933, 944). Those stalls are refits with d=4 steps, made after the reuse
check failed at 35 cents.

## Root cause
pt3Song.ts modelled Furnace's non-linear period slide at a hard-coded 1789773 Hz AY clock (clockSel 0).
There was a "shortcut" comment that said clockSel was not read. Vectrex_Torture sets clockSel=4, which is 1.5 MHz.
A non-linear slide moves the period register, so in Furnace the slide is 1.19x faster in pitch than the
exporter modelled. Fixed envelope periods were converted from the wrong clock in the same way.

## Fix
`furnaceAyClock(m)` reads `chipFlags[0]`: clockSel uses the ay.cpp setFlags map, and customClock wins when it
is above 0. On AY8930, clockSel 15 falls back to the default. The exporter now uses that clock for
toPos/posHz (slides), the fixed envelope period conversion, and the 4095 period floor in furnaceHz
(pickTuning, placeNote). Regression test: pt3Song.test.ts "models non-linear slides at the song AY clock".

## Measurement (zx-pt3-check --frames 2400, pitchBad ch0/ch1/ch2)
| Song | Before | After |
|---|---|---|
| AY-3-8910_Jam | 0/0/0 | 0/0/0 |
| AyMate | 0/67/33 | 0/67/33 |
| cardboardmywater | 0/0/0 | 0/0/0 |
| demoscenetypebeat | 0/0/0 | 0/0/0 |
| Drifting in Colour | 688/293/274 | 688/293/274 |
| Flat Wave Society | 76/113/165 | 76/113/165 |
| remark_music | 0/87/0 | 0/87/0 |
| Second_Addition | no build (22429 B) | no build (22429 B) |
| Vectrex_Torture | 322/39/0 | 215/14/0 |
| vibe_zone | 0/0/0 | 0/0/0 |

On Vectrex_Torture, ch1 envBad also went from 884/884 to 577/884. vectrex-pt3-check on Vectrex_Torture: diffs=0.

## Open
- Torture ch1: 14 frames are left. The first is f2056, at -35 cents, which is the checker's threshold. The cause is glissando
  fit noise: the fit is least-squares with no intercept, so the first frame of a row starts off, and the reuse check
  lets the drift build up to 30-35 cents.
  An offset-aware fit or a tighter reuse limit would be the next step.
- Torture ch0: 215 frames are left, first f444 (689 vs 644 Hz). Not investigated.
