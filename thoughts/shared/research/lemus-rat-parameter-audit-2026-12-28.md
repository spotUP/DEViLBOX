# Lemus ProCo RAT parameter audit - 2026-12-28

Upstream: https://github.com/lemus-dev/lemus @ cbbfb921ad9ddb9883ae058cafe2933d0f905153. Licence: AGPL-3.0; credit the lemus project.
Sources read: machines/rat/plugin/PluginProcessor.cpp and .h, HardwareView.cpp, PanelData.h, core/unit.h and .cpp, core/pedal.h, README.md, docs/panel.md, tools/ratgolden/ratgolden.cpp.

**Result: 4 of 5 controls exposed; not applicable: row 4, the footswitch.** The machine's parameter stays in the wasm and is held on by `fixed` in the table (src/engine/lemus/lemusEffects.ts, honoured in LemusEffect.ts). The drawn pedal ends under its print block. Live check in the page and by ear: open.

Effect type `LemusRat`, name "ProCo RAT 1984" (apart from our neural capture "ProCo RAT"), stored in `effect.parameters.<key>`, table `RAT_PARAMS` in `src/engine/lemus/lemusEffects.ts`. Editor: `src/components/effects/editors/LemusRatEditor.tsx` (Show Knobs). Faceplate, from 29 December 2026: the unit's own panel, upstream's `machines/rat/plugin/HardwareView.cpp` compiled to wasm (`juce-wasm/lemus-ui/machines/rat`, shown by `src/components/effects/hardware/LemusEffectPanel.tsx`). It replaces the drawn plate, which is removed; notes below that speak of what is "drawn" describe that removed plate. Tests: `src/components/effects/hardware/__tests__/`.

| # | Control (panel name) | Kind | Upstream line | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|---|---|---|---|---|---|---|---|
| 1 | DISTORTION | knob, 0-10, 300 degrees | PluginProcessor.cpp createLayout `distortion` | `distortion` | Knob | its knob on the own panel | `lemusRat.distortion` | exposed |
| 2 | FILTER (darker to the right) | knob, 0-10 | createLayout `filter` | `filter` | Knob | its knob on the own panel | `lemusRat.filter` | exposed |
| 3 | VOLUME | knob, 0-10 | createLayout `volume` | `volume` | Knob | its knob on the own panel | `lemusRat.volume` | exposed |
| 4 | Footswitch, true bypass | latching switch | createLayout `on` | `on`, held at 1 | none | shown on; a click changes nothing | none | not applicable: the effect list has the switch (owner, 29 December 2026) |
| 5 | INPUT (lemus' own bar, not on the pedal) | gain, -12 to +24 dB | createLayout `input` | `input` | Knob | INPUT slider of the bar under the panel | `lemusRat.input` | exposed |

## Not applicable (one line each, with the reason)

- Lamp: the 1984 pedal has none.
- Rear jacks IN, OUT, +9V: the effect's own input and output, and the supply; upstream does not draw them either.
- Artwork places `rat`, `proco` and `front`: the maker's marks. Not drawn; the white block holds our own print.
- `Calibration`, `OpAmp`, `Parts`, `setLevelDbu`: for upstream's tools. The adapter uses what the plugin uses (`capturedCalibration`, LM308, +4 dBu at 0 dBFS).

## Measured (shipped wasm, Emscripten 5.0.0)

- Against the native reference with musl's maths: bit equal in 7 of 7 workloads (tools/compare.mjs).
- Size: 189,273 bytes wasm, 12,790 bytes JS.
- Share of real time in Node, the shortest of three runs per block, on a shared and busy cloud machine: 13 to 27 % with two different sides, 9 % with one signal for both, almost nothing asleep.
- The first block builds the circuit and settles it: about 16 ms, once, when the effect is added. That is longer than an audio block, so one short dropout is possible then.
- Level at the defaults: 13.1 dB under pink noise at -18 dBFS RMS, 12.3 dB under a drum, bass and chord loop. Trim +13.1 dB on the wet signal (`WET_PATH_GAIN_DB`).

## Notes

- Lemus ships one preset, Default. The other ten are ours (`src/engine/lemus/lemusEffectPresets.ts`), each set to the level of the dry signal.
- Upstream builds this core with `-ffp-contract=fast`; both our builds use `off` (plan, section 4).
- A sample that is no number would stay in the solver, so the adapter passes silence for it. The core is unchanged.
- Asleep after 0.1 s of silent input with the output under -120 dBFS, as upstream. The attack after a long rest differs a little for a second (upstream README, "Idle").
- Mix is DEViLBOX's own dry/wet of the effect slot.
- As a master effect the four knobs are Global automation lanes (`MasterFxAutomationParams.ts`).
- Plot: the input and output scope.
