# Replayer decode recipe (how CustomMade got exact notes)

Recipe for a custom Amiga format whose notes today come from nowhere honest. CustomMade (Battle Squadron, Viking Child,
The Plague, Cyberblast) is the worked example. Rule behind it: CLAUDE.md "Pattern data - never guessed". Related docs:
[`FORMAT_COMMAND_STREAM_GRID.md`](FORMAT_COMMAND_STREAM_GRID.md) (command stream to tick grid, byte-exact carrier) and
[`FORMAT_TYPED_NOTE_GRID.md`](FORMAT_TYPED_NOTE_GRID.md) (what a cell may hold, transpose). The memory note
`feedback_format_bringup_checklist.md` lists the earlier general bring-up mistakes; this file does not repeat them.

## 1. When to use it

The format is UADE-only or a custom Amiga player, no pattern decoder exists, and the player source or a disassembly is
available (here a Wanted Team eagleplayer in 68k assembly). If no player source can be had, do not decode: ship the
honest notice (section 2, step 8) and keep UADE playback.

## 2. Steps, as done for CustomMade

1. **Get the real player.** `third-party/uade-3.05/amigasrc/players/wanted_team/CustomMade/CustomMade_v1.asm`. It scans
   the module for code signatures (`InitPlayer`) and runs its own embedded replayer, so it is exactly what UADE plays.
   For the next format, look first in `third-party/nuade/players/<format>/`: nuade holds C ports of
   125 Amiga players (SunTronic, TFMX-class composers, Hippel, Rob Hubbard, Ben Daglish and more), the
   easiest source to read the grammar from and the same code nuade-wasm runs, so its per-tick state is
   the reference trace. Then check against the assembly under `third-party/uade-3.05/amigasrc/players/`.
2. **Write the grammar down with line numbers** before touching code. The research note is
   `thoughts/shared/research/custommade-decode-from-player-2026-12-17.md` (git-ignored, local). It holds: the
   signature table (what `InitPlayer` finds: arpeggio table, play routine, SongsTab, SamplesInfo), the instrument
   record (32-byte SamplesInfo entries), the voice list (12-byte entries: track pointer, transpose, repeat), and the
   track command table (`80 nn`, `81 note speed dur`, `82 nn`, `83`/`85` song end, `84 nn`, byte with bit 7 = track
   end, `note 00`, `note dur`). Check that no byte is left "unknown": every byte in command position had a defined
   action, so no unknown marker was needed.
3. **Compare the existing decoder against the player line by line**, one table row per difference (guess, player
   behaviour, fixed or not). On CustomMade this found: instrument list from a byte scan that never matched (8 empty
   placeholders), voice starting on instrument 0 instead of SamplesInfo entry 0, list end test, repeat counter
   (`repeat - 1` as a word, `$270F -> $3E` patched on the first list entry only), `83`/`85` ending the song for all
   voices, signature scan stopping early, a track ending on the file's last byte being dropped.
4. **Decoder code.** `src/lib/import/formats/CustomMadeParser.ts`: `decodeCustomMadeGrid(buf, subsong)` walks the
   voice lists and tracks in the replayer's own order; `parseCustomMadeFile(buffer, filename, subsong)` builds the
   song; `isCustomMadeFormat` detects. Instruments come from the player's own table, never a scan for plausible data.
5. **Grid rows = replayer ticks.** One step of `dur` lasts `((dur<<2)-1 as byte)+1` ticks (4 ticks per grid row, so
   `playerTickGridPosition = floor((tick - 1) / 4)`). Each voice walks its voice list, looping, until the longest first
   pass (`passTicks`); the last pattern is not padded to 64 rows; `uadePassTicks = passTicks + 1` because the player
   restarts one tick after all voices looped (`SongEndTest`). Cells store typed bytes with play-time transpose
   handled per `FORMAT_TYPED_NOTE_GRID.md`; the owner then chose "show the heard note" for CustomMade only
   (transpose baked into the cell, `storeNote` / `playedNote` map back to stored bytes; exception listed in that doc).
6. **Per-subsong decode.** The player counts 16-byte SongsTab entries until a long `xxDFF0A0` (`InitPlayer`,
   `SubSongRange`); `InitSound` takes `(SndNum - 1) * 16`, so subsong numbers are 1-based. The parser returns
   `uadeEditableSubsongs { count, start, first: 1, rebuild: true }`; the subsong box reopens the file on that tune
   and `uadeEditableLoadArgs` (`src/engine/uade/uadeLoadArgs.ts`) pins the UADE subsong when the model names `first`.
   A tune loops on itself at song end (UADE one-subsong mode), it never runs into the next tune.
7. **Proof, per tick against the real replayer.** `src/engine/__tests__/customMadeTickExactUade.test.ts`: every tune of
   every song, one whole pass, UADE Paula write log versus the decoded steps: period, sample address and length of each
   note step, sample writes of `81` steps, and no player retrigger without a step. 29 tunes, 0 mismatches. Songs
   include odd and unused ones (battle squadron ingame unused, the owner's failing song) plus the five files in
   `public/data/songs/custommade`; eight more come from the modland cache when present. Supporting tests:
   `customMadeGridMatchesUade.test.ts` (note-on match, 1030/1033 on viking_child, 0 wrong),
   `uadePlayerTickGridFollows.test.ts` (playhead follows the audio), `customMadeRealPatterns.test.ts` (cells against
   literal file bytes), `customMadeSwitchStaysOnTune.test.ts` (live subsong switch). Tools: `tools/uade-audit/`
   (`uadeRenderCore.ts`). Not compared: volume envelope and between-step periods (arpeggio, portamento, vibrato).
8. **When a format cannot be decoded: honest notice, no scan cells.** Set `gridUnmatchedReason` on the song. The song
   opens in the scope view over an empty grid, UADE still plays, and the scope view prints the reason
   (`useFormatStore.ts`, `Sc68Visualizer.tsx`, `src/lib/tracker/gridOpensInScopeView.ts`). For a CustomMade module
   with no replayer tables (or a Delitracker Custom one) the parser sets it itself. For every other UADE fallback,
   `dropScanCells` and `SCAN_GRID_REASON` in `src/lib/import/formats/UADEParser.ts` empty the Paula-scan cells and set
   the reason at the one exit (`injectSubsongs`). Pins: `customMadeNoGuessedGrid.test.ts`,
   `scanGridHoldsNoGuessedNotes.test.ts`, `scopeViewShowsUnmatchedReason.test.tsx`. The guessed-grid producers
   (`UADEPatternReconstructor.ts`, UADEEngine deferred live capture) were deleted; call sites are listed in
   `thoughts/shared/research/heuristic-scan-fallback-2026-12-17.md`.

## 3. Pitfalls hit on CustomMade

- Earlier agents passed "onset matches UADE" tests on wrong data (34e67ad221 showed the heard note and fixed sync; owner
  FAIL: "total garbage note data ... we are guessing"). Onset and pitch match is necessary, not sufficient: the
  instrument column was 8 empty placeholders. The cause of the owner's "garbage" was never proven in the browser
  (unconfirmed); fc1a9dfedc fixed the instrument list. Compare every field the player reads, not only pitch.
- The test song was not the failing song: the owner named battle squadron ingame unused, tests ran on viking child. Put
  the owner's song and unused/odd songs in the test set (fc1a9dfedc).
- Instrument list from a byte-pattern scan (heuristic): replaced by the player's SamplesInfo (fc1a9dfedc).
- Voice start, list end, repeat counter, `$270F` patch, `83`/`85` scope, scan range, last-byte track: all fixed by
  reading the asm (fc1a9dfedc).
- Heuristic UADE scan grid as fallback when tables are not found: 5532fe0035 (CustomMade), 482b508cef (all UADE paths).
- Notice existed but the scope view never showed it (owner on skyfox2.cus: "looks and plays like normal no notice"):
  731c823226.
- Only subsong 1 decoded, 0-based index sent as the 1-based UADE number, unpinned load picked a tune by the
  first-audible probe: a57fc5ff30.
- Live subsong switch ran on into the next tune: `uade_wasm_full_reset` left out `UC_ONE_SUBSONG`; fixed in
  `uade-wasm/src/entry.c`, UADE.wasm rebuilt, 877d033ff5. The headless render did not show it until the test used the
  worklet's order (full reset, load, loop on, subsong).
- Grid out of sync (padded last pattern, voices stopping early, no `uadePassTicks`): 34e67ad221.
- Chip-RAM readback decoded 1-byte CustomMade cells as MOD cells 500 ms after play and overwrote notes ("missing
  notes"): skipped for layouts without `decodeCell` and non-4-byte cells (`UADEChipRAMPatternReader.ts`, 34e67ad221).
- Scope with no channel 4 trace on a 4-channel module: a libopenmpt worklet race (`chiptune3.worklet.js`), not a
  CustomMade bug; fixed in 890db817ae. Check the scope per channel in the owner test.
- A `note 00` step (sets note silently) and an `81` step (no retrigger, shown as effect 3) cannot be drawn as a plain
  note cell; documented, tests assert no retrigger (fc1a9dfedc).

## 4. Checklist for the next format

1. Find the player source: first `third-party/nuade/players/<format>/` (C port), then `third-party/uade-3.05/amigasrc/players/` (assembly); neither: stop at the honest notice.
2. Write `thoughts/shared/research/<format>-decode-from-player-<date>.md`: signatures, records, command table with line
   numbers, then a guess-vs-player table for the current parser.
3. Fix `src/lib/import/formats/<Format>Parser.ts` (decoder in wasm/C++ if the project rule for that format family
   demands it: memory `feedback_importers_in_wasm`; CustomMade's decoder is TypeScript, status of that rule for it
   unconfirmed). Keep byte offsets for export (`src/lib/export/<Format>Exporter.ts`, `effectEditPatches`).
4. Grid rows from replayer ticks; pass length and restart tick from the player's song-end test; `uadePassTicks`.
5. Subsongs: count and base (0 or 1) from the player; `uadeEditableSubsongs` with `first`; check
   `src/engine/uade/uadeLoadArgs.ts`.
6. Tests: a `<format>TickExactUade` test over every tune of every song (public fixtures in
   `public/data/songs/<format>/`, odd songs included), a real-bytes pattern pin, a live-switch test.
7. If undecodable: `gridUnmatchedReason` and no cells; add an `scanGridHoldsNoGuessedNotes`-style case.
8. `npm run type-check`; ledger row with commit; owner test steps with LOCAL `http://localhost:5174/?quiet`, playing
   the owner's failing song, watching all four scopes and a live subsong switch.
