---
date: 2026-12-16
topic: DUB-1 generator Song Throw Level (FM1DUB_THROW_LEVEL) for thrown stabs ~+2.5 dB over unthrown
status: done - per-piece level in writeFm1DubSong.ts (owner decision "Level per piece")
---

# DUB-1 Throw Level: thrown minus unthrown chord stabs, per song

Harness: `/private/tmp/claude-501/s/078323436060/scratchpad/t23/peak.c` (copy of `tame/peak.c`, adds env `BARS`;
build `cc -O2 -DEN_HOST -I fm1dub-wasm/upstream -I fm1dub-wasm/src peak.c -lm`). Each song generated into its own
dir (`t23/p<piece>s<seed>/ev.bin`), then tracker replay with `TLEVEL=<L> LANES=0 WIN=16` (chord voice alone, 16-row
peak per stab, writer routing). Value = mean dB of thrown stabs minus mean dB of unthrown stabs in the section;
stabs below -100 dB (chord fader shut) dropped. Summary script `t23/summ.sh`.

Song length: full piece (max_bars 400, piece's own intro). With the dialog default Bars = 32 the whole song is the
intro (no main section at all), so main could only be measured on full-length pieces.

## Main section (n = thrown stabs in main)

| song | n | L0 | L10 | L20 | L30 | L40 | L50 | L60 | L100 |
|------|---|----|-----|-----|-----|-----|-----|-----|------|
| p0s1 | 19 | -0.1 | -0.3 | -0.2 | +0.5 | +1.4 | +2.2 | +3.0 | +5.3 |
| p0s2 | 12 | +0.3 | +0.2 | +0.4 | +1.0 | +1.6 | +2.2 | +3.0 | +5.5 |
| p0s3 | 30 | -0.1 | -0.1 | +0.3 | +1.2 | +2.0 | +2.8 | +3.5 | +5.7 |
| p1s1 | 0 | - | - | - | - | - | - | - | - |
| p1s2 | 6 | +0.1 | +1.2 | +2.4 | +3.6 | +4.6 | +5.4 | +6.1 | +8.3 |
| p1s3 | 3 | +0.5 | +2.2 | +3.6 | +4.9 | +5.9 | +6.8 | +7.5 | +9.4 |
| p2s1 | 22 | +0.2 | +0.0 | +0.2 | +0.8 | +1.6 | +2.4 | +3.2 | +5.7 |
| p2s2 | 21 | +0.3 | +0.1 | -0.0 | +0.2 | +0.7 | +1.2 | +1.9 | +4.4 |
| p2s3 | 25 | -0.0 | -0.1 | +0.1 | +0.5 | +1.1 | +1.8 | +2.5 | +5.0 |
| p3s1 | 16 | -0.8 | -0.1 | +0.7 | +1.4 | +2.1 | +2.8 | +3.5 | +5.7 |
| p3s2 | 15 | -0.2 | +0.7 | +1.6 | +2.4 | +3.0 | +3.7 | +4.3 | +6.5 |
| p3s3 | 17 | -0.7 | +0.3 | +1.2 | +2.1 | +2.8 | +3.5 | +4.2 | +6.4 |
| **median (11)** | | 0.0 | +0.1 | +0.4 | +1.2 | +2.0 | +2.8 | +3.5 | +5.7 |

L0 sanity: throw off gives ~0 dB everywhere (thrown and unthrown stabs equal), as expected.

## Outro (thrown minus unthrown)

L40: -5.2 .. +2.3 (median about -1.4); L100: -1.4 .. +6.3. At L40 only piece 1 (+1.6, +0.9, +2.3) and p3s2 (+0.2) have outro throws over the unthrown stabs.

## Intro

Few thrown stabs (0-5 per song), noisy: L40 -10.8 .. +6.6.

## Verdict

No single level fits "median about +2.5 dB, no song over +4 dB". Pieces 0, 2, 3 (9 songs) sit at +1.2..+3.7 at
L50 (median +2.4 there), but piece 1 rises much faster with the level: +5.4 / +6.8 at L50, +4.6 / +5.9 at L40. To
keep piece 1 under +4 needs about L25-30, which leaves pieces 0 and 2 at +0.2..+1.2 (throw barely audible).
Piece 1 main has few throws (6 and 3; seed 1 has none), so its means are less stable.
The previous "+6 dB at 40" came from piece 1 (seed 11), the outlier piece.

Options: (a) L50, accept piece 1 at +5..+7; (b) L40, median +2.0, piece 1 +4.6..+5.9; (c) per-piece level in the
generator (piece 1 ~25, others ~50) - a code change in writeFm1DubSong.ts.

## Final: level per piece (owner decision "Level per piece")

`FM1DUB_THROW_LEVEL` in `src/lib/fm1dub/writeFm1DubSong.ts` is now a table indexed by piece. Re-measured with the same
harness (`TLEVEL=<L> LANES=0 WIN=16`, main section, thrown minus unthrown mean dB). Data:
`t23/p0s?/c_55.tsv`, `t23/p1s?/c_18.tsv`, `t23/p2s?/c_60.tsv`, `t23/p3s?/c_40.tsv`.

| piece | level | seed 1 | seed 2 | seed 3 | median |
|-------|-------|--------|--------|--------|--------|
| 0 | 55 | +2.6 | +2.6 | +3.1 | +2.6 |
| 1 | 18 | - (no main throws) | +2.2 | +3.4 | +2.8 (mean of 2) |
| 2 | 60 | +3.2 | +1.9 | +2.5 | +2.5 |
| 3 | 40 | +2.1 | +3.0 | +2.8 | +2.8 |

Every song is within +1.9..+3.4 dB. A piece past the table (none: the firmware has four) falls back to 40.
