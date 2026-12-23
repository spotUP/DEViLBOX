---
date: 2026-12-23
topic: Open-source players for the formats DEViLBOX cannot play
status: research done, nothing downloaded
---

# Missing players

Nothing was downloaded. File lists, sizes and licences come from the GitHub pages; of the bbmp files marked
"header read" only the opening comment was read. Sizes of the work are estimates.

No format has its player source in this repository: there is no GBA core (the only related part is a psflib copy in
`wasm/chip-players/qsf-wasm/src/psflib`), and no STRC, FMTRK, .cal, AM01 or sequencer player. So no engine was built in this round.

| Format | Songs here | Player source | Licence | Size of the work |
|---|---|---|---|---|
| AY-STRC (`.strc`) | 1 (`ay-strc/mega mix 1.strc`) | https://github.com/creep-ltx/bbmp `csrc/ay/stc_cr.cpp` (10244 bytes), with `aychip.cpp` 2687, `aychip.h` 1814, `engine.h` 1638 | GPL-3.0-or-later; chip core Ayumi, MIT | Small: 4 files, one WASM module |
| FMTRK (`.fmt`, FM Tracker by Morten Stenshorne) | 2 | bbmp `csrc/adlib/fmt_cr.cpp` (21541 bytes, header read: this format), with `common.h` 4575 | GPL-3.0-or-later | Small to medium: one file on an OPL core; AdPlug's is in the repository |
| Shadowlands (`.cal`) | 1 | bbmp `csrc/adlib/cal_cr.cpp` (15944 bytes, header read: this game's TUNE.CAL), with `common.h` | GPL-3.0-or-later | Small: same module as FMTRK |
| Game Boy Advance GSF (`.minigsf`) | 282 and one `.gsflib` (Iridion II) | https://github.com/mgba-emu/mgba (62591 KB repository) with https://github.com/kode54/psflib (44 KB). Lighter: https://github.com/kode54/viogsf (151 KB). Working example of mGBA with psflib: https://github.com/arnaud-neny/rePlayer `source/Replays/HighlyAdvanced` | mGBA MPL-2.0; viogsf states no licence on GitHub (its VBA core is GPL-2+); psflib has a LICENSE file GitHub does not classify; rePlayer the same | Medium: one WASM module after the pattern of qsf-wasm. The `.gsflib` must load as a companion file |
| Ace Tracker (`AM01`, `tiny.am`) | 1 here, 57 on Modland | None open. Closed `replace.bin` in http://files.dhs.nu/util/miace10.zip | No right to redistribute | Large: 2 to 4 sessions. Ask New Beat for the source, or emulate the 68030 and DSP56001. Plan: `thoughts/shared/plans/2026-12-09_ace-tracker-support.md` |
| karl-morton folder (`boogie`, `comic`, `doink.mus`) | 3 | None found. They are not Karl Morton modules but MIDI event scores of an unidentified DOS game (`2026-12-13-karl-morton-mus-identify.md`) | - | Unknown until the game is named; then a small C++ event reader |
| Atari ST sequencer data (`.SEQ`, `.ALL`, Scott Marshall, Ghoul School) | 12 `.SEQ` and 12 `.ALL` | None found. The sequencer is unidentified; Dr. T's KCS is a guess without proof. `NINSEQ.PRG` in the same folder is a converter program without source | - | Unknown. These are composer's working files; the finished music is in the game's NSF |

## For the owner to decide

- Fetch bbmp's `stc_cr.cpp`, `fmt_cr.cpp` and `cal_cr.cpp`? One source covers three of the seven formats. GPL-3.0-or-later applies to the modules built from it.
- Fetch mGBA (clear licence, large) or viogsf (small, licence to be read first) for the 282 GSF songs?

## Also seen, not checked

bbmp's `csrc/adlib` folder also holds `d01_cr`, `lem_cr`, `mus_cr` (First Samurai), `ppf_cr`, `sig_cr` and `vib_cr`. Some may cover
formats listed without a player in `2026-12-12-adlib-no-player.md`.

## What DEViLBOX does until then

All seven are refused by name when opened: `songWithoutPlayer` in `src/lib/import/FormatRegistry.ts`, `parseAYStructuredFile`
for STRC, `isAceTrackerModule` for AM01. Tests: `songsWithoutPlayer.test.ts`, `ayStructuredRefusal.test.ts`, `parseModuleToSongAceTracker.test.ts`.
