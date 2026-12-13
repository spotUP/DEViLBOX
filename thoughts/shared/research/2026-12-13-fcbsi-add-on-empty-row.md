---
date: 2026-12-13
topic: FC-BSI note on an empty row (LIVE-EDIT-FCBSI-ADD)
status: done
---

# FC-BSI: a note typed on an empty row

## Cause

The FC-BSI layout had no `insertNote` hook. An empty grid row has no file byte (`getCellFileOffset` is -1), so
`patchModuleByLayout` put the typed note in `unplaced`. The exporter then warned that the note was not saved.

## Replayer facts the insert rests on (third-party/nuade/players/fcbsi/fcbsi.c)

- A note byte (< 0x30) sets `duration_counter = default_duration`. The note lasts exactly D steps.
- A byte 0x80-0xBF sets the default duration: `d = code & 0x3F`, and 0 means 64. It is per voice and persists
  across patterns.
- When the counter reaches 0, the voice reads bytes in the same step until it reaches a note. So the first note of a
  pattern play starts on the play's first step.
- The pattern ends on the first 0xFF byte, or when the position reaches 0xFF. Bytes after the end are never read.

## Insert (FCBSIParser.ts, `insertNote`)

The voice holds a note of D steps over the empty row. The insert splits that note into k + (D-k) steps:

    held  ->  0x80|k, held, 0x80|(D-k), new, 0x80|D

- k is the number of steps from the held note's start to the first sequencer step inside the row.
- The final 0x80|D restores the duration. Later notes, and the next pattern this voice enters, keep their timing.
- The bytes after the held note move up 4 places, to the end byte.
- Steps are counted from the replayer walk (`nw_fcbsi_walk`), not from ticks. So speed bytes (0x70-0x7F) do not
  matter.
- The hook decodes the CURRENT pattern bytes each time. Several inserts into one pattern therefore compose.
- The entry duration of each file pattern is measured per play: the steps from the play's first note to the voice's
  next note. If two plays enter with different durations, the split would be wrong in one of them, so the insert is
  refused.

## Refused, with the exporter warning "N note(s) ... were not saved"

- The pattern has no room for 4 more bytes. The end byte must stay at position 0xFF or lower, and a pattern with no
  end byte has no room.
- No step falls inside the row.
- The voice holds no note there.
- The plays of the pattern disagree on their entry duration.
- The note is out of the byte range the transpose leaves room for.

## Limits

- The new note plays with the voice's instrument in force at that point. The typed instrument is display only, as it
  is for every FC-BSI cell.
- Slide state that the held note set may carry into the new note. This was not measured.
- A pattern played in several places gets the note in every play (`propagateSharedCells`, same as in-place edits).

## Proof

- `src/lib/import/__tests__/fcBsiEditable.test.ts`, describe "note on an empty row":
  - the note saves, reloads on its row, and every original note keeps its row, note and EDx; only the held note's
    256-byte pattern changes;
  - a pattern filled to the end is refused with the warning, and the bytes stay unchanged.
- `src/engine/__tests__/liveEditHeard.test.ts`, case fcBsi: ADD_ON_EMPTY_ROW now measures 'pass'.
- With the hook disabled, all three tests fail.
- Only newtek.bsi was measured. song.bsi was not run.

## Follow-up 2026-12-13 (row FCBSI-ADD-SONGBSI)

- song.bsi now runs the same "note on an empty row" tests (`describe.each` over newtek.bsi and song.bsi): the note saves,
  reloads on its row, every original note keeps row/note/EDx, only one pattern changes; the full-pattern case is refused. Pass.
- Slide state: the insert writes no slide byte (0x30..0x6F), so the new note plays with the slide amount and direction the
  voice has at the held note (fcbsi.c `fcbsi_start_note` adds `slide_amount` to the period; `fcbsi_apply_slide` keeps the
  direction), and notes after it keep theirs. The test asserts the slide bytes of the pattern are unchanged and the
  slide state decoded before the new note equals the one before the held note. This is the replayer's own rule for a note
  at that place, so no fix was needed.
- Limit: in both measured hits the slide state comes from earlier patterns (no slide byte before the held note in its
  pattern). The heard slide curve is not measured, because the walk reports periods without the slide.
