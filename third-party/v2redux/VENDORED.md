# v2redux (vendored subset)

- Upstream: https://github.com/spheenik/v2redux (contains all of emoon/v2redux main)
- Pinned commit: 04d9f40de2c3acd96b94b39450433cd355474b2f (2026-12-04, main when it was taken on 2026-12-28).
  Before that: d52a1d68febf713d7d4bc9b94cf8c5be70d0037b (2026-12-02).
- License: see `LICENSE` (kept verbatim; no change between the two pins). The upstream `corpus/` is third-party
  demo music, not public domain, and is NOT vendored.
- Taken: `src/` (library + its headers), `LICENSE`, `README.md`, `test/baselines.sha256` (oracle-checked
  render hashes, used for the DEViLBOX A/B). Not taken: `examples/` (the `v2play` front end moved there, so
  `src/v2play.cpp` is gone), `oracle/`, `toolkit/`, `fidelity/`, `corpus/`, `third_party/`, CMake files, the .git
  directory. No upstream script was run; only the library sources were compiled.

## Users

- `wasm/chip-players/v2m-wasm`: .v2m playback (v2player, v2load, v2core, v2seq, ronan; `V2_RONAN=1`, C++17,
  `-ffp-contract=off` as upstream requires for determinism).
- `v2-synth-wasm/src/ronan_speech.cpp`: V2 Speech. It includes `src/ronan.cpp` alone, under our own synth core.
- `tools/v2m-player-events.cpp` and `tools/v2m-canonical-patches.cpp`: test oracles, built by hand. The first one
  stubs every `synthSet*` call of `v2seq.cpp`, so a new call there needs a new stub.

## Era settings

- .v2m playback uses `Era::Auto()`: a song in the table of `v2eradb.h` gets the build and the floating-point setup of
  its demo, any other song the default of its format version.
- V2 Speech sets no era: every Ronan flag stays 0 (default shape, default power function, full reset on controller 4,
  round to nearest). That is what the voice used before the update, and the owner chose it by ear.

## Limits

- WebAssembly has no rounding modes and no exception flags. The two werkkzeug1 songs of the table (`ino`, `muddle`),
  which render with truncation, play with round to nearest and are not exact.
- `SongEnd::AfterTail` counts in 44100 Hz frames. DEViLBOX does not use it; at another rate its times are off.

## Local changes (grep `DEViLBOX patch`)

- `src/v2core.cpp` / `src/v2core.h`: per-channel gain (`synthSetChanGain`, stored as `chanAtten = 1-gain`
  so a zeroed instance is unity), applied to the channel buffer before the channel FX, like the old core.
  Needed by the DEViLBOX mixer (`v2m_set_channel_gain`).
- `src/v2seq.h` / `src/v2seq.cpp`: `SetChanGain` keeps the 16 gains and `Reset` re-applies them, so a
  gain survives play / seek.
- `src/v2redux.h` / `src/v2player.cpp`: `Player::setSampleRate` (AudioContext rate; only 44100 is
  oracle-exact, other rates use computed tables), `Player::setChannelGain`, `Player::stop(fadeMs)`; `open` and
  `lengthMs` use that rate.
- `src/ronan.cpp`: a 0 before a phoneme name cuts its first phoneme (the closure of a stop) to one frame.
- `src/v2math.h`: `FE_UNDERFLOW` is 0 where the C library has none (Emscripten).
