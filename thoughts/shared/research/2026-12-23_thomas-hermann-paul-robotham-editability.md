# Thomas Hermann and Paul Robotham: is there editing work left? (2026-12-23)

Asked by thoughts/spot/briefs/strc-editable-2026-12-23.md, as the next formats after STRC. Read from the code and tables; no test was run for this note.

Answer: both are already editable (ledger row EDITABLE14). There is no exporter to add.

| | Thomas Hermann | Paul Robotham |
|---|---|---|
| Codec | src/lib/import/formats/thomasHermannGrid.ts | src/lib/import/formats/paulRobothamGrid.ts |
| Exporter | ThomasHermannExporter.ts, cells patched in place | PaulRobothamExporter.ts, stream bytes patched in place |
| Edit heard on the next play (LIVE_EDIT) | pass | pass |
| Note on an empty row (ADD_ON_EMPTY_ROW) | pass, every row is a stored cell | some: a tie takes a note, the rows inside a wait have no byte |
| Refusal shown | layout `effectPatches().refusal` | exportedEditRefusal.ts |
| Grid against the player | thomasHermannTickExactNuade.test.ts | paulRobothamTickExactNuade.test.ts |

What remains, both optional:

1. Paul Robotham: a note on a row inside a wait needs the wait split into two events, so the voice stream grows. The streams are contiguous and
   the four voice pointers in the header place them, so the later streams could move. Not checked: the replayer finds the song end one byte before
   voice 1's stream, and loops store their start in the player, not in the file.
2. LIVE_WHILE_PLAYING has no row for either format, so hearing an edit without a restart has no measured result.
