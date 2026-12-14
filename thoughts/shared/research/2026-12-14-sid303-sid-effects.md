---
date: 2026-12-14
author: fable agent a9288bb8
topic: SID 303 effects made by the SID chip alone (echo, reflections, drive, ring, sync, noise)
status: implemented (compiler + demo song); no user interface yet
ledger: SID303-SID-EFFECTS
spec: ~/Desktop/sid303improvements.txt
---

# SID 303 effects from the SID chip alone

Code: `src/lib/gtultra/sid303Effects.ts`. Test + demo song generator: `src/lib/gtultra/__tests__/sid303Effects.test.ts`.
Demo song: `public/data/songs/goat-tracker-ultra/test/sid303-sid-effects.sng` (regenerate: `SID303_SONG_WRITE=1 nice -n 19 npx vitest run src/lib/gtultra/__tests__/sid303Effects.test.ts --maxWorkers=2`).

## What it is

Like `sid303.ts` it is a compiler, not a player. It turns a 303 line into GoatTracker instruments and pattern
cells for channels 2 and 3. The vendored GoatTracker playroutine plays them. Nothing processes audio, so the
effects are in the saved `.sng` and in an exported `.sid`, and they run on a real C64.

One mechanism covers every effect in the spec: a **tap** = one extra SID note derived from a 303 note
(`Sid303Tap`: delay in rows + frames, level, channel 2 or 3, semitones, waveform, gate frames, release).

| Spec effect | How | Real SID or imitation |
|---|---|---|
| Echo | taps whole rows later, each `feedback` times quieter, optional pitch per repeat (`sid303Echo`) | imitation: scheduled re-played notes, no delay memory |
| Reverb reflections | 1-6 short triangle taps at uneven frame distances, alternating voices 2/3 (`sid303Reverb`: size, density, level, decay) | imitation: early reflections only, no tail |
| Distortion / drive | same-frame saw + pulse layers (octave, fifth) routed into the shared filter | real: more input level and more partials into the 8580 filter; no waveshaping |
| Ring modulation | tap on channel 2 with waveform $15 (triangle + ring); voice 1 (the 303) is the modulator | real SID ring modulator |
| Oscillator sync | tap on channel 2 with waveform $23 (saw + sync) and a 3-frame falling pitch sweep | real SID hard sync |
| Noise grit | 1-frame noise tap on the onset, short release | real SID noise |

Presets (`SID303_FX_PRESETS`): classic (dry), space (reflections), dub (echo, short gate), distorted (three
voices into the filter), metallic (ring), screaming (sync, full envelope), industrial (sync + noise).
They are starting points: nobody has listened to them yet (see Owner test).

## Measured on the GoatTracker WASM (8580, 50 Hz register trace, in the test)

- A tap starts exactly `frames` after the 303 note, for delay 0, 1, 2, 3, 4, 5 and 8 frames (8 = next row + 2).
  Delay inside a row uses the wave table: first wave $08 (test bit, gate off) = 1 frame, an `$E8` row = 1 more
  frame, a delay row N = N + 1 frames. Whole rows are pattern rows.
- A tap's level is the sustain nibble: level 0.5 gives sustain 7 (303 = 14).
- Gate length is frame exact (3 asked, 3 measured; a same-frame tap has the 303's one silent $09 frame first).
- The 303 is never interrupted: voice 1 control, frequency, sustain/release and the filter cutoff and
  resonance/routing registers are identical frame for frame with and without the effect voices, for all 8 demo
  sections. The scheduler never writes channel 1.
- Ring ($15) and sync ($23) bits appear on voice 2; the sync slave frequency sweeps for 3 frames.

## Voice allocation and priority

- 303 = channel 1, always. Effects = channels 2 and 3. Ring and sync taps must be on channel 2: the SID wires
  voice 2's modulator to voice 1.
- Two taps on one cell: the louder one plays, the other is counted in `dropped`. Echoes are louder than
  reflections, so the spec's priority order (main, layers, echo, reflections) follows from level. A `busy`
  callback keeps taps off cells that hold drums. At most 8 taps per note (`SID303_MAX_TAPS`).
- One new note per voice per row. A tap that lands on a row where the same voice starts another tap cuts the
  older one (the LMan hard restart, 2 frames before the next note).

## Shared filter

One filter for the chip. The 303's filter program owns it. `compileSid303(cfg, model, voiceMask)` already takes
the routing mask: mask 1 = effect voices dry (space preset), mask 7 = effect voices go through the 303's
filter and follow its sweep (dub, drive, ring, sync). Effect instruments have no filter program, so they never
steal the sweep. Consequence: a filtered echo is filtered by the 303's CURRENT sweep, not by its own; that is
what C64 tunes do.

## Where the spec and the hardware disagree (hardware wins)

1. No true reverb, delay or distortion. Names in a user interface should say "SID echo", "SID reflections",
   "SID drive".
2. Level has 15 steps (sustain nibble). Echo feedback 0.5 from level 0.5 gives 7, 4, 2, then 1; a fifth repeat
   is dropped. Smooth decays are not possible.
3. Dense lines leave no room. With a 303 note on every 16th, each voice can hold one tap per row, so a 4-tap
   reverb keeps about the two loudest reflections per note and echoes cut each other. Echo and reflections
   need gaps (the demo uses a sparse line for them).
4. With echo or reverb on both spare voices there are no drums. Drums + effects = one effect voice.
5. Ring and sync use voice 1 as the modulator, so the 303 must be on channel 1 and the tap on channel 2.
6. Volume-register tricks ($D418) are near silent on the 8580 the app emulates by default: not built.
7. A filtered layer raises the level into the filter; on the 8580 that is a mild change, not a fuzz box.
8. Same-frame layers hold until the next note (303 gate length 1). For a 303 with a short gate pass
   `gateFrames` on the layer.

## The spec's report points

1. Hardware techniques: second/third oscillator, ring modulator, hard sync, noise, sustain level, filter routing.
2. Imitations: echo and reverb (scheduled notes).
3. Voices: 303 on 1, effects on 2 and 3.
4. Echo/reverb scheduling: pattern cells (rows) + wave-table delay (frames); louder tap wins a cell.
5. Shared filter: owned by the 303; routing mask decides whether effect voices pass through it.
6. Drive: stacked voices into the filter; resonance from the 303 knobs.
7. Volume DAC experiments: skipped (item 6 above).
8. Limits: section above.
9. Tests: `sid303Effects.test.ts` (scheduler units, register trace, demo song byte check).
10. Not done: see below.

## Not done

- No user interface (`Sid303Panel.tsx`) and no "apply effect to pattern" action in the editor. The compiler
  and presets are ready for it; the action must write the cells with the store's cell setter and install the
  instruments like `createSidDrumKit` does.
- Filter-movement effects: owned by the SID303-ACID-SWEEPS work in `sid303.ts`.
- More than one reflection per voice per row: possible later with wave-table gate re-triggers inside one
  instrument, at fixed level.
- A layer that glides uses tone portamento at the 303's speed times the layer's pitch ratio. Measured only in
  the "303 unchanged" trace, not for the layer's own arrival time.

## Owner test

LOCAL `http://localhost:5174/?quiet`, load `public/data/songs/goat-tracker-ultra/test/sid303-sid-effects.sng`, play.
Eight sections, each 32 rows played twice:
1. classic: dry 303 only.
2. space: sparse line; each note has a short soft cluster of quieter repeats after it (a small room, not a clear echo).
3. dub: sparse line, short notes; each note repeats every 3 rows, 4 times, clearly quieter each time.
4. distorted: thicker and rougher than section 1, same notes, filter sweep still clear.
5. metallic: bell-like inharmonic tone on top of the 303.
6. screaming: a hard "tear" at each note start (sync sweep).
7. industrial: sync tear plus a noise click on each note.
8. combined: sync layer plus echo.
FAIL = a section sounds the same as section 1, the 303 line drops notes, or the filter sweep stops when an effect voice plays.

## Owner bug: "sounds broken from song position 8" (fixed in the generator)

Cause: a same-frame layer (drive, ring, sync) has no gate-off row; it holds until the next note on its
channel, like the 303 at gate length 1. The "distorted" section (positions 6-7) ends with its pulse layer
gated on channel 3. The sections after it ("metallic", "screaming") had no cell on channel 3 (pattern 20
and 23: 32 rest rows, `BD 00 00 00`), so that pulse note droned for four positions. The song loop had the
same fault: the last sync layer droned over "classic".

Measured before the fix (8580, 192 frames per position, headless GoatTracker WASM):
- voice 3, positions 8-11: gate up 192 of 192 frames, control register $41 only, sustain/release $A4;
  level alone 0.119 / 0.119 / 0.112 / 0.112 RMS against 0.079 for the 303 voice.

Fix: the song builder writes a key-off (`BE`) on row 0 of an effect channel when the section has no tap
there. The demo-song test now plays all 16 positions and fails when an effect voice has its gate up in a
section without a tap on its channel.

Limit that stays: a held layer follows the 303's notes, not its gate length. With a 303 gate length below 1
and a sparse line the layer outlasts the 303 note. No preset combines the two; give such a layer `gateFrames`.
