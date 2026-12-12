---
date: 2026-12-12
topic: ROM-OPL-MSX - native MSX ROM export for OPL-family songs
status: blocked on owner (target chip + toolchain install)
---

# Native MSX ROM export for OPL songs: driver and chip choice

Owner rules: native export = song data for a real driver (never a register stream); the target must model a real driver;
done = every effect 1:1, measured. Owner asked for MSX + MSX-AUDIO (Y8950). Sibling: `2026-12-12-rom-opl-dos-design.md`
(RAD on DOS via Reality's own RADPlayer, 127/127 tunes write-for-write).

## Finding 1: no MSX-native OPL format is imported

- Song corpus (`public/data/songs`): no MoonBlaster (.mbm/.mwm), FAC Soundtracker, Pro Tracker, MuSICA (.bgm) or other MSX
  OPL tracker files. The only MSX file is `kss/gradius 2.kss` (header `KSCC`, extra-chip byte 0: SCC only, no OPL).
- No importer for any of those formats (grep of `src/lib/import` for moonblaster/mbm/msx-audio: none).
- Furnace songs on Y8950/OPLL exist as a chip choice, but Furnace has no real MSX driver (excluded by rule).

So "a real MSX driver for a format we import" does not exist today. The only open real driver for an imported OPL format is
the one the DOS export already uses: Reality's RADPlayer (rad2.cpp, public domain).

## Finding 2: Y8950 (MSX-AUDIO) cannot play RAD 1:1

Y8950 is OPL1-class: no waveform select (registers E0h-F5h do not exist). Measured on the corpus (instrument bytes 9/10 of
every RAD v1 instrument, script in this session):

| RAD tunes | Count | Use OPL2 waveforms | Playable 1:1 on Y8950 |
|---|---|---|---|
| v1.0 (OPL2) | 111 | 110 | 1 |
| v2.1 (OPL3, 18 ch, 4-op) | 16 | n/a | 0 |

YM2413 (MSX-MUSIC / FM-PAC) is worse: 15 fixed ROM patches + 1 user patch, 9 ch, no per-operator registers. 0 tunes 1:1.

## Options

| | Target | Driver | 1:1 coverage | Cost |
|---|---|---|---|---|
| **A (recommended)** | MSX + **Moonsound** (OPL4 cartridge, Sunrise; FM part = OPL3, ports C4h/C5h bank 0, C6h/C7h bank 1) | RADPlayer ported to Z80 | 127/127 (v1 + v2), same register stream as DOS | Z80 build of RADPlayer + Z80 harness (below) |
| B | MSX + MSX-AUDIO (Y8950) | RADPlayer ported to Z80 | 1/111 | as A, but 110 tunes lose waveforms: violates "done = 1:1" |
| C | MSX + MSX-MUSIC (YM2413) | none fits | 0 | patch mapping = lossy conversion |
| D | MSX + MSX-AUDIO / MSX-MUSIC | MoonBlaster 1.4 replayer (real MSX driver) | n/a: we import no .mbm | new format bring-up first (C++ wasm importer + in-app engine, corpus); replayer source licence is "freeware", unclear |

A keeps the rules: the driver is the format authors' own replayer (the same source our AdPlug engine runs for .rad), the
song data is the .rad file as-is, and the chip is register-compatible, so the DOS reference (`tools/dos-rad-player/verify/ref.cpp`)
verifies it write-for-write unchanged. It changes the owner's chip choice from Y8950 to Moonsound (OPL4), hence the block.

## What A needs (none of it on the machine)

- **Z80 compiler.** Apple clang has no Z80 backend. Only `sjasmplus` (assembler) is installed. Choices:
  1. `brew install sdcc` (4.6.0 bottle). SDCC is C only: RADPlayer is a C++ class, so the build script must convert it
     mechanically (class -> struct + `self` functions) the way `build.sh` already seds the vendored source. Preferred.
  2. Hand port to Z80 assembly (sjasmplus): about 1000 lines of C++ logic, higher risk, per-tick check catches errors.
- **Per-tick check.** Choices:
  1. `brew install --cask openmsx-emulator` (22.0): has Moonsound emulation; a Tcl script can log every `out (C4h..C7h)`
     write per VBLANK and quit headless. Real machine model, also covers the owner listen test.
  2. A Python Z80 core (pip package in a venv, like the DOS unicorn venv) trapping ports C4h-C7h; driver called once per
     tick. Faster, no machine model.
- **Container.** RAD tunes up to 37 KB + driver: ASCII16 MegaROM (16 KB banks at 4000h/8000h), or a plain 48 KB ROM
  (0000h-BFFFh) with the tune banked in page 2. Timing: H.TIMI hook (VBLANK, 50/60 Hz) for 50 Hz tunes; RAD BPM / slow-timer
  tunes need a divider off VBLANK or the Moonsound's own OPL4 timer IRQ (to decide in the build).
- **Screen.** player-screens.html layout on SCREEN 0 (40 columns on MSX1, 80 on MSX2): logo+title, BY author, chip +
  platform, rule, key-on bars, time + SONG 1/1, message scroller.
- **Speed (unverified).** RADPlayer per tick at 3.58 MHz plus OPL4 write waits (status busy bit) must fit one 20 ms frame
  for 18-channel v2 tunes. Measure in the harness before calling it done.

## Owner decisions needed

1. Target chip: Moonsound / OPL4 (A, recommended, 127/127) vs Y8950 as asked (B, 1/111) vs MoonBlaster bring-up first (D).
2. Toolchain installs outside the repo: `brew install sdcc` and `brew install --cask openmsx-emulator` (or a Python Z80 venv).
