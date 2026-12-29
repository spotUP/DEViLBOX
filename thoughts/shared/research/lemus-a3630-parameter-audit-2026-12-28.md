# Lemus Alesis 3630 parameter audit - 2026-12-28

Upstream: https://github.com/lemus-dev/lemus @ cbbfb921ad9ddb9883ae058cafe2933d0f905153. Licence: AGPL-3.0; credit the lemus project.
Sources read: machines/a3630/plugin/PluginProcessor.cpp and .h, HardwareView.cpp, Scales.cpp, core/unit.h and unit.cpp (process, meters, sleep, power, link), docs/panel.json, docs/panel.md, README.md, tools/a3630bench/main.cpp.

**Result: 27 of 28 controls exposed, and all 52 lamps; not applicable: row 28, Power.** The machine's parameter stays in the wasm and is held on by `fixed` in the table (src/engine/lemus/lemusEffects.ts, honoured in LemusEffect.ts). Live check in the page and by ear: open.

Effect type `LemusA3630`, name "Alesis 3630", stored in `effect.parameters.<key>`, table `A3630_PARAMS` in `src/engine/lemus/a3630.ts`. Editor: `src/components/effects/editors/A3630Editor.tsx` (Show Knobs). Faceplate, from 29 December 2026: the unit's own panel, upstream's `machines/a3630/plugin/HardwareView.cpp` compiled to wasm (`juce-wasm/lemus-ui/machines/a3630`, shown by `src/components/effects/hardware/LemusEffectPanel.tsx`). It replaces the drawn plate, which is removed; notes below that speak of what is "drawn" describe that removed plate. Tests: `src/components/effects/hardware/__tests__/`.

| # | Control (panel name) | Kind | Upstream (plugin/PluginProcessor.cpp) | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|---|---|---|---|---|---|---|---|
| 1 | A THRESHOLD | knob, -40 to +20 dB | createLayout `a_threshold` | `a_threshold` | Knob | its knob on the own panel | `a3630.a_threshold` | exposed |
| 2 | A RATIO | knob, 1:1 to infinite | createLayout `a_ratio` | `a_ratio` | Knob | its knob on the own panel | `a3630.a_ratio` | exposed |
| 3 | A ATTACK (works in PEAK) | knob, 0.1 to 200 ms | createLayout `a_attack` | `a_attack` | Knob | its knob on the own panel | `a3630.a_attack` | exposed |
| 4 | A RELEASE (works in PEAK) | knob, 50 ms to 3 s | createLayout `a_release` | `a_release` | Knob | its knob on the own panel | `a3630.a_release` | exposed |
| 5 | A OUTPUT | knob, -20 to +20 dB | createLayout `a_output` | `a_output` | Knob | its knob on the own panel | `a3630.a_output` | exposed |
| 6 | A GATE THRESHOLD | knob, Off, -45 to -10 dB | createLayout `a_gate` | `a_gate` | Knob | its knob on the own panel | `a3630.a_gate` | exposed |
| 7 | A GATE RATE | knob, 20 ms to 2 s | createLayout `a_rate` | `a_rate` | Knob | its knob on the own panel | `a3630.a_rate` | exposed |
| 8 | A PEAK / RMS | push switch, in = Peak | createLayout `a_peak` | `a_peak` | Toggle | its push switch on the own panel | `a3630.a_peak` | exposed |
| 9 | A HARD KNEE / SOFT KNEE | push switch, in = Hard | createLayout `a_knee` | `a_knee` | Toggle | its push switch on the own panel | `a3630.a_knee` | exposed |
| 10 | A INPUT / OUTPUT | push switch, in = Input | createLayout `a_meter` | `a_meter` | Toggle | its push switch on the own panel | `a3630.a_meter` | exposed |
| 11 | A BYPASS / COMP | push switch, in = Bypass | createLayout `a_bypass` | `a_bypass` | Toggle | its push switch on the own panel | `a3630.a_bypass` | exposed |
| 12 | A IN/OUT LEVEL (rear) | slide switch, +4 dBu or -10 dBV | createLayout `a_level` | `a_level` | Toggle | its slide switch on the rear view of the own panel (REAR in the bar) | `a3630.a_level` | exposed |
| 13 | A SIDE CHAIN (rear) | jack, no plug or plug in | createLayout `a_sidechain` | `a_sidechain` | Toggle | its jack on the rear view of the own panel (REAR in the bar) | `a3630.a_sidechain` | exposed |
| 14 | B THRESHOLD | knob, -40 to +20 dB | createLayout `b_threshold` | `b_threshold` | Knob | its knob on the own panel | `a3630.b_threshold` | exposed |
| 15 | B RATIO | knob, 1:1 to infinite | createLayout `b_ratio` | `b_ratio` | Knob | its knob on the own panel | `a3630.b_ratio` | exposed |
| 16 | B ATTACK (works in PEAK) | knob, 0.1 to 200 ms | createLayout `b_attack` | `b_attack` | Knob | its knob on the own panel | `a3630.b_attack` | exposed |
| 17 | B RELEASE (works in PEAK) | knob, 50 ms to 3 s | createLayout `b_release` | `b_release` | Knob | its knob on the own panel | `a3630.b_release` | exposed |
| 18 | B OUTPUT | knob, -20 to +20 dB | createLayout `b_output` | `b_output` | Knob | its knob on the own panel | `a3630.b_output` | exposed |
| 19 | B GATE THRESHOLD | knob, Off, -45 to -10 dB | createLayout `b_gate` | `b_gate` | Knob | its knob on the own panel | `a3630.b_gate` | exposed |
| 20 | B GATE RATE | knob, 20 ms to 2 s | createLayout `b_rate` | `b_rate` | Knob | its knob on the own panel | `a3630.b_rate` | exposed |
| 21 | B PEAK / RMS | push switch, in = Peak | createLayout `b_peak` | `b_peak` | Toggle | its push switch on the own panel | `a3630.b_peak` | exposed |
| 22 | B HARD KNEE / SOFT KNEE | push switch, in = Hard | createLayout `b_knee` | `b_knee` | Toggle | its push switch on the own panel | `a3630.b_knee` | exposed |
| 23 | B INPUT / OUTPUT | push switch, in = Input | createLayout `b_meter` | `b_meter` | Toggle | its push switch on the own panel | `a3630.b_meter` | exposed |
| 24 | B BYPASS / COMP | push switch, in = Bypass | createLayout `b_bypass` | `b_bypass` | Toggle | its push switch on the own panel | `a3630.b_bypass` | exposed |
| 25 | B IN/OUT LEVEL (rear) | slide switch, +4 dBu or -10 dBV | createLayout `b_level` | `b_level` | Toggle | its slide switch on the rear view of the own panel (REAR in the bar) | `a3630.b_level` | exposed |
| 26 | B SIDE CHAIN (rear) | jack, no plug or plug in | createLayout `b_sidechain` | `b_sidechain` | Toggle | its jack on the rear view of the own panel (REAR in the bar) | `a3630.b_sidechain` | exposed |
| 27 | STEREO LINK / DUAL MONO | push switch, in = Stereo Link | createLayout `link` | `link` | Toggle | its push switch on the own panel | `a3630.link` | exposed |
| 28 | POWER | rocker | createLayout `power` | `power`, held at 1 | none | shown on; a click changes nothing | none | not applicable: the effect list has the switch (owner, 29 December 2026) |
| 29 | A GAIN REDUCTION | 12 LEDs with brightness | core/unit.h `Lamps` | none (read-out) | lamps | its lamps on the own panel | not applicable: an output | exposed |
| 30 | A INPUT/OUTPUT DISPLAY | 12 LEDs with brightness | core/unit.h `Lamps` | none (read-out) | lamps | its lamps on the own panel | not applicable: an output | exposed |
| 31 | A GATE OPEN and CLOSE | 2 LEDs with brightness | core/unit.h `Lamps` | none (read-out) | lamps | its lamps on the own panel | not applicable: an output | exposed |
| 32 | B GAIN REDUCTION | 12 LEDs with brightness | core/unit.h `Lamps` | none (read-out) | lamps | its lamps on the own panel | not applicable: an output | exposed |
| 33 | B INPUT/OUTPUT DISPLAY | 12 LEDs with brightness | core/unit.h `Lamps` | none (read-out) | lamps | its lamps on the own panel | not applicable: an output | exposed |
| 34 | B GATE OPEN and CLOSE | 2 LEDs with brightness | core/unit.h `Lamps` | none (read-out) | lamps | its lamps on the own panel | not applicable: an output | exposed |

## Side chain

The unit's detector and gate hear the channel's own input until a plug sits in its SIDE CHAIN jack. In the app the plug is the switch above, and what comes through the cable is the key that every side chain effect of the app has (`sidechainSource`: Own input, Drums (auto), or a channel), wired by the same code (`getSidechainInput`, `setSelfSidechain`). A gets the left side of the key and B the right; a mono key feeds both. As a master effect or on a channel the key can be any channel. As an instrument effect the app wires no key to any effect, so only Own input works there, as for the other side chain effects.

## Not applicable (one line each, with the reason)

- Rear jacks INPUT and OUTPUT of each channel: the effect's own input and output.
- Rear power inlet: no sound function.
- Artwork places `maker` and `name`: the maker's marks. Not drawn.
- `setSeed`, `setTestSignal`, `setIdleSleep`: for upstream's tools.

## Measured (shipped wasm, Emscripten 5.0.0)

- Against the native reference with musl's maths: bit equal in 8 of 8 workloads, the side chain among them (tools/compare.mjs).
- Size: 61,202 bytes wasm, 10,458 bytes JS.
- Share of real time in Node, the shortest of three runs per block, on a shared and busy cloud machine: 6 to 8 % while it works, 3 to 5 % at rest or with Power off for part of the time.
- Making the unit and settling it takes about 17 and 15 ms, once, when the effect is added. That is longer than an audio block, so one short dropout is possible then.
- Level at the defaults: +0.8 dB, as upstream states. No trim: a compressor's level belongs to its Output knob.

## Notes

- Lemus ships one preset, Default. The other eleven are ours (`src/engine/lemus/lemusEffectPresets.ts`), each set with Output to within 3 dB of the dry signal.
- 0 dBFS is +22 dBu, so a signal at -18 dBFS RMS stands at +4 on the unit's scales.
- The lamps are the unit's comparators. The adapter averages their light over a thirtieth of a second and gives it out through a new, optional call of the C interface (`lemus_levels`), because 52 lamps do not fit into 32 bits.
- With Stereo Link in, channel A sets both, and B's front is dimmed. B's INPUT/OUTPUT switch still chooses what B's own display shows.
- The front is drawn taller than the unit, with narrower rack ears, and every other lamp number is printed, so that all print can be read. Ticks stand at the unit's angles; the first, middle and last are named.
- Mix is DEViLBOX's own dry/wet of the effect slot.
- As a master effect the 14 knobs are Global automation lanes (`MasterFxAutomationParams.ts`).
- Plot: the input and output scope, and the lamp ladders.
