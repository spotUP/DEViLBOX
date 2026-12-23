# mGBA: the Game Boy Advance core that plays GSF rips

Source: https://github.com/mgba-emu/mgba, tag `0.10.5`, commit
`26b7884bc25a5933960f3cdcd98bac1ae14d42e2`, licence MPL-2.0 (`LICENSE`).
Its own bundled parts keep their licences: `src/third-party/blip_buf/license.txt`
(LGPL-2.1) and `src/third-party/inih/LICENSE.txt` (BSD).

Every file is an unmodified copy. Only what the GBA core needs is here: ARM CPU,
GBA board, sound, memory, timers, and mGBA's own replacement for the BIOS
(`src/gba/hle-bios.c`). No BIOS file, no Game Boy core, no front ends, no
software or OpenGL picture renderer, no debugger.

Used by `wasm/chip-players/gsf-wasm`, compiled into `public/gsf/Gsf.wasm`.
