# PT3 near-bake slot sharing (row 1300, PT3-CH0-NEAR-SHARE)

Date: 2026-12-13. Exporter: `src/lib/export/zx/pt3Song.ts`.

## Problem
After 1521b58d28 (one weighted pool of bent samples filled to 31 slots), Vectrex_Torture ch0 f396-407 still played flat:
its vibrato sample ranked just past the cutoff. Many bent bakes differ only by a period unit or two (same vibrato on
neighbouring notes), yet each took its own slot.

## Change
- `nearBake`: a bent bake (pitch macro, 04 vibrato, E5) maps to the first earlier bake with the same loop, length and
  volume/mixer bytes whose tone offsets play every frame within `near` cents of its own pitch (on the note's base period).
  Mapped bakes share the key, the slot and the summed `bentFrames` weight.
- `NEAR_LADDER = [0, 20, 35]`: `furnaceToPt3` builds with 0 (identical bakes only), and only if bent samples are still
  dropped tries 20 then 35, keeping the step with the fewest dropped notes (first that drops none).

## Measurements (zx-pt3-check --frames 2400, pitchBad ch0/ch1/ch2)
| Song | HEAD | ladder (shipped) | always 20 | always 35 |
|------|------|------------------|-----------|-----------|
| Vectrex_Torture | 363/30/0 = 393 | 334/39/0 = 373 | 373 | 322/39/0 = 361 |
| AyMate | 0/67/33 | 0/67/33 | 0/43/32 | 0/43/32 |
| remark_music | 0/87/0 | 0/87/0 | 0/89/0 | 0/89/0 |
| vibe_zone | 0/0/0 | 0/0/0 | 0/3/0 | 0/7/0 |
| other 5 (Jam, Drifting, Flat Wave, cardboard, demoscenetypebeat) | unchanged in every variant | | | |

Second_Addition printed no pitch line in any variant (same before and after).
Always-on sharing helps AyMate but makes remark_music and vibe_zone worse, so the ladder ships: no song gets worse.
vectrex-pt3-check Vectrex_Torture: 0 diffs. ch0 f396-407 now bend (got 443..430 tracking ref 444..432).

## Open
- Torture ch1 30 -> 39: sharing errors stack on the bake's own error near f2082-2111 (bass ~96 Hz). The cents check
  compares against the own bake, not the reference, so a share can push a frame already 20c off past 35c.
- Greedy first-seen canonical: notes 1264-1303 ch0 map onto a bake with a different vibrato phase/speed (period 16
  vs 20 frames), within 35c per frame but audibly off. A better canonical (heaviest weight, or the bake that minimises
  the max deviation over its group) or an error budget that includes the own bake's quantisation could recover
  AyMate's 24 frames without the remark_music/vibe_zone regressions.
- Canonical mapping is computed once per raw key (first base period); identical raw bytes on another note reuse it.
- Not tried: ornaments for vibrato, tone-offset columns via note offset reuse.
