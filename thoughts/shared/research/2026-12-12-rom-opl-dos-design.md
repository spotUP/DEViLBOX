---
date: 2026-12-12
topic: ROM-OPL-DOS - native DOS export for AdLib songs
status: decided
---

# Native DOS export for AdLib (OPL) songs: driver choice

Owner rules: native export = song data for a real driver (never a register stream); done = every effect 1:1, measured.

## Corpus (public/data/songs/ad-lib, file counts by subdir)

| Family | Songs | Open DOS driver that reads the song data directly? |
|---|---|---|
| Creative Music File (.cmf) | 459 | SBFMDRV.COM - Creative, proprietary. No. |
| Raw OPL Capture (.raw) | 316 | Register stream - excluded by rule. |
| LucasArts (.laa) | 284 | iMUSE, proprietary. No. |
| AdLib Tracker 2 (.a2m) | 277 | AT2 player is Pascal, not vendored; AdPlug a2m.cpp is a reimplementation. No. |
| Visual Composer (.rol) | 247 | AdLib Inc. ADLIB.COM driver, proprietary. No. |
| HSC AdLib Composer (.hsc) | 236 | Original HSC player is closed asm; AdPlug hsc.cpp is a reimplementation. No. |
| Apogee (.imf) | 202 | IMF is itself a timed register stream - excluded by rule. |
| Loudness / EdLib / AMusic / Sierra ... | <=184 each | No vendored open original player. |
| **Reality AdLib Tracker (.rad)** | **127** (111 v1.0, 16 v2.1) | **Yes**: Reality's own replayer (Shayde/Reality, public domain), vendored in `wasm/chip-players/adplug-wasm/adplug-adplug-2.4/src/rad2.cpp` (RADPlayer class, v1 support added by AdPlug, "modified as little as possible"). |

## Decision

RAD, played by the RADPlayer class from rad2.cpp compiled for 16-bit real-mode DOS. This is the format authors' own player, it is
the code our in-app AdPlug engine runs for .rad (same file), and it reads the .rad file as-is. Largest family with an open real driver.

- v1.0 tunes (111) play on an OPL2 AdLib (ports 388h/389h).
- v2.1 tunes (16) are OPL3 (RADPlayer sets UseOPL3 for v2): need an OPL3 card (SB Pro 2 / SB16, second bank 38Ah/38Bh).
- Song data comes from `exportToRAD` (AdPlugExporter): original bytes when unedited, re-encoded RAD v1 when edited.
- Container: .COM (64 KB). Largest RAD in the corpus is under 40 KB.
- Timer: PIT channel 0 at the tune's rate (50 Hz default, BPM*2/5 for v2 BPM tunes, 18.2 Hz for slow-timer tunes); BIOS
  clock chained at 18.2 Hz.
- Screen: 80x25 text mode, player-screens.html layout (logo+title, BY author, chip + platform, rule, 9 key-on bars, labels,
  time + SONG 1/1, rule, message scroller).

## Toolchain (nothing DOS-specific installed)

No nasm, dosbox, Open Watcom or ia16-gcc on the machine. Apple clang has the x86 backend: `clang++ -target i386-unknown-none-elf
-m16` builds real-mode code (386+), `tools/dos-rad-player/link-flat.mjs` links the one ELF object to a flat .COM at 100h.

## Other families (not done)

HSC, A2M, CMF, ROL, LAA: no open original driver. Options later: convert to RAD and play through this driver (fidelity per effect
then has to be measured per family), or vendor a third-party DOS player with a compatible licence if one is found.

## Result (2026-12-12)

- Driver: `tools/dos-rad-player` (build: `tools/dos-rad-player/build.sh`, QUICK BUILD) -> `public/dos/radplay.com`, 18774 bytes.
  The only change to the vendored RADPlayer source is a build-time strip of the 127 x 256-byte instrument name copies
  (32 KB of BSS); names never reach the OPL. Without it driver + largest tune (37 KB) does not fit one 64 KB segment.
- Export: Export dialog -> "MS-DOS AdLib Program (.com)" (mode `dosCom`, shown when the song has `radFileData`).
  Packer `src/lib/export/dos/dosRadExport.ts`, test `src/lib/export/dos/__tests__/dosRadExport.test.ts`.
- Per-tick check, `tools/dos-rad-player/verify/verify.sh`: the packed .COM runs in a minimal DOS on unicorn (INT 8 driven
  once per keyboard poll, AdLib ports trapped) and is compared write-for-write against the same vendored RADPlayer compiled
  natively. Whole corpus, 3001 ticks (60 s at 50 Hz) each: 127 of 127 songs, 4,294,283 writes, 0 mismatched ticks.
- Limit of the check: the reference is the source the AdPlug WASM compiles, not the WASM itself (the WASM has no raw
  register log). Real AdLib / DOSBox timing (PIT rate, write delays) is not covered by it; that is the owner test.
- Not done: RAD tune description text is not shown in the scroller (title BY author scrolls instead); other families.

## A2M / A2T (2026-12-12)

- Driver: `tools/dos-rad-player/a2mplay.cpp` wraps AdPlug's `a2m-v2.cpp` (ported from AT2's own source, plus its LZH/LZW/
  LZSS/aPLib depackers) with the libc shim in `tools/dos-rad-player/shim/`. Built by `build.sh` -> `public/dos/a2mplay.exe`
  (111,674 bytes, MZ image with the .COM layout: CS=SS=PSP, IP=100h, .bss moved to 10000h by `link-flat.mjs --exe`).
- Memory: unpacked v9-14 song structures (255 FM register tables, ~245 KB pattern buffers) do not fit conventional memory.
  The heap is extended memory: XMS (HIMEM.SYS: query, alloc largest block, lock, local A20) or, without XMS, INT 15h 88h
  plus fast A20 (port 92h) at 1 MB. Unreal mode loads DS, ES and SS with a 4 GB descriptor. Out of memory prints a message
  and exits; the vendored code never checks allocations, so returning NULL corrupted memory (the original IP 15edh fault).
- Timer ISR loads a 16-bit SP (`isrStack` stays below 64 KB): in real mode SS B-bit is 0, so a 32-bit stack address
  wrapped and overwrote code. Shared with radplay.com (rebuilt, RAD re-verified 6 x 3001 ticks, 0 mismatches).
- Package: driver + DBXR tail + uint32 song length + original .a2m/.a2t bytes, MZ size words re-stamped (`packDosA2m`,
  cap 256 KB; largest corpus file is 37,885 bytes).
- Export: dialog mode `dosCom` shows "MS-DOS AdLib Program (.exe)" when the loaded AdPlug file has an A2M/A2T signature.
  Known gap: it packs the original file bytes, so grid edits are not exported (needs an A2M writer).
- Per-tick check: `verify.sh` runs A2M songs against `verify/ref-a2m.cpp` (native a2m-v2) and compares OPL writes and PIT
  divisor per tick; the harness emulates an XMS driver (INT 2Fh 4300h/4310h, entry F000:0010). 4 songs x 3001 ticks,
  0 mismatches. Corpus run (277 songs, 1000 ticks): see ledger row ROM-OPL-DOS-A2M corpus.
- Not covered: INT 15h fallback path (harness has XMS only); real hardware / DOSBox timing (owner test).
