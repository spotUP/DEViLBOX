---
date: 2026-12-28
row: HYBRID-SOUND-CHOICES
status: measured; T3 not reached
---

# Amiga Hybrid: savings that change the sound, as listening pairs

Goal T3: 16 filtered voices with all four sends at or under 60 % of a 50 MHz 68060 (1048.8 counted cycles a sample
at 28604 Hz; 17.48 cycles a sample = 1 %).

## State

The core in the tree was not edited. Seven copies of `amiga-hybrid/core` live in scratch
(`/Users/spot/.claude/jobs/94249c85/tmp/hybpairs/core_*`), made by `mkvariants.py` there; all seven assemble.
One queue job (`chain.zsh`, purpose "devilbox: hybrid sound choices") compiles the driver `drv2.c`, counts the cycles,
renders the pairs and writes `results.txt`. Its exit code goes to `build.rc`:
0 = everything made, 1 = a run failed (lines `rc N`), 3 = driver did not compile, 4 or 5 = Desktop folder not made or
already filled. The owner's folder is `~/Desktop/DEViLBOX Amiga Hybrid cheaper voices/`.
Run finished, exit 0. Raw lines: `hybrid-sound-choices-2026-12-28.measured.txt`; driver, variant maker, chain and
analysis beside it (`.drv2.c`, `.mkvariants.py`, `.chain.zsh`, `.analyse.py`).

### Counted, 16 held voices, switch byte 0x1f, four sends at 128 (cycles a sample / percent)

| Core | Steady cutoff | LFO on cutoff | Saved, points |
|---|---|---|---|
| no voices | 262.0 / 14.99 | | |
| as in the tree, switch 0x15 | 1102.5 / 63.07 | | (the earlier 62.95 figure, reproduced) |
| as in the tree | 1280.4 / 73.25 | 1432.4 / 81.94 | |
| filter with 2 multiplications | 1217.9 / 69.67 | 1370.7 / 78.41 | 3.58 / 3.53 (3.9 cycles a voice-sample) |
| sends at half rate (model) | 1211.8 / 69.33 | 1363.8 / 78.02 | 3.92 / 3.92 (4.3 a voice-sample) |
| 2 coefficient runs | 1280.2 / 73.24 | 1425.9 / 81.57 | 0.01 / 0.37 |
| those three together | 1149.2 / 65.74 | 1295.1 / 74.09 | 7.51 / 7.85 |
| 64-sample slices (calculated) | minus 81.6 | minus 157.6 | 4.67 / 9.02 = half of the work outside the sample loops (163.2 and 315.2 cycles a sample) |
| all four | about 61.1 % | about 65.1 % | |

The four sends and the two extra effects cost 10.2 points over the earlier figure (4.3 of them with no voice at all).

### Freeze

16 held voices of the first filtered instrument of awake16 (instrument 10, its own patch): live 1736.2 / 99.32 %,
frozen 1330.6 / 76.12 %. Freeze saves 23 points on that instrument, but the frozen voices alone still cost 66.8 cycles
a voice-sample, not the 43 of the proposal: `control` ran in full every slice (418.7 cycles a sample outside the
loops). This instrument is not the one of the other rows, so the figure cannot be added to them.
The listening pair for freeze failed: in awake.hyb the frozen run was bit-equal to the live run with equal cycles, so
the frozen render was not in use there. Cause not found. No freeze files are on the Desktop.

### Difference under the original (RMS of the difference, dB)

| Saving | filter sweep | awake 20 to 50 s | acid-grit 10 to 40 s |
|---|---|---|---|
| filter with 2 multiplications | 50.2 | bit-equal | bit-equal |
| sends at half rate | 21.8 | 39.7 | 47.0 |
| 2 coefficient runs | 61.1 | bit-equal | bit-equal |
| 64-sample slices (model) | 7.4, level -1.33 dB | 3.8 | 14.5 |
| all four | 6.9, level -1.32 dB | 3.8 | 14.5 |

Peaks: awake -8.6 dBFS, acid-grit -6.0, sweep -10.6; no clipping. Level change of the other rows under 0.1 dB.

The 64-sample figures are too large to trust. The model takes only the first answer of the two `control` calls of a
slice pair: called twice in one slice, `control` answered "dead" for fresh notes in the first round. The number of
calls is not that of the original (133002 against 126765 on awake) and the sweep count trebled. Read these pairs as
"model, probably faulty", not as the sound of 64-sample slices.

### First round, discarded

The first round set parameters 10 to 13 as sends; they are the amplitude envelope (parameter number = patch byte).
Its figures (98 %) and WAVs were wrong and are gone.

## Method

- Counted cycles, not timed: Musashi instruction hook, 1 cycle an instruction, multiply 2, `divu.w` 22, long divide 38,
  `rts` 7, `movem` 1 a register. The same weights as the three earlier reports. Nothing ran on a real 68060; the skill
  says counted and real time differed by a factor 0.95 to 1.4 in our effects.
- T3 case: `awake16.hyb` (16 tracks), song stopped, 16 held voices of the first subtractive instrument, filter on,
  drive off, all four send amounts 100, switch byte 0x1f, 20 s. Once with a steady cutoff ("16 0"), once with the LFO
  on the cutoff ("16 1"), and 0 voices for the floor.
- The earlier figure 62.95 % was not "two sends": the old driver set the send amounts 200, 60, 2, 0, so three send
  loops ran, with switch byte 0x15.
- Switch byte 0x1f is refused by the validator for these songs ("delay time is zero": the second delay has no time).
  This is why every `four/` line of the earlier lane was empty. The driver copies the settings of the first delay into
  the second when it sets the byte.
- Pairs: awake 20 to 50 s, acid-grit 10 to 40 s, and a filter sweep (awake instrument, 4 notes, one struck again
  every 0.75 s, cutoff 60, resonance 200, LFO on cutoff 230 at rate 220, 12 s), all with switch byte 0x1f. Before and
  after use the same gain (14-bit Paula value times 4 into 16 bit), so the loudness is that of the core; peaks are
  in the results. Difference in dB = RMS of (after minus before) under the RMS of before.

## The five savings

| Saving | Built how | Counted a voice-sample (from the loops) | At 16 voices |
|---|---|---|---|
| 64-sample control slices | Sound model only: every second slice skips `control` and keeps gain, send gain and filter coefficients; the other slice runs `control` twice. Not a fast build. | half of all work outside the sample loops; measured as `nonloop` / 2 | earlier estimate 7 to 11 points |
| Filter with 2 multiplications | Real loop: the band state holds G times the band, A is multiplied by G once a run. Plain lowpass without drive only. | 4 (16 instead of 20 in the filter part) | 3.7 points |
| Sends at half rate | Model: the send loops add the mean of two voice samples to both bus slots. | 5.5 with four sends (12.5 instead of 18); nothing with one send | 5 points here; the real gain is effects at half rate, not built |
| 2 coefficient runs | Real: 2 runs a slice instead of 4 while the cutoff moves. | about 2.25 while sweeping, 0 when steady | about 2 points, sweeping only |
| Freeze of filtered voices | No core change: the driver turns every subtractive instrument with its filter on into a frozen one (1.0 s, notes 25 to 72). | measured 66.8 frozen against 92.1 live (instrument 10) | 23 points on that instrument |

Known limits of the models:
- 64-sample model: acid voices are held the same way without proof that `control` leaves nothing else behind for
  them; a garbage difference on acid-grit would show it. The cycle figure is a calculation, the model itself is slower.
- 2-multiplication filter: the state is not rescaled when the cutoff moves, and the product A times G loses bits at
  low cutoff. A form that tracks the scale saves about 1 cycle only.
- awake has few filtered voice-slices (17008 in 200 s) and acid-grit none (acid voices use their own ladder), so the
  filter savings can hardly be heard in the two songs. The sweep pair carries them.

## T3 verdict

Not reached. With all four sends, 16 filtered voices cost 73.3 % steady and 81.9 % with the LFO on the cutoff.
The three built savings bring that to 65.7 % and 74.1 %. With 64-sample slices added by calculation: about 61.1 % and
65.1 %. No set of the four reaches 60 %; the smallest set that comes closest is filter with 2 multiplications +
sends at half rate + 64-sample slices (the 2 coefficient runs give 0.4 points at most).
What could close the gap, not measured here: effects at half rate (the floor is 15.0 % with no voice), a
steady-skip for frozen voices, or 12 voices instead of 16.

## Not verified

- No real 68060 timing.
- Nobody listened; the dB figures are the only judgement.
- The 64-sample sound model is not proven; the freeze pair failed.
- The rows "lowpass" in the measured file equal the plain rows: the held voices already take the plain lowpass loop.
- Half-rate effects (the large part of "sends at half rate") are not built.
