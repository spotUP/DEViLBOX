---
date: 2026-12-20
topic: Pac-Land (Jason Brooke B) shared sequences and subsong handling
status: answered
---

# Pac-Land: repeated patterns and subsongs

## Owner questions

1. "Is it repeated patterns in pacland that are not mirrored like in tfmx?"
2. "It could also be that it gets confused by the subsongs and shows wrong pattern data maybe."

## Answer 1: repeated streams exist, but they are per voice, not 4-channel patterns

Jason Brooke version B (the Pac-Land driver, `third-party/nuade/players/jasonbrooke/jb_b.c`, ported as
`walkVoiceB` in `src/lib/import/formats/JasonBrookeGrid.ts:316-370`) has no common pattern line.
Each voice has its own track list (`songs + 10*subsong + 2 + 2*voice`, JasonBrookeGrid.ts:318) of word
offsets into the stream data, ended by a zero word. A voice moves to its next list entry only when its
own stream hits NextTrack (cmd 0x85, JasonBrookeGrid.ts:358-367) or stops at Stop (cmd 0x87, :357).
Voices therefore change streams at different times. TFMX differs: one trackstep line gates all tracks,
so a TFMX pattern is a real shared unit that the grid can mirror.

Count from the track lists of `public/data/songs/jason-brooke/pacland.jb` (references / unique offsets per voice):

| Subsong | v0 | v1 | v2 | v3 |
|---|---|---|---|---|
| 1 | 4/4 | 3/3 | 2/2 | 1/1 |
| 2 | 1/1 | 1/1 | 1/1 | 1/1 |
| 3 | 4/4 | 1/1 | 7/3 | 5/4 |
| 4 | 1/1 | 1/1 | 1/1 | 1/1 |
| 5 | 2/2 | 4/2 | 3/3 | 1/1 |
| 6 | 11/11 | 10/10 | 9/9 | 1/1 |
| 7 | 1/1 | 8/8 | 1/1 | 1/1 |
| 8 | 7/7 | 6/6 | 5/5 | 1/1 |
| 9 | 4/4 | 3/3 | 2/2 | 1/1 |
| 10 | 1/1 | 1/1 | 1/1 | 1/1 |

All subsongs: 120 references, 39 unique streams. Inside one subsong, repeats are rare
(subsong 3 voices 2 and 3, subsong 5 voice 1). Most sharing is across subsongs, which the grid never
shows together, because each subsong is its own song.

A shared stream does not always sound the same: transpose (cmd 0x88, JasonBrookeGrid.ts:356) is voice
state that carries from one stream into the next, so the same bytes can play at a different pitch.

### Size of showing shared streams as real shared patterns

Not small. It needs a per-voice block model (each voice its own run of stream blocks with its own
boundaries), edit propagation to every reference of a stream, the transpose carry shown as play
transpose (docs/FORMAT_TYPED_NOTE_GRID.md), and the exporter writing one stream per offset. The current
layout cuts all voices into common 64-row positions with `trackMap` all -1 (JasonBrookeGrid.ts:438-470),
which is exact for playback and editing but does not show sharing. Estimate: one multi-day task. Left as
a ledger row; not built.

## Answer 2: subsongs do not mix up the pattern data

- The file holds 10 subsongs (`jasonBrookeSubsongCount`, JasonBrookeGrid.ts:389; format store
  `fileSubsongs` count 10, source 'file').
- Load opens subsong 1 for both grid and replayer. Subsong switch (`switchSubsong`,
  src/lib/tracker/subsongSwitch.ts:196-199) calls `reopenAtFileSubsong`
  (src/lib/song/reopenSubsong.ts:37-51), which re-opens the file through `openSong` with `subsong: index`.
  Grid parse and nuade player both get the same index, so the grid is rebuilt on every switch.
- Per-tick proof: `src/engine/nuade/__tests__/jasonBrookeGridMatchesPlayer.test.ts` compares grid notes with
  the headless jb player for the same subsong, all 10 Pac-Land subsongs: 16 of 16 pass (2026-12-20).
- Live (localhost:5174): subsong 1 gives 1 position of 30 rows (correct: the song is shorter than 64 rows);
  after switch to subsong 3, SONG LEN 003, ROWS 064, order [0,1,2].

Most likely cause of "no change": subsong 1 is 30 rows long, so one position is the correct result.
The 64-row cut shows on longer subsongs (subsong 3 verified live).
