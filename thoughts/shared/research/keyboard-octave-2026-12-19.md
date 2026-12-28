---
date: 2026-12-20
topic: Keyboard typing octave and key pitch of every format
status: fixed, open rows below
---

# Keyboard octave, measured per format

One song per directory of public/data/songs, opened through openSong in node. "key" is the sample rate a key plays
at the song's median note, "cell" the rate samplePlaybackRate gives the same grid cell. 29 PC-tracker directories
were also compared with libopenmpt's conversion of the same file. Nothing here was listened to.

## Layers at fault (before the first edit)

1. Typing octave: one constant per format family (2 for "Amiga", 4 for the rest), whatever notes the song uses.
   PC formats that are not in NOTE_NUMBER_FORMATS opened at 2 while their songs sit at C-4 to F-5. Many Amiga
   songs sit in octave 3, a few in octave 0 or 1.
2. Key pitch:
   - ToneEngine.amigaPeriodSong was only set by Play. After an XM-type song it stayed false, so the keys of the next
     Amiga song played exactly one octave low until that song was played. This fits the owner's report on
     aprosys/cliffs.aps instrument 5 (inferred, not reproduced in his tab).
   - STX samplers carried the Amiga period flag: 3.97x too fast.
   - DBM and PTM: key 4x too fast and grid names 12 high. FaceTheMusic and TCB Tracker: key 4x to 8x, grid names 36 high.
     OpenMPT Load_tcb.cpp: note = 61 - 24 + octave*12 + semitone; an Amiga sampler names OpenMPT 61 (8363 Hz) C-2 = 25,
     so the cell is octave*12 + semitone + 1 + noteOffset.
   - soundcontrol, maxtrax, sonix, sonix-music-driver, sonix-smus, delta-music-2: median note above period 113, which no
     Amiga song can play. Their grid names or sample rates are wrong; no oracle measured yet.
3. An instrument with its own default octave (TB-303) left its octave behind when another instrument was selected.

Key rate and grid name equal libopenmpt for: 669, MDL, DTM, MOD, PLM, FAR, GDM, GT2, IT, MT2, MTM, PSM, RTM, S3M, STM,
Symphonie, Ultra Tracker, Velvet, XM, Octalyser (0.97).

## Songs with sampled instruments

| Directory | Format | Opened at | Median sampled note | Semitones from Z | Key Hz (first five instruments) |
|---|---|---|---|---|---|
| actionamics | AST | 2 | F#2 | 6 | [11745, 23489, 11745, 11745, 16574] |
| activision-pro | AVP | 2 | C2 | -1 | [10463, 2934, 8287, 7830, 7830] |
| advanced-music-format | AMF_DSMI | 2 | C5 | 33 | [14208, 12658, 18965, 20093, 18965] |
| amc | MOD | 2 | A2 | 9 | [22168, 16574, 13964] |
| amigaklang | MOD | 2 | A2 | 10 | [16574, 16574, 16574, 6223, 8779] |
| anders-oland | MOD | 2 | D3 | 14 | [18668, 2326, 18668, 18668, 33149] |
| art-and-magic | MOD | 2 | C3 | 12 | [16574, 22168, 16574, 14779, 16574] |
| art-of-noise | AON | 2 | A2 | 7 | [17559, 20864, 17559, 6982, 12445] |
| ashley-hogg | MOD | 2 | G2 | 7 | [12445] |
| bp-soundmon-2 | MOD | 2 | B2 | 7 | [7830, 18668, 18668, 18668, 18668] |
| bp-soundmon-3 | MOD | 2 | A1 | -3 | [6982, 18668, 5542] |
| composer-667 | 669 | 2 | F5 | 41 | [26551, 22327, 22327, 22327, 22327] |
| composer-669 | 669 | 2 | F5 | 41 | [22327, 22327, 22327, 22327, 22327] |
| composer-670-cdfm | C67 | 2 | E3 | 16 | [5268, 8363, 15787] |
| core-design | MOD | 2 | E2 | -3 | [10463, 20864, 6982, 5872] |
| custommade | MOD | 2 | D#1 | -11 | [4390, 2072, 6223] |
| dave-lowe | MOD | 2 | B2 | 7 | [12445, 12445, 15694, 19705, 18668] |
| delta-music | DM1 | 2 | G#1 | 13 | [17559] |
| delta-music-2 | DM2 | 2 | D4 | 36 | [66923, 66923] |
| digi-trakker | MDL | 2 | A3 | 21 | [14065, 14065, 22327, 28130, 44090] |
| digibooster-pro | DBM | 2 | C6 | 38 | [74558, 118230, 66424, 66424, 66424] |
| digital-sonix-and-chrome | MOD | 2 | F#0 | -18 | [4926, 2934, 3488, 3293, 2934] |
| digital-sound-studio | DSS | 2 | C3 | 12 | [16574, 16574, 16574, 11084, 11084] |
| digital-symphony | DSS | 2 | F2 | 5 | [9309, 7389, 18668, 7389, 11084] |
| digital-tracker-dtm | DTM | 2 | G5 | 43 | [26551, 25061, 25061, 25061, 25061] |
| digital-tracker-mod | MOD | 2 | A#2 | 10 | [11084, 11084, 13964, 14779, 16574] |
| dirk-bialluch | MOD | 2 | C#3 | 13 | [16574, 22168, 22168, 18668, 9309] |
| disorder-tracker-2 | PLM | 2 | C4 | 24 | [20000, 22050, 13111, 22050, 37653] |
| dynamic-synthesizer | MOD | 2 | D#2 | 3 | [9852, 9852, 19705, 19705, 11084] |
| ems | MOD | 2 | A2 | 9 | [13964] |
| face-the-music | FaceTheMusic | 2 | C6 | 41 | [101340, 101340, 74415, 88672, 114416] |
| farandole-composer | FAR | 2 | E4 | 28 | [14065, 12530, 21073, 21073, 21073] |
| fashion-tracker | MOD | 2 | F#2 | 4 | [20864, 9309, 13964, 10463, 11745] |
| fred-gray | MOD | 2 | A1 | -3 | [6982] |
| fredmon | MOD | 2 | F2 | 14 | [18668] |
| future-composer-1.4 | FC | 2 | G#1 | -11 | [4390, 4390, 4390, 29557] |
| future-composer-bsi | MOD | 2 | F2 | -1 | [5872, 11084, 11084, 10463, 11084] |
| game-music-creator | GameMusicCreator | 2 | G2 | 11 | [5542, 10463, 15694, 12445, 5872] |
| general-digimusic | GDM | 2 | C3 | 12 | [16574, 16574, 16574, 16574, 16574] |
| graoumf-tracker-2 | GraoumfTracker2 | 2 | E4 | 28 | [12530, 2791, 16726, 22327, 22327] |
| his-masters-noise | MOD | 2 | C3 | 10 | [14779, 29557, 26273, 9309, 8287] |
| iff-smus | MOD | 2 | C3 | 12 | [11084, 16574, 49956, 49956, 11084] |
| images-music-system | IMS | 2 | A2 | 9 | [13964, 13964, 14779, 13185] |
| impulse-tracker | IT | 4 | F#4 | 6 | [44653, 33452, 44653, 44653, 47308] |
| it | IT | 4 | F#4 | 6 | [44653, 33452, 44653, 44653, 47308] |
| jam | JamCracker | 2 | A#2 | 1 | [19705, 19705, 8779, 27928, 24803] |
| jamcracker | JamCracker | 2 | A#2 | 1 | [19705, 19705, 8779, 27928, 24803] |
| jason-brooke | MOD | 2 | C#2 | 1 | [6982, 8779, 11745] |
| jason-page | MOD | 2 | F3 | 14 | [18668, 16574, 24803, 24803, 27928] |
| jeroen-tel | MOD | 2 | A2 | 13 | [8287, 8287, 17559, 18668, 13185] |
| jesper-olsen | MOD | 2 | A#2 | 10 | [22168, 14779, 14779, 16574, 26273] |
| kris-hatlelid | MOD | 2 | G#3 | 27 | [18668, 39410, 39410, 35118, 9852] |
| mad-tracker-2 | IT | 4 | C5 | 12 | [15788, 15788, 44654, 16726, 47953] |
| mark-cooksey | MOD | 2 | A2 | 7 | [11024, 14972, 8242, 13909, 16497] |
| mark-cooksey-old | MOD | 2 | D2 | -1 | [7830, 9309, 18668, 9309, 7830] |
| mark-ii | MOD | 2 | D1 | 0 | [5542, 11084, 8287, 7389, 9309] |
| maxtrax | MOD | 2 | E5 | 37 | [47292, 23489, 41728, 83528, 167055] |
| mcmd | MOD | 2 | G1 | -12 | [118126, 4144, 4144, 14779, 19705] |
| michel-winogradoff | MOD | 2 | A1 | -3 | [7830, 8779, 5872, 5872, 6982] |
| midi-loriciel | MOD | 2 | F#1 | -6 | [5872, 10463] |
| mod | MOD | 2 | D#3 | 16 | [19705, 19705, 22168, 20864, 9852] |
| multi-tracker | MTM | 2 | C4 | 19 | [8363, 10537, 6265, 7032, 9387] |
| music-assembler | MusicAssembler | 2 | D#3 | 15 | [19705, 29557, 19705, 19705, 18668] |
| musicline-editor | ML | 2 | D2 | 2 | [5542, 10463, 12445, 6593, 6982] |
| octalyser | MOD | 2 | F3 | 19 | [19749, 24859, 24803, 24803, 24815] |
| octamed-mmdc | MED | 2 | B2 | 11 | [13185, 12445, 11745, 23489, 18668] |
| protracker-iff | PTM | 2 | C#5 | 36 | [84450, 88672, 133808, 70938, 56300] |
| psm | PSM | 2 | C6 | 43 | [23973, 32000, 32000, 32000, 16000] |
| pumatracker | PumaTracker | 2 | G#2 | 8 | [2934, 10463, 13185, 16574, 16574] |
| quadra-composer | QuadraComposer | 2 | B2 | 11 | [15694, 15694, 15694, 15694, 15694] |
| quartet | MOD | 2 | G2 | 7 | [18668, 5231, 12445, 23489, 12445] |
| quartet-st | MOD | 2 | F2 | 3 | [12445, 8287, 8287, 16574, 9852] |
| real-tracker | RTM | 2 | G#4 | 30 | [11827, 13275, 16726, 16726, 8363] |
| richard-joseph | MOD | 2 | F2 | 5 | [11084, 16574, 14779, 7389, 5542] |
| s3m | S3M | 4 | A4 | 9 | [11163, 18774, 10537, 19891, 12530] |
| scott-johnston | MOD | 2 | G2 | 7 | [12445, 7389, 7389, 7389, 6223] |
| scream-tracker-2 | STM | 2 | A#3 | 24 | [17818, 20000, 10000, 16818, 10000] |
| screamtracker-stmik | STX | 2 | A#4 | 35 | [63337, 75466, 41728, 84450, 59115] |
| sonic-arranger | SonicArranger | 2 | B2 | 4 | [16574, 10463, 9309, 10463, 10463] |
| sonix | MOD | 2 | D5 | 43 | [31388, 101340, 8287, 126675, 114416] |
| sonix-music-driver | Sonix | 2 | B4 | 35 | [126675, 56300, 63337, 63337, 70938] |
| sonix-scores2 | MOD | 2 | D3 | 14 | [18668, 8287, 11084, 9852, 18668] |
| sonix-smus | MOD | 2 | B4 | 35 | [84450, 33149, 63337, 49956, 13964] |
| sound-master | MOD | 2 | D#3 | 14 | [19705, 24803, 9852, 19705, 18668] |
| sound-master-ii-v1 | MOD | 2 | C#3 | 13 | [23489, 19705, 11084, 11084, 11084] |
| sound-master-ii-v3 | MOD | 2 | A#2 | 10 | [14779, 14779, 27928, 14779, 10463] |
| soundcontrol | SC | 2 | F5 | 41 | [59115, 29557, 101340, 66923, 88672] |
| soundfactory | PSF | 2 | A#2 | 7 | [3111, 7830, 4183, 11084, 11084] |
| soundfx | MOD | 2 | C2 | 0 | [8287, 8287, 8287, 8287, 8287] |
| soundtracker-pro-ii | STP | 2 | C3 | 12 | [16574, 16574, 16574, 16574, 16574] |
| speedy-system | MOD | 2 | C#2 | 1 | [19705, 17559, 8779, 19705, 8779] |
| startrekker-flt8 | MOD | 2 | A2 | 9 | [13964] |
| steve-barrett | MOD | 2 | C2 | 0 | [4144, 8779, 11084, 8287, 8779] |
| symphonie | IT | 4 | D4 | 0 | [50976, 50976, 50976, 50976, 34023] |
| synthesis | Synthesis | 2 | D0 | -22 | [2326] |
| tcb-tracker | MOD | 2 | C6 | 36 | [66904, 66904, 66904, 66904, 95862] |
| the-musical-enlightenment | MOD | 2 | C2 | 0 | [8287, 8287, 9852, 8287, 8287] |
| thomas-hermann | MOD | 2 | C3 | 12 | [16574] |
| ultra-tracker | S3M | 4 | D#4 | 3 | [9945, 16726, 5582, 21073, 21073] |
| unic-tracker | UNIC | 2 | A2 | 9 | [14779, 13964, 16574, 16574, 8287] |
| velvet-studio | IT | 4 | F5 | 19 | [22327, 39783, 23654, 22327, 44653] |
| wally-beben | MOD | 2 | E3 | 16 | [24803, 20864, 15694, 4144, 20864] |
| xm | XM | 4 | C5 | 12 | [56259, 18240, 31832, 11163, 63149] |

## The eight formats whose samples landed 2026-12-19, and cliffs.aps

| Directory | Song | Opened at | Instrument | Notes | Low | Median | High | Key Hz | Cell Hz |
|---|---|---|---|---|---|---|---|---|---|
| anders-oland | hot.primemover_01 | 2 | 2 Sampler | 58 | D0 | D3 | A3 | 18668 | 18668 |
| anders-oland | hot.primemover_01 | 2 | 1 Sampler | 12 | D0 | D0 | D3 | 2326 | 2326 |
| anders-oland | hot.primemover_01 | 2 | 0 None | 583 | D2 | D3 | C4 | - | - |
| anders-oland | hot.primemover_01 | 2 | 4 Sampler | 19 | D2 | D3 | A3 | 18668 | 18668 |
| anders-oland | hot.primemover_01 | 2 | 3 Sampler | 302 | D2 | D3 | A3 | 18668 | 18668 |
| anders-oland | hot.primemover_01 | 2 | 7 Sampler | 26 | G3 | C4 | F4 | 33149 | 33149 |
| anders-oland | hot.primemover_01 | 2 | 8 Sampler | 8 | G#2 | G#2 | G#2 | 13185 | 13185 |
| anders-oland | hot.primemover_01 | 2 | 5 Sampler | 32 | D3 | D3 | D3 | 18668 | 18668 |
| anders-oland | hot.primemover_01 | 2 | 6 Sampler | 44 | C#3 | E3 | A3 | 20864 | 20864 |
| fashion-tracker | ivory tover ii.ex | 2 | 2 Sampler | 92 | C#1 | E3 | B3 | 20864 | 20864 |
| fashion-tracker | ivory tover ii.ex | 2 | 1 Sampler | 192 | G#1 | D2 | B2 | 9309 | 9309 |
| fashion-tracker | ivory tover ii.ex | 2 | 3 Sampler | 64 | A2 | A2 | A2 | 13964 | 13964 |
| fashion-tracker | ivory tover ii.ex | 2 | 4 Sampler | 59 | C#2 | E2 | B2 | 10463 | 10463 |
| fashion-tracker | ivory tover ii.ex | 2 | 8 Sampler | 25 | C#2 | F#2 | B2 | 11745 | 11745 |
| fashion-tracker | ivory tover ii.ex | 2 | 5 Sampler | 17 | C#3 | D#3 | G#3 | 19705 | 19705 |
| forgotten-worlds | forgotten worlds intro.fw | 2 | 0 None | 453 | C2 | D3 | A3 | - | - |
| jason-brooke | feud pal.jb | 2 | 1 Sampler | 260 | F#1 | A1 | A2 | 6982 | 6982 |
| jason-brooke | feud pal.jb | 2 | 2 Sampler | 744 | C#1 | C#2 | A3 | 8779 | 8779 |
| jason-brooke | feud pal.jb | 2 | 3 Sampler | 128 | E2 | F#2 | G2 | 11745 | 11745 |
| leggless-music-editor | the punisher gameover.lme | 2 | 0 None | 767 | C1 | D#2 | D3 | - | - |
| mark-ii | astarrsonix.mk2 | 2 | 2 Sampler | 107 | A#0 | F1 | A2 | 5542 | 5542 |
| mark-ii | astarrsonix.mk2 | 2 | 1 Sampler | 5670 | D#0 | D#0 | G3 | - | - |
| mark-ii | astarrsonix.mk2 | 2 | 3 Sampler | 77 | G1 | F2 | C3 | 11084 | 11084 |
| mark-ii | astarrsonix.mk2 | 2 | 4 Sampler | 144 | A#0 | C2 | C3 | 8287 | 8287 |
| mark-ii | astarrsonix.mk2 | 2 | 5 Sampler | 202 | A#0 | A#1 | C3 | 7389 | 7389 |
| mark-ii | astarrsonix.mk2 | 2 | 6 Sampler | 44 | C2 | D2 | A2 | 9309 | 9309 |
| mark-ii | astarrsonix.mk2 | 2 | 7 Sampler | 61 | C2 | E2 | A2 | 10463 | 10463 |
| mark-ii | astarrsonix.mk2 | 2 | 8 Sampler | 4 | F#2 | A#2 | B2 | 14779 | 14779 |
| mark-ii | astarrsonix.mk2 | 2 | 10 Sampler | 718 | C1 | C2 | G3 | 8287 | 8287 |
| mark-ii | astarrsonix.mk2 | 2 | 9 Sampler | 6 | C2 | G2 | G2 | 12445 | 12445 |
| mark-ii | astarrsonix.mk2 | 2 | 11 Sampler | 119 | G0 | F1 | E2 | 5542 | 5542 |
| mark-ii | astarrsonix.mk2 | 2 | 12 Sampler | 56 | G1 | G2 | G2 | 12445 | 12445 |
| mark-ii | astarrsonix.mk2 | 2 | 13 Sampler | 9 | C1 | D1 | G1 | 4655 | 4655 |
| mark-ii | astarrsonix.mk2 | 2 | 14 Sampler | 7 | G2 | B2 | B2 | 15694 | 15694 |
| mark-ii | astarrsonix.mk2 | 2 | 15 Sampler | 8 | C2 | B2 | B2 | 15694 | 15694 |
| mark-ii | astarrsonix.mk2 | 2 | 17 Sampler | 295 | C1 | C2 | D3 | 8287 | 8287 |
| mark-ii | astarrsonix.mk2 | 2 | 16 Sampler | 57 | A#0 | C2 | G2 | 8287 | 8287 |
| mark-ii | astarrsonix.mk2 | 2 | 18 Sampler | 69 | A#0 | C2 | G2 | 8287 | 8287 |
| mark-ii | astarrsonix.mk2 | 2 | 19 Sampler | 65 | C2 | C2 | C2 | 8287 | 8287 |
| mark-ii | astarrsonix.mk2 | 2 | 20 Sampler | 92 | A1 | D2 | A2 | 9309 | 9309 |
| mark-ii | astarrsonix.mk2 | 2 | 21 Sampler | 12 | C1 | F1 | A1 | 5542 | 5542 |
| mark-ii | astarrsonix.mk2 | 2 | 23 Sampler | 90 | D1 | C2 | D3 | 8287 | 8287 |
| mcmd | endless piracy crack intro.mcmd | 2 | 1 Sampler | 6 | C1 | A#6 | A#6 | 118126 | 8287 |
| mcmd | endless piracy crack intro.mcmd | 2 | 6 Sampler | 84 | C1 | C1 | C2 | 4144 | 4144 |
| mcmd | endless piracy crack intro.mcmd | 2 | 22 Sampler | 112 | C1 | C1 | C1 | 4144 | 4144 |
| mcmd | endless piracy crack intro.mcmd | 2 | 9 Sampler | 72 | G1 | A#1 | C2 | 14779 | 14779 |
| mcmd | endless piracy crack intro.mcmd | 2 | 7 Sampler | 48 | C2 | C2 | C2 | - | - |
| mcmd | endless piracy crack intro.mcmd | 2 | 13 Sampler | 28 | C1 | D#3 | A#3 | 19705 | 19705 |
| mcmd | endless piracy crack intro.mcmd | 2 | 8 Sampler | 1 | C2 | C2 | C2 | 8287 | 8287 |
| mcmd | endless piracy crack intro.mcmd | 2 | 23 Sampler | 49 | C1 | C1 | C2 | 4144 | 4144 |
| mcmd | endless piracy crack intro.mcmd | 2 | 4 Sampler | 63 | C3 | C3 | C3 | 16574 | 16574 |
| mike-davies | None | not measured: no song file |||||||| 
| aprosys | cliffs.aps | 2 | 1 UADEEditableSynth | 1407 | D1 | A1 | C4 | - | - |
| aprosys | cliffs.aps | 2 | 2 UADEEditableSynth | 224 | C3 | C3 | C3 | - | - |
| aprosys | cliffs.aps | 2 | 4 UADEEditableSynth | 50 | B1 | B2 | F3 | - | - |

Forgotten Worlds and LME cells name no instrument, so their whole-song median counts (D-3, D#2).

## No sampled instrument in the measured song (typing octave and whole-song median only)

- ad-lib AdPlug oct 4 med G3 ['OPL3']
- ahx AHX oct 3 med B2 ['HivelySynth']
- aprosys MOD oct 2 med A1 ['UADEEditableSynth']
- ay-amadeus AY oct 4 med None []
- ay-emul AY oct 4 med E6 ['AyletSynth']
- beathoven-synthesizer MOD oct 2 med E2 ['None']
- behringer-td-3 XM oct 4 med F2 ['TB303']
- ben-daglish MOD oct 2 med None []
- ben-daglish-sid MOD oct 2 med D#2 ['Synth']
- bugmon MOD oct 2 med A#3 ['SidMon1Synth']
- cheesecutter SID oct 4 med A2 ['C64SID']
- chiptracker KRIS oct 2 med None []
- chuck-biscuits KRIS oct 2 med None []
- david-hanney MOD oct 2 med E2 ['Sampler']
- david-whittaker MOD oct 2 med B2 ['DavidWhittakerSynth']
- desire MOD oct 2 med F#1 ['None', 'UADEEditableSynth']
- devilbox XM oct 4 med C#3 ['TB303', 'TR909']
- digital-mugician MOD oct 2 med A2 ['DigMugSynth']
- digital-mugician-2 MOD oct 2 med A2 ['DigMugSynth']
- earache MOD oct 2 med D#2 ['None', 'Sampler']
- euphony EUP oct 2 med B3 ['EupminiSynth']
- follin-player-ii MOD oct 2 med F2 ['None']
- forgotten-worlds MOD oct 2 med D3 ['None']
- furnace XM oct 4 med A#3 ['FurnaceTIA']
- future-composer-1.3 FC oct 2 med A3 ['FCSynth']
- future-player FuturePlayer oct 2 med G#2 ['FuturePlayerSynth']
- gbs GBS oct 4 med None []
- gluemon MOD oct 2 med A#0 ['None']
- goat-tracker-ultra XM oct 4 med None []
- gym GYM oct 4 med None []
- hes HES oct 4 med None []
- hippel-7v MOD oct 2 med C#3 ['TFMXSynth']
- hippel-coso MOD oct 2 med G2 ['HippelCoSoSynth', 'None']
- hippel-st MOD oct 2 med A#4 ['HippelStSynth']
- hippel-st-coso MOD oct 2 med G3 ['HippelStSynth']
- hivelytracker HVL oct 3 med C3 ['HivelySynth', 'None']
- howie-davies MOD oct 2 med G2 ['Sampler']
- instereo!-2.0 IS20 oct 2 med E2 ['InStereo2Synth']
- ixs IXS oct 2 med C5 ['IxalanceSynth']
- janko-mrsic-flogel MOD oct 2 med G2 ['Sampler']
- jason-page-old MOD oct 2 med C3 ['None', 'SteveTurnerSynth']
- jaytrax JXS oct 2 med C3 ['JxsSynth']
- ken-silverman-kdm KDM oct 2 med F#3 ['None']
- klystrack KT oct 4 med None []
- kss KSS oct 4 med None []
- leggless-music-editor MOD oct 2 med D#2 ['None']
- major-tom MOD oct 2 med G2 ['UADEEditableSynth']
- maniacs-of-noise MOD oct 2 med F1 ['Sampler']
- maximum-effect MOD oct 2 med E2 ['Sampler']
- mdx MDX oct 4 med C#3 ['FurnaceOPM']
- midi XM oct 4 med C2 ['FluidSynth']
- multimedia-sound MOD oct 2 med F3 ['UADEEditableSynth']
- music-maker-4v MusicMaker oct 2 med D#2 ['Sampler']
- musicmaker-v8 MusicMaker oct 2 med C3 ['Sampler']
- nintendo-sound-format NSF oct 4 med None []
- noisetrekker ProTrekkr oct 2 med C#3 ['ProTrekkrSynth']
- noisetrekker-2 ProTrekkr oct 2 med A3 ['ProTrekkrSynth']
- nsf ASAP oct 4 med None []
- nsfe NSF oct 4 med None []
- organya Organya oct 4 med C4 ['None']
- paul-shields MOD oct 2 med F#2 ['Synth']
- peter-verswyvelen MOD oct 2 med D2 ['None', 'Sampler']
- pierre-adane-packer MOD oct 2 med G2 ['Sampler']
- pmd PiyoPiyo oct 4 med B1 ['PiyoPiyoSynth']
- pretracker PreTracker oct 2 med F3 ['PreTrackerSynth']
- professional-sound-artists MOD oct 2 med A2 ['None', 'Sampler']
- protrekkr ProTrekkr oct 2 med E4 ['ProTrekkrSynth']
- protrekkr-2 ProTrekkr oct 2 med B4 ['None', 'ProTrekkrSynth']
- psycle Psycle oct 2 med D#4 ['CpsycleSynth']
- rob-hubbard MOD oct 2 med D#2 ['RobHubbardSynth']
- ron-klaren RK oct 2 med F#2 ['RonKlarenWasmSynth']
- s98 S98 oct 4 med None []
- sap ASAP oct 4 med A#6 ['AsapSynth']
- sawteeth SAW oct 2 med D#5 ['SawteethSynth']
- sc68 MOD oct 2 med None []
- sean-connolly MOD oct 2 med C2 ['None', 'Sampler']
- sean-conran MOD oct 2 med G#3 ['Sampler']
- sid SID oct 4 med A#4 ['C64SID']
- sid-factory-2 SID oct 4 med F#2 ['None', 'SF2Synth']
- sid-wizard SID oct 4 med E4 ['C64SID']
- sidmon-1 MOD oct 2 med F3 ['SidMon1Synth']
- sidmon-2 SIDMON2 oct 2 med E5 ['SidMonSynth']
- silmarils MOD oct 2 med G#2 ['None']
- sndh SNDH oct 4 med None []
- sound-images MOD oct 2 med G2 ['None', 'UADEEditableSynth']
- sound-programming-language MOD oct 2 med C#2 ['None', 'Sampler']
- spc SPC oct 4 med None []
- special-fx MOD oct 2 med C2 ['UADEEditableSynth']
- special-fx-st MOD oct 2 med G3 ['None']
- speedy-a1-system MOD oct 2 med B2 ['Sampler']
- startrekker-am MOD oct 2 med C3 ['StartrekkerAMSynth']
- steve-turner MOD oct 2 med C3 ['SteveTurnerSynth']
- studio-pixel---piyopiyo PiyoPiyo oct 4 med B1 ['PiyoPiyoSynth']
- suntronic MOD oct 2 med A#2 ['SunTronicSynth']
- sunvox XM oct 4 med None []
- synth-dream MOD oct 2 med B2 ['None', 'Sampler']
- synth-pack MOD oct 2 med A1 ['None']
- tfm-music-maker TFM oct 4 med C5 ['None', 'TFMSynth']
- tfmx TFMX oct 2 med C4 ['TFMXSynth']
- tomy-tracker MOD oct 2 med G#2 ['Sampler']
- tunefish XRNS oct 4 med F#6 ['TunefishSynth']
- v2 XM oct 4 med C0 ['V2']
- vgm VGM oct 4 med None []
- wavesabre XRNS oct 4 med B4 ['WaveSabreSynth']
- ym ZXTune oct 4 med None []
- zoundmonitor ZoundMonitor oct 2 med C3 ['None', 'UADEEditableSynth']

## Not measured

- 8 Voices Demo-SongI Failed to load Demo-SongI: Cannot find module '/voices8/Voices8Edit.js' imported from '/Us
- ace-tracker tiny.am Ace Tracker (Atari Falcon) modules are not playable yet
- appetizer Drums Unsupported file format: Drums
- audio-sculpture daisy.adsc [audio-context] AudioContext not initialized — ToneEngine must be created first
- ay-strc mega mix 1.strc mega mix 1.strc: ZXAY STRC (structure) payload. The song is data for a replayer that lived
- berotracker wonderful-dream-landscapes.brt Cannot find module '/berotracker/BeRoTrackerEdit.js' imported from '/Users/spot/Code/DEViL
- darius-zendeh crash and burn.dz [audio-context] AudioContext not initialized — ToneEngine must be created first
- dave-lowe-new beneathasteelsky 02.dln [audio-context] AudioContext not initialized — ToneEngine must be created first
- deflemask Andrew_haggles.dmf DefleMask import requires Furnace WASM engine (WASM error: Failed to load FurnaceFileOps.j
- delitracker-custom skyfox2.cus [audio-context] AudioContext not initialized — ToneEngine must be created first
- digibooster the_day_after.digi [audio-context] AudioContext not initialized — ToneEngine must be created first
- famitracker kremlantis_vrc7.ftm FamiTracker import requires Furnace WASM engine (WASM error: Failed to load FurnaceFileOps
- fm-tracker fm dance.fmt Module player not available. The audio worklet failed to load.
- hippel warp (ingame 2).hip [audio-context] AudioContext not initialized — ToneEngine must be created first
- infogrames None no song file
- instereo! fantasi8.is [audio-context] AudioContext not initialized — ToneEngine must be created first
- karl-morton doink.mus doink.mus: no player for this .mus - it is not a UFO (MicroProse) or Karl Morton module, a
- medley combat.mso [audio-context] AudioContext not initialized — ToneEngine must be created first
- mike-davies None no song file
- nerdtracker-2 paivantasaaja.ned Failed to load FurnaceFileOps.js
- noiserunner howiedavies.nru [audio-context] AudioContext not initialized — ToneEngine must be created first
- octamed-mmd0 universal monsters - title.mmd0 Module player not available. The audio worklet failed to load.
- octamed-mmd1 funky nightmare.mmd1 Module player not available. The audio worklet failed to load.
- octamed-mmd3 bounty hunter - outro (remixed).mmd3 Module player not available. The audio worklet failed to load.
- oktalyzer les granges brulees.okta Module player not available. The audio worklet failed to load.
- packed-etc gift of gods.p40a [audio-context] AudioContext not initialized — ToneEngine must be created first
- paul-robotham mdtest.ssd Unsupported file format: mdtest.ssd
- paul-summers everton_fc_-_jingles.snk [audio-context] AudioContext not initialized — ToneEngine must be created first
- piston-collage obj1263-1.ptcop require is not defined
- piston-collage-protected obj0983-1.pttune require is not defined
- pokeynoise pn.zybex [audio-context] AudioContext not initialized — ToneEngine must be created first
- pollytracker polly rock.mod [audio-context] AudioContext not initialized — ToneEngine must be created first
- pt3 brightentayle_-_Penguin_Adventure_Forest_Path__2014___3BM_OpenAir_2014__7_.pt3 Cannot find module '/pt3/Pt3Edit.js' imported from '/Users/spot/Code/DEViLBOX/src/engine/p
- quartet-psg time machine.sqt [audio-context] AudioContext not initialized — ToneEngine must be created first
- riff-raff Standard.header Unsupported file format: Standard.header
- rob-hubbard-st battleships.rho [audio-context] AudioContext not initialized — ToneEngine must be created first
- scumm zaktitle.scumm [audio-context] AudioContext not initialized — ToneEngine must be created first
- stonetracker hypnosphere.sps Unsupported file format: hypnosphere.sps
- syntracker curious thoughts.synmod [audio-context] AudioContext not initialized — ToneEngine must be created first
- t0ast BeRo - popcorn.t0ast Cannot find module '/t0ast/T0astEdit.js' imported from '/Users/spot/Code/DEViLBOX/src/engi
- tronic locomotion.dp [audio-context] AudioContext not initialized — ToneEngine must be created first
- tsm cust.amanzing [audio-context] AudioContext not initialized — ToneEngine must be created first
- voodoo voo8.vss [audio-context] AudioContext not initialized — ToneEngine must be created first
- voodoo-supreme silkworm.vss [audio-context] AudioContext not initialized — ToneEngine must be created first

### Measured later in the page (2026-12-24)

Most songs above failed only because the headless harness has no AudioContext or worklet. In the page on localhost, 41 songs:

- Do not open: ace-tracker, appetizer Drums, audio-sculpture daisy.adsc (needs `daisy.adsc.AS`), karl-morton doink.mus, paul-robotham mdtest.ssd, pollytracker, riff-raff Standard.header, stonetracker hypnosphere.sps (its .sps file is the sample part).
- Opened at the wrong octave before the fix, now set to 3: medley (1), delitracker-custom (2), pokeynoise (2), tsm cust.amanzing (2), voodoo voo8 (4). Checked again in the page after the fix: all five open at 3.
- Amiga formats already at 3: darius-zendeh, dave-lowe-new, digibooster, fm-tracker, hippel, instereo!, noiserunner, octamed mmd0, mmd1 and mmd3, oktalyzer, packed-etc, paul-summers, scumm, syntracker, tronic, voodoo-supreme silkworm.
- Not Amiga, opening octave and median octave of the song: ay-strc 4 and 2, berotracker 5 and 5, deflemask 4 and 4, famitracker 3 and 3, nerdtracker-2 4 and 3, pxtone 4 and 4, pt3 4 and 4, quartet-psg 4 and 4, t0ast 4 and 4, rob-hubbard-st 2 (no grid notes).
- No grid notes to compare with: darius-zendeh, delitracker-custom, pokeynoise, rob-hubbard-st.

## Opening octave after the fix

One song per directory, from keyboardOctaveCorpus.test.ts (212 tests pass).

| Song | Octave |
|---|---|
| actionamics/dynablaster.ast | 2 |
| activision-pro/gettysburg.avp | 2 |
| ad-lib/ADL/Frank Klepacki/dune ii - 00.adl | 4 |
| advanced-music-format/avoid.amf | 5 |
| ahx/aces_high.ahx | 3 |
| amc/krymini jingle 1.amc | 2 |
| amigaklang/JosSs-Cream.mod | 2 |
| anders-oland/hot.primemover_01 | 3 |
| aprosys/Petter A. Urkedal/cliffs.aps | 2 |
| art-and-magic/agony-level1.aam | 3 |
| art-of-noise/action_section.aon | 3 |
| ashley-hogg/ash.nobby the aardvark | 2 |
| ay-amadeus/aztec theme.amad | 4 |
| ay-emul/spring.emul | 4 |
| beathoven-synthesizer/beathoven_smallest.bss | 2 |
| behringer-td-3/Acid Pattern 1.seq | 4 |
| ben-daglish/motorhead-titleandingame.bd | 2 |
| ben-daglish-sid/terramex.bds | 2 |
| bp-soundmon-2/aquarivs.bp | 2 |
| bp-soundmon-3/antidust.bp3 | 2 |
| bugmon/BOOM | 3 |
| cheesecutter/abaddon-trouble.ct | 4 |
| chiptracker/chuck rock - chuckrock.mod | 2 |
| chuck-biscuits/chiptracker.cba | 2 |
| composer-667/speed fighter.667 | 5 |
| composer-669/fonetag.669 | 5 |
| composer-670-cdfm/amnesia_credits.c67 | 3 |
| core-design/dynamite dux.core | 1 |
| custommade/battle squadron hiscore.cm | 1 |
| dave-lowe/- unknown/californiagames2.dl | 2 |
| david-hanney/tearaway thomas unused.dh | 2 |
| david-whittaker/apb.dw | 2 |
| delta-music/crusaders1.dm | 3 |
| delta-music-2/anthrox_intro.dm2 | 2 |
| desire/batmanreturns.dsr | 1 |
| devilbox/303-Demo.dbx | 4 |
| digi-trakker/mayday.mdl | 3 |
| digibooster-pro/invisibility.dbm | 2 |
| digital-mugician/believe.dmu | 2 |
| digital-mugician-2/cockwise.mug | 2 |
| digital-sonix-and-chrome/David Hanlon/dragon'sbreath dbfx.dsc | 0 |
| digital-sound-studio/doxtro3.dss | 3 |
| digital-symphony/binary reality.dss | 2 |
| digital-tracker-dtm/sonic subspace.dtm | 5 |
| digital-tracker-mod/essai_18.mod | 2 |
| dirk-bialluch/tpu.timelock ingame | 3 |
| disorder-tracker-2/hyper geckoo.plm | 4 |
| dynamic-synthesizer/dns.ptc | 2 |
| earache/bladerunner.ea | 2 |
| ems/ballade.song.ems | 2 |
| euphony/Mondschein/Mondschein.eup | 3 |
| face-the-music/rock.ftm | 2 |
| farandole-composer/dark dreams.far | 4 |
| fashion-tracker/ivory tover ii.ex | 2 |
| follin-player-ii/follin_smallest.tf | 2 |
| forgotten-worlds/forgotten worlds intro.fw | 3 |
| fred-gray/blacklamp.gray | 1 |
| fredmon/bomb jack.fred | 3 |
| furnace/a2600/Balmeranda.fur | 4 |
| future-composer-1.3/adept.smod | 3 |
| future-composer-1.4/anthrox.fc | 1 |
| future-composer-bsi/newtek.bsi | 1 |
| future-player/hybris.fp | 2 |
| game-music-creator/barbarian 2 title.gmc | 2 |
| gbs/airforce delta.gbs | 4 |
| general-digimusic/breakin's chipsong.gdm | 3 |
| gluemon/gnu-song.glue | 0 |
| goat-tracker-ultra/Jammer/$3LastNight_Jammer.sng | 4 |
| graoumf-tracker-2/gimmekuh.gt2 | 4 |
| gym/level1.gym | 4 |
| hes/impossamole.hes | 4 |
| hippel-7v/ghostbattle_gameover.hip7 | 3 |
| hippel-coso/prehistoric_tale.hipc | 2 |
| hippel-st/astaroth.sog | 4 |
| hippel-st-coso/ghostbattle titletune.soc | 3 |
| his-masters-noise/the funny farm.mod | 2 |
| hivelytracker/hexplosion.hvl | 3 |
| howie-davies/blazing thunder.hd | 2 |
| iff-smus/- unknown/42/42.smus | 3 |
| images-music-system/chip5.ims | 2 |
| impulse-tracker/absm chain mod.it | 4 |
| instereo!-2.0/spaceflight.is20 | 2 |
| it/absm chain mod.it | 4 |
| ixs/andes.ixs | 5 |
| jam/analogue vibes.jam | 3 |
| jamcracker/analogue_vibes.jam | 3 |
| janko-mrsic-flogel/spacestation.jmf | 2 |
| jason-brooke/feud pal.jb | 2 |
| jason-page/jpn.fire and ice-1 | 3 |
| jason-page-old/paradroid90 long patched.jpo | 3 |
| jaytrax/doodmars - death.jxs | 3 |
| jeroen-tel/insects_in_space.jt | 2 |
| jesper-olsen/georg glaxo/JO.GeorgGlaxo title | 3 |
| ken-silverman-kdm/flysong.kdm | 3 |
| klystrack/Ocean Loader III.kt | 4 |
| kris-hatlelid/fiendish freddys - songs.kh | 3 |
| kss/gradius 2.kss | 4 |
| leggless-music-editor/the punisher gameover.lme | 2 |
| mad-tracker-2/finde somewhere to hide.mt2 | 5 |
| major-tom/pseudofever.arp | 2 |
| maniacs-of-noise/gyroscope.mon | 1 |
| mark-cooksey/grand_national-title.mc | 2 |
| mark-cooksey-old/mco.overlander | 2 |
| mark-ii/astarrsonix.mk2 | 2 |
| maximum-effect/MAX.DinosaurDetective gamedat | 2 |
| maxtrax/antmusic.mxtx | 2 |
| mcmd/- unknown/endless piracy crack intro.mcmd | 1 |
| mdx/1943kaia.mdx | 4 |
| michel-winogradoff/MIDI.Bumpy'sArcadeFantasy | 1 |
| midi/303-pattern_3.mid | 4 |
| midi-loriciel/MIDI.Entity L0 | 1 |
| mike-davies/strider.md | 2 |
| mod/a sleep so deep.mod | 2 |
| multi-tracker/anonymous in 4ce.mtm | 4 |
| multimedia-sound/bottle popper.mms | 3 |
| music-assembler/baseheads.ma | 3 |
| music-maker-4v/easystyleofmsx.mm4 | 2 |
| musicline-editor/drax.ml | 2 |
| musicmaker-v8/house2.mm8 | 3 |
| nintendo-sound-format/4neria/eve burst error - every day.nsf | 4 |
| noisetrekker/d.m.turner remix.ntk | 3 |
| noisetrekker-2/money.ntk | 3 |
| nsf/dr mario.nsf | 4 |
| nsfe/a nightmare on elm street.nsfe | 4 |
| octalyser/follow me to hell.mod | 2 |
| octamed-mmdc/Ratt/captain planet and the planeteers - 1.mmdc | 2 |
| organya/obj0640-1.org | 4 |
| paul-shields/airball-gameover.ps | 2 |
| peter-verswyvelen/Uncle Tom/zarathrusta title.pvp | 2 |
| pierre-adane-packer/Ivanhoe_ivanhoe - bonus.pap | 2 |
| pmd/obj0176-1.pmd | 4 |
| pretracker/the little things.prt | 3 |
| professional-sound-artists/test module.psa | 2 |
| protracker-iff/rew_vibr.ptm | 2 |
| protrekkr/devenirunpoulet.ptk | 4 |
| protrekkr-2/aulral.ptk | 4 |
| psm/Epic Pinball - Song 0 - Title.psm | 6 |
| psycle/8bit05.psy | 4 |
| pumatracker/liquid kids - lv1a.puma | 2 |
| quadra-composer/poison.emod | 2 |
| quartet/qpa.DemoMusic | 2 |
| quartet-st/- unknown/Acid1.4v | 2 |
| real-tracker/odyssey.rtm | 4 |
| richard-joseph/Richard Joseph/aquatic games.sng | 2 |
| rob-hubbard/budokan.rh | 2 |
| ron-klaren/astra 2.rk | 2 |
| s3m/andante.s3m | 4 |
| s98/ys2x105.s98 | 4 |
| sap/amaurote.sap | 4 |
| sawteeth/TEST-all-effects-okolaNUKE.st | 5 |
| sc68/aprentice title.sc68 | 2 |
| scott-johnston/sjs.awesome | 2 |
| scream-tracker-2/slideshow i.stm | 4 |
| screamtracker-stmik/futurebrain.stx | 4 |
| sean-connolly/surf ninjas.scn | 2 |
| sean-conran/count duckula.scr | 3 |
| sid/abaddon-starfish-test.sid | 4 |
| sid-factory-2/Driver 11 Test - Filter.sf2 | 4 |
| sid-wizard/bronkosaurus.swm | 4 |
| sidmon-1/anarchy.sid1 | 3 |
| sidmon-2/bruno_time.sid2 | 5 |
| silmarils/bostonbombclub.mok | 2 |
| sndh/2spaces/dinoride.snd | 4 |
| sonic-arranger/almighty.sa | 2 |
| sonix/games/Spot - The Computer Game!/smus.wait2 | 2 |
| sonix-music-driver/Alan_McKean_&_Mark_Riley/A-10_Tank_Killer/snx.A-10_Tank_Killer_Losing.zip | 2 |
| sonix-scores2/Blood....smus | 3 |
| sonix-smus/ACE II/ACE II.smus | 2 |
| sound-images/- unknown/warinthegulf.tw | 2 |
| sound-master/rackney'sisland 4.sm | 3 |
| sound-master-ii-v1/futureshock-level 3.smpro | 3 |
| sound-master-ii-v3/doofus 3.sm3 | 2 |
| sound-programming-language/boulderdash.spl | 2 |
| soundcontrol/north sea inferno ongame1.sc | 2 |
| soundfactory/goldrunner.psf | 2 |
| soundfx/batdance.sfx | 2 |
| soundtracker-pro-ii/noname.stp | 3 |
| spc/01 - main theme.spc | 4 |
| special-fx/- unknown/striker ingame.jd | 2 |
| special-fx-st/- unknown/batmanthemovie.doda | 3 |
| speedy-a1-system/digital voyage.sas | 2 |
| speedy-system/pauker rap 2.ss | 2 |
| startrekker-am/amsyntdemo.mod | 3 |
| startrekker-flt8/gidion graveland.mod | 2 |
| steve-barrett/street fighter.sb | 2 |
| steve-turner/offroad.jpo | 3 |
| studio-pixel---piyopiyo/obj0176-1.pmd | 4 |
| suntronic/Lightforce | 2 |
| sunvox/last blow.sunvox | 4 |
| symphonie/pas 2 jade.symmod | 4 |
| synth-dream/sdr.monsterbusiness 1 | 2 |
| synth-pack/centerbase soft.osp | 1 |
| synthesis/space sound.syn | 0 |
| tcb-tracker/cannonfodder.tcb | 2 |
| tfm-music-maker/rainstorm.tfe | 4 |
| tfmx/mdat.hbtitle | 3 |
| the-musical-enlightenment/64 conversion.tme | 2 |
| thomas-hermann/Thomas Hermann/thm.blueangel69 | 3 |
| tomy-tracker/inconvenient intro.sg | 2 |
| tunefish/tunefish-noremorse.xrns | 4 |
| ultra-tracker/nightmare on acid.s3m | 4 |
| unic-tracker/african dreams.unic | 2 |
| v2/gamma projection.v2m | 4 |
| velvet-studio/kernel.ams | 5 |
| vgm/sparkster - continue.vgz | 4 |
| wally-beben/wicked.wb | 3 |
| wavesabre/wavesabre-globalgroove.xrns | 4 |
| xm/Organic - Lez Rok.xm | 5 |
| ym/drooling.ym | 4 |
| zoundmonitor/AJ/AJSong/AJSong | 3 |

## Open: grid names too high (period samplers), recipe per format

These keep the format default octave, because their note names cannot be trusted yet. Renaming needs an idempotent
migration of saved songs, like migrateHivelyNoteNames (src/lib/persistence/migrations/index.ts).

- DBM: DigiBoosterProParser.ts `+ 13` to `+ 1`, baseNote C3 to C4, usePeriodPlayback false; inverse `- 13` to `- 1` in
  DigiBoosterProEncoder.ts and DigiBoosterProExporter.ts.
- PTM: PTMParser.ts `pitchToNoteValue(rawNote - 12)`, createSamplerInstrument in PC mode; inverses PTMEncoder.ts, PTMExporter.ts.
- TCB Tracker: TCBTrackerParser.ts `+ 37` to `+ 1` (OpenMPT Load_tcb.cpp); inverses TCBTrackerEncoder.ts `- 37` to `- 1`,
  TCBTrackerExporter.ts `- 40` to `- 4`.
- FaceTheMusic: FaceTheMusicParser.ts `48 + noteBits` to `12 + noteBits`; FaceTheMusicEncoder.ts `- 48` to `- 12`.
- No oracle yet: soundcontrol, maxtrax, sonix, sonix-music-driver, sonix-smus, delta-music-2, protracker-iff,
  mcmd instrument 1, digital-tracker-dtm instrument 14.

## Pitch references read from the replayers (2026-12-23, w10oct)

DBM, PTM, TCB Tracker and FaceTheMusic above are renamed; saved songs migrate in
src/lib/persistence/migrations/moduleNoteNames.ts. PTM (protracker-iff) has libopenmpt as its reference.

- delta-music-2: the period table is in the module at file offset 0xae2 (third-party/nuade/players/deltamusic2/deltamusic2.c:26,
  period_at). Read in both corpus songs: byte 1 = 6848, 13 = 3424, 25 = 1712, 37 = 856, 49 = 428, 61 = 214, 73 and up = 113.
  So byte 49 is C-2 (grid 25): the parser writes the byte itself, 24 semitones too high. Bytes 73-84 all play period 113.
- (SUPERSEDED, the grid numbers of the next entry are two octaves off: see the w10oct2 section below.)
- soundcontrol: period = 0xd600 >> octave with 16 slots per octave (soundcontrol.c:14, 214-233). Octave 7 slot 0 = 428 = C-2.
  Version 3.x byte 0x70 = grid 25, before track and sample transpose. The slots are plain semitones (0xca00 = one semitone
  below 0xd600), but sc3xNoteToXm (SoundControlParser.ts) stretches ten slots over twelve semitones and drops slots 10 and 11:
  a wrong decode, not only a wrong octave. Version 4.0/5.0 counts 12 per octave (period_for_linear_note): 84 = grid 25.
- Both need a rename, the inverse encoder and a saved-song migration (add them to decodeSaved in moduleNoteNames.ts).
- Still no reference read: maxtrax, sonix, sonix-music-driver, sonix-smus, mcmd instrument 1, digital-tracker-dtm instrument 14.

## Delta Music 2 and Sound Control applied, the rest read (2026-12-23, w10oct2)

**Correction of the soundcontrol entry above.** The loop that builds the replayer's period table starts at i = 2 (soundcontrol.c,
`base >> i`, i = 2..9), so octave digit 5, not 7, holds 0xd600 >> 7 = 428. Sound Control 3.x byte 0x50 = 428 = C-2 = grid 25;
4.0 and 5.0 number 60 (byte 0x50) = grid 25. The 4.0/5.0 names in the parser were already right and did not change.

- delta-music-2: grid = byte - 24 (`dm2ByteToNote`). Bytes 1-12 (periods 6848-3616) have no grid name and show as the lowest
  note; the stored byte is kept until the note is changed. Bytes 73-84 keep their own names, though all play 113.
- soundcontrol 3.x: grid = `periodToGridNote(base[slot] >> (2 + octave))`; slots 0-11 are the twelve semitones, slot 12 (0x6b00) is
  the next C, slots 13-15 hold period 0. The ten-slot guess is gone; slots 10 and 11 show notes again.
- Saved songs: src/lib/persistence/migrations/moduleNoteNames.ts reads the module bytes in the save.
- Limits: a grid-only export (no original module) writes the lowest-note byte for the unnamed low bytes. In a song saved with the
  old Sound Control names, a typed note below the old C-1 becomes empty: the old encoder wrote byte 0 for it.

References for the others, read from the replayers. Nothing below is changed in the code.

- sonix-smus and sonix (.smus): RIGHT as they are. The event is a MIDI note number, and the grid is number - 11, so C is C.
  sonix.c `snx_synttech_period(36)` = 0xd5c8 >> 2 = 13682 with a 128-byte cycle over period * 4: 64.8 Hz = C2 = MIDI 36.
  These are not period-table formats, so "above period 113" does not show a wrong name.
- sonix-music-driver (SNX and TINY): WRONG, proven. The same synth code takes the same number (SonixMusicDriver_v1.asm lbC01EC48:
  number - 0x24, divided by 12; remainder 0 = ratio 0x8000 = C). parseSnxVoiceStream and parseTinyVoiceStream write the number
  itself into the grid, 11 semitones high: every C is shown as B. The fix: grid = number - 11 as in smusNoteToXM; the inverses in
  SonixMusicDriverEncoder.ts and in the TINY writer; the low octave for numbers below 12; the migration of saved songs.
- maxtrax: semitone WRONG, proven; octave is a choice. maxtrax.c CalcNote: log2(period) * 65536 = 654711 - (number - 45) * 5461,
  so number 45 with tune 0 = period 1016 = A. The grid writes the number itself, so A is shown as G#. The period rule gives
  number - 35 (45 = A-0) for a one-octave sample. The replayer moves to a sample one octave larger while the period is above 508,
  so the period alone does not name the octave. The MIDI rule used for SMUS gives number - 11 (45 = A-2). The missing piece is
  the owner's choice between the two, not a measurement.
- mcmd instrument 1: RIGHT as it is. mcmd.c period_at / hip_note_period: index 24 = 428, grid = index + 1. The high cell (index 82,
  3 of 6 notes) is past the 72-entry table on its own; the voice's sequence value and note transpose move it (7 bits kept). The
  cell holds the typed note, so it keeps its name.
- digital-tracker-dtm instrument 14: RIGHT as it is. The file stores octave and semitone, and Load_dtm.cpp reads
  (note >> 4) * 12 + (note & 15) + NOTE_MIN + 11; the grid shows that name in FT2 numbering (C-4 = the sample's own rate). All
  81 notes are grid note 70; the sample does not play from a period table.

- delta-music-2 opens at octave 3 now (was 2): the sampled instruments 5 and 6 of anthrox_intro.dm2 play byte 61 = note 37 = C-3
  only, 19 notes. The old 2 was the fallback for names above period 113.
