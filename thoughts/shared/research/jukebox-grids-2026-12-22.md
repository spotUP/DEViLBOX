# Jukebox songs with an empty or wrong grid, 2026-12-22

Agent af1dd4aa. Follows `jukebox-report-triage-2026-12-19.md` groups 1, 2, 3 and 6.
Method: each song opened through `openSong` in Node (at most 10 songs per run), patterns and notes counted from the store.
A note count proves that a grid is not empty. It does not prove that the grid is right; only a per-tick comparison does.

## Fixed: Kris Hatlelid

Invariant broken: a row must be a moment of song time as the player plays it, and a cell must hold the typed note.
Level of the cause: the importer. The note lengths and the period table are in the driver file `songplay` beside the song,
and the importer never received that file. It drew one row per note, so the voices did not line up, wrote `pitch + 1` with
the list transposition baked in, skipped repeated streams, and showed subsong 0 only.

The new decoder (`src/lib/import/formats/KrisHatlelidGrid.ts`) follows `third-party/nuade/players/krishatlelid`:
durations, tied notes, start-over, instruments that sound nothing (rests), all subsongs, the short stub.
The test runs nuade beside the grid and compares every tick and voice: note started or not, stream position, stored pitch,
transposition, sample and Paula period.

| Song | Subsong | Ticks | Notes | Patterns | Differences |
|---|---|---|---|---|---|
| fiendish freddys | 0 | 1152 | 272 | 3 | 0 |
| fiendish freddys | 1 | 1152 | 315 | 3 | 0 |
| fiendish freddys | 2 | 4608 | 1008 | 6 | 0 |
| fiendish freddys | 5 | 168 | 32 | 1 | 0 |
| fiendish freddys | 13 | 1344 | 308 | 4 | 0 |
| fiendish freddys | 15 | 17472 | 4200 | 46 | 0 |
| hatlelid_smallest (short stub) | 0 | 21 | 6 | 1 | 0 |
| The Cycles (second driver; local cache only, not in git) | 0 | 1536 | 558 | 8 | 0 |

Before, on subsong 0 of fiendish freddys: 100 cells, 1 of them at the right tick with the right note, of 272 real notes.
hatlelid_smallest had no grid.

Limits:
- Three driver versions (compact, stop, driver inside the song) store notes differently. They open without notes and say why. No such song is in the corpus.
- Tempo, volume and hold commands and note releases are not shown in cells. The grid is counted in player ticks, so a tempo command does not move a row.
- Voices that would only meet again after 65536 ticks show the longest voice's single pass.
- The song opens at keyboard octave 2, not 3: the notes are now named by the period they play at (428 = C-2).

## PMD (PC-98): decoded from the driver, 2026-12-23

`PMDGrid.ts` reads the song as `wasm/chip-players/pmdmini-wasm/src/pmdwin` does. The guessed command lengths and the invented `.m` writer are gone.
`pmdTickExact.test.ts` compares every part with the driver at every tick: `pmd/ah01.m` 0 wrong of 8180 ticks, `ah34.m` (local Modland cache only,
skipped elsewhere) 0 wrong of 2996, eight synthetic songs 0 wrong. Each `ah01.m` note is also named from the frequency word the driver sets.

- Can be edited: a note's pitch, a note to a note-off and back, a rhythm-part drum on or off. One edit changes one byte; an unedited export is byte-identical.
- Refused with a notice: a note on an empty row, removing a note, volume, instrument, effect, tempo, a note out of range, a note tied to a repeat byte (0x0C), the YM2608 rhythm channels (command EB).
- Open: an edit is heard on the next play. A swap while playing needs `liveSwap` on the `Pmdmini` row of `wasmEngineRegistry.ts`, a `swapModule` in `PmdminiEngine.ts` and a worklet message.

## Still empty

| Song | Notes | Cause |
|---|---|---|
| kss/gradius 2.kss | 0 | Z80 program, holds no pattern data. No grid by design. |
| organya/cave_story_-_42_-_xxxx.org | 0 | Correct: all 16 tracks have 0 events. |
| klystrack/Ocean Loader III.kt | 0 in Node | The grid is filled from the engine's `songData` message after load, which Node cannot run. Needs the screen. |
| ben-daglish (mickey_mouse, motorhead) | 0 in this run | Artefact of the run: "require is not defined" in the walk module. `stepGridReachability.test.ts` parses both with notes. Not empty in the import. |

## Not empty, correctness by a per-tick test

Maximum Effect (162 notes), Infogrames, Maniacs of Noise, Medley (10681 notes), Paul Shields, Digital Mugician and Ben Daglish have a
grid-against-player test listed in `gridProvenance.ts` (WALK_GRIDS). I did not re-run those.

## Not empty, correctness not proven

| Song | Patterns | Notes |
|---|---|---|
| jeroen-tel/insects_in_space.jt | 39 | 2071 |
| music-assembler/baseheads.ma | 343 | 20178 |
| mcmd/ep-trmonsterbusiness.mcmd | 8 | 172 |
| multimedia-sound/bottle popper.mms | 14 | 2179 |
| ken-silverman-kdm/flysong.kdm | 4 | 520 |
| mdx/1943kaia.mdx | 9 | 1331 |
| sidmon-2/ice7-intro.sid2 | 30 | 1862 |

MultiMedia Sound and MDX are still marked RECONSTRUCTED in `gridProvenance.ts`. Music Assembler has a walk-against-player test.
infogrames/bob4.ins and instereo!/fantasi8.is did not open within 150 s in Node; cause not looked at, so their grid is unknown here.
Not opened: group 6 (furnace), and InStereo, Music Maker, Ben Daglish SID, Hippel ST and the other formats of group 2.

## Open: one line in a test helper outside this task's paths

`exporterEditRoundtrip.test.ts` row krisHatlelid now fails ("instrument read back 0 want 3"), because `parseAs` in
`src/lib/export/__tests__/exporterHarness.shared.ts` opens the song without `songplay`, so there are no notes to edit.
It needs a `.kh` case next to the `.spm` and `.dtl` ones (not tried):

    : /\.kh$/i.test(name)
      ? await Promise.resolve((parse as (b: ArrayBuffer | Uint8Array, n: string, driver: Uint8Array) => TrackerSong)(arg, name, readFixture(rel.replace(/[^/]+$/, 'songplay'))))

The unedited export and the pattern blocks were checked without the driver: byte exact, 16 blocks.
