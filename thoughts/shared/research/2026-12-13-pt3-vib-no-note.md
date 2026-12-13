---
date: 2026-12-13
topic: PT3 export plays 04 vibrato / E5 changes on rows with no note
status: fixed (mechanism); ch0 f396 still lost to the sample budget
---

# PT3: vibrato or E5 change on a row with no note

## Invariant violated
Furnace applies a 04 (or E5) set on a row with no new note from that row on, and the vibrato
position keeps running (playback.cpp: vibratoPos advances by rate each tick while depth > 0 and
resets only on a note). The PT3 exporter baked vibrato into each note's sample at the note-on only,
and a later change was reported as lossy "held until the next note".

## Root cause level
Exporter (src/lib/export/zx/pt3Song.ts), not the player. pt3player.asm / vectrex pt3core.asm PD_SAM
(0xD1..0xEF) calls SETSAM only and keeps PsInSm, so a mid-note sample switch continues at the
current sample position.

## Fix
- Track vpos (Furnace vibratoPos), noteTick and noteFrame per channel.
- On a no-note vibrato/E5 change: Vib gains start (tick offset of the change), phase (vpos there) and
  skew (frame offset between the note's frame count and the old sample's position, accounting for
  its loop). sampleBytes bakes a new sample whose frames before `start` repeat the old pitch and
  whose loop is pushed past `start`; emit 0xD0+sample (sample switch, no note byte).
- Falls back to the old lossy entry when the instrument column is set, the channel is on an
  envelope output, or the new sample's position would be past its length.
- Regression test: pt3Song.test.ts "plays a 04 vibrato set on a row with no note from that row on,
  by a sample switch that keeps the position" (fails at HEAD, passes with the fix).

## Numbers (tools/zx-pt3-check.ts --only Vectrex_Torture)
| | before | after |
|---|---|---|
| ch0 pitchBad | 216 | 214 |
| ch1 pitchBad | 85 | 61 |
| ch2 pitchBad | 0 | 0 |
| lossy entries | 12 | 11 |

ch1's mid-note E5 change (order 2 row 4) now plays (24 frames). vectrex-pt3-check Vectrex_Torture
OK (3012/3012). AyMate (0/4/33) and cardboardmywater unchanged.

## Why ch0 frames 396-407 stay flat
The switch is generated correctly (ch0 order 2 row 2: F=12, p=7, start 12, skew 5; sample loop 7,
length 23, offsets -2..+6), but in the build fit() chooses, that sample is one of the vibrato
samples dropped by the 31-sample budget (lossy: "vibrato or E5 pitch on some notes (dropped so the
module fits): 18"). fit()/withTails search vibCap by halving and earlier notes take slots first.

## Open item
Vibrato sample slot allocation: replace the halving vibCap search with a fill-to-capacity choice
weighted by audible frames, so late distinct vibratos are not dropped while early duplicates keep
slots. Separate task.

## Sibling exporters (no shared code; none have the gap)
- sms/banjoSong.ts: 04 emits VIBRATO/VIBRATO_OFF per row (line ~187), works without a note.
- pce/husicSong.ts: vibrato depth/rate tracked per tick.
- md/mdsSong.ts: 04/E4 call vSync(tick + delay) and set vChanged mid-note (line ~1367).
- nes/famistudioSong.ts: vibSpan/vibPos rebuild the envelope on any 04xy row, note or not
  (0x49 override keeps the running offset).
