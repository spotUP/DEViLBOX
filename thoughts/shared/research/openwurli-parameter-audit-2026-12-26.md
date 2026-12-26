# OpenWurli (Wurlitzer 200A panel) parameter audit — 2026-12-26

Upstream: OpenWurli (Wurlitzer 200A physical model), bridge in `juce-wasm/openwurli/openwurli_bridge.cpp`. Licence and credit: as in that folder.
Sources read: `juce-wasm/openwurli/openwurli_bridge.cpp` (`owSetParam` / `owGetParam`, cases 0-4; sustain pedal), `src/engine/openwurli/OpenWurliSynth.ts` (OPENWURLI_PARAM_IDS, applyConfig), `src/types/instrument/tonejs.ts` (OpenWurliConfig), `src/constants/synthLayouts/openwurli.ts`.

Result: 5 of 5 controls exposed. Not applicable: none of the engine's parameters.

Second count, from the structure: the `switch (paramId)` of `owSetParam` has cases 0-4 and `OPENWURLI_PARAM_IDS` has 5 keys; the test compares the panel list with those keys.

| # | Control (panel name) | Kind | Upstream line | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|----------------------|------|---------------|------------|----------------|-------------------|------------|--------|
| 1 | Volume | knob | openwurli_bridge.cpp owSetParam case 0 | `volume` | layout knob (OPENWURLI_LAYOUT) | EurorackKnob | `openwurli.volume` | exposed |
| 2 | Vibrato Depth | knob | owSetParam case 1 | `tremoloDepth` | layout knob (OPENWURLI_LAYOUT) | EurorackKnob | `openwurli.tremoloDepth` | exposed |
| 3 | Speaker Character | knob | owSetParam case 2 | `speakerCharacter` | layout knob (OPENWURLI_LAYOUT) | EurorackKnob | `openwurli.speakerCharacter` | exposed |
| 4 | Reed Model Correction | switch | owSetParam case 3 | `mlpEnabled` | layout toggle | rocker tablet (Off / On) | `openwurli.mlpEnabled` | exposed |
| 5 | Velocity Curve | switch, 5 positions | owSetParam case 4 | `velocityCurve` | layout knob (OPENWURLI_LAYOUT) | EurorackKnob, 5 steps (Linear, Soft, Medium, Hard, Fixed) | `openwurli.velocityCurve` | exposed |

Faceplate: `src/components/instruments/hardware/WurlitzerHardware.tsx`. The real 200A has two knobs (Volume, Vibrato); the other three are engine settings and sit beside them.
MIDI route: `openwurli.<key>` resolves to the layout control of that key, stored at `openWurli.<key>` (proved per key by the test).
Fix made with the panel: `applyConfig` read `mlpEnabled !== false`, so a stored 0 counted as on; it now reads `(mlpEnabled ?? true)`.

## Not applicable (one line each, with the reason)

- Sustain pedal: MIDI controller 64 to the engine (`sustainPedal` in the bridge), not a panel parameter.
- Headphone and auxiliary jacks of the real 200A: the engine has one output, routed by the mixer.
