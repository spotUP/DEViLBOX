---
date: 2026-12-12
topic: Formats with no native exporter (census)
status: done
---

# Formats with no native exporter: census (2026-12-12)

Goal: every format editable and exportable to its own file. This census lists the formats named as having no
native exporter, the song count under `public/data/songs`, and what the export dialog offers today.

| Format | Songs | Location | Playback | Export before this work |
|---|---|---|---|---|
| DefleMask .dmf | 1810 | `deflemask/` | Furnace WASM | Already native: 'dmf' mode, `saveDmfFileWasm` (commits d07a00ff7e, f86c133e90). Not a gap. |
| NerdTracker II .ned | 55 | 54 in `nerdtracker-2/`, 1 under `nsf/` | Furnace WASM (vendored) after `nedToFur.cpp` | Only .fur/.dmf; router 'furNoWriter' returned the original file with a warning. No .ned writer. |
| SID-Wizard .swm | 3 | `sid-wizard/` | none | No registry key, no exporter |
| Renoise .xrns | 3 | 1 `tunefish/`, 2 `wavesabre/` | XRNSParser (nativeOnly) | No exporter |
| General Digital Music .gdm | 2 | - | GDMParser, libopenmpt fallback | No exporter |
| Real Tracker .rtm | 1 | `odyssey.rtm` | RTMParser, libopenmpt fallback | No exporter |
| CheeseCutter .ct | 1 | - | - | Store payload kept in project save (exporters.ts:145-150); no .ct writer found |
| SID Factory II .sf2 | 1 | - | - | Store payload kept in project save (exporters.ts:145-150); no .sf2 writer found |
| 8 Voices | 1 | `8 Voices/Demo-SongI` | no registry entry | None |

Counts come from `find public/data/songs -iname "*.<ext>"`. They were not cross-checked against the format registry.

## Chosen: NerdTracker II .ned (most songs with a vendored WASM replayer)

- Writer: `nedSaveSong` in `furnace-fileops-wasm/src/nedToFur.cpp`, exported as `ned_save`.
  - It rebuilds the file's own import as a baseline.
  - It re-encodes only the cell fields that differ from the baseline: note, instrument, volume (effect C), and effect.
  - Unchanged patterns and bytes are copied verbatim.
- TypeScript side:
  - `saveNedFileWasm` serializes the grid.
  - `NedExporter.ts` is the exporter.
  - The router entry 'ned' sits before 'fur'. It appears in the dialog's "Native Format (with edits)" mode as "NerdTracker II (.ned)".
- Test: `src/lib/export/__tests__/nedExport.test.ts`.
  - All 54 `nerdtracker-2` songs export byte-identical, both unedited and with every pattern re-encoded.
  - Edit round-trip covers a note, an effect and an order.
- Limits, each reported as a warning:
  - NT2 stores one effect per row, so a volume plus an effect on one row loses one of them.
  - Furnace effect columns 2 and 3 are not saved, except the E5 fine tune used to pick the tone.
  - Pattern indices above 31 are not saved.
  - Notes outside the channel's NT2 range are not saved.
