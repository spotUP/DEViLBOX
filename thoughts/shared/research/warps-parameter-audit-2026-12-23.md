# Warps parameter audit - 2026-12-23

Upstream: https://github.com/pichenettes/eurorack (exact files: `clouds-warps-wasm/upstream/SOURCE.txt`). Licence: MIT; credit Emilie Gillet (Mutable Instruments).
Sources read: warps/ui.cc, warps/cv_scaler.cc, warps/dsp/modulator.cc and parameters.h.

Result: 9 of 9 controls exposed. Not applicable: listed below.

| # | Control (panel name) | Kind | Upstream line | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|---|---|---|---|---|---|---|---|
| 1 | Algorithm | knob | cv_scaler.cc:137, ui.cc:131 | `algorithm` | Knob | EurorackKnob | `warps.algorithm` | exposed |
| 2 | Timbre | knob | cv_scaler.cc:67 | `timbre` | Knob | EurorackKnob | `warps.timbre` | exposed |
| 3 | Level 1 (carrier drive or oscillator pitch) | knob | cv_scaler.cc:159, 167 | `level1` | Knob | EurorackKnob | `warps.level1` | exposed |
| 4 | Level 2 (modulator drive) | knob | cv_scaler.cc:167 | `level2` | Knob | EurorackKnob | `warps.level2` | exposed |
| 5 | Int. Osc button and LED | button, LED | ui.cc:231, ui.cc:144 | `carrierShape` | CustomSelect | PushButton, Led | `warps.carrierShape` | exposed |
| 6 | Hidden frequency shifter (handshake 2 4 3 6 1 5) | alternate mode | ui.cc:199, ui.cc:233 | `frequencyShifter` | Toggle | Toggle beside the plate | `warps.frequencyShifter` | exposed |
| 7 | Level 1 jack as V/Oct | CV input | cv_scaler.cc:151 | `transpose` | Knob | Knob beside the plate | `warps.transpose` | exposed |
| 8 | Carrier and Modulator inputs | input jacks | modulator.cc: Process, input[0..1] | `inputRouting` | CustomSelect | clickable Jacks | `warps.inputRouting` | exposed |
| 9 | Modulator and Aux outputs | output jacks | modulator.cc: Process, output l and r | `outputRouting` | CustomSelect | clickable Jacks | `warps.outputRouting` | exposed |

The large LED uses the two firmware palettes (ui.cc:44 and 58).

## Not applicable (one line each, with the reason)

- CV jacks Level 2, Algorithm, Timbre: an effect has no CV patching. They are drawn; the parameter behind each takes MIDI and automation.
- Calibration and normalisation detection (ui.cc:245, 249): no analogue converters and no jack detection. Input Routing chooses what a cable would.
- Factory test and bypass (ui.cc:329): the effect slot has its own on and off switch.

## Notes

- Stereo Effect runs one Modulator per side; Left Carrier, Right Modulator runs one, wired like the module.
- In the frequency shifter the knobs mean: Algorithm shift amount and direction, Timbre up and down balance, Level 1 feedback, Level 2 dry and wet. The editor names them.
- Plot: the input and output scope only. The result depends on two live signals, so there is no fixed transfer curve to draw.
