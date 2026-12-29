# lemus-ui: a lemus machine with its own panel

Compiles the JUCE panel of a lemus machine from `lemus-wasm/upstream/machines/<id>/plugin/HardwareView.cpp` (changes to upstream: `lemus-wasm/upstream/COMMIT`), to
`public/lemus-ui/<id>.js` and `.wasm`. The sound stays in the worklet engine (`lemus-wasm`). The panel is a view only: it
speaks in the index and units of the machine's row in `LEMUS_MACHINES` (`src/engine/lemus/lemusMachines.ts`).

Build (through the queue): `cmake` configured with the Emscripten toolchain, then target `lemus-ui-<id>`.

## What a build needs

- Emscripten: 5.0.0 builds every panel here (2026-12-29, Linux). The RAT built with it draws the same picture, pixel
  for pixel, as the build of the Mac that is in the repository; the bytes of the files differ (another Emscripten).
- JUCE 8.0.10, Surge's copy: `third-party/surge-xt/libs/JUCE` (surge commit of the submodule, JUCE commit
  3678c585525ac9337309cd107d36c90ef79c69d3 of https://github.com/surge-synthesizer/JUCE). Only `modules/` is read.
- One change to that JUCE, or `juce-lib` does not compile: `juce-wasm/juce-lib/juce-AudioPluginInstance-emscripten5.patch`
  (`git apply` in the JUCE folder). Clang 23 refuses a constructor template of `AudioPluginInstance` that nothing uses.
- `juce-wasm/juce-lib/build/libjuce-wasm.a`, built first by the same Emscripten (`RequireCurrentJuceLib.cmake` checks it):
  `emcmake cmake -S juce-wasm/juce-lib -B juce-wasm/juce-lib/build -G Ninja -DCMAKE_BUILD_TYPE=Release`, then build.
- Then: `emcmake cmake -S juce-wasm/lemus-ui -B <build folder> -G Ninja -DCMAKE_BUILD_TYPE=Release` and
  `cmake --build <build folder> --target lemus-ui-<id>`.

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
   A view without `timerCallbackForTests` (SH-101): its timer is a private base, reached by a C cast (`Sh101Adapter.cpp`).
   A table in another order or other units than the plugin's parameters (SH-101: sliders 0 to 1 upstream, 0 to 10 in the
   table): the stand-in overrides `parameterMoved` and converts in `value` and `setFromPage`.
   A view that asks the computer for a font by name (SH-101, TB-303: "Helvetica Neue", "Times New Roman") draws no text in
   a browser: the adapter gives those names the URW faces of the same design before it builds the view (`SystemFonts.h`,
   `fonts/README.md`).
4. `CMakeLists.txt`: one `lemus_embed()` for its data files and one `lemus_ui(<id> <factory> <sources>)`.
5. One `LemusPanel` line and one exported component, in a file of its own beside
   `src/components/instruments/hardware/lemus/LemusHardwareUI.tsx` (`ProOnePanel.tsx`; `LemusSynthPanel` there does the
   rest). A machine with a CPU ROM: `LemusRomPanel.tsx`, which names the missing ROM and passes `rom` to the panel.
   A machine with its own memory or lamps reports them through `useLemusLive`.
6. `HardwareUIWrapper.tsx` (`DEDICATED_UI_MAP`), and `VIEWS` in `LemusControls.tsx` when the machine is new there.
7. Tests: a row in `OWN_GUI` (`modulePortGate`), `PLUGIN_VIEWS` (`drawnPianoKeysPlay`), `FITTED_IN_OWN_VIEW`
   (`drawnPanelFitsEditor`), `pluginViewsRestWhenIdle`, `pluginPianosPlay` when it has keys, and a copy of `lemusMs20Panel`.

## An effect (BBE 362, RAT, Alesis 3630)

Steps 1 to 4 as they are; targets `lemus-ui-bbe362`, `lemus-ui-rat`, `lemus-ui-a3630`. Then:

5. Its unit's own power or bypass switch is a `LemusFixedOn` parameter in the adapter's layout (`LemusMachine.h`): the
   effect list has the switch, so the panel shows it on and a click changes nothing. The row is `fixed` in `LEMUS_EFFECTS`.
6. Meters: the adapter overrides `setLevel` (the worklet's `levels` message); lamps go through `setLamps`.
7. `src/components/effects/hardware/LemusEffectPanel.tsx`: one `LemusPanel` line and one component. `LemusHardwareUI` gets
   its values, its write and its lamps passed in (`LemusPanelSource`); the write is the editor's `set`, the same path as
   the knobs of "Show Knobs", so MIDI, lanes and undo see it. A tall panel gets a `maxWidth`.
8. The editor in `src/components/effects/editors/` shows the component in place of a drawn plate, with `key={effect.id}`.
9. Tests: a copy of `src/components/effects/hardware/__tests__/bbe362Panel.test.tsx` (`panelTests` in `lemusPanelRig.tsx`
   holds what every effect panel must do).
