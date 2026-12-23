# Clouds parameter audit - 2026-12-23

Upstream: https://github.com/pichenettes/eurorack (exact files: `clouds-warps-wasm/upstream/SOURCE.txt`). Licence: MIT; credit Emilie Gillet (Mutable Instruments).
Sources read: clouds/ui.cc, clouds/cv_scaler.cc, clouds/settings.h, clouds/dsp/granular_processor.cc and parameters.h.

Result: 18 of 18 controls exposed. Not applicable: listed below.

| # | Control (panel name) | Kind | Upstream line | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|---|---|---|---|---|---|---|---|
| 1 | Position | knob | ui: adc POSITION, cv_scaler.cc:140 | `position` | Knob | EurorackKnob | `clouds.position` | exposed |
| 2 | Size | knob | cv_scaler.cc:151 | `size` | Knob | EurorackKnob | `clouds.size` | exposed |
| 3 | Pitch | knob | cv_scaler.cc:182 | `pitch` | Knob | EurorackKnob | `clouds.pitch` | exposed |
| 4 | In Gain | knob | analogue input gain before the codec (no firmware line) | `inputGain` | Knob | EurorackKnob | `clouds.inputGain` | exposed |
| 5 | Density | knob | cv_scaler.cc:147 | `density` | Knob | EurorackKnob | `clouds.density` | exposed |
| 6 | Texture | knob | cv_scaler.cc:142 | `texture` | Knob | EurorackKnob | `clouds.texture` | exposed |
| 7 | Blend, function 1 | knob | cv_scaler.cc:156, ui.cc:259 | `dryWet` | Knob | EurorackKnob Blend, chosen with the Mode button | `clouds.dryWet` | exposed |
| 8 | Blend, function 2 | knob, hidden | ui.cc:259 | `stereoSpread` | Knob | same | `clouds.stereoSpread` | exposed |
| 9 | Blend, function 3 | knob, hidden | ui.cc:259 | `feedback` | Knob | same | `clouds.feedback` | exposed |
| 10 | Blend, function 4 | knob, hidden | ui.cc:259 | `reverb` | Knob | same | `clouds.reverb` | exposed |
| 11 | Freeze button, LED and gate jack | button, LED, gate | ui.cc:218, ui.cc:203, cv_scaler.cc:197 | `freeze` | Toggle | PushButton, Led, clickable Jack | `clouds.freeze` | exposed |
| 12 | Trig jack | gate | cv_scaler.cc:209 | `trigger` | Button | clickable Jack, Button beside the plate | `clouds.trigger` | exposed |
| 13 | Mode button, 4 seconds (or with Write) | hidden setting | ui.cc:266 | `playbackMode` | CustomSelect | CustomSelect beside the plate | `clouds.playbackMode` | exposed |
| 14 | Mode button, 1 second | hidden setting | ui.cc:263 | `quality` | CustomSelect | CustomSelect beside the plate | `clouds.quality` | exposed |
| 15 | V/Oct jack | CV input | cv_scaler.cc:186 | `transpose` | Knob | V/Oct Jack shows it, Knob beside the plate | `clouds.transpose` | exposed |
| 16 | Memory number (Mode button in save or load) | hidden setting | ui.cc:270 | `memory` | CustomSelect | CustomSelect beside the plate | `clouds.memory` | exposed |
| 17 | Write button, long | button | ui.cc:284 | `save` | Button | Button beside the plate | `clouds.save` | exposed |
| 18 | Write button, short | button | ui.cc:299 | `load` | Button | PushButton Load | `clouds.load` | exposed |

The four status LEDs show which Blend function is chosen (ui.cc:157).

## Not applicable (one line each, with the reason)

- CV jacks Position, Size, Blend, Density, Texture: an effect has no CV patching. They are drawn; the parameter behind each takes MIDI and automation.
- Calibration (Mode with Write): there are no analogue converters to calibrate.
- Factory test and bypass (ui.cc:355): the effect slot has its own on and off switch.
- LED level meter, blend meter, save and load blinking: transient display states. The editor shows the scope and written values instead.

## Notes

- Freeze waits until one second is recorded, so a rebuilt effect chain never freezes an empty buffer.
- The four memories live in the running effect. They are not saved in the song and are lost when the effect chain is rebuilt.
- Loading an empty memory does nothing.
- In Granular mode density 0.5 (noon) makes no grains, as on the module; the default is 0.7.
- Plot: the input and output scope only. The module has no filter, envelope or oscillator section with a fixed curve.
