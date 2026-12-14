---
date: 2026-12-14
topic: SID 303 Devil Fish mode - what the SID can do, measured
status: implemented
spec: thoughts/shared/research/2026-12-14-sid303-devilfish-spec.txt
---

# SID 303 Devil Fish mode: results

## Design

Devil Fish is a parameter set the existing SID 303 patch compiler consumes, not a second
synth. `src/lib/gtultra/sid303DevilFish.ts` holds the laws, presets and the name codec;
`compileSid303` calls `applyDevilFish` when `cfg.devilFish` is set. The parameters persist in
the name of the third SID 303 instrument (`303D aassttffv`: accent decay, accent sweep, soft
attack, filter modulation as hex bytes, then the sweep speed digit). A plain 303 keeps
`303L Slide`, so old songs load unchanged. Playback is the GoatTracker playroutine in reSID
WASM; no TypeScript audio code, no C++ change.

## How to select it

GoatTracker Ultra instrument editor, tab "SID 303", row "Mode": "Standard 303" or
"Devil Fish". Devil Fish shows the knobs Accent Decay, Accent Sweep, Soft Attack and Filter
Modulation, the Sweep Speed buttons Fast / Normal / Slow and six "Starting points" presets
(Devil Fish Classic, Deep Devil Fish, Rubber Squelch, Screaming Devil Fish, Long Accent
Sweep, Experimental Devil Fish). The Decay knob reads "Normal Decay" in this mode.

## Measured (reSID 8580, 50 frames per second, default patch)

Source: `src/lib/gtultra/__tests__/sid303DevilFish.test.ts` (register trace and audio from
the WASM engine).

| Feature | Before (plain 303) | After (Devil Fish) |
|---|---|---|
| Accent sweep 50 % | cutoff peaks at 42 on frame 0 | starts at 42, rises to 106 on frame 1 / 3 / 8 (Fast 20 ms / Normal 60 ms / Slow 160 ms) |
| Separate accent decay 75 % | accent back at base after 6 frames | accent at base after 32 frames; normal note still 6 frames |
| Soft attack 100 % | attack nibble 0 | attack nibble 9: first 60 ms -12.1 dB on normal notes; accents -0.2 dB (hard attack kept) |
| Filter modulation 50 % | steady cutoff | per-frame offset 16 -16 16 -11 16 -4 16 -1 ... for 30 frames (25 Hz square), ends on the resting cutoff |

## Not possible on the SID, or left out

- Overdrive into the filter: not possible. The only pre-filter gain is the voice level.
  Sustain 15 against the patch's 14 is 0.60 dB; 14 against 7 is 6.03 dB. After level match
  the waveform difference is -36.9 dB (14 against 7) and -41.7 dB (15 against 14): the reSID
  8580 filter scales with input level, it does not saturate. No drive curve exists to push.
- Accent sweep that accumulates over repeated accents (the capacitor): not built. A filter
  table modulation past $FF wraps: cutoff $F0 plus 8 per frame reads 240 248 0 8 16. The
  table also restarts on every note, so no state carries from one accent to the next.
- Audio-rate filter FM: not possible. The player writes the cutoff register once per frame
  (50 Hz). Delivered instead: register-rate modulation (25 Hz square), labelled "Filter
  Modulation", with a line in the panel that says so.
- Filter tracking: left out, not measured. The GoatTracker filter table has no pitch input;
  it would need one instrument set per pitch or a pattern command per note, and the pattern
  command column already carries the slide.
- Muffler: left out, not measured. A soft clipper after the amplifier is a software stage
  outside the chip; it would not be in a .sng or .sid export.
- Extended slide time and MIDI routing of the Devil Fish knobs: not done.
- Extended cutoff and envelope ranges, resonance 15: these come from the cutoff range work
  of agent a3ac4bf5 in `sid303.ts`, not from this mode.

## Checks

- `sid303DevilFish.test.ts`, `sid303.test.ts`, `sid303Lman.test.ts`, `sid303Timing.test.ts`:
  21 passed in the working tree.
- `npm run type-check`: 0 errors.
- The panel is not checked in a browser.
- The measured numbers in the table assume the cutoff range hunks of agent a3ac4bf5 (depth = knob * 128), still uncommitted in `sid303.ts` when this was written. The test assertions follow the depth law, so they hold on either law.
