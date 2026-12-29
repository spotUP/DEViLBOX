# Start here: DEViLBOX from a cloud session (29 December 2026)

The owner is on the road with only the phone. This folder holds what the private notes on the Mac held since the last trip.
Rules, earlier decisions and older rows: `../road-2026-12-28/START.md` and `HANDOVER.md` (both still valid, except the state tables).

## Finish line
Up Rough Ting does what the EP-40 does, in DEViLBOX and on the Amiga. Amiga Hybrid has no open owner faults. The Lemus synths and effects show their own real panels. Playing a song no longer overloads the computer.

## Branches
- `road/todos-2026-12-29`: the work branch. It holds everything committed on the Mac up to this file. Start here.
- `road/fx-panels-2026-12-29`: one commit on top of the work branch, unfinished (task 3).
- `road/todos-2026-12-28`: merged into the work branch (DJ Key Lock).
- Tag `archive/road-2026-12-28-wip`: old unfinished edits, never merge; still the newest copy of those files.
- Whether `main` already equals the work branch: compare `git log origin/main..origin/road/todos-2026-12-29`. A push to `main` releases the live site.
- Tag `archive/road-2026-12-29`: safety copy of the Mac's commits, sent before the full test run. Use it only if `road/todos-2026-12-29` is missing on GitHub (the battery died).

## Standing words of the owner
- The new synths and effects have their own real panels: "use those"; "the fake plate dont cut it". Never draw a Lemus panel.
- UI, design and music go to Fable agents. Other fixes: Opus.
- "dont worry about me i am just testing around": songs and settings may be changed; no reports about that.
- Before the owner tests a song, load it for them, or name the exact song and steps on the live site.
- All lanes are horizontal bars, drawn in the column. Hybrid typed codes follow the key scheme.
- An EP-40 pack is imported; what is unclear is refused and listed, never guessed. Gumroad packs are skipped.
- An effect that is added or enabled switches the master effects on by itself (done).

## Tasks, in order
1. Merge `origin/road/todos-2026-12-28`. The last release run on GitHub (52393032066) was red on two tests: `src/hooks/__tests__/useBreakpoint.test.tsx` ("no second width-threshold definition") and `src/components/instruments/mobile/__tests__/phoneSectionsReachable.test.tsx` ("a drawn panel keeps its own sizes"). State on this branch: see "Test state" below.
2. TRUE-SOUND-LOAD, `true-sound-load-2026-12-29.md`. The song load meter said 6 % while the sound broke up. The warning is right, the meter is wrong: it counts only our own worklets. Code and unit tests can be done in the cloud; the comparison against the real sound thread needs the Mac.
3. LEMUS-FX-REAL-GUI, `lemus-fx-real-gui-2026-12-29.md`, branch `road/fx-panels-2026-12-29`. The agent lost its connection before it reported. Present: the three WebAssembly panels are built, the editors use them, the type-check was 0. Left: tests (values reach the panel and back, `fixed` power stays on, lamps and meters), check nothing else uses the drawn `Bbe362Faceplate`, `LemusRatFaceplate`, `A3630Faceplate` and then remove them, `COMMIT` list and `THIRD_PARTY_NOTICES.md` for the new files and fonts, README of `juce-wasm/lemus-ui`. Never seen on a page.
4. EFFECT-CHAIN-COST, `effect-chain-cost-2026-12-29.md` (Fable). Song "Duty Cycle", 47 instruments: sound thread 51 % busy while stopped, 99 % and 69 % while playing. Summary of the readings: `sound-thread-samples.txt`. An offline render in Node can prove equal sound and count nodes; the real cost needs the Mac.
5. Remaining Up Rough Ting gaps: pitch, pan, attack and choke per pad, wavetables, legato glide, pressure per pad, Shift latch, press-order arpeggio, seven display marks.
6. SYNTH-VOLUME-ON-EMPTY-ROW, row in `open-todos.md`.
7. Real panels for Pro-One, SH-101 and TB-303, only if the cloud can build JUCE with emcc; else they wait for the Mac.

## Owner tests on the live site, after a release
Scroll smoothness; sample list of the ProTracker look (no blinking red border); BBE 362 sounds at once; FX dialog on a small window; bars in macro lanes and song lanes; Up Rough Ting plays the volume column.

## Waits for the Mac
Real sound thread readings, the DEViLBOX MCP server and Chrome, the Amiga rigs and the A1200, a kit file opened on the Amiga, MIDI hardware, the EP-40 pack test (file is in Downloads), wasm builds that the cloud cannot make. Do not rebuild `UpRoughTing.wasm` on the Mac from its working folder: uncommitted Musashi changes lie there.

## Owner decisions of 29 December
- A kit opened from the Workbench starts its song by itself.
- Pattern record (REC) also writes knob moves into the lanes.
- One release of main was approved for this day's work.

## Question for the owner (ask with choices)
- The curve editor lost its selection tools, point drag and Bezier handles with the bars. Bring any back?
