# Start here: DEViLBOX from a cloud session (29 December 2026)

The owner is on the road with only the phone. This folder holds what the private notes on the Mac held since the last trip.
Rules, earlier decisions and older rows: `../road-2026-12-28/START.md` and `HANDOVER.md` (both still valid, except the state tables).

## Finish line
Up Rough Ting does what the EP-40 does, in DEViLBOX and on the Amiga. Amiga Hybrid has no open owner faults. The Lemus synths and effects show their own real panels. Playing a song no longer overloads the computer.

## Where the work is
Tags on GitHub, made on the Mac while its battery ran out. There is no `road/*-2026-12-29` branch yet: make it.

- `archive/road-2026-12-29-final2`: the Mac's last state. Use it if it exists.
- `archive/road-2026-12-29-final`: some minutes older. Use it if `-final2` is missing.
- `archive/road-2026-12-29-wip`: a snapshot made some minutes earlier. Use it if both are missing.
- `archive/road-2026-12-29`: the older safety copy, without the unfinished work.

Start: `git fetch origin tag archive/road-2026-12-29-final2` (or `-final`), then `git checkout -b road/todos-2026-12-29 <that tag>`.
The top commit whose title starts with "Snapshot" is unfinished work that was not fully tested. Commits below it passed the affected tests.
`main` on GitHub is behind. A push to `main` releases the live site.
Tag `archive/road-2026-12-28-wip`: old unfinished edits, never merge.

## Standing words of the owner
- The new synths and effects have their own real panels: "use those"; "the fake plate dont cut it". Never draw a Lemus panel.
- UI, design and music go to Fable agents. Other fixes: Opus.
- "dont worry about me i am just testing around": songs and settings may be changed; no reports about that.
- Before the owner tests a song, load it for them, or name the exact song and steps on the live site.
- All lanes are horizontal bars, drawn in the column. Hybrid typed codes follow the key scheme.
- An EP-40 pack is imported; what is unclear is refused and listed, never guessed. Gumroad packs are skipped.
- An effect that is added or enabled switches the master effects on by itself (done).

## Tasks, in order
Done on the Mac: the DJ Key Lock merge (88319a295a), the two red release tests (6bbd573f50).

1. In the snapshot, check and finish each of these. Agent notes: `agent-panels.md`, `agent-load-meter.md`, `agent-ting-kit.md`.
   - LEMUS-FX-REAL-GUI (`lemus-fx-real-gui-2026-12-29.md`): the BBE 362, RAT and 3630 show their real panels; the drawn plates are removed. The type-check passes and the panel tests pass. Before the release add the licence texts of Michroma and the three Nimbus Sans fonts (the Nimbus one is already at `lemus-wasm/upstream/machines/ms20/fonts/`). In the narrow side panel the BBE 362 and the 3630 are only 29 pixels high: ask the owner (question below).
   - TRUE-SOUND-LOAD (`true-sound-load-2026-12-29.md`): the song load meter now times every sound block. The measurement against the real sound thread was made on the Mac; the numbers are in the notes. Its own tests and the type-check pass. RED, fix before the release: `src/engine/__tests__/replacedSongLeavesNoWorklets.test.ts` finds one extra live `signalsmith-stretch` worklet after songs are replaced.
     Read in the code, not proven by a run: every `DeckKeyLock` makes its stretch node in the constructor. `ToneEngine.ts:700` makes one for the synth bus, which lives as long as the page; `ToneEngine.ts:1763` makes one per channel lane. Find out which one is left. If it is the synth bus, add it to `ONCE_PER_PAGE` in the test. Check also if the test is red without the load meter files.
     A separate fault, also read only: `DeckKeyLock.dispose()` (`src/engine/dj/DeckKeyLock.ts`) disconnects its node but never ends it with `endWorklet`, and a lock disposed while its stretcher loads still gets a node. The vendored message handler expects an array, so a plain `{ type: 'dispose' }` message throws inside it; handle that in `idleWhenBypassed.js`, not in the vendored file.
   - TING-KIT-AUTOSTART: a kit opened from the Workbench starts its song (`up-rough-ting/amiga/tw_main.c`). Built, NOT proven: nobody has double-clicked a kit yet. That needs the Mac or the A1200. It is not part of the web site.
   - REC-WRITES-KNOBS: the pattern's REC also records knob moves. 80 tests in 8 files passed.
2. Release, approved once by the owner for this day's work: after task 1, when the type-check and the full test run pass, push `main` one time. Then give the owner the test list below.
3. EFFECT-CHAIN-COST, `effect-chain-cost-2026-12-29.md` (Fable). Song "Duty Cycle", 47 instruments: sound thread 51 % busy while stopped, 99 % and 69 % while playing. Summary of the readings: `sound-thread-samples.txt`. An offline render in Node can prove equal sound and count nodes; the real cost needs the Mac. The cause of the cost while stopped is found and a fix is proposed: part "Findings of 29 December" in that file. Nothing is built yet.
4. Remaining Up Rough Ting gaps: pitch, pan, attack and choke per pad, wavetables, legato glide, pressure per pad, Shift latch, press-order arpeggio, seven display marks.
5. SYNTH-VOLUME-ON-EMPTY-ROW, row in `open-todos.md`.
6. Real panels for Pro-One, SH-101 and TB-303, only if the cloud can build JUCE with emcc; else they wait for the Mac.

## Owner tests on the live site, after a release
Scroll smoothness; sample list of the ProTracker look (no blinking red border); BBE 362 sounds at once; FX dialog on a small window; bars in macro lanes and song lanes; Up Rough Ting plays the volume column.

## Waits for the Mac
Real sound thread readings, the DEViLBOX MCP server and Chrome, the Amiga rigs and the A1200, a kit file opened on the Amiga, MIDI hardware, the EP-40 pack test (file is in Downloads), wasm builds that the cloud cannot make. Do not rebuild `UpRoughTing.wasm` on the Mac from its working folder: uncommitted Musashi changes lie there.

## Owner decisions of 29 December
- A kit opened from the Workbench starts its song by itself.
- Pattern record (REC) also writes knob moves into the lanes.
- One release of main was approved for this day's work.

## Questions for the owner (ask with choices)
- The real BBE 362 and 3630 panels are wide rack strips, too small in the narrow side panel. Show the knobs there, or a panel that scrolls sideways?
- After a manual Stop the effects keep running for 60 seconds. Make that shorter?
- The curve editor lost its selection tools, point drag and Bezier handles with the bars. Bring any back?
