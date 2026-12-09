---
date: 2026-12-09
topic: Ace Tracker (Atari Falcon, .am, AM01) full support
status: phase 1 done (research + misroute fix); phase 2 blocked on owner decision (licence + emulation route)
ledger: thoughts/spot/todos.md row ACETRACKER-SUPPORT
---

# Ace Tracker support

## Format facts (measured on `tiny.am`, Modland `Ace Tracker/Thomas/tiny.am`, 5471 bytes)

- Big-endian, magic `AM01` at 0, then a header of 32-bit words (0x7f volumes, counts), then
  4-char chunk tags: `ASD1` (song data?), `AMP1`/`AMP2` (instrument/patch), `ASSH` (sound
  header), `ASG1` (sample group?). Tags also appear as strings inside the replay binary.
- Instruments carry names (`Electric Piano`, `Angry square!`) followed by parameter blocks and
  envelope tables (`ffff c000` runs): ACE is a **DSP56001 realtime synth tracker** (synth voices
  calculated on the Falcon DSP) plus sample instruments ("sample modules supported" since
  Replace 0.30). Samples live inside the song file; no companions.
- Modland: 57 songs under `pub/modules/Ace Tracker/` in `allmods.txt` (brief said 58; 57 counted
  by `grep -i "Ace Tracker"` on allmods.zip). Sizes 5 KB to ~400 KB.

## Replayer sources found

| Source | What | Licence | Usable? |
|---|---|---|---|
| OpenMPT, libxmp, NostalgicPlayer, UADE | no Ace Tracker loader (none lists `.am`/AM01; GitHub code search for the chunk tags: 0 hits) | - | no |
| MiniACE 1.0 (Anders Eriksson / DHS, 2005) http://files.dhs.nu/util/miace10.zip, page https://dhs.nu/miniace/ | 68k asm wrapper source + **`replace.bin`** (60 KB binary, "original ACE replay routines by Thomas Bergström of New Beat", Replace 0.30) + `replace.def` (API: function number in D0, `jsr replace+28`) + `f32.dat` (196 KB filter table) | wrapper: no licence stated; `replace.bin`: freeware binary, **no source, no redistribution licence** | binary only |
| REPLACEment 1.01a (Nokturnal) https://www.atariuptodate.de/en/6151/replacement | C wrapper over the same New Beat Replace library | freeware, no licence stated | same blob |
| ACE official site https://acesynth.atari.org (New Beat, newbeat@atari.org) | tracker + manual + songs | freeware | no source |

**Conclusion: no open-source replayer or format spec exists.** The only reference playback code is
New Beat's closed `replace.bin`, which needs a 68030 (+ optional FPU) and the Falcon DSP56001
(MiniACE calls `Dsp_Lock()` and `Locksnd()` before init; the DSP code is embedded in the blob).

## Routes (owner decides; see Decisions)

A. **Ask New Beat (Thomas Bergström) for the Replace source + permission** (Recommended first
   step, costs one e-mail). With source: port 68k parts to C via our asm68k-to-C transpiler
   (memory `asm68k-transpiler.md`), DSP56k parts by hand or run in a DSP core. Verbatim
   reference, fits "vendored source in WASM".
B. **Emulate the blob**: Musashi (`musashi-host/`, already in repo) for the 68030 side +
   a DSP56001 core (Hatari `src/falcon/dsp_core.c`, GPL-2+; or gearmulator's dsp56300, GPL-3,
   mostly 56001 compatible) + Falcon SSI/DMA sound matrix stub, render to a buffer in a
   worklet. Bit-exact to the original. Needs a redistribution OK for `replace.bin` + `f32.dat`
   (same blocker as A, weaker ask). Large: 2-4 agent sessions.
C. Reverse-engineer and write a C replayer from the disassembly. Violates "verbatim reference"
   unless done as a lock-step port against route B; only after B exists.

No route is started until the licence answer is in. UADE is not an option (Amiga only).

## Plan (route A or B, after the licence answer)

1. **Vendor** into `acetracker-wasm/` (pattern: `sawteeth-wasm/`, `monotone-wasm/`), checklist
   `reference_wasm_replayer_integration` (8 steps; file not found in memory dir 2026-12-09,
   use the nearest sibling engine as template). Build through
   `~/.claude/bin/buildq --purpose "DEViLBOX session: Ace Tracker WASM" --result <scratchpad>/acetracker.rc -- <emcmake/cmake build>`.
   Worklet resamples engine rate to context rate (bring-up checklist point 9; reference
   `public/kdm/Kdm.worklet.js`).
2. **Registry**: entry `aceTracker` in `src/lib/import/formatRegistryData.ts` (`extRegex /\.am$/i`,
   `nativeOnly`, native parser). In `detectFormatFromContent` replace the AM01 `return null`
   shortcut with `return byKey('aceTracker')`; remove the `not playable yet` throw in
   `prepareModuleImport.ts`.
3. **Parser in C++/WASM** (memory: importers are C++ in WASM): song header, order list,
   patterns, instruments (synth params + inline samples) exported as JSON to TS, which only
   builds the grid. Every count checked against the reference loader (checklist 3); grid row =
   audio time, tick base from the song's own speed fields (checklist 1); typed notes, no baked
   transpose (`docs/FORMAT_TYPED_NOTE_GRID.md`).
4. **Editability**: cell writes go to the WASM song image (byte-exact carrier like
   `docs/FORMAT_COMMAND_STREAM_GRID.md`), shared-pattern edits reach every cell (checklist 6),
   keyboard preview per instrument (checklist 5).
5. **Export**: save writes the AM01 image back; round-trip harness on all 57 Modland songs,
   every parsed field written back (checklist 4).
6. **Modland listing**: add `'Ace Tracker': 'am'` to the format map in
   `server/src/services/modlandAllmods.ts` (next to `'Digital Sonix And Chrome': 'dsc'`, line ~182)
   so the 57 songs list as playable.
7. **Tests with real songs**: fixture `public/data/songs/ace-tracker/tiny.am` (added in phase 1)
   plus one sample module and one large synth module from Modland; per-channel level test against
   the blob running under emulation (route B harness) or Hatari + MiniACE (checklist 2, 7);
   `npm run sound-check` row per song.
8. **Owner listen** on `http://localhost:5174/?quiet` before "done" (checklist 8).

## Phase 1 done (2026-12-09)

- Misroute fix: `isAceTrackerModule()` in `src/lib/import/FormatRegistry.ts`; AM01 beats the
  name rules in `detectFormatFromContent`, `isUADEExclusiveFile` returns false for AM01, and
  `prepareModuleImport` throws `Ace Tracker (Atari Falcon) modules are not playable yet`.
  Regression test in `src/lib/import/__tests__/detectFormatFromContent.test.ts` on the real
  `tiny.am`.
- Not covered: DJ paths (`DJAudioCache.ts:144`, `DJTrackLoader.ts:768`) still flag `tiny.am`
  as UADE by name; the song cannot parse, so it fails earlier, but the flag is name-only.

## Decisions for the owner

1. Licence route: e-mail New Beat for Replace source/permission (A), or emulate the binary
   blob (B), or stop at "not playable" message.
2. If B: DSP core choice: Hatari dsp_core (GPL-2+, true 56001) vs gearmulator dsp56300
   (GPL-3, already a dependency? check `third-party/`).
