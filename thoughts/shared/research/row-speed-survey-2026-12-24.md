# Row speed survey, formats j to z (2026-12-24)

Question: does the grid show rows faster or slower than the real player plays them?

Source: `test-data/row-speed-survey.json`, made by `tools/row-speed-survey.ts` (options in its header). 186 songs:

| Result | Songs |
|---|---|
| No sign of a fault | 63 |
| Suspect (tables below) | 45 |
| No measurement: format has no nuade player, only loaded | 74 |
| Error | 4 |

A song is a suspect when share is below 0.9, the halves differ by more than 0.1, the best scale is not 1, the rate is more than 2 percent off, or no note was compared.
The verdicts below come from the player sources and from tests in the repo. Those tests were read, not run again.

## Result

One song was found whose rows run at a wrong speed: `lollypop-subgame_01.jo` (see "Settled from the traces"). The survey did find two formats that open with an empty grid. Both are fixed in the code; the tests are queued and have not run.

The four songs left open at first are settled below; three of the causes were playhead faults.

## Fixed: empty grids

| Song | Cause | Fix |
|---|---|---|
| tronic/crystal.dp, tronic/locomotion.dp | The router sent Tronic straight to UADE. UADEParser picks TronicParser by the format name UADE reports, and that name is "Unknown" for this player (survey log). The scan's guessed cells are then dropped, so 0 notes were left. | `AmigaFormatParsers.ts`: TronicParser draws the grid through `withNativeThenUADE`. Speed is 6 (`tronic_internal.h`: default 5, a row lasts speed + 1 ticks). |
| protracker-iff/the drainer.ptm (and any FORM/MODL file) | PT36Parser ran only when the `pt36` choice was `native`; the default is `uade`. The song then took the same UADE path. | `AmigaFormatParsers.ts`: PT36Parser always draws the grid. The choice still picks the player: `native` is libopenmpt, otherwise UADE. |

Test: `src/lib/import/__tests__/uadeUnnamedFormatsKeepTheirGrid.test.ts`. It has not been run on the old source. The evidence for the old behaviour is the survey itself: 0 notes for these three songs.

## Rate differs because the song changes its own speed

`rowsPerSecondBySpeed` uses only the first speed, so it is no reference for these songs. The notes line up with the grid (share 0.99 to 1). The player reports its own order and row for the orderRow formats, and the playhead follows that.

| Song | Measured / by first speed | Where the speed comes from |
|---|---|---|
| pumatracker/liquid kids - lv1a.puma | 10.017 / 8.333 | `pumatracker.c:549`: each song position can set the speed |
| quadra-composer/poison.emod | 6.933 / 5.8 | `quadracomposer.c:691`: speed and tempo effect |
| sonic-arranger/almighty.sa | 7.55 / 8.333 | `sonic_arranger.c:1121`: speed effect |
| silmarils/bostonbombclub.mok | 4.983 / 8.651 | rows have their own lengths in the grid |
| octamed-mmdc/knightmare - ingame 3.mmdc | 5.177 / 9.76 | not read in the player; share 1 on 27 notes |
| syntracker/billich (it-03).synmod | 11.167 / 8.333 | not read in the player; share 0.996 |
| thomas-hermann/thm.blueangel69 | 8.15 / 10 | not read in the player; `thomasHermannTickExactNuade` |
| tomy-tracker/irrepressible intro.sg, inconvenient intro.sg | 15.783 and 12.517 / 8.333 | not read in the player; `gridFollowMatchesPlayer` covers the first |
| professional-sound-artists/test module.psa | 8.35 / 7.143 | `psaTickExactNuade` |
| maximum-effect/MAX.DinosaurDetective jingle2 | 8.507 / 8.333 | not read in the player; share 1 |
| special-fx/striker ingame.jd | 2.868 / 2.778 | 11 notes, share 1; the count is too short for an exact rate |

## Low share or odd best scale, row clock covered by a test

The survey hears a note through its period, so arpeggios, slides and waveform tables lower the share without a timing fault. That this is the reason in each song below is likely, not proven per song. The tests compare the grid with the player for these songs or formats.

| Song | Share | Test |
|---|---|---|
| jesper-olsen/JO.GeorgGlaxo title | 0.343 | jesperOlsenTickExactNuade. Here the share is a real fault, in nuade and not in the grid: nuade plays the song with the LollyPop routine, about 7.5 ticks a row, where the module's own player takes 3. The default engine for this song is UADE. |
| maniacs-of-noise/unreal flying.mon | 0.649 | tick-exact test of the format |
| mark-cooksey/grand_national-title.mc | 0.753 | tick-exact test of the format |
| mark-ii/astarrsonix.mk2 | 0.788 | tick-exact test of the format |
| mike-davies/strider.md | 0.637 | tick-exact test of the format |
| music-maker-4v/easystyleofmsx.mm4, musicmaker-v8/house2.mm8 | 0.547, 0.468 | tick-exact test of the format |
| music-assembler/baseheads.ma, thanatos.ma | 0.649, 0.621 | musicAssemblerGridMatchesPlayer |
| paul-shields/jug-hiscore.ps | 0.711 | gridFollowMatchesPlayer |
| sean-connolly/surf ninjas.scn (2 copies) | 0.816 | tick-exact test of the format |
| sean-conran/count duckula.scr (2 copies) | 0.529 | tick-exact test of the format |
| synth-pack/centerbase soft.osp (2 copies) | 0.477 | tick-exact test of the format |
| suntronic/msx-cracktro.sun | 0.856 | sunTronicRawTickExactUade |
| sidmon-2/ice7-intro.sid2 | 0.84 | nativeReplayerPlayheadFollowsGridRow |
| sound-images/future basketball main.tw, blinkys scary school-sfx.tw | 0.786, 0.667 | tonyWilliamsPlayheadFollowsUade (first song), tonyWilliamsTickExactNuade |

## Too few notes to judge by numbers

| Song | Notes | Standing |
|---|---|---|
| synthesis/space sound.syn (2 copies) | 4 | share 1; nativeReplayerPlayheadFollowsGridRow covers it |
| kris-hatlelid/hatlelid_smallest.kh | 6 | share 1, second half empty |
| soundfx/operation_stealth.sfx | 8 | rate agrees; one note of 8 not matched, not explained |

## No grid notes, not a speed fault

| Song | Reason |
|---|---|
| pokeynoise/pn.tetris | The file is a 6502 program with no score. The app says so. |
| rob-hubbard-st/battleships.rho | No parser for the score exists. The scan's guessed cells are dropped, so the grid stays empty. |

## Settled from the traces

| Song | What the trace and the player source show | Verdict |
|---|---|---|
| jesper-olsen/lollypop-subgame_01.jo | `jo_accumulate` in `jo_c.c` steps the song on the overflow of an 8-bit sum, so rows last 3, 3, 3, 2 ... ticks. Grid notes at ticks 18, 24, 30, 42; the voices change at 18, 23, 35, 40. | 17.6 rows per second is right. The grid used 3 ticks for every row (16.68), so the playhead fell further behind the longer the song played. Fixed: the layout carries the length of each row (`JesperOlsenParser.ts`). |
| scott-johnston/sjs.awesome, sjs.beasti | Columns and the row length of 6 ticks are right; the earlier guess about the columns was wrong. Every note comes 5 ticks after the row was shown. The `sjs` player counts down from 0 and reloads 0 to 5 before it tests (`scottjohnston.c` lines 183-190), so it reads row 0 on its sixth tick. | Fixed: the parser passes the first tick, 5 (`SoundPlayerParser.ts`). |
| sound-programming-language/boulderdash.spl | The share means nothing: `spl_nuade.c` reports note -1 for every note. The divider (`spl.c` lines 448-484) fires on ticks 0, 5, 8, 13. | The average rate was right. Every second row was shown one tick early. Fixed: rows of 5 and 3 ticks (`soundProgrammingLanguageGrid.ts`). |

Sibling with the same cause as the `sjs` songs: `guldkornsexpressen ingame.jo` (old Jesper Olsen driver) reads its first row on tick speed - 1, which was not passed on. Fixed in the same parser.

Not checked: a browser, and the Sound Player songs on the UADE engine (nuade is their default).

## Errors

| Song | Reason |
|---|---|
| nerdtracker-2/_unknown/dark.ned | The test environment's XMLHttpRequest does not support the response type |
| pollytracker/polly rock.mod | No player yet; the app refuses it with that reason |
| sunvox/last blow.sunvox, v2/gamma projection.v2m | The survey's load path sent them to UADE. The app probably opens them another way; not checked. |

## Limits

- The survey takes at most two songs per format and the first 60 seconds.
- The 74 songs without a nuade player have no speed measurement.
- Several parsers round the tempo to a whole BPM (at most about 0.4 percent). Not changed.
