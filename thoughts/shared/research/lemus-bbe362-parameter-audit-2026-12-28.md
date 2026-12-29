# Lemus BBE 362 parameter audit - 2026-12-28

This file was written again from the source: the first copy (named in the handoff) was never committed. It has the same 8 controls that the handoff counts ("0 of 8 controls fully exposed").

Upstream: https://github.com/lemus-dev/lemus @ cbbfb921ad9ddb9883ae058cafe2933d0f905153. Licence: AGPL-3.0; credit the lemus project.
Sources read: machines/bbe362/plugin/PluginProcessor.cpp, HardwareView.cpp and PanelData.h, machines/bbe362/README.md, docs/panel.md, docs/research.md, docs/improvements.md, core/unit.h, and our lemus-wasm/src/machines/bbe362.cpp.

**Result: 7 of 8 controls exposed; not applicable: row 4, Power.** The machine's parameter stays in the wasm and is held on by `fixed` in the table (src/engine/lemus/lemusEffects.ts, honoured in LemusEffect.ts). Live check in the page and by ear: open.

Effect type `LemusBbe362`, stored in `effect.parameters.<key>`, table `BBE362_PARAMS` in `src/engine/lemus/lemusEffects.ts`. Editor: `src/components/effects/editors/Bbe362Editor.tsx` (Show Knobs). Faceplate: `src/components/effects/hardware/Bbe362Faceplate.tsx`.

| # | Control (panel name) | Kind | Upstream line | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|---|---|---|---|---|---|---|---|
| 1 | LO CONTOUR | knob, nine dots, 1-9 | PluginProcessor.cpp createLayout `lo` | `lo` | Knob | EurorackKnob, 240 degrees | `bbe362.lo` | exposed |
| 2 | PROCESS | knob, nine dots, 1-9 | PluginProcessor.cpp createLayout `process` | `process` | Knob | EurorackKnob, 240 degrees | `bbe362.process` | exposed |
| 3 | FUNCTION | push switch, Out / In | PluginProcessor.cpp createLayout `function` | `function` | Toggle | red push button, stands out or pushed in | `bbe362.function` | exposed |
| 4 | POWER | rocker, Off / On | PluginProcessor.cpp createLayout `power` | `power`, held at 1 | none | none, not drawn | none | not applicable: the effect list has the switch (owner, 29 December 2026) |
| 5 | INPUT (lemus' own bar, not on the unit) | gain, -12 to +24 dB | PluginProcessor.cpp createLayout `input` | `input` | Knob | EurorackKnob on a strip under the front | `bbe362.input` | exposed |
| 6 | CLIP A | LED with brightness | core/unit.h `clipLed(0)` | none (read-out) | lamp | lamp | not applicable: an output | exposed |
| 7 | CLIP B | LED with brightness | core/unit.h `clipLed(1)` | none (read-out) | lamp | lamp | not applicable: an output | exposed |
| 8 | FUNCTION lamp, green In, red Out, dark without power | two-colour LED | HardwareView.cpp paint, core/unit.h `rails()` | none (read-out) | lamp | lamp | not applicable: an output | exposed |

Lamps: `LemusEffect.watchLamps` through `useLemusEffectLamps`. With several running copies the brightest counts.

## Not applicable (one line each, with the reason)

- Four audio jacks on the rear: the effect's own input and output; upstream does not emulate them either.
- Mains inlet and mains selector on the rear: no sound function, not emulated upstream.
- Artwork places `model`, `process` and `maker`, and the striped end caps: the maker's marks and graphics. Not drawn; the end caps are plain blue.
- Level calibration (`setLevelDbu`, `setCalibration`, `setSeed`, `setHiss`): for upstream's tools, not controls of the unit or its plugin.
- Rack, cap and plate screws: drawn, no function.

## Notes

- Mix is DEViLBOX's own dry/wet of the effect slot, beside the panel in both views.
- MIDI: the `bbe362.*` routes set the effect on the current instrument, as those of every effect. As a master effect, Lo Contour, Process and Input are Global automation lanes (`MasterFxAutomationParams.ts`).
- Positions come from PanelData.h (millimetres, upstream states about 1 mm accuracy). Legends are larger than on the unit, and Out and In stand beside their signs, so that no print is under 8.75 px.
- Plot: the input and output scope.
