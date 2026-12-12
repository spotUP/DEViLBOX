# DEViLBOX Future Composer (native instrument plugin, prototype)

A CLAP instrument that plays Future Composer instruments from MIDI notes. clap-wrapper
turns the same plugin into VST3 and AUv2 (`aumu FCmp UpRf`).

The voice core is the same C code that DEViLBOX ships as WASM. There is no fork:

- `fc-wasm/src/fc_synth.c` is the keyboard voice core (it builds `public/fc/FC.wasm`).
- `futurecomposer-wasm/src/futurecomposer.c` is the module loader. `fc_instrument_blob()`
  turns one module instrument into the blob that `fc_synth` loads.

## Behaviour

- It loads one `.fc` module. The default is `public/data/songs/future-composer-1.4/starglide1.fc` (16 instruments;
  the blank `public/templates/futurecomposer.fc` has none and the loader rejects it),
  embedded at build time. The env var `FC_PLUGIN_MODULE=/path/song.fc` overrides it
  when the plugin is created. The module bytes are stored in the plugin state, so a
  saved session keeps its module.
- Parameter "Instrument" (0..63, shown as 1..64) picks the instrument.
- 4 voices. Voice stealing takes the oldest voice.
- The sequences tick at 50 Hz on the plugin sample clock. Paula periods are stepped
  at the host rate (no interpolation), the same as the WASM path.

## Build

```
cmake -S native-plugins/futurecomposer -B native-plugins/build
~/.claude/bin/buildq --purpose "devilbox: FC plugin" --result <rc-file> -- nice -n 19 cmake --build native-plugins/build -- -j3
```

The output goes to `native-plugins/build/plugins/` (`.clap`, `.vst3`, `.component`).

## Tests

- `native-plugins/build/fc-render-test <module.fc> <inst> <note> <frames> <prefix>`
  renders one note natively. It writes `<prefix>.blob` and `<prefix>.f32`, and exits 3
  if the render is silent.
- `node native-plugins/futurecomposer/test/compare-wasm.mjs <prefix> <note> <frames>`
  renders the same blob with the shipped `public/fc/FC.wasm` and compares the two
  renders sample by sample.

## Licences and shipping

| Part | Licence |
|------|---------|
| `futurecomposer.c` (port of NostalgicPlayer by Thomas Neumann) | MIT |
| `fc_synth.c`, the plugin code | DEViLBOX, GPL-3.0-or-later |
| CLAP SDK (free-audio/clap 1.2.11) | MIT |
| clap-wrapper (free-audio/clap-wrapper v0.18.0) | MIT |
| VST3 SDK 3.8.x (fetched by clap-wrapper) | MIT (Steinberg moved to MIT in 3.8) |
| AudioUnitSDK (Apple, fetched by clap-wrapper) | Apache-2.0 |

All parts are compatible with GPL-3.0-or-later, so the plugin can ship as GPL-3.0
with its source. The VST3 SDK is MIT since 3.8, so no Steinberg agreement is needed.
The use of the "VST" trademark and logo still follows Steinberg's usage guidelines.
For distribution on macOS, the bundles must be signed and notarised. The prototype
builds are not signed.

## Known limits

- Changing the instrument allocates memory on the audio thread (`loadInstrument`).
- No GUI. The module can only be changed by the env var or by the saved state.
- Multi-sample instruments (sample packs) are not loaded.
- The embedded default song (`starglide1.fc`) is third-party game music. Replace it with a
  song we may redistribute before any public release.
