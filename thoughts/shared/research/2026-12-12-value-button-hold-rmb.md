---
date: 2026-12-12
topic: Hold-to-repeat and right-click steps on value buttons
status: implemented
---

# Hold-to-repeat and right mouse button on value buttons

Owner request: every button that changes a value must repeat while held, and the
right mouse button should behave the way the original tracker does (ProTracker
jumps bigger steps with the right button).

## ProTracker 2.3 (third-party/pt2-clone-master/src)

- Repeat driver: `handleGUIButtonRepeat` in pt2_mouse.c:448-478, called once per
  60 Hz vblank from pt2_main.c:364. Repeats only the button first pressed, only
  while the left button is held.
- No long initial delay for GUI buttons. The quarter-second `buttonWaiting`
  delay (pt2_mouse.c:2119-2128) applies to the ask box only.
- Repeat rate per button, `handleRepeatedGUIButtons` (pt2_mouse.c:4238-4620):
  chord note arrows every 4 frames; edit-op volume/mod/from/to every 2;
  edit-op position every frame; sample number, finetune and sample volume every
  5; sample length/repeat/replen every frame (INCREMENT_FAST); tempo every 3;
  song length, pattern and position every 7.
- Right button = bigger step:
  - tempo +10 (pt2_mouse.c:1064-1075), pattern +10 (1145-1153),
    song length +10 (1102-1108), position +10 (1185-1192)
  - sample volume +16 (773-785), chord note +12 (480-492)
  - sample length/repeat 16 (slow) / 64 (fast) against 2 / 10 without the
    right button (811-830, 886-910)
  - finetune: right button resets to 0 (741-753)
  - sample up/down: right button path only refreshes the display (4439-4450);
    exact behaviour unverified.

## FastTracker 2 (third-party/fast tracker 2/src)

- Initial delay `BUTTON_DOWN_DELAY` 25 frames (ft2_pushbuttons.h:364) at
  VBLANK_HZ 60 (ft2_header.h:22) = 417 ms.
- Repeat interval: arrow buttons use `delayFrames` 4 (ft2_pushbuttons.c:59-60,72;
  struct fields preDelay/delayFrames at ft2_pushbuttons.h:406).
- Right button = faster repeat, same step: `delayFrames >> 1`
  (ft2_pushbuttons.c:583-614). preDelay 2 is a special mode that drops to delay
  0 after 50 frames.

## Scream Tracker 3, OctaMED

No GUI source in the repository. Not researched; unverified.

## Implementation

`src/hooks/useHoldRepeat.ts`, one hook for every stepper. Style follows the
loaded song (`songSourceFormat ?? songFormat`):

| Style | Used for | First repeat | Repeat | Right button |
|-------|----------|--------------|--------|--------------|
| pt2 | MOD | 66.7 ms (4 vblanks) | 66.7 ms | bigger step |
| ft2 | XM | 417 ms (25 vblanks) | 66.7 ms | half interval, same step |
| modern | everything else | 400 ms | 80 ms, 25 ms after 1.2 s | bigger step |

Simplification: PT2 varies the rate per button (1-7 frames); the hook uses the
common 4-frame rate. The PT2 and FT2 canvas UIs (WASM) keep their own native
handling and are not touched.

Big step per site (each caller decides): FT2 toolbar numeric inputs x10,
instrument selector 10 instruments, pattern bottom bar edit step 4 (octave
unchanged), SunTronic loop points 10, beat slicer nudges 10 units, wavetable
length two power-of-two steps.

## Sites converted

- `src/components/tracker/FT2Toolbar/FT2NumericInput.tsx` (all FT2 toolbar
  numbers: position, pattern, step, speed, BPM, channels, song length,
  subsong)
- `src/components/tracker/FT2Toolbar/InstrumentSelector.tsx` (also fixes the
  down arrow touch path that moved up, and mouse+touch double fire)
- `src/components/tracker/PatternBottomBar.tsx` (edit step, octave)
- `src/components/instruments/controls/SunTronicSynthControls.tsx` (volume
  envelope loop, arpeggio loop)
- `src/components/instruments/BeatSlicerPanel.tsx` (slice start/end nudges)
- `src/components/instruments/editors/WavetableEditor.tsx` (length halve/double)

## Sites left, with reason

Not value steppers: PatternOrderList move, ChopStrip rotate, VoiceSetupWizard
navigation, SampleEditor scroll, MacroEditor loop/release reset, JC303 tip cycle,
ChipSynth/Surge tab arrows. Wavetable height is a dropdown, not a stepper.
The grep for candidate sites proves only spellings; other inline +/- buttons may
exist outside the searched patterns.

## Second sweep (same day): more sites converted

- `src/components/grid/GridControls.tsx` octave down/up (1..6, same step on right button)
- `src/components/ui/VirtualKeyboard.tsx` OCT -/+ (0..7)
- `src/components/tracker/mobile/MobilePatternInput.tsx` piano octave arrows
- `src/components/tracker/mobile/MobileTransportBar.tsx` MiniStepper (BPM 20..999, pattern): right button +-10, reads store state per repeat

## Second sweep: skipped, not value steppers

DeckNudge (already press-and-hold nudge with its own handler), EditorControlsBar background-mode prev/next, MobileTransportBar channel prev/next (view navigation), MIDIKnobControlBar / InstrumentKnobPanel / SCKnobPanel knob page arrows, StatusBar and Surge/ChipSynth tab arrows, ManualTab/HelpModal/wizard next-back, MacroEditor / MAMEMacroEditor / SequenceEditor / ArpeggioGrid / TFMXMacroEditor add/remove/insert step (structure edits), SequenceEditor loop/end clear, GridCell octave menu items and context-menu transposes (menu actions), rebirth EffectPanel `<`/`>` (canvas-drawn, wave pick), NumBox (typed input, no buttons).
Unverified: grep by icon, text and onClick spellings only; custom canvas steppers and buttons built with other names may remain. Pre-existing lint left: VirtualKeyboard.tsx:33 ts-ignore.
