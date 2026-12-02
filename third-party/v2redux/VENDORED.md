# v2redux (vendored subset)

- Upstream: https://github.com/spheenik/v2redux
- Pinned commit: d52a1d68febf713d7d4bc9b94cf8c5be70d0037b (2026-12-02, head at vendoring time; includes
  emoon's fix PRs #4-#10 and the fsin/fpatan single-rounding fix that makes fr08, flybye and fr014
  bit-exact to the original demo binaries).
- License: see `LICENSE` (kept verbatim). The upstream `corpus/` is third-party demo music, not public
  domain, and is NOT vendored.
- Taken: `src/` (library + its headers), `LICENSE`, `README.md`, `test/baselines.sha256` (oracle-checked
  render hashes, used for the DEViLBOX A/B). Not taken: `v2play`/sokol front end, `oracle/`, `toolkit/`,
  `fidelity/`, `corpus/`, `third_party/`, CMake files, the .git directory. No upstream script was run;
  only the library sources were compiled (native for A/B, Emscripten for the WASM).
- Built by `wasm/chip-players/v2m-wasm/CMakeLists.txt` (v2player, v2load, v2core, v2seq, ronan;
  `V2_RONAN=1`, C++17, `-ffp-contract=off` as upstream requires for determinism).

## Local changes (grep `DEViLBOX patch`)

- `src/v2core.cpp` / `src/v2core.h`: per-channel gain (`synthSetChanGain`, stored as `chanAtten = 1-gain`
  so a zeroed instance is unity), applied to the channel buffer before the channel FX, like the old core.
  Needed by the DEViLBOX mixer (`v2m_set_channel_gain`).
- `src/v2seq.h` / `src/v2seq.cpp`: `SetChanGain` keeps the 16 gains and `Reset` re-applies them, so a
  gain survives play / seek.
- `src/v2redux.h` / `src/v2player.cpp`: `Player::setSampleRate` (AudioContext rate; only 44100 is
  oracle-exact, other rates use computed tables), `Player::setChannelGain`, `Player::stop(fadeMs)`.
