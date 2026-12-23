# Formats no headless run had parsed: verdict per folder (2026-12-23)

Ledger row QUESTION-MARK-GLYPHS-UNSEEN. Method: each song opened with openSong (url source, partner files from its folder) in vitest, then every pattern cell read from the tracker store.

Verdicts are added below as they are reached.

46 songs were opened in the first run, 32 in the second and 8 in the third (some songs twice). Every tracker cell was read.
**Result: no '?' cell in any song of the 30 folders.**

Noise from the test setup, not faults: no indexedDB ("could not be saved as a revision"), wasm streaming fallback, "sound may break up".
With a percent-encoded url the probe itself lost partner files; the app passes plain paths, so that was the probe.

## Opens with a filled grid

| Folder | Song | Patterns / channels / notes / effects |
|---|---|---|
| 8 Voices | Demo-SongI | 8 / 8 / 1323 / 530 |
| appetizer | Pop.song, Klassik.song | 578 and 508 notes, 6 instrument partners |
| behringer-td-3 | Acid Pattern 1, 10 | 12 and 15 notes |
| berotracker | wonderful-dream-landscapes.brt | 63 / 32 / 5223 / 0; pattern 61 is empty (not compared with the file) |
| hippel | warp (ingame 2).hip | 75 / 4 / 2002 / 0; 620 notes are -3, -5, -7: the octave below C-0, valid values of noteValue.ts (c_1 .. b_1) |
| ken-silverman-kdm | flysong, kdmsong | 520 / 481 notes, with waves.kwv |
| michel-winogradoff | Bumpy, Cartoons 1 | 4558 / 1611 notes |
| midi-loriciel | MIDI.Entity L0 | 440 notes |
| packed-etc | gift of gods.p40a | 1657 notes |
| piston-collage, piston-collage-protected | obj1263-1.ptcop, obj0983-1.pttune | 1367 / 4537 notes |
| pt3 | Penguin Adventure, D-Juice Plaintive | 2018 / 3314 notes |
| scumm | zaktitle | 80 / 4 / 3022 / 0; last pattern is empty (not compared with the file) |
| sonix | title.snx, mutate.snx, the end.smus, arkanoid rhythm.smus, never give up by sll.smus, elmer.tiny | 1139 / 25 / 2900 / 149 / 1316 / 215 notes; fault 1 below |
| sonix-music-driver | A-10 Theme zip, Bo Jackson zip | 1412 / 615 notes, 85 / 21 partners |
| stonetracker | hypnosphere.spm | 59 / 8 / 10492 / 11130, .sps bank found |
| sunvox, t0ast, v2 | last blow, popcorn, gamma projection | 548 / 674 / 1881 notes |

## Opens in the scope view, no grid, on purpose (no decoder for the format)

darius-zendeh crash and burn.dz, delitracker-custom (bards tale, neuromancer, skyfox2), rob-hubbard-st battleships.rho,
tronic crystal.dp and locomotion.dp, pokeynoise pn.tetris and pn.draconus (partner .info found).

goat-tracker-ultra (both songs) opens in the GoatTracker editor, which has its own cells; the tracker store is empty by design.
Those cells were not read here; gtuPatternNotesMatchFile.test.ts covers $3jammar-akhbar.sng.

## Refused with a clear notice, on purpose

ace-tracker tiny.am; karl-morton boogie, comic, doink .mus.

## Faults

1. FIXED in source: sonix scores (76 songs) and tiny (77 songs) share sonix/instruments/, two folders above the song. Only the song's own
   folder and its parent were looked in, so they opened with 0 instrument files. gatherCompanions (companionFetch.ts) now reads the
   files the song names. 593 of 665 names in the scores exist in that folder; the other 72 are not in the set.
2. FIXED in source: noiserunner/howiedavies.nru holds a Howie Davies module (H.DAVIES at 0x24), not NoiseRunner. It opened as an empty
   scope-view song. AmigaFormatParsers.ts sends such a .nru to the Howie Davies decoder.
3. FIXED in source: pollytracker/polly rock.mod (43304 bytes, starts ae 1f 00 00) is no MOD. It opened as UADEEditable with one empty pattern and
   no notice. It is a packed PollyTracker song (Commodore 64) and is now refused by name; ledger row POLLY-ROCK-OPENS-EMPTY.

## Large folders, small samples

iff-smus (3), ad-lib (3): filled grid, no '?'. nsf (3): opened on game-music-emu with an empty grid, because the page-like test setup cannot
load the Furnace converter (synchronous XMLHttpRequest). deflemask, famitracker, furnace: same limit; see the second harness below.
deflemask perfume.dmw (a wavetable) and euphony fmtone2.fmb (a tone bank) are no songs; "Unsupported file format" is right.
Also filled, no '?': dirk-bialluch tpu.timelock ingame (22879 notes), infogrames advantage tennis (1086), jason-page fire and ice-1 (1174),
anders-oland hot.primemover_01 (1084), paul-robotham dawnpatrol-sad.dat (99).

## Second harness (Furnace converter loads): furnace, deflemask, famitracker, nsf

All 8 songs open through the native converter, every pattern filled. Notes: CT_maintheme.fur 8208, Redial.fur 861, Gyruss_Stage_2.fur 2219,
Fast Doomsday Zone.dmf 1572, un_squadron project 4.dmf 1260, base_alpha.dnm 2197, Bubble Bobble 2 (SFX).nsf 928, Fantasy Zone (Tengen) (SFX).nsf 1664.
CT_maintheme has one effect FF (value 11, pattern 19, channel 8, row 56). FF is Furnace's stop song. The Furnace grid writes it as "FF11"
(furnaceEffectText in effectNotation.ts), so it is no '?' in the app; only the generic xmEffectToString used by the probe has no text for it.

## Proof of the two fixes

42 of 42 tests pass with the fixes (Sonix parser, companion lookup, probe), and 9 of 9 for Howie Davies. The three new tests (Sonix score, Sonix tiny,
Howie Davies .nru) fail when the fix is switched off. After the fix: never give up 8 instrument files, elmer 3, the end 17;
howiedavies.nru 37 patterns, 5594 notes, 26 instruments. The sound was not heard.
