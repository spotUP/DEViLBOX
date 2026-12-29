# lemus-ui: a lemus machine with its own panel

Compiles the JUCE panel of a lemus machine, unchanged from `lemus-wasm/upstream/machines/<id>/plugin/HardwareView.cpp`, to
`public/lemus-ui/<id>.js` and `.wasm`. The sound stays in the worklet engine (`lemus-wasm`). The panel is a view only: it
speaks in the index and units of the machine's row in `LEMUS_MACHINES` (`src/engine/lemus/lemusMachines.ts`).

Build (through the queue): `cmake` configured with the Emscripten toolchain, then target `lemus-ui-ms20`.

## How to do the next machine

1. Copy the panel's files unchanged from upstream at the commit in `lemus-wasm/upstream/COMMIT` and list them there:
   `machines/<id>/plugin/HardwareView.*`, its `Fonts.*`, `docs/panel.json`, its fonts with their licences. Add new fonts to
   `THIRD_PARTY_NOTICES.md`. The shared `host/` headers and IBM Plex Mono are already there. Updater, network, ROM and
   standalone code stay out.
2. `machines/<id>/PluginProcessor.h`: a stand-in with the name and members the view calls, on top of `LemusStandInProcessor`
   (`LemusMachine.h`). It holds values and calls `lemusValueChanged(index, value)` and `lemusNoteChanged(midi, down)`.
3. `machines/<id>/<Name>Adapter.cpp`: the parameter layout copied from upstream's `PluginProcessor.cpp`, and
   `createLemusMachine()`. Example: `machines/ms20`.
   Its machine struct calls `setSize` on the view: upstream's editor does that, and a view of size 0 draws nothing.
   Its `idle` runs what the view does in its timer: JUCE timers never fire in this build, and without it no set value is drawn.
4. `CMakeLists.txt`: one `lemus_embed()` for its data files and one `lemus_ui(<id> <factory> <sources>)`.
5. `src/components/instruments/hardware/lemus/LemusHardwareUI.tsx`: one `LemusPanel` line and one exported component.
   A machine with its own memory or lamps reports them through `useLemusLive`.
6. `HardwareUIWrapper.tsx` (`DEDICATED_UI_MAP`), and `VIEWS` in `LemusControls.tsx` when the machine is new there.
7. Tests: a row in `OWN_GUI` (`modulePortGate`), `PLUGIN_VIEWS` (`drawnPianoKeysPlay`), `FITTED_IN_OWN_VIEW`
   (`drawnPanelFitsEditor`), `pluginViewsRestWhenIdle`, `pluginPianosPlay` when it has keys, and a copy of `lemusMs20Panel`.

An effect (BBE 362, RAT, Alesis 3630) takes steps 1 to 4 as they are. Its config is not `instrument.lemus`, so
`LemusHardwareUI` then needs its value source (read, write, lamps) passed in instead of the instrument id.
