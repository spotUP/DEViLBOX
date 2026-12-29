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

## Result, rig stopped 12:22 (battery). NOT COMMITTED
Proven on rig 7 (silent rig; level read from the program's own output bars, not by ear)
- Shell `UpRoughTingMT KIT=Example.kit SONG`: song plays, 7 voices, new program 0 missed of 694; old program 0 of 2244 (45 s, about 6 passes), average 3.9 %, highest 69.9 %.
- Volume column: Vol80.kit (64) output up to 127 of 127, Vol32.kit (16) up to 52. Mac render check different=0 for both.
- Missed blocks (perf.log, old program, same sound code): song alone, priority 30, ahead 4, disk copy started: 0 each. Song + 7 effects: 1 of 2242; with KEEP 3 of 2237, average 18 to 21 %, highest 101 to 128 %; with AHEAD=4 0 of 2245 although one wake-up took 51 ms.
  Miss places in the 384-block song: 313 / 37, 307, 320. Not at the start, and none comes back on each of the 6 passes, so not a dense passage. Drawing runs in its own task at priority 0.
  Likely cause (inferred): uneven speed of the emulator on a busy Mac, with only 1 block (20 ms) of reserve at AHEAD=2.
- Build: build.rc 0, both PASS lines (every byte of the disk, 324 blocks).
NOT proven
- Autostart by double click, and the double click itself with this kit: never done. Directory Opus would not show the drawer as icons; the restart with --no-dopus was refused, Mac full.
- Runs "song 2" and "7fx keep prio 30": rc 125, no output, cause not looked at. So a higher Amiga task is not ruled out as cause of the misses with effects.
- That the disk copy really ran was not checked. The full-screen disk program (the 8 of 2274) was not run again. No real 68060, no ear.
Remaining steps
1. UPTERM_RIG=7 python3 tools/rig/rig.py start --max --no-dopus --purpose "DEViLBOX: Ting kit from the app on the Amiga", put UpRoughTingMT, keep/Example.kit and the two .info of S/tingkit/rig (positions set: 20,20 and 20,100) in RAM:, open RAM Disk, double click Example.kit: the song plays without F9; F9 stops it; UpRoughTingMT alone does not start; Shell KIT without SONG does not start.
2. Look at rc 125: rerun one song case and read the raw output.
3. A1200: ~/Desktop/DEViLBOX Up Rough Ting Amiga kit test/Read me.txt.
4. Owner's choice if misses remain on the A1200: AHEAD 3 or 4 as standard, each step makes a key 20 ms later.
Commit paths: up-rough-ting/amiga/tw_main.c up-rough-ting/amiga/README.md
Suggested message: "Start the song of a kit opened from the Workbench by itself" + "Not yet tested: a double click on the Amiga."

# DOUBLE CLICK TEST 2026-12-29 (12:32 to 12:36, rig 7, --no-dopus, rig stopped)
Real double clicks by mouse events (`wasabi mouse doubleclick`) on the icons in the RAM Disk window of the Workbench 3.1. Read from T:UpRoughTing-Result.txt, which the program writes when it is closed. Silent rig: no ear.
- (a) PASS. Example.kit icon, no F9: "Voices sounding 10 ... song plays", 390 blocks, 0 missed. Again with a DOS trace: `Open("Example.kit", read) = ok`, "Voices sounding 6 ... song plays". `ps` shows no CLI number (started from the Workbench).
- (b) PASS. Same double click, then F9: "Voices sounding 0 ... song off". F9 twice: "Voices sounding 6 ... song plays".
- (c) PASS. Double click on the UpRoughTingMT icon: opens no kit file, "Voices sounding 0 ... song off".
- (d) PASS. Shell `RAM:UpRoughTingMT KIT=RAM:Example.kit`: "Voices sounding 0 ... song off".
Still open: steps 2 to 4 of "Remaining steps", a real A1200. The suggested commit message no longer needs "Not yet tested: a double click on the Amiga."
Raw scripts: S/tingkit/rig/bcd.sh, c.sh, a2.sh (icon places depend on the window's scroll position).
