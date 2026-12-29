# TING-KIT-FILE-EXPORT: written, not yet proven

NOT built, NOT tested, NOT type-checked when this was written: the jobs wait in buildq. Only the two C files' syntax was checked
(ur_song_kit.c with -Wall -Wextra), and the native reader tg_kit_dump was built and reads the Python example kit.

Built
- up-rough-ting/core/ur_song_kit.c/.h: the writer, with plain notices for what the player cannot play.
- ur_kit.c/.h: the 16 to 8 bit conversion of ur_load_sample is now ur_sample_frames + ur_sample_bytes, used by both.
- up_rough_ting_wasm.c, CMakeLists.txt: ur_wasm_kit_file / _length / _notices.
- src/engine/upRoughTing/upRoughTingKitFile.ts: hands the project to the C. Button "Save Amiga Kit" beside Create Pack.
- up-rough-ting/amiga/tg_kit_dump.c: what tg_play.c holds of a kit, as JSON, for the round trip test.
- Tests: upRoughTingKitFile.test.ts (bytes against the Python tool, round trip through tg_play.c, note starts and ends against the
  app's TrackerReplayer, notices, long notes), and one in upRoughTingPanel.test.tsx.

Jobs (one queue slot: $S/build.sh builds the wasm, then runs the tests)
- build.rc + build.rc.log: the job; its code is that of the last command, so read wasm.rc (exists = built) and tests.rc.
- tests.rc + tests.log; tsc.rc + tsc.rc.log.

Remaining, when tests.rc and tsc.rc exist
1. Fix what fails. The byte test and the event test ran never; expect to look at them.
2. Render check (not written): player on the exported kit against the core fed with the project directly. from_browser() in
   tools/up-rough-ting-amiga.py has the emcc command.
3. Example kit to "~/Desktop/DEViLBOX Up Rough Ting Amiga kit export/" (not made; it needs the wasm).
4. Rerun `python3.11 tools/up-rough-ting-amiga.py --check`: ur_kit.c changed. The Amiga programs must be rebuilt with it.
5. Commit with public/up-rough-ting/UpRoughTing.{js,wasm}. Delete $S/wasm (build folder).

Open points
- The byte test sets the example's velocities to the nearest that a volume of 0 to 64 gives (120 is not reachable): in the test only.
- App finding: Up Rough Ting does not hear the volume column in DEViLBOX, but Open project (tingProjectSong.ts) and recording write
  the velocity there. So those velocities are lost in the app too. Found by reading, not fixed. The export tells the user.
- The page writes no .info icon; the Python tool does.
- A song with alternating speeds (F0B/F05) that was never played has no measured beat yet: its notes can count as off the grid.

# RESULT 2026-12-29: proven on the Mac, not committed

This replaces "Jobs", "Remaining" and the heading above.

1. Kit test: passes, 5 of 5 (t3.rc 0, t3.rc.log). The old hook timeout did not come back; the hook was not changed, and the whole file
   takes 77 s. The Mac slept during the old run (import 946 s), which fits, but that cause is inferred. The byte test and the round trip
   passed unchanged. The event test had one difference: "8 off 1 72" from the app, none from the player. Cause: UpRoughTingSynth.songAttack
   sends an end for a note that is already over, and UpRoughTing.worklet.js drops it by its id, so the core never hears it. The test read the
   raw messages. It now runs them through the worklet's own applyNoteEvent and compares the calls that reach the core.
   No C or app source changed for this, so the wasm of 06:07 stands.
2. Render check: up-rough-ting/amiga/tg_song_check.c, `up-rough-ting-amiga.py --song-check KIT PROJECT`, run by the kit test. Player with
   the exported kit against the core with the app's controls, 16-bit sounds, notes and clock, two passes, every byte for Paula:
   modes (play modes, keys, ends over the loop) blocks=384 heard=209 different=0; example (15 sounds, 4 bars) blocks=768 heard=768 different=0.
   One note at half velocity makes it fail, in both songs. It is skipped where vasm is missing (the build server).
3. Example: "/Users/spot/Desktop/DEViLBOX Up Rough Ting Amiga kit export/" (Example.kit and .info, Example.dbx, UpRoughTingMT and .info, Read me.txt).
4. Amiga build and --check: amiga.rc 0. Program beside the system = disk, 324 blocks; song from a kit file = song built in; every byte
   equal to the check in the browser wasm. Built from the working tree, so with the screen of eec9faf164. The new disk: UpRoughTing.adf here.
5. Type-check: tsc2.rc 0, after the last TypeScript change.

Unproven
- On a rig or the A1200: double click on Example.kit, `UpRoughTingMT KIT=Example.kit SONG`, sound, processor load, missed blocks.
- The button in the real browser (download and notices): only its component test. The owner's own songs: not tried.
- The render check covers one tempo, 125 BPM, and rows on the grid.

Paths to commit
public/up-rough-ting/UpRoughTing.js
public/up-rough-ting/UpRoughTing.wasm
src/components/instruments/hardware/__tests__/upRoughTingPanel.test.tsx
src/components/instruments/hardware/up-rough-ting/UpRoughTingPanel.tsx
src/engine/upRoughTing/__tests__/upRoughTingKitFile.test.ts
src/engine/upRoughTing/upRoughTingKitFile.ts
src/engine/upRoughTing/upRoughTingPackMaker.ts
src/engine/upRoughTing/upRoughTingPacks.ts
tools/up-rough-ting-amiga.py
up-rough-ting-wasm/CMakeLists.txt
up-rough-ting-wasm/src/up_rough_ting_wasm.c
up-rough-ting/README.md
up-rough-ting/amiga/README.md
up-rough-ting/amiga/tg_kit_dump.c
up-rough-ting/amiga/tg_song_check.c
up-rough-ting/core/ur_kit.c
up-rough-ting/core/ur_kit.h
up-rough-ting/core/ur_song_kit.c
up-rough-ting/core/ur_song_kit.h

Message
Save an Up Rough Ting instrument and its song as a kit file for the Amiga player

Save Amiga Kit writes the controls, sounds and song in the format that tg_play.c opens, and tells what the player cannot play.
The test compares the file with the Python tool's, and every byte the player makes from it with the core playing the project.
Not yet tested: the file on an Amiga or in an emulator, and the button in the browser.

Deleted: wasm, amiga, keep (scratch folders).

# RIG TEST 2026-12-29 12:03, rig 7 (agent, Ting kit test); all in S/tingkit/rig
- Fresh kit from the exporter (kits.rc 0): byte-identical to the Example.kit on the Desktop. Example.kit has its velocities as C commands, NOT in the volume column.
- keep/Vol80.kit and Vol32.kit: same song, every velocity in the volume column (0x50 = 64, 0x20 = 16). Mac render check different=0 for both.
- Song starts by itself: tw_main.c + README.md changed, build through buildq (rig/build.rc), binary rig/UpRoughTingMT.
- Counters: rig/perf.log (old program, same sound code).
