---
date: 2026-12-17
topic: CustomMade (cm.viking_child) + Quartet PSG (horror zombies from crypt.sqt) - is the grid the stored pattern data?
status: re-verified; no decoder change needed; one display decision open per format
agent: afb0a289 (session a33690), ledger PATTERN-DATA-REAL
---

# Real stored pattern data: CustomMade and Quartet PSG

Owner rows PATTERN-DATA-WRONG / CUSTOMMADE-BOGUS-NOTES (2026-12-10): "it sounds fine, the pattern data is wrong",
"extract the real pattern data, not guess". Since then four agents changed the decoders (d59b25bfac, fa0d6fbd87,
46ba499355, 438954cd80, c13f10dac1, e91db46e2b). This pass re-measures both songs against the file bytes.

## CustomMade (public/data/songs/custommade/cm.viking_child)

Stored structure (CustomMade_v1.asm lbC000304..lbC000466; detail in thoughts/spot/custommade-real-patterns-2026-12-15.md):
- per voice a voice list of 12-byte entries `track.l, ?.w, transpose.w (+6), ?.w, repeat.w (+10)`, `-1` = loop;
- per track, per step: `80 xx` arp table, `81 nn ss dd` porta, `82 xx` instrument, `84 xx` envelope speed,
  `83`/`85` song end, negative = track end, else `nn dd` (note byte, dd rows).

Grid (`decodeCustomMadeGrid`, src/lib/import/formats/CustomMadeParser.ts): one cell per stored `nn dd` / `81` step at its
start row, note = byte + 1 (typed), transpose in playTranspose, `80`/`84` as Axx/Sxx, instrument only where `82` changes it.

Measured 2026-12-17 (scratch script over decodeCustomMadeGrid):

| Voice | Voice list (file offset: track, transpose, repeat) | Track start rows |
|------:|----------------------------------------------------|------------------|
| 0 | 1CAC:$1D79 t24 x2, 1CB8:$1F16 x1, 1CC4:$1D79 x1, 1CD0:$1FAD x1 | 0, 256, 512, 640 |
| 1 | 1CE0:$1DEE x10, 1CEC:$200A x32 | 0, 640 |
| 2 | 1CFC:$1EC4 x5, 1D08:$1FA0 x2 | 0, 640 |
| 3 | 1D18:$1E61 t12 x2, 1D24:$1ED5 x2, 1D30:$1E61 x1, 1D3C..1D60:$1F89 t12/t10/t12/t10 x2 | 0, 256, 512, 640 (transpose flips at 704, 768, 832) |

Every voice list pass is exactly 896 rows (14 x 64) and every entry (and every transpose change) starts on a multiple of
64 rows. So for this song the 64-row display patterns never cut through an entry boundary: pattern N row 0 is always the
start of a stored track pass. Track lengths: $200A 8 rows, $1F89 32, $1DEE 64, $1D79/$1EC4/$1E61/$1FA0 128, $1F16/$1FAD 256.
Repeats of the same track inside one pattern are not marked (e.g. voice 1 $200A shows 8 times per pattern).

Grid rows vs literal bytes are pinned in src/lib/import/formats/__tests__/customMadeRealPatterns.test.ts (voices 0/2/3 at
$1D79/$1E61/$1EC4). Pitch oracle: src/engine/__tests__/customMadeGridMatchesUade.test.ts.

Not in viking_child but wrong vs asm (lead from 2026-12-10, unfixed, affects other songs only): repeat 0 is treated as 1
(asm: 0 -> $FFFF = forever) and the $270F -> $3E patch is applied to every entry (asm: first only). No song in
public/data/songs/custommade has repeat 0 or $270F, so there is nothing to measure it against here.

## Quartet PSG (public/data/songs/quartet-psg/horror zombies from crypt.sqt)

Stored structure (detail: thoughts/spot/quartet-real-patterns-2026-12-13.md): no pattern table, no order list. Per song a
16-byte header (word +4 = row step in sub-ticks) and three voice streams of 12-byte records P (note), R (rest),
S (slide / tie), V (instrument), l/L (loop start / end + count), F (stream end). The grid (`buildQuartetGrid`,
src/lib/import/formats/quartetPsgGrid.ts) walks these records: one row per header step, P/S at their start row,
R after a sounding note = note-off, rate-0 S onto the sounding note = tie (no cell), loops unrolled.

Measured 2026-12-17 over both .sqt files, all 7 songs:
- every P/R/S duration is a multiple of the header step (0 exceptions in 790 + 485 + 387 timed records), so one
  grid row = one stored step, with no rounding;
- no two P/S records of one pass land on the same row (0 collisions), so no stored note is dropped;
- song 0 has no real slides (only rate-0 ties); song 1 has 102 real slides whose rate long (96..2592) has no column
  (shown as target note + 3-00).

Loop blocks (rows, body x passes) for song 0: voice 1 @680 20x6; voices 2/3 40-row blocks at 0, 40, 80, 200, 240,
280, 540, 580 plus 10-row blocks at 330 (x3), 630 (x7), 800 (x12) and 5-row at 985 (x7). Song 1: 64-row blocks x16.
The 64-row display patterns therefore line up with song 1 but not with song 0's 40-row blocks.
Header bytes +6/+7 read 04 04 (warlock song 0: 03 04), +2 reads $10 (warlock song 0: $0C): plausibly a time signature
and steps per bar, but the player code does not read them, so they are not used (no guessing).

## Open decisions (owner)

1. Quartet song 0: cut display patterns at the stored loop-block starts (40 rows here) instead of fixed 64 rows.
   The blocks differ per voice (10/20/40/5), so any cut is a choice, not stored data.
2. CustomMade: show tracks as their own patterns with per-voice order lists (needs a per-channel order view; only
   MusicLine has one). For viking_child the 64-row cut already lands on every entry start.
3. Quartet song 1: show the slide rate (a 32-bit value; no tracker effect byte holds it).

## CUSTOMMADE-CH1 (agent a33690, 2026-12-17): channel 1 instruments, effect columns

Owner report: "bogus notes the viking child crack channel 1"; "channel 1 shows no instrument numbers, no channel shows effect commands".

- Pitch: no divergence. `CM_SECONDS=120` customMadeGridMatchesUade: grid note-ons 261/448/28/296 vs UADE 259/449/29/297, compared 1030, wrong 0 (playTranspose included). Channel 1 notes are the stored track bytes.
- Instruments: CustomMadeParser.ts `cellOf` showed the instrument only when it differed from the voice's previous note (`newInstrument`). Voice 0 plays instrument 6 for most of the song, so after row 0 its column was empty, including steps that store their own `82 05` (row 128, row 512). Fix: every note shows the instrument the replayer uses (last stored $82). Edit semantics unchanged: an instrument change on a step without its own $82 is still refused.
- Effects: decoded ($80 arpeggio A, $84 envelope speed S, $81 portamento speed as 3xx) but channels had no `channelMeta`, so one effect column showed and the second slot (`84 01` on voice 2 row 0) was hidden. Fix: `channelMeta { effectCols: 2 }` on all four channels. Effects are sparse in this song because the track data holds few commands (voice 0: A00 rows 0/128/512, S02 row 640, 304 rows 704/832/872, S00 row 894). The replayer has no other step commands ($83/$85 song end, negative track end).
- "crack" on channel 1 as an audio crackle was not investigated (UADE audio path, not the grid).
