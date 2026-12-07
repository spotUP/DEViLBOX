---
date: 2026-12-07
topic: SID-Wizard (.swm) loader
status: planned; step 0 done, step 1 blocked on an owner decision (64tass)
---

# SID-Wizard (.swm) loader

## Goal

Open `.swm` (SID-Wizard 1.x, C64 tracker by Hermit) as an editable song: grid shows
the tune's patterns per channel, audio is SID-Wizard's own 6502 player on websid.
Done = the three songs in `public/data/songs/sid-wizard/` open, play, and the
C64 image we build matches SID-Wizard's own `.sid` export byte for byte (the oracle).

## Facts (measured 2026-12-07)

- Source: official SVN `https://svn.code.sf.net/p/sid-wizard/code/trunk` r398. Licence
  **Public Domain** (SourceForge project page). Subset vendored in
  `third-party/sid-wizard/` (see `SOURCE.txt`).
- `.swm` = PRG: 2-byte load address, then `SWM1`, fixed header (offsets in
  `sources/SWM-spec.src`: FSPEEDPOS 4, SEQAMOPOS 12, PTAMOUPOS 13, INSTAMPOS 14,
  CHRDLEPOS 15, TMPLENPOS 16, DRIVERTYPE_POS 19, TUNINGTYPE_POS 20, AUTHORPOS 24),
  then packed sequences, patterns, instruments, chord table, tempo table, subtune funktempos.
- The `.swm` carries NO player. SID-Wizard's exporter (`sources/exporter.asm`,
  `preparetunedata` ~l.1146 and `setplayer` ~l.1401) depacks the data
  (`include/packdepack.inc`), builds pointer tables (PPTRLO/HI, CHDPTRLO, TEMPTRLO ...)
  and patches the absolute operands of the player through the PlrDat/PlrVal tables in
  `include/altplayers.inc`.
- 6 player variants (normal/medium/light/extra/bare/demo), picked by header byte 19.
  All three test songs: driver 0 (normal), tuning 0.
- `sources/SWMconvert.c` (PD, plain C) already decodes SWM fully (it converts SWM to XM):
  reuse it for the grid decode, do not rewrite.
- Reference exports: bronkosaurus/rain8580 load+init $1000, play $1003; euphoria load
  $0FB8, play $0FCF (exported with a different starter; check before using it as oracle).

## Sibling to copy

- Playback: **SIDFactory2Parser** shape: build a PSID (player + relocated data) and hand
  it to `C64SIDEngine` (websid) via `c64SidFileData`, patterns tagged `sourceFormat: 'SID'`.
  Same as CheeseCutter. No new audio engine.
- WASM call: **AyletWasmExtractor.ts** (thin TS loader for a bundle in `public/<mod>/`).
- Registry: `formatRegistryData.ts` entry like `cheesecutter` (family `c64-chip`,
  extension `/\.swm$/i`, magic `SWM1` at offset 2, nativeParser).
- Unlike SF2/CC (TypeScript parsers, pre-rule), all parsing and packing goes in C++.

## Steps

1. **Assemble the player** (blocked: needs `64tass`, Homebrew formula `tass64` 1.60, a
   machine change outside the repo -> owner). Vendor the rest of trunk `sources/`
   (settings.cfg, remaining include/*.inc), add `third-party/sid-wizard/build-players.sh`
   that assembles each player variant at a fixed base and emits the binary plus the
   label list (PlrDat/PlrVal relocation tables). Commit the script; generated binaries
   go to `public/sidwizard/` like other built assets.
2. **C++ module `sidwizard-wasm/`** (CMake, copy `cheesecutter-wasm/CMakeLists.txt`):
   - `swm_decode`: vendored SWMconvert.c decode path -> sequences, patterns, instruments.
   - `swm_to_sid`: C++ port of exporter `preparetunedata` + depack + `setplayer`
     -> PSID bytes.
   - Export JSON grid payload (orders per channel, pattern rows: note, instrument,
     fx column, small-fx column) + PSID bytes.
   Build via buildq (`--purpose "devilbox: sid-wizard loader"`).
3. **Oracle test** (vitest, node): load the 3 `.swm`, compare our PSID C64 payload to
   `third-party/sid-wizard/reference-sid-exports/*.sid`. Byte match, or a listed diff
   explained by version.
4. **TS glue** `src/lib/import/formats/SIDWizardWasm.ts`: call wasm, build TrackerSong
   from the grid payload, attach `c64SidFileData`; registry entry; `isSIDWizardFile`.
5. **LOCAL check** on `http://localhost:5174/?quiet`: open each song, play, grid moves,
   `get_audio_level` > 0, `stop`.
6. Editing (later row): edits go to the SWM image in wasm, re-run `swm_to_sid`, reload
   websid; save writes `.swm` from the same wasm (one load/save path).

## What the grid shows

3 channels (one SID; 2SID/3SID .sws later). Per channel the sequence (order list) of
pattern numbers with per-entry transpose; rows = pattern rows as SID-Wizard shows
them: note (C-0..B-7, gate-off `---`/`+++` per spec), instrument, fx byte + value, and
the small-fx column. Instruments listed by their 8-char names. Tempo from FSPEEDPOS
and the subtune funktempo pair.

## Open decisions (owner)

- Install `tass64` via Homebrew (recommended) vs. vendoring 64tass source and building it in-repo.
- Euphoria's $0FB8 reference may need a different starter; decide if 2 of 3 byte-matches suffice.
