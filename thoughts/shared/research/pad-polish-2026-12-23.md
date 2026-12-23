---
date: 2026-12-23
topic: X/Y effect pad polish - shared echo and reverb ("Space"), tail after release, every program checked for raw edges
tags: [xy-pad, kaoss-pad, echo, reverb, tail, space-knob, offline-measurement]
status: owner-test-pending
---

# X/Y effect pad polish

Owner: "the fx pad is dry it doesnt sound good we need echo reverb etc to make it sound nice" and
"the korg kaosspad feels much more less raw than ours for all modes".
Brief: `thoughts/spot/briefs/pad-sound.md`. Ledger row: PAD-TOO-RAW in `thoughts/spot/todos.md`.

Nothing here was listened to. Every claim is an offline measurement; whether it sounds good is the owner's call.

## What was built

**Space** - one worklet processor `xy-pad-space` in `public/worklets/xy-pad.worklet.js`, behind the slots.
- Input 0 = echo send, input 1 = reverb send, output = wet only. Only the pad's effect signal reaches it
  (each slot's `wet` gain feeds two send gains), never the dry music.
- Echo: ping-pong, a dotted eighth of the song tempo (`padEchoSeconds`, 45 / BPM, halved while above 1 s),
  repeat 0.6, each repeat low passed at 3.5 kHz, the delay time glides on a tempo change.
- Reverb: 20 ms predelay, 3 all-pass diffusers, 6 delay lines with a Householder feedback matrix, about 1.8 s.
- Both inputs are high passed at 200 Hz (two poles) and low passed at 6.5 kHz, so the return carries no
  bass and no fizz. Measured on a sine: 60 Hz at least 15 dB and 12 kHz at least 4 dB under 1 kHz.
- Send per slot = Space * the program's amount / number of live slots. Amounts are the `space: [echo, reverb]`
  column in `src/lib/xypad/padPrograms.ts`.
- Space 0 = both sends at 0 = the bare effects as before.

**Tail** - `XyPadEngine.release()`: the send and the dry return fade in 0.1 s (was 0.03 s; the press stays
0.03 s), the pad's return stays open for 4 s and fades to 0 at 6 s (`PAD_TAIL_SECONDS`). After that the
existing rest logic drops the slots. The Space processor clears itself and returns zeros after 1.3 s of
silence at its inputs and its output.

**Space knob** - one `Knob` labelled "Space" in the pad bar (`XyPadBar.tsx`), 0 to 100 percent, default 90,
always visible. Kept in the pad settings (`devilbox-xypad-v1`, version 2, see Finish round 3; an older save without the key
keeps the default) and in each saved set (`PadSet.space`, optional: an older set keeps the current value).

## Audio load of the Space part

Stand-alone run of the processor in node, noise into both inputs: 4.80 ms of computing per second of audio
while it runs (about 0.5 percent of the audio thread), nothing once idle. Levels in that run, input
-16.8 dB RMS for 1 s: -19.1 dB while fed, -21.3 dB in the first half second after, -38.6 dB at 1 to 1.5 s,
-54.6 dB at 2 to 2.5 s, -78.3 dB at 4 to 4.5 s, idle by the end.

## What was searched before building (brief point 5)

- `public/worklets` and `src/engine/effects` for verb / echo / delay / space / room / plate / hall: 20 effect
  classes (AmbientDelay, AnotherDelay, ArtisticDelay, DattorroPlate, DragonflyHall/Plate/Room,
  MadProfessorPlate, MVerb, RETapeEcho, ReverseDelay, Roomy, ShimmerReverb, SlapbackDelay, SpaceEcho,
  SpaceyDelayer, SpringReverb, TapeDelay, TapeEcho2, VintageDelay, ZamDelay). All are WASM or Tone registry
  effects with their own load step and no silence gate of their own.
- `Freeverb|JCReverb|createConvolver|Tone.FeedbackDelay|Tone.PingPongDelay` in `src/engine` and `src/lib`:
  convolvers private to `DubBus.ts`, `dj/scratch/scratchBus.ts` and `tour/TourEngine.ts`.
- Decision: a small processor in the pad's own worklet file. No WASM load, measurable in node, idles by itself.
  No light shared echo or reverb existed to reuse.

## Per program

Offline render, drum loop, touch at the pad centre from 1.5 s to 4 s, Space 90 percent (the default).
Level = the held effect against the music. Tail = pad output minus music, 0.4 to 1.4 s after release.

| Program | What was raw | What changed | Level in dB, Space 90 (Space 0) | Tail in dB, Space 90 (Space 0) |
|---|---|---|---|---|
| Stutter | 64-sample dip at each loop edge, dry | seam crossfade (240 samples) with the sound around the slice; Space 0.5 / 0.45 | -0.4 (-0.4) | -39 (none) |
| Loop roll | same | same seam; Space 0.3 / 0.4 | +0.1 (+0.2) | -48 (none) |
| Reverse | same | same seam; Space 0.3 / 0.45 | +0.2 (+0.3) | -48 (none) |
| Tape stop | ends in plain silence | Space 0.45 / 0.5 rings over the stop | +0.8 (+0.8) | -48 (none) |
| Half speed | dry | Space 0.25 / 0.4 | +0.2 (+0.2) | -49 (none) |
| Low pass filter | resonance up to 12 = 24 dB whistle (two stages), louder as it rose | resonance max 7, -4 dB lift at the top; Space 0.45 / 0.4 | -1.0 (-1.6) | -37 (none) |
| High pass filter | same whistle | same; Space 0.45 / 0.45. At the centre it takes the kick: -9.5 dB is the effect | -6.8 (-9.5) | -39 (none) |
| Bit crusher | fizz above 7 kHz | low pass 7 kHz behind it; Space 0.3 / 0.35 | +2.8 (+2.6) | -37 (none) |
| Ring modulator | fizz | low pass 7 kHz behind it; Space 0.35 / 0.45 | -0.1 (-0.1) | -37 (none) |
| Tape dirt | its hiss stayed in the open return after release (-43 dB) | the slot steps aside on release (`hiss`); Space 0.2 / 0.35 | +0.3 (+0.3) | -48 (-178) |
| Frequency shifter | fizz | low pass 9 kHz behind it; Space 0.4 / 0.45 | -1.7 (-2.9) | -36 (none) |
| Tape echo | cut 0.03 s after release | rings on by itself for up to 6 s; reverb only 0.25 | +3.4 (+3.0) | -55 (-130) |
| Dub echo | same; delay time jump clicks (open, see below) | rings on by itself; reverb only 0.25 | +3.9 (+3.5) | -22 (-22) |
| Spring reverb | cut after release | rings on by itself; echo only 0.2 | -1.3 (-1.3) | -52 (-62) |
| Grain cloud | 4.9 dB over the music, peak 0.96 | trim -6 dB; Space 0.15 / 0.3 | +2.2 (+2.2) | -45 (-50) |
| Vocoder | 6.9 dB over the music, peak 1.00 | trim -6 dB; Space 0.4 / 0.55 | +1.1 (+1.1) | -32 (none) |
| Clouds granular | nothing measured | no trim | +1.4 (+1.6) | -22 (-22) |
| Clouds stretch | nothing measured | no trim | +1.9 (+1.9) | -30 (-30) |
| Clouds delay | nothing measured | no trim | +0.4 (+0.4) | -30 (-30) |
| Spectral cloud | X (Position) changed nothing | X is now pitch, -12 to 12 semitones; drawing follows | +2.5 (+2.5) | -45 (-64) |
| Wave folder | loud, hiss after release, very sharp folds | trim -4 dB, -6 dB at the top of Drive, steps aside on release, low pass 5 kHz | +2.2 (+1.9) | -34 (-193) |
| Cross modulator | level ran away with Timbre | trim +3 dB, -10 dB at the top of Timbre | +2.9 (+2.3) | -33 (none) |
| Robot vocoder | missed the music over much of the pad, hiss after release | voice input full open, pitch 0 to 0.5, formant 0.3 to 0.7, trim -6 dB, steps aside on release | +1.1 (+0.3) | -36 (-151) |
| Warped shifter | nothing; the centre is no shift | no trim | -7.5 (-8.1) | -44 (-82) |

"none" = under -200 dB: the music again, sample for sample. After 6 s every program is back to exactly the music.
Peak while held: at most 0.89 (the limiter) for what replaces the music; at most 0.92 overall.

Corners (sharpest bend against the music's own, three sines, jump from 0.5,0.5 to 0.7,0.7 while held):
press at most 2.7 for all but Tape dirt (18, its crackle) and Vocoder (8, its own sound is that sharp held);
release likewise except Grain cloud, 37 times the music's bend at release against 13 while held.

## Open in round 1, both fixed since (see Finish round 3)

- **Dub echo, jump of the touch**: 0.07 of full scale at the jump, 67 times the music's bend, 7 times its own
  held sound. The delay time of `SpaceEcho` is set without a glide. Fix belongs in the SpaceEcho effect
  (`src/engine/effects/`), route `case 'SpaceEcho'` in `src/engine/tone/EffectParameterEngine.ts` line 295.
  `padPolish.test.ts` leaves this one assertion out for dubEcho and names this file.
- **Grain cloud, release**: bend 37 times the music's in the 0.2 s after release (passes only because its
  held sound reaches 13). Source not found; `GranularFreeze` when its input fades.

## Not changed, on purpose

- X/Y move smoothing of effect parameters: already ramped in `src/engine/tone/EffectParameterEngine.ts`
  (`rampTo`). Only the slot gains were stepped; they now glide (`setTargetAtTime`, 10 ms).
- Range ends of High pass (40 to 8000 Hz) and Ring modulator (40 to 4000 Hz): the table comments carry
  measured limits, left as they were.
- Echo time is fixed at a dotted eighth; no control beyond the one knob (brief: "no other new controls").

## Tests

- `src/engine/xypad/__tests__/padPolish.test.ts` (new): level, peak, tail with and without Space, silence after
  the tail, corners at press / move / release, loop seam.
- `src/engine/xypad/__tests__/xyPadWorklet.test.ts`: three Space tests (echo on time and wet only; reverb rings
  then idles; lows and highs kept out), dispose covers the new processor.
- `src/engine/xypad/__tests__/xyPadEngine.test.ts`: release time and the low pass lift.
- `src/components/xypad/__tests__/xyPadBar.test.tsx`: the Space knob, default, kept in settings and sets.

Result 2026-12-23 (log: /private/tmp/claude-501/s/230174831930/scratchpad/padpolish.rc.log, exit 1):
- Last run, the three render files: 80 of 81 pass. `padPolish.test.ts` 49 of 49, `padTapeEchoOverMusic.test.ts` all.
- **One red**: `padProgramsAreHeard.test.ts`, "turns the echo down with Depth and not the music": the dub echo
  at Depth 1 against Depth 0.5 measures 6.98 dB (7.06 in the run before), the test wants 6 within 0.5.
  Cause not found. Not the program trim (same number with and without one). The dub echo's level differs
  0.5 to 0.7 dB between two identical runs (3.4 / 4.1 / 3.6 dB above), so the effect is not the same twice;
  whether the 1 dB is that or the new glide on the slot gains (`setTargetAtTime` in `applyAll`) is unverified.
- The run before, same code for these files: `xyPadEngine.test.ts`, `xyPadWorklet.test.ts`, `xyPadBar.test.tsx` green.
- Type-check not run (main runs it).

Tests changed because the design changed, not to make them pass blind: resonance no longer has to be 3 dB
louder at the top (it is held level on purpose); the bit crusher is measured against the music through its
own 7 kHz low pass; release time in the engine tests.

## Finish round (brief pad-finish.md), 2026-12-23

State: code and tests written, ONE test run queued, result not read yet when this was written.
Result file: `/private/tmp/claude-501/s/230174831930/scratchpad/padfinish.rc` (log beside it, `.rc.log`).
Lines to read in the log: `DEPTH ...`, `DIAG ...`, `PAD <id>: ...`.

### 1. Depth test (6.98 dB where 6 was wanted)

Cause found by reading, to be confirmed by the `DEPTH` line: the test compared two different dub echoes.
Each `SpaceEchoEffect` draws its wow rate from `Math.random()` (`0.5 + Math.random() * 0.2` Hz) and its
`Tone.Reverb` builds its room from random noise. Two lanes are two echoes, so they differ by 0.5 to 1 dB
on a single hit whatever Depth is. The gain glide in `applyAll` cannot be the cause: the gains are set at
0 s and 0.5 s with a time constant of 0.01 s and the hit comes at 1 s, so the rest error is e^-50.

Change (test only, limit made tighter, not wider): Depth is now measured on one echo built twice from the
same random draws (`Math.random` replaced by a fixed sequence during those renders). Asserted: the same echo
twice differs by 0.00 dB; depth 1 against depth 0.5 is 6.02 dB within 0.05. The `DEPTH` line also prints the
old two-echo number and two echoes at one depth, which is the size of the random part.

### 2. Dub echo click when the touch jumps

The brief's premise was half right. `SpaceEchoEffect.setRate` already ramped the delay time over 0.1 s, in
a straight line. A straight ramp of a delay time is a step in tape speed at both ends; heads 2 and 3 move
2 and 3 times as far, so their step is larger. That step is the corner that was measured (0.07 of full scale).

Change: `setRate(ms, smooth = false)`. With `smooth` the same 0.1 s is run as a raised cosine (32 straight
pieces), so the speed starts and ends at 0. Only the two parameter routes in `EffectParameterEngine.ts`
pass `true` (pad, master effect knob, automation). Callers checked by grep of `.setRate(`: the nine direct
calls in `DubBus.ts` keep the straight ramp, because that file is another agent's and its tape throws are
tuned on it. The dub echo exception is out of `padPolish.test.ts`; the same corner limit as every other
program now holds for it. Number: see the run.

### 3. Grain cloud bend at release (37 times the music's)

Read in `juce-wasm/granular-freeze/GranularFreezeEffect.cpp`, not yet confirmed by the `DIAG` lines: the pad
runs it with freeze 2 (capture goes on while grains play). A grain reads from a fixed place in the 0.5 s ring
and the write head passes it, so one sample is 0.5 s older than the next: a step. The old test tone repeats
exactly every 0.5 s, so the step is 0 while held; at release the ring holds music beside the fading input and
the step shows. If the `DIAG` lines confirm it, the fix is in the C++ (fade a grain near the write head) and
needs a WASM rebuild; not done in this round (brief: no build), see the ledger row.

### 4. Clouds and Warps on the pad

Eight programs appended to `PAD_PROGRAMS` (ids `cloudsGranular`, `cloudsStretch`, `cloudsDelay`,
`cloudsSpectral`, `warpsFolder`, `warpsCrossModulator`, `warpsVocoder`, `warpsShifter`), drawings `clouds` and
`warps` in `padDrawings.ts`, lanes `Clouds` (10) and `Warps` (5) in `MasterFxAutomationParams.ts`.
Ranges are the brief's. Level, tail and click numbers: NOT MEASURED YET, no trim set. Read the `PAD <id>` lines
of the run and add the eight rows to the table above; trim any program more than about 3 dB over the music.

### 5. Load and saved settings

Read, not measured: `XyPadEngine.setSlots` builds a node only for a slot that is on, so the eight new
programs cost nothing until chosen. Slots, sets and songs store the program id; nothing indexes
`PAD_PROGRAMS` by place (grep of `PAD_PROGRAMS`, `indexOf`, `findIndex`: only the option list of the bar and
`getPadProgram`). The new entries are at the end. Test added in `padDrawings.test.ts`: the 16 old ids still
resolve, no id twice, 24 in all.

## Finish round 2 (2026-12-23, afternoon): edits made, not yet measured

The machine had no room for the test run or the WASM build, so nothing below is measured yet.

- **Grain cloud bend, cause decided from the DIAG lanes.** Lane 1 (pitch 0, no move): 2.2x, no corner
  over 8x. Lanes 0 and 2 (pitch moved off 0): 12.9x and 12.8x, three corners over 8x each second.
  With pitch off 0 the grain read head runs at another speed than the ring's write head and passes
  it. At the write head the newest sample lies beside the oldest (0.5 s apart), a step. Fix in
  `GranularFreezeEffect.cpp`: each grain dips to nothing 5 ms each side of that seam.
- **Grain cloud release step (37x to 39x at sample 196864 in all lanes).** 196864 is the first
  128 block after the 0.1 s release ramp. Suspect: the worklet wrote zeros when its input had no
  channels, which cuts running grains in one block. It now runs the effect on silence. Not
  confirmed: the wet part was not zero after the step in lane 1.
- **Dub echo time jump (84x to 146x).** A 0.1 s glide over 150 ms moves head 3 (three times the
  time) 450 ms: the tape is read at up to 7 times the speed, backwards. `setRate(ms, true)` now
  glides for 3 x pi/2 x the jump (0.1 s to 1.5 s), so head 3 stays between standstill and double
  speed. The dub bus (straight ramp) is not changed.
- **`GranularFreeze.wasm` "uncommitted change"**: only the file mode (644 to 755). Bytes (sha1
  60056ed8), size 19060 and the nine exports are the same as the commit.
- Was still to do (done in round 3) after the queued runs (`scratchpad/paddiag.rc`, `granular.rc`): trims for folder
  (about -6 dB) and cross modulator (about -3 dB), vocoder carrier and range, spectral cloud X
  axis, the 8 table rows, full test run, delete `padDiag.test.ts`.

## Finish round 3 (2026-12-23): measured

Run: `src/engine/xypad`, `src/components/xypad`, `padLanes.test.ts`, 210 of 210 pass, exit 0. The table above
holds its numbers. `cloudsWarpsRender.test.ts` and `echoRateIsFirstRepeat.test.ts` passed in the run before
(229 of 231; the two reds were in the pad tests and are fixed below) and were not repeated.

- **Start values.** Depth 100 and Space 90 for a new pad and for a song whose pad lanes carry no setup. The
  store moves to version 2: a saved Space of exactly 60, in the pad or in a saved set, becomes 90; any other
  value stays. Someone who chose 60 by hand is moved too, it cannot be told apart. Depth was 100 in every
  committed version of the store, so the lower Depth the owner saw can only be a value saved in a slot; a
  program change keeps it. It is NOT migrated, because it looks the same as a chosen value.
- **The test rig's clock stood still.** `Tone.now()` stayed 0 while the native context rendered, so every ramp
  set during a render lay in the past and jumped. The dub echo click of rounds 1 and 2 was measured that way.
  `padRig.ts` now ties Tone's clock to the render. Dub echo: move 14x, held 11x the music's bend.
- **Tape glide** (`SpaceEchoEffect.setRate(ms, true)`): the length now comes from where the tape is, not from
  the last target. Before, a small move after a jump hurried the rest through in 0.1 s. Test in `padPolish`.
- **Press with an empty tape** goes straight to the delay time under the finger (`padNodes.ts`). With the
  glide, a press at the edge began at the old time and slid for up to 1.5 s; the "repeats later" test caught it.
- **Grain cloud release step** (37x to 39x): the output went from two channels to one when the input fell
  silent. The node is now made with two output channels. Release 2.3x. Other effects also make their worklet
  node without that (Dattorro, Moog, Leslie, MVerb, Shimmer, SpringReverb, TapeEcho2, SwedishChainsaw,
  AmigaFilter); not looked at.
- **Wave folder is still the harshest program**: held bend 340x the music's, 162x with its low pass moved from
  9 to 5 kHz. The fold table is continuous (4097 entries, 11 zero crossings), so this is steep folding and not
  a jump in the table. Cross modulator 16x to 37x. The test limit is relative to a program's own held sound,
  so it does not judge harshness: the owner's ear decides.
- **Rewritten assertions**: bit crusher kept as is; the low pass test also asserts that the resonance still
  grows by more than 6 dB, beside the level limit.
- Tape echo prints "Cannot enlarge memory arrays" for late nodes in the render test, also in earlier runs:
  some of its lanes then use the JavaScript fallback.
- Not done: type-check, listening, a real browser.
