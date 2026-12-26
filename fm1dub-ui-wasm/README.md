# DUB-1 screen module (silent)

The DUB-1 hardware UI runs the device's own firmware screen. This module is upstream's web emulator
(`web/emu/amb_web.c` -> `host/amb_host.c` -> firmware `ui.c`, `project.c`, `gfx.c`, ...) built with master volume 0.
The sound stays on `../fm1dub-wasm`. `src/fm1dub_ui_shim.c` adds the param mirror exports
(`fm1dub_ui_par_get/par_set/changed`) that keep `instrument.fm1dub.params` and the firmware's `proj.par` in step.
`src/fm1dub_ui_engine.c` compiles `amb.c` with a reader of its command queue: `fm1dub_ui_commands` returns the words
the panel posted (Play, Next, mutes, throws, sirens, ...) and the page hands them to `fm1dub_command` of the sound
module. `fm1dub_ui_stop` puts the sequencer to rest when the sound was stopped elsewhere.

Source: https://github.com/sbegueria/fm1-dub at d6a40fdb2285069521ea5cda0a9e8c1b08286b55, GPL-3.0-only
(`upstream/LICENSE`). Files under `upstream/` are copied unchanged, same layout as upstream. `amb.c` is compiled
from `../fm1dub-wasm/upstream/amb.c` (same blob); `upstream/firmware/src/dsp/amb.h`/`fastmath.h` are copies of it.
Fonts: Barlow Semi Condensed, SIL OFL (`upstream/assets/fonts/Barlow-OFL.txt`).

## Generated headers (`gen/`, committed)

Upstream does not commit them. Made with upstream's own generators (Python 3 + Pillow), run isolated:

    python3 -I upstream/tools/gen_font.py gen/felucca_font.h                         # font set "barlow"
    python3 -I upstream/tools/gen_words.py upstream/firmware/words.tsv <scratch> gen/ann_words.h
    python3 -I upstream/tools/gen_sets.py upstream/sets gen/first_sets.h

## Build

    emcmake cmake -S fm1dub-ui-wasm -B fm1dub-ui-wasm/build && cmake --build fm1dub-ui-wasm/build

Output: `public/fm1dub-ui/Fm1DubUI.js` + `.wasm`. Ready-made sets: `public/fm1dub-ui/sets/` (copy of `upstream/sets`).
