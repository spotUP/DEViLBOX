---
date: 2026-12-12
topic: Future Composer BSI (.bsi, magic "FUCO") file layout
status: implemented (note pitch editable)
---

# Future Composer BSI format

Source: `third-party/nuade/players/fcbsi/fcbsi.c` (MIT), a translation of the UADE
eagleplayer "FutureComposer-BSI". NostalgicPlayer and libxmp were NOT cross-checked.

## Offsets
- 0: magic `FUCO`.
- 4 (SEQUENCE_OFFSET): 4 voice sequences, 256 bytes each.
- 1028 (PATTERN_OFFSET): 64 patterns, 256 bytes each.
- 17416 (INSTRUMENT_OFFSET = PATTERN_OFFSET + 64*256 + 4): 64 instruments x 16 bytes;
  +4 length, +8 loop offset, +12 loop length.
- SAMPLE_OFFSET = INSTRUMENT_OFFSET + 0x3F4: sample data.

## Sequence bytes (per voice)
- `< 0x40` pattern number; `0x40-0x7F` repeat count; `0x80-0xBF` transpose (value <= 0x23);
  `0xFC` volume; `0xFD` jump; `0xFE` end; `0xFF` restart.

## Pattern bytes
- `< 0x30` note; `0x30-0x6F` slide; `0x70-0x7F` speed; `0x80-0xBF` default duration;
  `0xC0-0xFE` instrument; `0xFF` pattern end.
- Byte index = `(int16)(uint16)(pattern_pos + (pattern << 8))`; PATTERN_POS_START 0xFFFF; MAX_STEPS 256.

## Timing and pitch
- Default speed 2; one step = speed + 1 ticks (50 Hz).
- Period table: 84 entries, 0x6B0 down to 0x00E; period index = note + transpose.

## DEViLBOX implementation
- Walk: `nw_fcbsi_walk` in `nuade-wasm/src/nuade_wasm.c` drives the vendored fcbsi player
  tick by tick and emits step events and note events (tick, voice, byte offset, byte,
  transpose, instrument, period). TS wrapper `src/engine/nuade/nuadeFcBsiWalk.ts`.
- Grid: `src/lib/import/formats/FCBSIParser.ts`, one row per step, 4 channels; the cell
  shows the heard note (`periodToGridNote`), playTranspose shift = heard - stored.
- Export: `src/lib/export/FCBSIExporter.ts` via `patchModuleByLayout`; unedited export is
  byte-identical (test `src/lib/import/__tests__/fcBsiEditable.test.ts`).
- Editable today: note pitch only. Instrument, order, and adding/removing notes are not
  written back yet.
