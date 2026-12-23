# bbmp: the ZXAYSTRC replayer

Source: https://github.com/creep-ltx/bbmp, commit
`e56b8c59a582e07cf3c21d29f97ba81c02353729`, licence GPL-3.0-or-later (`COPYING`).

`ay/stc_cr.cpp`, `ay/aychip.h` and `ay/engine.h` are unmodified copies from
bbmp's AY player. The upstream author wrote the replayer in a clean room from a
format description. bbmp's own sound chip (Ayumi) and clock are not used.

Used by `wasm/chip-players/aylet-wasm/src/strc.cpp`, compiled into Aylet.wasm:
one player tick per 1/50 s, and its registers go to aylet's AY emulation. aylet
is GPL-2.0-or-later, so the combined Aylet.wasm is under GPL-3.0-or-later.

bbmp's Ad Lib replayers are in `wasm/chip-players/adplug-wasm/bbmp/`.
