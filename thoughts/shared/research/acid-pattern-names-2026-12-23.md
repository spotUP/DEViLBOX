# Which songs are "Acid Pattern 1" to "Acid Pattern 10"? And what does acidvoice.com have that we lack?

Date: 2026-12-23. Research only; no song file, spec or manifest was changed.

## Result

- No song title is proven for any of the ten. Do not rename any of them to a song.
- Six of the ten are patterns published on acidvoice.com ("Famous TB 303 Patterns"): 1, 2, 4, 5, 6 and 7. The site numbers its patterns but gives no artist or title for any of them.
- Four (3, 8, 9, 10) match nothing on the site and nothing we hold.
- The site shows 83 sheets. 71 are not held here (this counts sheet 14, a different version of a pattern we hold). Their notes are in Table B. None can be named from the site itself; "Naming round 2" at the end names one and finds two likely ones.

## Verdict per pattern

Notation: C2 = normal octave C, `a` accent, `s` slide, `~` tie, `.` rest.

| Acid Pattern | Notes in our file | Song title | Published source |
|---|---|---|---|
| 1 | `D2 D2 F2a ~ F2a ~ D2 F2s D2 D2 F2a ~ F2a ~ D2 F2s` | UNKNOWN | PROVEN: acidvoice.com pattern 20 (id `rrr`), identical in all 16 steps |
| 2 | `A1a A2 A2 A2 A1 A2 A1a A2 A1 A2 G1 G2a G3 G2 G1a G2a` | UNKNOWN | PROVEN: acidvoice.com pattern 21 (id `sss`), identical in all 16 steps |
| 3 | `A#1a G1 ~ G1 A#1a G1 A#1a ~ A#1 A#1 ~ A#1a G1 G1 A#1a ~` | UNKNOWN | No match. Its first 8 steps equal sheet 26 (id `bedoubass`, 8 steps) exactly; steps 9 to 16 differ in 5 places, so it may be a variation (not proven) |
| 4 | `F2 ~ ~ F2 . F1 ~ F2a F2a D#2s D#1s D#2 D#3s F3 G#3a F3a` | UNKNOWN | PROVEN: acidvoice.com pattern 29 (id `zzz`), identical in all 16 steps |
| 5 | `A2as . A2 A1 . C3a A2 A1 A2s . A2 G3s . A2 C3as .` | UNKNOWN | PROVEN: acidvoice.com pattern 05 (id `13d`), identical in all 16 steps |
| 6 | `C2 ~ C2 ~ A#1 ~ ~ ~ C2 ~ ~ A#1a A#1 C2a ~ A#1a` | UNKNOWN | PROVEN: acidvoice.com pattern 02 (id `mad`), identical in all 16 steps |
| 7 | `B1as ~ C3 C3 C3 D#1 C3 C3 B2s B3 C3 C4 C3 D#3a D#2 C4a` | UNKNOWN | PROVEN: acidvoice.com pattern 04 (id `13e`), identical except that all 7 notes the sheet writes as C are one octave higher in our file |
| 8 | `D2a D2 D1 D2 D3 D2 D#2as D2 D3 D2 D1 C4as F#1 A2 A#3 G1` | UNKNOWN | No match (closest sheet 63: 9 of 16 steps differ) |
| 9 | `D#2a D#2 D#3 D#2 C#2as D#1 D#3 D#2 C#1 D#2a D#2 D#3 F#2 D#2 F#2 D#3` | UNKNOWN | No match (closest sheet 63: 9 of 16 steps differ) |
| 10 | `B2a ~ B1 A3s B2a B1 B2 A3 B1 B3 B3 A1as B3 B1 B2 A3` | UNKNOWN | No match (closest sheet 45: 10 of 16 steps differ) |

The ids `mad`, `13d`, `13e`, `rrr`, `sss`, `zzz` are the site's own file names. They are not titles and are not used as evidence for a song.

## Where the set came from

- The ten files arrived in commit `479de0b06d` (2026-01-28, "Add Behringer TD-3 pattern presets") with no source named. They already had the names "Acid Pattern 1..10" beside tracks numbered 01 to 33. The .seq header holds only "TD-3" and "1.3.7", no name.
- LIKELY: whoever made the TD-3 pack typed part of it from acidvoice.com and used "Acid Pattern N" where the site gives no name. Evidence: six Acid Patterns, plus our Da Funk, Access and Acid Tracks files, equal the site's sheets step for step. The copy direction and the pack's author are not proven. The pack's download page was not found.
- Searches for the pack's unusual titles found nothing. PresetPatch (https://www.presetpatch.com/synth/behringer-td-3): 60 of 117 names read, none ours; pages 3 and 4 not read. https://elektronauts.com/t/tb-303-patterns/1626 gives no names. The Scribd copy https://www.scribd.com/document/481239950/TB-303-famous-patterns shows no artist or track names.
- Fastest way to more: the owner's memory or download history of the TD-3 pack.

## How the sheets were read

- 83 PNG sheets (690 x 140) downloaded with the owner's permission to `/Users/spot/Desktop/DEViLBOX acidvoice patterns/`. File name = page, number, "artist and title not given", site id.
- Read by a pixel reader. Lit buttons and unlit buttons are far apart (200 or more blue pixels against fewer than 20). Every note letter fell into one of 13 shapes (12 notes and C', the high C). Every time mark was a dot (note), ring (tie) or dash (rest).
- The note list has one slot per played note, not per step. Ties and rests use no slot.
- Check of the reader: eight sheets equal TD-3 files we already held, including sheets with ties, rests, slides and accents.
- Four sheets carry marks on list slots that never play: 12, 13, 24 and 26. They are flagged in Table B. The unplayed marks may mean that the site made a mistake in the time row.
- Low C and high C (C') are separate keys on the 303 and are kept apart. Sheet 04 against Acid Pattern 7 shows that the site or the pack may have mixed them up once.

## Patterns per page

| Page | Sheets | Numbers |
|---|---|---|
| 1 | 16 | 01 to 16 |
| 2 | 16 | 17 to 32 |
| 3 | 16 | 33 to 47, 46 twice |
| 4 | 15 | 48 to 62 |
| 5 | 20 | 63 to 79, 63 twice, 67A/67B, 70A/70B |
| Total | 83 | 79 numbers |

Sheets 06 and 30 are the same pattern, so there are 82 different sheets.

## Table A: every pattern on the site

Artist and title: the site gives none for all 83. "Differing" counts steps that differ in note, octave, accent, slide, tie or rest, scaled to 16 steps, at the best rotation and transposition. Picture address: `https://www.acidvoice.com/images/patterns/<picture>`.

Compared with the 59 records in `public/data/songs/behringer-td-3/` and all sheets in `tools/acidmachine-303-patterns.json`. Our own songs in `303-own/` were not compared.

| Sheet | Page | Picture | Site id | Steps | Held here? |
|---|---|---|---|---|---|
| 1-01 | [1](https://www.acidvoice.com/tb_303_famous_patterns.php) | `pattern_303_01_ins.png` | ins | 16 | Missing. Closest: Seven Nation Acid (Part 5), 8, -1 semitones differing (per 16) |
| 1-02 | [1](https://www.acidvoice.com/tb_303_famous_patterns.php) | `pattern_303_02_mad.png` | mad | 16 | Held as `Acid Pattern 6.seq`: identical |
| 1-03 | [1](https://www.acidvoice.com/tb_303_famous_patterns.php) | `pattern_303_03_pnk.png` | pnk | 16 | Held: `Daft Punk - Da Funk.seq`, identical |
| 1-04 | [1](https://www.acidvoice.com/tb_303_famous_patterns.php) | `pattern_303_04_13e.png` | 13e | 16 | Held as `Acid Pattern 7.seq`: all 7 plain C notes one octave higher in our file, rest identical |
| 1-05 | [1](https://www.acidvoice.com/tb_303_famous_patterns.php) | `pattern_303_05_13d.png` | 13d | 16 | Held as `Acid Pattern 5.seq`: identical |
| 1-06 | [1](https://www.acidvoice.com/tb_303_famous_patterns.php) | `pattern_303_06_fat.png` | fat | 16 | Held: `Fatboy Slim - Everybody Needs A 303.seq`, 2 differing |
| 1-07 | [1](https://www.acidvoice.com/tb_303_famous_patterns.php) | `pattern_303_07_acs.png` | acs | 16 | Held: `DJ Misjah & DJ Timm - Acces.seq`, identical |
| 1-08 | [1](https://www.acidvoice.com/tb_303_famous_patterns.php) | `pattern_303_08_phu.png` | phu | 8 | Held: `Phuture ‎- Acid Traxx.seq`, identical |
| 1-09 | [1](https://www.acidvoice.com/tb_303_famous_patterns.php) | `pattern_303_09_pmp.png` | pmp | 16 | Held: `The Pump Panel - Confusion (Blade).seq`, 1 differing |
| 1-10 | [1](https://www.acidvoice.com/tb_303_famous_patterns.php) | `pattern_303_10_aph.png` | aph | 8 | Missing. Closest: Seven Nation Acid (Part 5), 10, rotated 1, -2 semitones differing (per 16) |
| 1-11 | [1](https://www.acidvoice.com/tb_303_famous_patterns.php) | `pattern_303_11_dav.png` | dav | 16 | Missing. Closest: Emmanuel Top - Turkish Bazar, 10, rotated 2, +1 semitones differing (per 16) |
| 1-12 | [1](https://www.acidvoice.com/tb_303_famous_patterns.php) | `pattern_303_12_ldn1.png` | ldn1 | 16 | Missing. Closest: Lochi - London Acid City, 9, -1 semitones differing (per 16) |
| 1-13 | [1](https://www.acidvoice.com/tb_303_famous_patterns.php) | `pattern_303_13_ldn2.png` | ldn2 | 16 | Missing. Closest: The Pump Panel - Confusion (Blade), 11, +13 semitones differing (per 16) |
| 1-14 | [1](https://www.acidvoice.com/tb_303_famous_patterns.php) | `pattern_303_14_wks.png` | wks | 16 | Other version of `Josh Wink - Higher State Of Consciousness.seq`: same note names and note lengths on every step, but 10 steps differ in octave, accent or slide |
| 1-15 | [1](https://www.acidvoice.com/tb_303_famous_patterns.php) | `pattern_303_15_hf1.png` | hf1 | 12 | Missing. Closest: Seven Nation Acid (Part 5), 12, -19 semitones differing (per 16) |
| 1-16 | [1](https://www.acidvoice.com/tb_303_famous_patterns.php) | `pattern_303_16_hf2.png` | hf2 | 12 | Missing. Closest: AM Hardfloor - Funalogue p3, 12, rotated 9 differing (per 16) |
| 2-17 | [2](https://www.acidvoice.com/tb_303_famous_patterns_2.php) | `pattern_303_rob.png` | rob | 16 | Missing. Closest: Seven Nation Acid (Part 5), 12, -8 semitones differing (per 16) |
| 2-18 | [2](https://www.acidvoice.com/tb_303_famous_patterns_2.php) | `pattern_303_liquid.png` | liquid | 16 | Missing. Closest: AM DJ Tim & Misjah - Access p1, 10, rotated 6, +9 semitones differing (per 16) |
| 2-19 | [2](https://www.acidvoice.com/tb_303_famous_patterns_2.php) | `pattern_303_www.png` | www | 16 | Missing. Closest: Lochi - London Acid City, 11, rotated 6, -7 semitones differing (per 16) |
| 2-20 | [2](https://www.acidvoice.com/tb_303_famous_patterns_2.php) | `pattern_303_rrr.png` | rrr | 16 | Held as `Acid Pattern 1.seq`: identical |
| 2-21 | [2](https://www.acidvoice.com/tb_303_famous_patterns_2.php) | `pattern_303_sss.png` | sss | 16 | Held as `Acid Pattern 2.seq`: identical |
| 2-22 | [2](https://www.acidvoice.com/tb_303_famous_patterns_2.php) | `pattern_303_geezer.png` | geezer | 16 | Missing. Closest: Seven Nation Acid (Part 5), 9, -2 semitones differing (per 16) |
| 2-23 | [2](https://www.acidvoice.com/tb_303_famous_patterns_2.php) | `pattern_303_vvv.png` | vvv | 16 | Missing. Closest: Emmanuel Top - Tone, 12, -21 semitones differing (per 16) |
| 2-24 | [2](https://www.acidvoice.com/tb_303_famous_patterns_2.php) | `pattern_303_esp.png` | esp | 16 | Missing. Closest: Armando - Downfall, 13, rotated 1, +9 semitones differing (per 16) |
| 2-25 | [2](https://www.acidvoice.com/tb_303_famous_patterns_2.php) | `pattern_303_acidhouse1.png` | acidhouse1 | 16 | Missing. Closest: The Prodigy - Weather Experience, 11, +3 semitones differing (per 16) |
| 2-26 | [2](https://www.acidvoice.com/tb_303_famous_patterns_2.php) | `pattern_303_bedoubass.png` | bedoubass | 8 | Missing. Closest: Acid Pattern 3, 5 differing (per 16) |
| 2-27 | [2](https://www.acidvoice.com/tb_303_famous_patterns_2.php) | `pattern_303_clapme.png` | clapme | 16 | Missing. Closest: Seven Nation Acid (Part 1), 11, rotated 7, +5 semitones differing (per 16) |
| 2-28 | [2](https://www.acidvoice.com/tb_303_famous_patterns_2.php) | `pattern_303_uuu.png` | uuu | 16 | Missing. Closest: Planetary Assault System - In From The Night, 11, rotated 4, +3 semitones differing (per 16) |
| 2-29 | [2](https://www.acidvoice.com/tb_303_famous_patterns_2.php) | `pattern_303_zzz.png` | zzz | 16 | Held as `Acid Pattern 4.seq`: identical |
| 2-30 | [2](https://www.acidvoice.com/tb_303_famous_patterns_2.php) | `pattern_303_ttt.png` | ttt | 16 | Held: `Fatboy Slim - Everybody Needs A 303.seq`, 2 differing |
| 2-31 | [2](https://www.acidvoice.com/tb_303_famous_patterns_2.php) | `pattern_303_yyy.png` | yyy | 8 | Missing. Closest: DJ Misjah - Keep Your Love, 10, +3 semitones differing (per 16) |
| 2-32 | [2](https://www.acidvoice.com/tb_303_famous_patterns_2.php) | `pattern_303_xxx.png` | xxx | 4 | Missing. Closest: Kai Trancid - Destructions, 10, rotated 2, +8 semitones differing (per 16) |
| 3-33 | [3](https://www.acidvoice.com/tb_303_famous_patterns_3.php) | `pattern_303_crash.png` | crash | 16 | Missing. Closest: AM New Order - Confusion p1, 9, rotated 3, +13 semitones differing (per 16) |
| 3-34 | [3](https://www.acidvoice.com/tb_303_famous_patterns_3.php) | `pattern_303_humanoid.png` | humanoid | 16 | Missing. Closest: Seven Nation Acid (Part 5), 9, -7 semitones differing (per 16) |
| 3-35 | [3](https://www.acidvoice.com/tb_303_famous_patterns_3.php) | `pattern_303_world.png` | world | 16 | Missing. Closest: AM DJ Tim & Misjah - Access p1, 8, +6 semitones differing (per 16) |
| 3-36 | [3](https://www.acidvoice.com/tb_303_famous_patterns_3.php) | `pattern_303_acidmonk.png` | acidmonk | 16 | Missing. Closest: Seven Nation Acid (Part 1), 10, rotated 4, -5 semitones differing (per 16) |
| 3-37 | [3](https://www.acidvoice.com/tb_303_famous_patterns_3.php) | `pattern_303_tbor.png` | tbor | 16 | Missing. Closest: Lochi - London Acid City, 10, rotated 15, +3 semitones differing (per 16) |
| 3-38 | [3](https://www.acidvoice.com/tb_303_famous_patterns_3.php) | `pattern_303_acidjack.png` | acidjack | 16 | Missing. Closest: Seven Nation Acid (Part 5), 11, -3 semitones differing (per 16) |
| 3-39 | [3](https://www.acidvoice.com/tb_303_famous_patterns_3.php) | `pattern_303_plastic.png` | plastic | 16 | Missing. Closest: Acid Pattern 6, 10, rotated 4, -12 semitones differing (per 16) |
| 3-40 | [3](https://www.acidvoice.com/tb_303_famous_patterns_3.php) | `pattern_303_alternative.png` | alternative | 16 | Missing. Closest: DJ Misjah - Keep Your Love, 12, -20 semitones differing (per 16) |
| 3-41 | [3](https://www.acidvoice.com/tb_303_famous_patterns_3.php) | `pattern_303_prince.png` | prince | 16 | Missing. Closest: AM DJ Tim & Misjah - Access p1, 10, rotated 4, +12 semitones differing (per 16) |
| 3-42 | [3](https://www.acidvoice.com/tb_303_famous_patterns_3.php) | `pattern_303_nitro.png` | nitro | 16 | Missing. Closest: Seven Nation Acid (Part 2), 10, rotated 6, -1 semitones differing (per 16) |
| 3-43 | [3](https://www.acidvoice.com/tb_303_famous_patterns_3.php) | `pattern_303_keep.png` | keep | 16 | Missing. Closest: Regal - Still Raving, 10, rotated 8, +12 semitones differing (per 16) |
| 3-44 | [3](https://www.acidvoice.com/tb_303_famous_patterns_3.php) | `pattern_303_croydon.png` | croydon | 16 | Missing. Closest: Emmanuel Top - Turkish Bazar, 8, -3 semitones differing (per 16) |
| 3-45 | [3](https://www.acidvoice.com/tb_303_famous_patterns_3.php) | `pattern_303_humintro.png` | humintro | 8 | Missing. Closest: AM Drax Ltd II - Amphetamine (Silent Breed Remix) (Melody) p4, 8, rotated 7, -9 semitones differing (per 16) |
| 3-46 | [3](https://www.acidvoice.com/tb_303_famous_patterns_3.php) | `pattern_303_confus01.png` | confus01 | 16 | Missing. Closest: Seven Nation Acid (Part 1), 11, rotated 14, +15 semitones differing (per 16) |
| 3-46 | [3](https://www.acidvoice.com/tb_303_famous_patterns_3.php) | `pattern_303_confus02.png` | confus02 | 16 | Missing. Closest: Seven Nation Acid (Part 1), 11, rotated 6, -2 semitones differing (per 16) |
| 3-47 | [3](https://www.acidvoice.com/tb_303_famous_patterns_3.php) | `pattern_303_liberator.png` | liberator | 16 | Missing. Closest: Seven Nation Acid (Part 5), 6, -4 semitones differing (per 16) |
| 4-48 | [4](https://www.acidvoice.com/tb_303_famous_patterns_4.php) | `pattern_303_high.png` | high | 16 | Missing. Closest: Seven Nation Acid (Part 5), 10, -5 semitones differing (per 16) |
| 4-49 | [4](https://www.acidvoice.com/tb_303_famous_patterns_4.php) | `pattern_303_rebelleyelle.png` | rebelleyelle | 16 | Missing. Closest: Seven Nation Acid (Part 1), 9, rotated 9, -3 semitones differing (per 16) |
| 4-50 | [4](https://www.acidvoice.com/tb_303_famous_patterns_4.php) | `pattern_303_jambon.png` | jambon | 16 | Missing. Closest: Acid Pattern 6, 11, -2 semitones differing (per 16) |
| 4-51 | [4](https://www.acidvoice.com/tb_303_famous_patterns_4.php) | `pattern_303_starpower.png` | starpower | 16 | Missing. Closest: Union Jack - Two Full Moons and a Trout, 11, rotated 8, -3 semitones differing (per 16) |
| 4-52 | [4](https://www.acidvoice.com/tb_303_famous_patterns_4.php) | `pattern_303_rabbitname.png` | rabbitname | 16 | Missing. Closest: Seven Nation Acid (Part 5), 7, -10 semitones differing (per 16) |
| 4-53 | [4](https://www.acidvoice.com/tb_303_famous_patterns_4.php) | `pattern_303_cosmic.png` | cosmic | 8 | Missing. Closest: Seven Nation Acid (Part 5), 4, -10 semitones differing (per 16) |
| 4-54 | [4](https://www.acidvoice.com/tb_303_famous_patterns_4.php) | `pattern_303_wherethechild.png` | wherethechild | 5 | Missing. Closest: Seven Nation Acid (Part 5), 12.8, -16 semitones differing (per 16) |
| 4-55 | [4](https://www.acidvoice.com/tb_303_famous_patterns_4.php) | `pattern_303_sauce.png` | sauce | 16 | Missing. Closest: Josh Wink - Higher State Of Consciousness, 11, rotated 10, +15 semitones differing (per 16) |
| 4-56 | [4](https://www.acidvoice.com/tb_303_famous_patterns_4.php) | `pattern_303_giveittome.png` | giveittome | 16 | Missing. Closest: Seven Nation Acid (Part 2), 12, rotated 3, -11 semitones differing (per 16) |
| 4-57 | [4](https://www.acidvoice.com/tb_303_famous_patterns_4.php) | `pattern_303_funky.png` | funky | 16 | Missing. Closest: Acid Pattern 6, 11, -2 semitones differing (per 16) |
| 4-58 | [4](https://www.acidvoice.com/tb_303_famous_patterns_4.php) | `pattern_303_lazy.png` | lazy | 16 | Missing. Closest: Seven Nation Acid (Part 1), 10, rotated 8, -1 semitones differing (per 16) |
| 4-59 | [4](https://www.acidvoice.com/tb_303_famous_patterns_4.php) | `pattern_303_moelleux.png` | moelleux | 16 | Missing. Closest: Woody McBride - The Birdman, 12, rotated 8, -2 semitones differing (per 16) |
| 4-60 | [4](https://www.acidvoice.com/tb_303_famous_patterns_4.php) | `pattern_303_acperiance1.png` | acperiance1 | 8 | Missing. Closest: AM Drax Ltd II - Amphetamine (Silent Breed Remix) (Melody) p4, 8, rotated 1, +11 semitones differing (per 16) |
| 4-61 | [4](https://www.acidvoice.com/tb_303_famous_patterns_4.php) | `pattern_303_acperiance2.png` | acperiance2 | 12 | Missing. Closest: AM Hardfloor - Funalogue p3, 8, rotated 2, -5 semitones differing (per 16) |
| 4-62 | [4](https://www.acidvoice.com/tb_303_famous_patterns_4.php) | `pattern_303_acperiance3.png` | acperiance3 | 16 | Missing. Closest: Seven Nation Acid (Part 2), 10, rotated 6, +8 semitones differing (per 16) |
| 5-63 | [5](https://www.acidvoice.com/tb_303_famous_patterns_5.php) | `pattern_303_acrid_01.png` | acrid_01 | 16 | Missing. Closest: Lochi - London Acid City, 10, rotated 13, -7 semitones differing (per 16) |
| 5-63 | [5](https://www.acidvoice.com/tb_303_famous_patterns_5.php) | `pattern_303_acrid_02.png` | acrid_02 | 16 | Missing. Closest: Emmanuel Top - Turkish Bazar, 6, rotated 1, -12 semitones differing (per 16) |
| 5-64 | [5](https://www.acidvoice.com/tb_303_famous_patterns_5.php) | `pattern_303_cirq01.png` | cirq01 | 16 | Missing. Closest: The Pump Panel - Confusion (Blade), 10, rotated 8, +7 semitones differing (per 16) |
| 5-65 | [5](https://www.acidvoice.com/tb_303_famous_patterns_5.php) | `pattern_303_cirq02.png` | cirq02 | 16 | Missing. Closest: AM DJ Tim & Misjah - Access p1, 9, rotated 8, +6 semitones differing (per 16) |
| 5-66 | [5](https://www.acidvoice.com/tb_303_famous_patterns_5.php) | `pattern_303_ego.png` | ego | 16 | Missing. Closest: Seven Nation Acid (Part 5), 10, -6 semitones differing (per 16) |
| 5-67A | [5](https://www.acidvoice.com/tb_303_famous_patterns_5.php) | `pattern_303_303_power_01_A.png` | 303_power_01_A | 16 | Missing. Closest: Seven Nation Acid (Part 5), 6, rotated 1, -5 semitones differing (per 16) |
| 5-67B | [5](https://www.acidvoice.com/tb_303_famous_patterns_5.php) | `pattern_303_303_power_01_B.png` | 303_power_01_B | 16 | Missing. Closest: Seven Nation Acid (Part 5), 6, -5 semitones differing (per 16) |
| 5-68 | [5](https://www.acidvoice.com/tb_303_famous_patterns_5.php) | `pattern_303_303_power_02.png` | 303_power_02 | 16 | Missing. Closest: Seven Nation Acid (Part 5), 9, -8 semitones differing (per 16) |
| 5-69 | [5](https://www.acidvoice.com/tb_303_famous_patterns_5.php) | `pattern_303_acid_dreamer.png` | acid_dreamer | 8 | Missing. Closest: Regal - Still Raving, 9, rotated 6, -7 semitones differing (per 16) |
| 5-70A | [5](https://www.acidvoice.com/tb_303_famous_patterns_5.php) | `pattern_303_dr_octopus_01.png` | dr_octopus_01 | 16 | Missing. Closest: AM Public Energy - Three o Three p2, 9, rotated 7 differing (per 16) |
| 5-70B | [5](https://www.acidvoice.com/tb_303_famous_patterns_5.php) | `pattern_303_dr_octopus_02.png` | dr_octopus_02 | 16 | Missing. Closest: Publlic Energy - Three O Three, 9, rotated 7, +7 semitones differing (per 16) |
| 5-71 | [5](https://www.acidvoice.com/tb_303_famous_patterns_5.php) | `pattern_303_its_not_over.png` | its_not_over | 16 | Missing. Closest: Seven Nation Acid (Part 5), 8, -25 semitones differing (per 16) |
| 5-72 | [5](https://www.acidvoice.com/tb_303_famous_patterns_5.php) | `pattern_303_acidmonk_2019.png` | acidmonk_2019 | 16 | Missing. Closest: Acid Pattern 8, 11, rotated 3, -3 semitones differing (per 16) |
| 5-73 | [5](https://www.acidvoice.com/tb_303_famous_patterns_5.php) | `pattern_303_cooper_bady.png` | cooper_bady | 16 | Missing. Closest: Seven Nation Acid (Part 5), 9, rotated 1, -10 semitones differing (per 16) |
| 5-74 | [5](https://www.acidvoice.com/tb_303_famous_patterns_5.php) | `pattern_303_acid_face.png` | acid_face | 16 | Missing. Closest: Seven Nation Acid (Part 5), 9, +4 semitones differing (per 16) |
| 5-75 | [5](https://www.acidvoice.com/tb_303_famous_patterns_5.php) | `pattern_303_club_303.png` | club_303 | 16 | Missing. Closest: Seven Nation Acid (Part 4), 9, rotated 12, +3 semitones differing (per 16) |
| 5-76 | [5](https://www.acidvoice.com/tb_303_famous_patterns_5.php) | `pattern_303_ruthless.png` | ruthless | 16 | Missing. Closest: AM New Order - Confusion p1, 11, rotated 10, +18 semitones differing (per 16) |
| 5-77 | [5](https://www.acidvoice.com/tb_303_famous_patterns_5.php) | `pattern_303_pion_pion.png` | pion_pion | 6 | Missing. Closest: Seven Nation Acid (Part 5), 10.6667, rotated 1, -27 semitones differing (per 16) |
| 5-78 | [5](https://www.acidvoice.com/tb_303_famous_patterns_5.php) | `pattern_303_greggorio.png` | greggorio | 16 | Missing. Closest: Publlic Energy - Three O Three, 11, rotated 4, +11 semitones differing (per 16) |
| 5-79 | [5](https://www.acidvoice.com/tb_303_famous_patterns_5.php) | `pattern_303_abe_duque.png` | abe_duque | 16 | Missing. Closest: The Prodigy - Weather Experience, 11, rotated 7, +6 semitones differing (per 16) |

## Table B: patterns we do not hold

Steps use the notation of `tools/acidmachine-303-patterns.json`: `U` octave up, `D` octave down, `C2` high C, `/A` accent, `/S` slide, `:1` note, `-:2` tie, `-:3` rest. Open for every row, because the site does not state them: artist, title, BPM, waveform and all knob settings.

| Sheet | Site id | Steps | Notes | Remark |
|---|---|---|---|---|
| 1-01 | ins | 16 | `A#D/A:1 -:2 A#D/A:1 -:2 A#D:1 A#:1 A#D:1 -:2 GD/A:1 A#D:1 A#D:1 A#D:1 A#/A:1 -:2 A#D:1 -:2` |  |
| 1-10 | aph | 8 | `A/AS:1 BD:1 -:2 B/AS:1 A/A:1 G#/A:1 F#D:1 BD:1` |  |
| 1-11 | dav | 16 | `BD:1 G#D:1 -:2 BD:1 BD:1 -:2 G#D:1 BD:1 -:2 -:2 BD:1 BD:1 G#D:1 BU:1 -:2 -:2` |  |
| 1-12 | ldn1 | 16 | `F#:1 -:2 -:2 -:2 F#/A:1 -:3 F#/A:1 -:2 -:2 F#:1 F#/A:1 F#D:1 F#U/A:1 -:2 F#:1 F#:1` | DOWN mark on list slot 10, but only 9 notes play |
| 1-13 | ldn2 | 16 | `F#D/A:1 -:2 -:2 F#D:1 -:3 -:3 F#D/AS:1 -:2 F#/A:1 F#/A:1 -:3 F#/A:1 -:3 F#U:1 F#U/A:1 -:2` | UP, ACCENT and SLIDE marks on list slot 9, but only 8 notes play |
| 1-14 | wks | 16 | `G/A:1 -:2 G/A:1 -:2 -:2 G/A:1 B/A:1 G/A:1 B/A:1 G/A:1 -:2 B:1 G/A:1 -:2 -:2 B/A:1` |  |
| 1-15 | hf1 | 12 | `AD/A:1 -:2 -:2 AD/S:1 DU:1 -:2 EU:1 -:2 EU:1 GU/A:1 -:2 DU:1` |  |
| 1-16 | hf2 | 12 | `AD/S:1 -:2 -:3 AD/A:1 -:2 DU:1 D#U:1 -:2 EU:1 GU/A:1 -:2 A:1` |  |
| 2-17 | rob | 16 | `C2:1 B:1 C/A:1 -:2 C:1 -:2 D/A:1 -:2 E:1 -:2 F/A:1 -:2 F:1 -:2 F/A:1 -:2` |  |
| 2-18 | liquid | 16 | `C:1 -:2 C2/A:1 -:2 C2:1 -:2 -:2 A#U:1 C:1 -:2 C:1 G/S:1 GU/S:1 C:1 A#U:1 GU:1` |  |
| 2-19 | www | 16 | `C2/A:1 C2/A:1 C/A:1 C/A:1 C2:1 CD/A:1 -:2 C2/A:1 C2:1 C/AS:1 CD:1 C2/A:1 -:2 C2:1 A#U/S:1 C2/S:1` |  |
| 2-22 | geezer | 16 | `BD:1 -:2 BD:1 -:2 BD:1 C#/A:1 D#:1 BD/A:1 BD:1 -:2 AD/S:1 AD/S:1 AU/S:1 AU/S:1 AU/S:1 AU:1` |  |
| 2-23 | vvv | 16 | `G#D/A:1 G#D/A:1 G#D/A:1 G#/S:1 G#D/S:1 G#/S:1 G#D/S:1 G#/S:1 CD/S:1 AU/A:1 AU/A:1 -:2 AD:1 AU/A:1 AU/A:1 AU/A:1` |  |
| 2-24 | esp | 16 | `D#U/A:1 F#U:1 C#U:1 F:1 C:1 FU:1 D:1 C#:1 BD/S:1 G#/S:1 A#D/S:1 B/S:1 G#D/S:1 A#D:1 G#:1 -:2` | SLIDE mark on list slot 16, but only 15 notes play |
| 2-25 | acidhouse1 | 16 | `D#/A:1 -:2 -:2 D#/A:1 -:2 -:2 C#/A:1 -:2 -:2 G#/A:1 -:2 -:2 F#/A:1 -:2 -:2 -:3` |  |
| 2-26 | bedoubass | 8 | `A#D/A:1 GD:1 -:2 GD:1 A#D/A:1 GD:1 A#D/A:1 -:2` | DOWN marks on list slots 7 and 8, but only 6 notes play |
| 2-27 | clapme | 16 | `AD:1 D:1 -:2 BD:1 BD:1 -:2 -:2 G#:1 -:2 -:2 F#:1 A#:1 -:2 B/A:1 -:2 -:2` |  |
| 2-28 | uuu | 16 | `C:1 -:2 CD/S:1 C/AS:1 C2:1 C2/A:1 C2:1 C:1 C/AS:1 C2:1 C:1 F/A:1 F/S:1 DU:1 F/A:1 F/A:1` |  |
| 2-31 | yyy | 8 | `C/A:1 C:1 CD:1 C/A:1 C2U:1 C2:1 C/A:1 CD:1` |  |
| 2-32 | xxx | 4 | `ED/S:1 E/A:1 E:1 EU/A:1` |  |
| 3-33 | crash | 16 | `D:1 -:3 E:1 E:1 E:1 D:1 -:2 AD:1 -:2 AD:1 AD:1 -:3 AD:1 -:2 GD:1 AD:1` |  |
| 3-34 | humanoid | 16 | `E:1 -:2 G:1 -:2 G:1 -:2 E:1 G:1 E:1 E:1 E:1 -:2 G:1 GD/A:1 E:1 G:1` |  |
| 3-35 | world | 16 | `D#:1 D#:1 D#:1 D#:1 A#:1 C#U:1 D#:1 -:2 D#:1 -:2 D#U:1 D#:1 -:2 G#D:1 C#/S:1 G#:1` |  |
| 3-36 | acidmonk | 16 | `E:1 A:1 E:1 -:2 EU:1 -:2 -:2 A:1 -:2 AD:1 -:2 E:1 A:1 -:2 -:2 -:2` |  |
| 3-37 | tbor | 16 | `AD/A:1 -:2 A/A:1 -:2 D/A:1 -:2 -:2 -:2 D/A:1 -:2 -:2 AD/A:1 -:2 DU/A:1 -:2 AD:1` |  |
| 3-38 | acidjack | 16 | `C/A:1 C:1 F:1 -:2 C:1 -:2 C/A:1 -:2 F:1 F:1 C:1 -:2 C2/A:1 -:2 F/A:1 -:2` |  |
| 3-39 | plastic | 16 | `C/A:1 -:2 C:1 C2/A:1 -:2 -:2 -:2 C/A:1 -:2 -:2 -:2 -:2 C2:1 -:2 C2:1 -:2` |  |
| 3-40 | alternative | 16 | `BU/A:1 -:2 FU:1 BU/A:1 C2U/S:1 BU/S:1 C2U/S:1 F:1 BD:1 A/A:1 A/A:1 -:2 B:1 B:1 BD:1 -:2` |  |
| 3-41 | prince | 16 | `GD:1 AD:1 AD:1 GD:1 GD:1 AD:1 A:1 C#U:1 GD:1 GD/S:1 AD:1 -:2 CD:1 -:2 GD:1 -:2` |  |
| 3-42 | nitro | 16 | `GD:1 GD/A:1 C/A:1 -:2 -:2 -:2 C/A:1 -:2 -:2 -:2 C/A:1 -:2 D/A:1 -:2 -:3 -:3` |  |
| 3-43 | keep | 16 | `AD:1 AD:1 A:1 A:1 FD:1 FD:1 A:1 -:2 A:1 -:3 AD:1 AD/A:1 -:2 AD:1 AD/A:1 -:2` |  |
| 3-44 | croydon | 16 | `D#:1 D#:1 D#:1 D#:1 D#:1 D#:1 D#:1 -:2 A#/A:1 -:2 G#/A:1 -:2 D#:1 D#:1 D#/A:1 D#:1` |  |
| 3-45 | humintro | 8 | `C/A:1 BD:1 B:1 -:2 BD:1 AD/S:1 BD:1 AD:1` |  |
| 3-46 | confus01 | 16 | `FU/A:1 -:2 FU/A:1 FU/AS:1 -:2 -:2 C#D/S:1 -:2 -:2 -:2 ED:1 -:2 -:2 EU:1 F#:1 -:2` |  |
| 3-46 | confus02 | 16 | `F#D/AS:1 -:2 -:2 ED/AS:1 DD/AS:1 CD:1 E:1 -:2 -:2 -:2 F#/A:1 -:2 F#/A:1 -:2 -:2 -:2` |  |
| 3-47 | liberator | 16 | `C#:1 -:2 C#:1 -:2 F:1 -:2 C#:1 F:1 C#:1 -:2 C#:1 -:2 F:1 -:2 C#:1 F/A:1` |  |
| 4-48 | high | 16 | `D:1 -:2 D:1 -:2 C2U/A:1 -:2 D:1 DD:1 C2U:1 -:2 D:1 DD:1 C/A:1 D/A:1 D/A:1 D/A:1` |  |
| 4-49 | rebelleyelle | 16 | `GD/A:1 -:2 G:1 G/A:1 -:2 G/A:1 -:2 G:1 GD/S:1 G/S:1 -:2 -:2 GD:1 G:1 -:2 GD:1` |  |
| 4-50 | jambon | 16 | `D:1 -:2 D:1 -:2 C/A:1 -:2 C/A:1 C:1 C2/A:1 -:2 C2:1 -:2 C2/A:1 C2:1 DU/A:1 DU:1` |  |
| 4-51 | starpower | 16 | `G:1 G:1 G:1 G:1 G/AS:1 -:2 D/S:1 -:2 GD/S:1 -:2 -:2 -:2 -:2 ED/A:1 -:2 G:1` |  |
| 4-52 | rabbitname | 16 | `GD:1 -:2 G:1 -:2 G:1 GD:1 -:2 G:1 G:1 -:2 G:1 -:2 GD:1 -:2 G:1 -:2` |  |
| 4-53 | cosmic | 8 | `G:1 F:1 G:1 -:2 G:1 -:2 G:1 G:1` |  |
| 4-54 | wherethechild | 5 | `C#U:1 -:2 C2:1 G:1 -:2` |  |
| 4-55 | sauce | 16 | `A:1 B:1 ED:1 -:2 C2:1 -:2 G#/A:1 -:2 ED:1 -:2 F#U:1 G#U:1 -:2 F#U:1 FU/S:1 ED:1` |  |
| 4-56 | giveittome | 16 | `C#U:1 BD:1 -:2 C:1 -:2 -:2 -:3 E:1 E:1 F:1 G#U:1 F#U:1 FU:1 F#U:1 -:2 -:2` |  |
| 4-57 | funky | 16 | `G#:1 -:2 -:2 -:2 C:1 -:2 C:1 -:2 D:1 -:2 D:1 -:2 G#D:1 -:2 -:2 -:2` |  |
| 4-58 | lazy | 16 | `AD/S:1 -:2 C:1 -:2 F/A:1 -:2 D#/A:1 -:2 F:1 -:2 -:2 -:2 D#:1 G/S:1 -:2 F:1` |  |
| 4-59 | moelleux | 16 | `D#U:1 -:2 BD:1 D#:1 D#U:1 EU/S:1 C#:1 A/S:1 FD:1 -:2 C:1 AD:1 F#D/S:1 -:2 AD:1 -:2` |  |
| 4-60 | acperiance1 | 8 | `D#D:1 -:2 C#:1 D#:1 -:2 C#:1 -:2 G#:1` |  |
| 4-61 | acperiance2 | 12 | `E:1 D:1 -:2 E:1 D:1 -:2 E:1 D:1 -:2 E:1 D:1 -:2` |  |
| 4-62 | acperiance3 | 16 | `EU/A:1 EU/A:1 EU:1 -:2 EU/A:1 -:2 EU/A:1 E/S:1 -:2 -:2 ED:1 -:2 -:2 -:2 -:2 -:2` |  |
| 5-63 | acrid_01 | 16 | `C2/A:1 -:2 C:1 C/A:1 C2/A:1 C2/A:1 -:2 C2/A:1 -:2 C2/A:1 -:2 -:2 C2/A:1 D#U:1 C2:1 C2:1` |  |
| 5-63 | acrid_02 | 16 | `C2:1 C2:1 C:1 C2:1 C2:1 C2:1 C:1 C2:1 C2:1 -:2 -:2 C:1 C2:1 C2:1 C:1 C2:1` |  |
| 5-64 | cirq01 | 16 | `D#:1 -:2 D#D:1 -:2 D#D:1 -:2 -:3 -:3 D#D:1 G#D:1 -:2 -:3 C#:1 -:2 -:3 -:3` |  |
| 5-65 | cirq02 | 16 | `D#:1 -:2 D#U:1 D#:1 -:2 D#U:1 D#/S:1 D#D:1 -:2 D#U/A:1 D#:1 D#D:1 D#U:1 -:3 D#:1 -:2` |  |
| 5-66 | ego | 16 | `F:1 -:2 -:2 -:2 FD:1 -:2 -:2 D#:1 D#:1 -:2 D#:1 -:2 D#:1 FU:1 D#:1 F:1` |  |
| 5-67A | 303_power_01_A | 16 | `D/A:1 -:2 D:1 D:1 D:1 D:1 -:2 D:1 -:2 -:2 D:1 D:1 -:2 D:1 -:2 D:1` |  |
| 5-67B | 303_power_01_B | 16 | `D/A:1 -:2 D:1 D:1 D:1 D:1 -:2 D:1 D:1 -:2 -:2 -:2 D:1 -:2 D:1 -:2` |  |
| 5-68 | 303_power_02 | 16 | `F/A:1 -:2 D:1 D:1 F:1 -:2 D:1 -:2 F:1 -:2 D:1 -:2 F:1 -:2 D:1 -:2` |  |
| 5-69 | acid_dreamer | 8 | `G:1 FU:1 G:1 G:1 FU:1 -:2 G/A:1 -:2` |  |
| 5-70A | dr_octopus_01 | 16 | `A#:1 -:2 FU:1 -:2 D#U/S:1 -:2 FU:1 -:2 -:3 -:3 -:3 -:3 -:3 -:3 -:3 -:3` |  |
| 5-70B | dr_octopus_02 | 16 | `FU/S:1 -:2 -:2 D#U:1 -:2 -:2 -:2 -:2 -:3 -:3 -:3 -:3 -:3 -:3 -:3 -:3` |  |
| 5-71 | its_not_over | 16 | `C2:1 C2/A:1 -:2 C2:1 -:2 C2/A:1 -:2 C2/S:1 A#U:1 -:2 A#U:1 -:2 A#U:1 -:2 A#U:1 -:2` |  |
| 5-72 | acidmonk_2019 | 16 | `F:1 FU:1 F:1 -:2 FU:1 -:2 F:1 FD:1 G#D:1 -:2 FD:1 FD:1 -:2 D#:1 -:2 -:2` |  |
| 5-73 | cooper_bady | 16 | `G:1 C2/S:1 -:2 -:2 C/S:1 F:1 F:1 -:2 A:1 G:1 -:2 G:1 -:2 G:1 -:2 G:1` |  |
| 5-74 | acid_face | 16 | `FD:1 -:2 F:1 G#D:1 FD:1 -:2 D#:1 -:2 FD:1 -:2 D#:1 -:2 F:1 -:2 FD:1 FD:1` |  |
| 5-75 | club_303 | 16 | `BD:1 -:2 C#:1 -:2 C#D/S:1 -:2 C#:1 BD:1 -:2 -:2 C#:1 -:2 G#D:1 -:2 -:2 -:2` |  |
| 5-76 | ruthless | 16 | `ED:1 ED:1 ED:1 ED:1 -:2 C#D:1 C#D:1 -:2 C#D/S:1 -:2 F:1 GU:1 EU:1 -:2 B:1 -:2` |  |
| 5-77 | pion_pion | 6 | `A#/S:1 C2U:1 -:2 C2/A:1 -:2 -:2` |  |
| 5-78 | greggorio | 16 | `G#D:1 -:2 FD:1 -:2 C#D:1 -:2 D#:1 -:3 CD:1 -:2 A#D:1 -:2 G#D:1 C#D:1 -:2 -:2` |  |
| 5-79 | abe_duque | 16 | `E/A:1 -:2 -:2 F/A:1 -:2 -:2 -:3 E/A:1 -:2 -:2 F/AS:1 -:2 E:1 -:3 -:3 -:3` |  |

Id hints only, not proof: 12 and 13 (`ldn1`, `ldn2`), 15, 16 and 60 to 62 (`hf`, `ace`), 43 (`keep`), 46 (`confus`) resemble names of tracks. Corrected in round 2: 15 matches Hardfloor - Funalogue and 16 is close to it; for the others no match was found.

One more pattern from another site: Fast Eddie - Acid Thunder, https://djjondent.blogspot.com/2020/04/famous-303-bassline-patterns-page-1.html: `D# ~ F#(accent) E ~ ~ G(accent) ~ ~ C(high) ~ B D ~ D# ~`. Read through a page-to-text tool; check the page again before use. BPM and knobs open.

Terms: neither site states a licence or reuse terms for its patterns. Ask before publishing copies of the sheets themselves.

## What a rename touches

- `public/data/songs/behringer-td-3/Acid Pattern N.seq`, `public/data/songs/devilbox/Acid Pattern N.dbx`, `public/data/songs/devilbox/303-alt/` (Alt) files. Inside each .dbx: metadata id and name, pattern ids `acid-pattern-N-demo-*` (rebuild from the specs).
- Specs `tools/303-demo-songs/acid-pattern-NN.json` and `tools/303-demo-songs-alt/`: file name, `name`, `id`, `source`, `title`.
- `public/data/songs/files.json`, `index.json`, `modules.json` (still names the old folder `behringer_td-3_patterns/`), `src/generated/file-manifest.json`, one note in `tools/format-state.json`.
- `tools/build-acidmachine-303.ts` line 46 reads its header from `Acid Pattern 1.seq`.
- Tests: nativeExportOwnFormat, td3SaveWritesDbx, jukeboxUnnamedSaves, songsWithoutPlayer, td3SidecarDrop, acidmachine303Songs, keyboardOctaveCorpus, openSongBranches, td3ImportCellsNameTheInstrument, td3SidecarDbiRoundTrip, loadPatternsShowsTd3Flags; a comment in spaceEchoReverbOnlyWhenHeard.
- DJ playlists store `fileName` (`src/stores/useDJPlaylistStore.ts`), so old entries would break. Shared links were not checked.

## Not checked

The site's x0xb0x sheets, MIDI files and audio previews (no permission asked); shared links; `303-own/` songs.

## Naming round 2 (2026-12-23, evening)

### Result

- PROVEN: 1 of 71 sheets. Sheet 1-15 is Hardfloor - Funalogue, part 1.
- LIKELY: 2 of 71. Sheet 1-16 is close to Funalogue part 2; sheet 1-14 is close to Josh Wink - Higher State Of Consciousness.
- NONE: 68 of 71, and all ten of our Acid Patterns.
- The two Funalogue names were already in the project (`tools/acidmachine-303-patterns.json`). The first round missed them because it read a slide into the same note as a new note. On a 303 that is one held note, the same as a tie. This round treats both the same. Tables A and B above keep the first round's numbers.

### Method

Each sheet was compared with 93 named or numbered patterns (59 TD-3 records, 26 parts in the acidmachine file, 8 typed from the djjondent page), at every start step and every transposition, and also with octaves ignored. Shorter patterns were repeated to equal length. acidmachine.de and djjondent may share one origin, so their agreement is not two independent proofs.

"Differing" in a NONE row counts steps, scaled to 16, where a note start or its pitch differs at the best start step and transposition. Accent, slide and tie against rest are not in that number. Sheets 2-31 and 2-32 hold one note name only; with octaves ignored they equal Emmanuel Top - Tone and Boston 168 - Acid Morning, as any such pattern would, so they stay NONE.

### Table C: grade per sheet

| Sheet | Grade | Artist | Title | Source | Differing steps |
|---|---|---|---|---|---|
| 1-01 ins | NONE |  |  |  | closest named: Seven Nation Acid (Part 5), 5 of 16 |
| 1-10 aph | NONE |  |  |  | closest named: DJ Tim & Misjah - Access part 1, 10 of 16 |
| 1-11 dav | NONE |  |  |  | closest named: Josh Wink - Higher State of Consciousness part 1, 7 of 16 |
| 1-12 ldn1 | NONE |  |  |  | closest named: Lochi - London Acid City, 6 of 16 |
| 1-13 ldn2 | NONE |  |  |  | closest named: Public Energy - Three o Three part 2, 6 of 16 |
| 1-14 wks | LIKELY | Josh Wink | Higher State Of Consciousness | https://djjondent.blogspot.com/2020/04/famous-303-bassline-patterns-page-1.html | step 2 (sheet: tie; published: G one octave up) and the accent on step 12. The acidmachine.de version has the same notes but no accents |
| 1-15 hf1 | PROVEN | Hardfloor | Funalogue (part 1 of 4) | https://acidmachine.de/patterns/funalogue-35 and https://djjondent.blogspot.com/2020/04/famous-303-bassline-patterns-page-1.html | none of 12; accents and slides equal too |
| 1-16 hf2 | LIKELY | Hardfloor | Funalogue (part 2 of 4) | https://acidmachine.de/patterns/funalogue-35 and https://djjondent.blogspot.com/2020/04/famous-303-bassline-patterns-page-1.html | steps 1, 2, 3 of 12. Sheet: low A (slide), tie, rest. Published: rest, rest, A two octaves up with accent. Steps 4 to 12 equal |
| 2-17 rob | NONE |  |  |  | closest named: Cut & Paste - Forget it part 2, 6 of 16 |
| 2-18 liquid | NONE |  |  |  | closest named: DJ Misjah & DJ Timm - Acces, 8 of 16 |
| 2-19 www | NONE |  |  |  | closest named: Union Jack - Two Full Moons and a Trout, 7 of 16 |
| 2-22 geezer | NONE |  |  |  | closest named: Seven Nation Acid (Part 1), 6 of 16 |
| 2-23 vvv | NONE |  |  |  | closest named: Boston 168 - Acid Morning part 1, 9 of 16 |
| 2-24 esp | NONE |  |  |  | closest named: Cut & Paste - Forget it part 2, 12 of 16 |
| 2-25 acidhouse1 | NONE |  |  |  | closest named: Seven Nation Acid (Part 4), 4 of 16 |
| 2-26 bedoubass | NONE |  |  |  | closest named: DJ Misjah & DJ Timm - Acces, 7 of 16 |
| 2-27 clapme | NONE |  |  |  | closest named: Seven Nation Acid (Part 4), 7 of 16 |
| 2-28 uuu | NONE |  |  |  | closest named: DJ Tim & Misjah - Access part 1, 9 of 16 |
| 2-31 yyy | NONE |  |  |  | closest named: DJ Tim & Misjah - Access part 1, 8 of 16 |
| 2-32 xxx | NONE |  |  |  | closest named: Boston 168 - Acid Morning part 1, 6 of 16 |
| 3-33 crash | NONE |  |  |  | closest named: Lochi - London Acid City, 8 of 16 |
| 3-34 humanoid | NONE |  |  |  | closest named: Seven Nation Acid (Part 5), 7 of 16 |
| 3-35 world | NONE |  |  |  | closest named: DJ Tim & Misjah - Access part 1, 8 of 16 |
| 3-36 acidmonk | NONE |  |  |  | closest named: Seven Nation Acid (Part 1), 6 of 16 |
| 3-37 tbor | NONE |  |  |  | closest named: Seven Nation Acid (Part 2), 6 of 16 |
| 3-38 acidjack | NONE |  |  |  | closest named: Seven Nation Acid (Part 5), 6 of 16 |
| 3-39 plastic | NONE |  |  |  | closest named: Public Energy - Three o Three part 1, 5 of 16 |
| 3-40 alternative | NONE |  |  |  | closest named: Union Jack - Two Full Moons and a Trout, 10 of 16 |
| 3-41 prince | NONE |  |  |  | closest named: Regal - Still Raving, 8 of 16 |
| 3-42 nitro | NONE |  |  |  | closest named: Seven Nation Acid (Part 2), 5 of 16 |
| 3-43 keep | NONE |  |  |  | closest named: DJ Misjah & DJ Timm - Acces, 6 of 16 |
| 3-44 croydon | NONE |  |  |  | closest named: DJ Tim & Misjah - Access part 1, 6 of 16 |
| 3-45 humintro | NONE |  |  |  | closest named: Drax Ltd II - Amphetamine (Silent Breed Remix) (Melody) part 1, 8 of 16 |
| 3-46 confus01 | NONE |  |  |  | closest named: Seven Nation Acid (Part 2), 6 of 16 |
| 3-46 confus02 | NONE |  |  |  | closest named: Seven Nation Acid (Part 2), 6 of 16 |
| 3-47 liberator | NONE |  |  |  | closest named: Seven Nation Acid (Part 5), 4 of 16 |
| 4-48 high | NONE |  |  |  | closest named: Lochi - London Acid City, 6 of 16 |
| 4-49 rebelleyelle | NONE |  |  |  | closest named: DJ Misjah - Keep Your Love, 7 of 16 |
| 4-50 jambon | NONE |  |  |  | closest named: Eurythmics - Sweet Dreams 1, 7 of 16 |
| 4-51 starpower | NONE |  |  |  | closest named: Public Energy - Three o Three part 1, 7 of 16 |
| 4-52 rabbitname | NONE |  |  |  | closest named: Public Energy - Three o Three part 2, 4 of 16 |
| 4-53 cosmic | NONE |  |  |  | closest named: Seven Nation Acid (Part 5), 4 of 16 |
| 4-54 wherethechild | NONE |  |  |  | closest named: Emanuel Top - Rubicon, 7 of 16 |
| 4-55 sauce | NONE |  |  |  | closest named: Seven Nation Acid (Part 1), 9 of 16 |
| 4-56 giveittome | NONE |  |  |  | closest named: Cut & Paste - Forget it part 2, 9 of 16 |
| 4-57 funky | NONE |  |  |  | closest named: Cut & Paste - Forget it part 2, 5 of 16 |
| 4-58 lazy | NONE |  |  |  | closest named: Seven Nation Acid (Part 4), 6 of 16 |
| 4-59 moelleux | NONE |  |  |  | closest named: Cut & Paste - Forget it part 2, 9 of 16 |
| 4-60 acperiance1 | NONE |  |  |  | closest named: DJ Misjah & DJ Timm - Acces, 7 of 16 |
| 4-61 acperiance2 | NONE |  |  |  | closest named: Hardfloor - Funalogue part 3, 6.67 of 16 |
| 4-62 acperiance3 | NONE |  |  |  | closest named: Seven Nation Acid (Part 2), 6 of 16 |
| 5-63 acrid_01 | NONE |  |  |  | closest named: DJ Misjah & DJ Timm - Acces, 6 of 16 |
| 5-63 acrid_02 | NONE |  |  |  | closest named: Emmanuel Top - Turkish Bazar part 1, 6 of 16 |
| 5-64 cirq01 | NONE |  |  |  | closest named: Seven Nation Acid (Part 2), 5 of 16 |
| 5-65 cirq02 | NONE |  |  |  | closest named: Lochi - London Acid City, 6 of 16 |
| 5-66 ego | NONE |  |  |  | closest named: DJ Tim & Misjah - Access part 1, 7 of 16 |
| 5-67A 303_power_01_A | NONE |  |  |  | closest named: DJ Misjah & DJ Timm - Acces, 4 of 16 |
| 5-67B 303_power_01_B | NONE |  |  |  | closest named: DJ Tim & Misjah - Access part 1, 4 of 16 |
| 5-68 303_power_02 | NONE |  |  |  | closest named: Seven Nation Acid (Part 5), 5 of 16 |
| 5-69 acid_dreamer | NONE |  |  |  | closest named: Seven Nation Acid (Part 5), 6 of 16 |
| 5-70A dr_octopus_01 | NONE |  |  |  | closest named: Seven Nation Acid (Part 2), 4 of 16 |
| 5-70B dr_octopus_02 | NONE |  |  |  | closest named: Seven Nation Acid (Part 2), 2 of 16 |
| 5-71 its_not_over | NONE |  |  |  | closest named: Public Energy - Three o Three part 1, 6 of 16 |
| 5-72 acidmonk_2019 | NONE |  |  |  | closest named: Charanjit Singh - Teen Ragas to a Disco Beat, 8 of 16 |
| 5-73 cooper_bady | NONE |  |  |  | closest named: DJ Tim & Misjah - Access part 1, 7 of 16 |
| 5-74 acid_face | NONE |  |  |  | closest named: Seven Nation Acid (Part 5), 6 of 16 |
| 5-75 club_303 | NONE |  |  |  | closest named: Seven Nation Acid (Part 4), 5 of 16 |
| 5-76 ruthless | NONE |  |  |  | closest named: New Order - Confusion part 1, 8 of 16 |
| 5-77 pion_pion | NONE |  |  |  | closest named: Hardfloor - Funalogue part 3, 6 of 16 |
| 5-78 greggorio | NONE |  |  |  | closest named: Woody McBride - The Birdman, 6 of 16 |
| 5-79 abe_duque | NONE |  |  |  | closest named: Seven Nation Acid (Part 4), 4 of 16 |
| Acid Pattern 1 | NONE |  |  |  | closest named: DJ Tim & Misjah - Access part 1, 8 of 16 |
| Acid Pattern 2 | NONE |  |  |  | closest named: Boston 168 - Acid Morning part 1, 7 of 16 |
| Acid Pattern 3 | NONE |  |  |  | closest named: DJ Misjah & DJ Timm - Acces, 6 of 16 |
| Acid Pattern 4 | NONE |  |  |  | closest named: DJ Tim & Misjah - Access part 1, 9 of 16 |
| Acid Pattern 5 | NONE |  |  |  | closest named: DJ Misjah & DJ Timm - Acces, 7 of 16 |
| Acid Pattern 6 | NONE |  |  |  | closest named: Seven Nation Acid (Part 1), 6 of 16 |
| Acid Pattern 7 | NONE |  |  |  | closest named: Emmanuel Top - Tone part 1, 8 of 16 |
| Acid Pattern 8 | NONE |  |  |  | closest named: Boston 168 - Acid Morning part 1, 9 of 16 |
| Acid Pattern 9 | NONE |  |  |  | closest named: Emmanuel Top - Tone part 1, 6 of 16 |
| Acid Pattern 10 | NONE |  |  |  | closest named: Lochi - London Acid City, 9 of 16 |

### Sources read in this round

- PresetPatch TD-3 pages 3 and 4: 57 names. No name of a classic acid track; two name other songs (`Under_Me_Sleng_Teng.seq`, `canttouchthis(mcHammer_cover).seq`). Notes are only in the files.
- acidmachine.de: the list shows 15 entries, all held here. Its "26" equals the number of parts in our file.
- x0xb0x pattern lists: none with track names found by search. The acidvoice MIDI page numbers its four files and names none.
- No note data on the page: Elektronauts threads 9797 and 30939, the KVR thread, GearNews "famous 303 basslines", Syntorial Acperience, Acid Tabs page 1 (own numbered patterns), 303patterns.com, the DP-303 page, Synthstrom forum, two papers by D. Davis (Cambridge, TENOR 2019). The Cambridge paper also says that acidvoice.com numbers its patterns and gives no titles.
- Not readable: D16 forum thread t=8 (forum disabled), Gearspace 1425981 (HTTP 403), both Scribd copies (text cut off, login needed). Books quoted online: nothing found by search.

### Files that would need a download

| File | Source | Size | Why |
|---|---|---|---|
| `TB-303/SONGS/ACID.XML` | https://github.com/weavermedia/deluge-synths | 56,503 bytes | "12 famous acid lines"; the readme does not name them, so titles may be missing |
| Famous TB-303 Patterns Source (47 patterns) | https://www.scribd.com/document/481240011/Famous-TB-303-Patterns-Source | not shown, login needed | may carry titles |
| Famous TB-303 Patterns (5 pages) | https://www.scribd.com/doc/297007696/Famous-TB-303-Patterns | not shown, login needed | may carry titles |

The D16 thread has a Wayback copy the tool cannot open. The owner can open it in a browser: http://web.archive.org/web/20251231051103/https://d16.pl/forum/viewtopic.php?t=8
