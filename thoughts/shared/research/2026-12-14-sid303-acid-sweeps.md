---
date: 2026-12-14
topic: SID 303 acid sweeps (knob performance compiled to GoatTracker data)
status: engine layer done, no UI
spec: ~/Desktop/sid303acidsweeps.txt (owner prompt)
---

# SID 303 acid sweeps

## What exists

`src/lib/gtultra/sid303Performance.ts`, three layers, no change to `sid303.ts`:

1. **Gestures** (`Sid303Gesture`, `renderSid303Performance`). "Move this knob to X over N steps with
   this curve." Knobs: cutoff, resonance, envMod, decay, accent, slideTime. Curves: linear, smooth,
   easeIn, easeOut, exp, step, plus a wobble (sine around the current position, returns to it). A
   knob stays where the last gesture left it, so movements join without jumps. Output: one
   `Sid303Config` per sequencer step.
2. **Performer** (`generateSid303Performance(base, preset, seed, phrases, phraseSteps)`). Seeded
   (mulberry32), same seed gives the same performance. Phrase state machine: introduce, develop,
   build, peak, release, reset, with weighted transitions; the last phrase always returns every knob
   to the base patch so the song loops without a jump. Moves per state: open, fall, resonance build
   and fall, wobble, scream (resonance up, then cutoff and envelope modulation), chirp (short decay,
   deep envelope), pump (up on each beat, falling back), evolve (slow decay / envelope / slide
   drift), random (sample and hold). Human touches: late start (0 to 2 steps), small target error,
   overshoot and settle on a quarter of the long moves. Presets (`SID303_SWEEP_PRESETS`): classic,
   deep, screaming, percussive, industrial; each is a range per knob plus gestures per phrase.
3. **Compiler** (`compileSid303Sweep`). Per new note: `compileSid303(knobs at that step)` gives the
   filter program; it is split into a three-row entry (`$90 resonance|routing`, `$00 cutoff at note
   start`, `$FF jump`) and an envelope shape shared by all notes with the same depth and decay
   (absolute rows turned relative so the shape does not depend on the base cutoff). The note's
   pattern cell gets command `A` (set filter pointer) with the entry row. Slid notes get command `3`
   with a speed-table row for the slide time at that step. All knob laws stay in `sid303.ts`.

Demo: `public/data/songs/goat-tracker-ultra/test/sid303-acid-sweeps.sng`, 8 phrases of 32 rows,
line of the acid test song, preset classic, seed 303, drum kit unfiltered. Generated and checked by
`src/lib/gtultra/__tests__/sid303Performance.test.ts` (regenerate: `SID303_SONG_WRITE=1`).

## Proof

The test plays the built song in the GoatTracker WASM and reads the SID registers each frame. On
every new 303 note, at one fixed frame delay after the row, `$D416` equals the compiled cutoff and
`$D417` the compiled resonance/routing byte. That proves: command `A` on a note row overrides the
instrument's filter pointer (gplay.c: note init sets the pointer, the tick-0 command runs after it),
the jump rows work, and the kit does not take the filter.

## Where the SID / GoatTracker differ from the spec

- **Knob motion is per note, not continuous.** A filter program starts at a note; the knob
  positions are read there. Between notes the envelope runs at 50 Hz, the knob does not. With a note
  on every 16th (LMan's style) that is a new position every 120 ms at tempo 6.
- **A slid-to note cannot change the filter.** A cell has one command; the slide takes it (command
  `3`). The filter keeps running the program of the note the slide started from. This matches a 303
  (no envelope retrigger on a slide). Only slide time changes on those notes.
- **Table size forces quantisation.** The filter table has 255 rows. The compiler rounds the knob
  positions on a coarser grid (factor 1, 2, 3, 4, 6, 8, 12, 16) until the programs fit; the result
  reports the factor (`quantise`). Fewer distinct decay / envelope-depth values in a performance
  mean a finer cutoff grid.
- **One filter.** Any other instrument with a filter program takes the sweep away. The demo writes
  the kit without filter rows.
- **Cutoff register range** (widened 2026-12-14 on owner request "make the filters go lower, wider
  range"): Cutoff knob 0..1 = register 0..255 (was 0..64), Envelope Modulation adds 0..128 (was
  0..32), Accent adds 0..128 (was 0..32); the curve clamps at 255. The decay tail now falls to the
  base (LMan's curve stops on a shelf at base + 20 % of the depth; at wide depths that shelf keeps
  the filter open). The fast fall to the knee (52 % of the depth at 28 % of the decay) is unchanged.
  `DEFAULT_SID303` knob values were rescaled so the default patch keeps base 1, depth 25, accent 16.
- **Chip floor.** Register 0 is the bottom of the chip, not 0 Hz: about 30 Hz on the 8580, about
  200 Hz on the 6581. No table value goes below that on a 6581.
- **Resonance stays at $F** in the demo presets (owner: more extreme). `$D417` high nibble is 15 on
  every 303 note.
- **Measured `$D416` range of the demo song** (register trace of the vendored playroutine, 8 phrases
  of 32 rows, minimum / maximum per phrase, resonance nibble $F in every phrase both times):
  - before (law 0..64 + 32 + 32): 5/44, 5/44, 7/72, 21/64, 21/72, 21/82, 13/66, 7/46. Overall 5..82.
  - after (law 0..255 + 128 + 128, tail to base, classic preset cutoff 0..0.45, envelope modulation
    0.5..0.9, accent 0.6..1): 0/160, 0/240, 48/255, 48/255, 48/255, 64/255, 16/255, 0/176.
    Overall 0..255. The minimum inside a phrase is the Cutoff knob position (the tail rests there).
  - The demo compiles at quantise factor 4 (cutoff grid of 16 registers).
- **Risk of the wider law:** a saved SID 303 set that stores knob bytes from before this change
  compiles about 4 times wider on recompile (same knob byte, larger register). The never-tuned
  default (`OLD_DEFAULT_SID303`) still upgrades to the LMan patch.
- Not possible / not done: accent as extra volume (SID has one master volume), oscillator drift and
  tuning automation (spec extras), waveform automation.

## Not built (spec parts skipped), in order of value

1. **Apply to a song from the UI** (spec Part 11): a panel in the SID 303 editor with preset, seed,
   phrase count and a "perform" action that writes the tables and commands into the loaded song via
   the GTUltra store. `compileSid303Sweep` already takes the free table rows and returns rows and
   cell commands; the store function has to find the 303 notes of the chosen channel and call it.
2. **Knob recording** (Part 8): record live knob moves as gestures (one `step` gesture per step is
   enough), then the same compiler.
3. **Pattern-boundary modes** (hold / reset / continue across patterns): the performer works in
   phrases over the whole song; per-pattern reset is a `reset` gesture at the boundary.
4. MIDI CC input, gesture editor, user presets.

## Gotchas

- A filter-table jump must not land on another jump row: the player follows one jump per frame and
  would read the second as a "set filter type" row. An empty envelope is encoded as jump target 0.
- The entry program takes the same two frames as the inline program of `compileSid303`, so a swept
  note sounds the same as the static instrument with those knob positions.
- The four 303 instruments in the demo still carry the rest-position filter programs (stored once,
  shared by the held variants) so jamming in the editor sounds right.
