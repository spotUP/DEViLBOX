---
date: 2026-12-21
topic: Ledger lane exports - four export and import rows
tags: [export, roundtrip, speedy-system, leggless-music-editor, pretracker, tests]
status: complete
---

# Ledger lane exports, 2026-12-21

| Row | Cause | Commit | Proof |
|---|---|---|---|
| EXPORTER-ROUNDTRIP-UNRECORDED-ROWS | The test served neither the Dtl nor the P40aEdit wasm module, so both parsers returned null | 72dea1ecaf | exporterEditRoundtrip 158 of 158 |
| SPEEDY-EXPORT-EDITED-SAMPLES | The exporter patched pattern cells only and copied sample bytes from the loaded file | 50cf12086b | 11 of 31 tests fail with the sample write disabled; 44 pass with it |
| LME-INSTRUMENT-EDIT-NOT-SAVED | The layout wrote only the note word of an event | b3e645bfd2 | 4 new tests fail without the fix; 10 of 10 with it |
| PRETRACKER-INTEGRATION-TEST-RED | Test data: zero-filled buffers without the PRT magic | fe0abdf2bf | 10 of 10 on a real song |

## Details

- Speedy System: an edited sample is written over its own bytes. A longer sample is cut, and a loop
  that starts at 0 cannot be stored. The export warnings name both.
- Leggless Music Editor: an event has a flags word; flag 0x02 means an instrument word comes before
  the note word (third-party/nuade/players/legglessmusiceditor). Adding or removing that word moves
  the data after it, so the header offsets and the pattern table are shifted too. A row where no event
  starts, or an instrument number the module does not have, is reported and not written.
- PreTracker: `pre_song_init` in pretracker.c refuses a file without the PRT magic, as the parser
  does. The old expected values (one pattern, one position) came from an earlier stub parser.

## Not checked

- Nothing was listened to or run in the browser.
- Live playback of an edited Speedy System sample.
- New ledger rows, read from code only: LME-LIVE-OFFSETS-AFTER-GROW, PRETRACKER-HEADER-FIELDS.
