# Faust Flute

`fluteMIDI.dsp` is `examples/physicalModeling/fluteMIDI.dsp` of https://github.com/grame-cncm/faust, unchanged: MIT, (c) Romain Michon, CCRMA (Stanford University), GRAME.
It is one line: `process = pm.flute_ui_MIDI <: _, _;`. The flute itself is in `physmodels.lib`.

| What | Version |
|---|---|
| Faust | 2.28.8, commit 363067177b606d4b6570c81cc1e907976d781d67 |
| faustlibraries | commit cde57d76dd8c4b124998a5490164e4b58ae9495f, the one that Faust commit names |
| Options | `-lang wasm-eb -scal -ftz 2`, as the plugin's own file says |

`./build.sh` fetches both, compiles Faust with clang (built with GCC, this version stops at an assertion) and writes `public/faust-flute/FaustFlute.wasm`. A newer Faust or newer libraries may sound different: do not update them without a comparison.

The worklet `public/faust-flute/FaustFlute.worklet.js` is ours. The addresses of the controls in it come from the JSON text inside the module; the test checks them.
`src/packages/faust-flute/__tests__/reference.wasm` is the module the plugin shipped (`packages/faustFlute/fluteMIDI.wasm`, https://github.com/webaudiomodules/wam-examples at 2179e50cf7bb). The engine test plays both and compares every sample: no difference. The two files are not the same byte for byte: the code has the same length, but Faust gave gain and gate each other's places in memory, and the library list holds other paths.
