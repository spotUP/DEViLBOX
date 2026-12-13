---
date: 2026-12-13
topic: PT3 export, bent-sample slot allocation (PT3-VIB-SLOT-ALLOC)
status: done (partial win on Vectrex_Torture ch0)
---

# PT3 bent-sample slot allocation

## Change (src/lib/export/zx/pt3Song.ts)

- The halving `vibCap` search in `withTails` and the `bendCap` 31..0 loop in the mask search are gone.
- buildPt3 now reports `bentFrames`: per bent sample (pitch macro, 04 vibrato, E5; keyed by sample bytes, so identical
  bakes already share one key) the number of played frames where the unbent fallback is more than 35 cents off
  (`BENT_CENTS`, the zx-pt3-check tolerance). Frames are tracked per channel across note, mid-note 0xD0+ switch,
  note off and song end, with sample loop wrap.
- `withTails` ranks all bent samples in one pool by that weight and keeps the heaviest prefix (`bentKeep`), filling
  every free slot; it refills while kept samples free their plain fallbacks, and steps down by one when past 16 KB.

## Results (zx-pt3-check, pitchBad ch0/ch1/ch2, lossy)

| Song | HEAD | Now |
|---|---|---|
| Vectrex_Torture 1500 frames | 214/61/0, 11 | 232/0/0, 11 |
| Vectrex_Torture 2400 frames | 342/224/0, 11 | 363/30/0, 11 |
| AyMate | 0/4/33, 7 (FAIL, pre-existing) | 0/4/33, 7 |
| cardboardmywater | 0/0/0, 2 OK | 0/0/0, 2 OK |

Full-song pitchBad 566 -> 393. vectrex-pt3-check Vectrex_Torture stays OK (diffs=0).

## Open

- ch0 f396-407 (order 2 row 2) is still flat: its sample saves ~12 frames and sits at the 31-slot cutoff
  (weights ...14,14,13,13 | 12,11,10...). ch0 got slightly worse (342 -> 363) because slots moved to ch1 samples that
  save more frames. Fixing it needs more slots (e.g. sharing near-equal bakes by tolerance, not by exact bytes).
- Tried and rejected: ranking a vibrato sample last when a kept one of the same setting sits within 3 semitones
  (vibNear). Result 243/72/0: the shared neighbour bake is audibly off.
- Second_Addition: still 22429 > 16384 bytes, unchanged by this work (module size is not driven by bent samples there).

## Test

`keeps the vibrato sample that bends the most frames when vibrato samples outnumber the free PT3 slots` in
src/lib/export/zx/__tests__/pt3Song.test.ts: HEAD keeps early short notes (largest tone offset 5), now the long C-2
note keeps its sample (94).
