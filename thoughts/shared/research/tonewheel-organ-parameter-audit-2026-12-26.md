# Tonewheel organ (TonewheelOrgan, Hammond console) parameter audit — 2026-12-26

Upstream: DEViLBOX's own tonewheel organ, `juce-wasm/tonewheel/TonewheelOrganSynth.cpp`.
Sources read: `juce-wasm/tonewheel/TonewheelOrganSynth.cpp` (enum TonewheelParam, PARAM_COUNT 17, PARAM_MINS / PARAM_MAXS / PARAM_DEFAULTS), `src/engine/vstbridge/reedAndOrganParams.ts` (TONEWHEEL_PARAMETER_ORDER), `src/components/instruments/controls/TonewheelOrganControls.tsx`, `src/midi/performance/standalonePages.ts` (TONEWHEEL_ROWS).

Result: 17 of 17 controls exposed. Not applicable: none.

Second count, from the structure: `PARAM_COUNT = 17` in the C++ enum and 17 names in TONEWHEEL_PARAMETER_ORDER; the test compares the panel list with that array.

| # | Control (panel name) | Kind | Upstream line | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|----------------------|------|---------------|------------|----------------|-------------------|------------|--------|
| 1 | Drawbar 16' | drawbar | TonewheelOrganSynth.cpp TonewheelParam 0 | `drawbar16` | TonewheelOrganControls | DrawbarSlider | `tonewheel.drawbar16` | exposed |
| 2 | Drawbar 5 1/3' | drawbar | TonewheelOrganSynth.cpp TonewheelParam 1 | `drawbar513` | TonewheelOrganControls | DrawbarSlider | `tonewheel.drawbar513` | exposed |
| 3 | Drawbar 8' | drawbar | TonewheelOrganSynth.cpp TonewheelParam 2 | `drawbar8` | TonewheelOrganControls | DrawbarSlider | `tonewheel.drawbar8` | exposed |
| 4 | Drawbar 4' | drawbar | TonewheelOrganSynth.cpp TonewheelParam 3 | `drawbar4` | TonewheelOrganControls | DrawbarSlider | `tonewheel.drawbar4` | exposed |
| 5 | Drawbar 2 2/3' | drawbar | TonewheelOrganSynth.cpp TonewheelParam 4 | `drawbar223` | TonewheelOrganControls | DrawbarSlider | `tonewheel.drawbar223` | exposed |
| 6 | Drawbar 2' | drawbar | TonewheelOrganSynth.cpp TonewheelParam 5 | `drawbar2` | TonewheelOrganControls | DrawbarSlider | `tonewheel.drawbar2` | exposed |
| 7 | Drawbar 1 3/5' | drawbar | TonewheelOrganSynth.cpp TonewheelParam 6 | `drawbar135` | TonewheelOrganControls | DrawbarSlider | `tonewheel.drawbar135` | exposed |
| 8 | Drawbar 1 1/3' | drawbar | TonewheelOrganSynth.cpp TonewheelParam 7 | `drawbar113` | TonewheelOrganControls | DrawbarSlider | `tonewheel.drawbar113` | exposed |
| 9 | Drawbar 1' | drawbar | TonewheelOrganSynth.cpp TonewheelParam 8 | `drawbar1` | TonewheelOrganControls | DrawbarSlider | `tonewheel.drawbar1` | exposed |
| 10 | Percussion Harmonic | switch, 3 positions | TonewheelParam 9 | `percussion` | TonewheelOrganControls | 3 buttons with lamps (Off, Second, Third) | `tonewheel.percussion` | exposed |
| 11 | Percussion Decay | switch | TonewheelParam 10 | `percussionFast` | TonewheelOrganControls | rocker tablet (Slow / Fast) | `tonewheel.percussionFast` | exposed |
| 12 | Percussion Volume | switch | TonewheelParam 11 | `percussionSoft` | TonewheelOrganControls | rocker tablet (Normal / Soft) | `tonewheel.percussionSoft` | exposed |
| 13 | Key Click | knob | TonewheelParam 12 | `click` | TonewheelOrganControls | EurorackKnob | `tonewheel.click` | exposed |
| 14 | Vibrato and Chorus Type | switch, 6 positions | TonewheelParam 13 | `vibratoType` | TonewheelOrganControls | EurorackKnob, 6 steps (V1, V2, V3, C1, C2, C3) | `tonewheel.vibratoType` | exposed |
| 15 | Vibrato Depth | knob | TonewheelParam 14 | `vibratoDepth` | TonewheelOrganControls | EurorackKnob | `tonewheel.vibratoDepth` | exposed |
| 16 | Overdrive | knob | TonewheelParam 15 | `overdrive` | TonewheelOrganControls | EurorackKnob | `tonewheel.overdrive` | exposed |
| 17 | Volume | knob | TonewheelParam 16 | `volume` | TonewheelOrganControls | EurorackKnob | `tonewheel.volume` | exposed |

Config key column: the name under `instrument.parameters`.
Faceplate: `src/components/instruments/hardware/HammondConsole.tsx` (`TONEWHEEL_CONSOLE`), the same console drawing as setBfree with this engine's controls. The editor's tonewheel page got the view switch (`HardwareUIToggle`) in `SynthTypeDispatcher.tsx`.
MIDI route: named routes `tonewheel.<key>` (STANDALONE_ROUTES), stored at `parameters.<key>` (proved per key by the test).

## Not applicable (one line each, with the reason)

- Second manual, pedal drawbars, rotary speaker: this engine has none (setBfree has them).
