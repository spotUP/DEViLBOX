# Jukebox sync: the remaining formats (2026-12-23)

Ledger row JUKEBOX-HARD-WRONG-PATTERNS-SYNC. Question: does the pattern grid (notes, row time, row
order) match the real replayer over 45 s, and does the playhead sit on the row that sounds?

Method: the song is parsed as the app parses it and played by the engine the app uses, headless.
The independent reference is UADE's Paula register log ("onset" = a voice's sample start is armed).
- "grid in player": grid note onsets found in the player within 15 ms.
- "player in grid": player onsets found in the grid.
- "on shown row": player onsets while the engine's own playhead report shows a row with a note on that voice.
- "order breaks": reports that are not the next row of the grid.

| Song (public/data/songs) | Engine | Grid in player | Player in grid | Order breaks | On shown row | Verdict |
|---|---|---|---|---|---|---|
| music-assembler/baseheads.ma | MusicAssembler | 1015/1015 | 1015/1025 | 0 | 983/983 (note 1) | right |
| music-assembler/thanatos.ma | MusicAssembler | 375/375 | 355/357 (note 1) | 0 | 337/337 | right |
| ben-daglish/mickey_mouse.bd | BenDaglish | 357/357 | 373/377 | 0 | 363/363 | right |
| ben-daglish/motorhead-titleandingame.bd | BenDaglish | 908/908 | 908/919 | 0 | 875/875 | right |
| ben-daglish-sid/terramex.bds | nuade | 351/353 | 361/367 | 0 | 346/351 | right |
| hippel-st/crown arabia.hst | HippelSt | 300/464 | 545/743 | 0 | 528/709 | no drift; reference weak (note 2) |
| hippel-st/astaroth.sog | HippelSt | none | none | 0 | none | UADE refuses the file (note 2) |
| images-music-system/chip5.ims | UADE | 537/537 | 537/542 | 0 | 516/516 | right |
| images-music-system/redoctober-sub-docking.ims | UADE | 268/268 | 268/268 | 0 | 256/256 | right |
| multimedia-sound/bottle popper.mms | UADE | 648/976 (note 3) | - | 0 | 961/972 | playhead right |
| instereo!/fantasi8.is | nuade | 880/880 | - | 0 | 1835/1954 | right |
| instereo!-2.0/stereo_feeling.is20 | UADE (note 4) | 605/665 (note 3) | - | 0 | 1064/1064 | grid right; own engine not measured |
| musicline-editor/drax.ml | MusicLine | - | - | - | **235/420 before, 420/420 after the fix** | playhead was one row early, FIXED |
| musicline-editor/harmonic disorder.ml | MusicLine | - | - | - | **1021/1532 before, 1532/1532 after the fix** | playhead was one row early, FIXED |

Notes
1. Music Assembler plays voices 0..3 on Paula channels 0, 2, 3, 1; the comparison maps them. On
   thanatos the "player in grid" count uses the volume-rise note rule: the plain rule counts 6585 sample
   re-arms, which are not notes.
2. Hippel ST is a YM2149 player; UADE turns it into Paula writes, so onsets are not a clean reference.
   The exact proof is `hippelStNativeMatchesPlayer` (YM registers per tick) and
   `jochenHippelSTGridMatchesPlayer` (every pattern read of both songs).
3. The player's row length varies; the nominal grid clock does not follow it. The app does not use that
   clock for these songs: the playhead comes from the engine's position, which is the "on shown row" column.
4. The app plays InStereo! 2.0 with its own replayer; this harness fed it to UADE. The playhead of the
   own replayer is held by `instereoPlayheadFollowsGrid.test.ts` (passes).

## BeRoTracker
UADE does not play this format. The engine is the only reference, so there is no independent proof of
the row clock. Its own sequencer, read every 128 frames at 48 kHz:

| Song | Rows | Row time | Order |
|---|---|---|---|
| public/data/songs/berotracker/wonderful-dream-landscapes.brt | 481 in 45 s | 93.75 ms on average; the header (speed 6, 160 bpm) says 93.75 | starts 0:0 |
| test-data/berotracker/aa2s.brt | 64 (the whole song is 7.1 s) | alternates about 147 and 75 ms (groove) | 0:0 to 0:63 |

The cells and the pattern at every played row are held to the engine by `beRoTrackerGridMatchesPlayer`
(not rerun today). No second song of 30 s is on disk.

## The MusicLine fault
`Channel::PlayVoice` moves `m_PartPos` (and `m_TunePos` at a part's end) on as soon as it has read a row,
so both hold the next row to read. The position getters in `musicline-wasm/common/MusicLineWrapper.cpp`
returned them, and every column stood one row ahead of the sound, one part ahead at a part's end. The
channel now also keeps the row it played (`m_PlayTunePos`, `m_PlayPartPos`) and the getters return that.
Regression test: `src/engine/__tests__/musiclinePlayheadFollowsSound.test.ts`. On the old WASM it fails
("starts on its first row: expected 1 to be 0" on both songs).

## What this does not explain
Apart from MusicLine, no fault was found that explains the jukebox reports for these formats. Only the
songs above were measured, headless. The songs the visitors reported may differ.
