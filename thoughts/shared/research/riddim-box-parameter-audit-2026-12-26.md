# Riddim box parameter audit — 2026-12-26

Subject: Teenage Engineering EP-40 "riddim" (panel text: "RIDDIM SUPERTONE, ORIGINAL LAYERING MACHINE") and its
microphone EP-2350 "ting". Confirmed as the unit the owner means: press release of 4 November 2025 [PRESS].
This is a study of a closed commercial device from public pages. There is no upstream source, so the template's
"upstream line" column is a source link and the DEViLBOX columns are replaced by "Up Rough Ting plan". The port
audit for our own instrument (config key, editor control, drawn-front control, MIDI route per row) is written by the
build agent from the design page, thoughts/shared/design/up-rough-ting/design-2026-12-26.md.

Nothing of the maker is copied into this repository: no firmware, no samples, no artwork, no logo. Two pictures
(the guide's front drawing and one shop photo) were looked at once to read the labels printed on the front, then
deleted. No firmware, sample pack or configuration file was downloaded.

Rule of this file: a cell says "unknown" when no public text or panel label settles it. Nothing is guessed.

## Sources

| Key | What | Link |
|-----|------|------|
| G | Guide, index | https://teenage.engineering/guides/ep-40 |
| HW | Guide, hardware overview (front drawing looked at) | https://teenage.engineering/guides/ep-40/hardware-overview |
| SC | Guide, screen | https://teenage.engineering/guides/ep-40/screen |
| BC | Guide, buttons and combos | https://teenage.engineering/guides/ep-40/buttons-and-combos |
| W | Guide, workflow | https://teenage.engineering/guides/ep-40/workflow |
| M | Guide, modes | https://teenage.engineering/guides/ep-40/modes |
| PR | Guide, play and record | https://teenage.engineering/guides/ep-40/play-and-record |
| F | Guide, functions | https://teenage.engineering/guides/ep-40/functions |
| FX | Guide, effects | https://teenage.engineering/guides/ep-40/effects |
| S | Guide, system | https://teenage.engineering/guides/ep-40/system |
| TS | Guide, technical specifications | https://teenage.engineering/guides/ep-40/tech-specs |
| WN | Guide, what's new (OS 2.5) | https://teenage.engineering/guides/ep-40/whats-new |
| ST | Shop page (text and one photo of the front) | https://teenage.engineering/store/ep-40 |
| P | Product page | https://teenage.engineering/products/ep-40 |
| PRESS | Press release, 4 November 2025 | https://teenage.engineering/_img/690a0c525186250430ed3b2a_original.pdf |
| T | Guide, EP-2350 ting | https://teenage.engineering/guides/ep-2350/ting |
| AD | Adafruit, hacking the EP-2350 ting, pinout | https://learn.adafruit.com/hacking-the-teenage-engineering-ep-2350-ting/pinout |
| CS | Third-party cheat sheet (condensed from the guide; licence not stated) | https://dbroesch.github.io/cheat-sheets/ep40-cheatsheet.pdf |
| MR | MusicRadar review | https://www.musicradar.com/music-tech/samplers/teenage-engineering-ep-40-riddim-and-ep-2350-ting-review |
| AW | AltWire review | https://altwire.net/teenage-engineering-ep-40-review/ |
| DS | Dubspot review | https://blog.dubspot.com/teenage-engineering-ep-40-riddim-review |

Not found: any SysEx, file-format or reverse-engineering project for the EP-40, and any teardown of it. For the
ting, [AD] documents the board and says the stock firmware is a customised MicroPython build on an RP2350A; its
licence terms were not on the page read. Search was not exhaustive (three searches); "not found" is not "does not exist".

## What the device is

A sampler and sequencer with a small subtractive synth ("supertone"), made for reggae, dub and dancehall [G][PRESS].
It evolved from the EP-133 K.O. II and the EP-1320 medieval [PRESS]. Four groups (panel: drums, bass, melodic, SFX
pictures) of 12 pads each, one effect at a time from seven, twelve punch-in effects, one fader with twelve
assignments, two knobs X and Y whose meaning follows the mode, a master compressor with a note-triggered duck.
12 stereo or 16 mono voices, 46.875 kHz 16 bit, 128 MB, 999 sound slots, 9 projects [ST][S][BC][W].
The ting is a hand microphone with its own effect chain, four presets, four samples, a squeeze handle and a motion
sensor; it plugs into the box's line input or any sound system [PRESS][T].

Result: 104 rows (1 to 100 plus 40a to 40d). Known 82, partly known 14, unknown 8 (counted from the Status column below).

Rebuild column: "exact" = behaviour fully stated; "own law" = the control and its purpose are known, the sound law
(curve, algorithm, range) is not, so ours is our own design; "own" = nothing usable is known, ours is new.

## A. Front panel of the box

| # | Control (panel name) | Kind | Source | What is known | Unknown | Status | Up Rough Ting plan |
|---|----------------------|------|--------|---------------|---------|--------|--------------------|
| 1 | Group buttons, four (pictures: drum, bass guitar, keys, disc) | button | HW, BC, MR | select group A to D; each group 12 sounds and 99 patterns; MusicRadar names them Drums, Bass, Melodic, SFX | | known | four groups, own names and marks |
| 2 | Pads, twelve (number pad: 7 8 9 / 4 5 6 / 1 2 3 / dot 0 ENTER) | pad | HW, BC, ST | play sounds; number entry; pressure sensitive | pressure curve | partly | pads; pressure from MIDI aftertouch or a held control |
| 3 | Minus, plus | button | BC | scene and pattern change, pattern length, step and bar moves, effect choice, nudge, tempo, sound choice | | known | editor arrows where a list exists |
| 4 | SHIFT | button | HW, BC | second function of nearly every button; with a knob: fine adjustment | | known | not applicable: every function gets its own control |
| 5 | FADER button | button | HW, PR | hold with a pad: choose what the fader moves, per group | | known | fader target selector |
| 6 | Fader | fader | HW, BC, PR | group level by default; one of twelve targets (rows 41 to 52); SHIFT = fine | travel law | known | one fader per group, own law |
| 7 | Knob X (orange; labels BPM, GAIN) | knob | HW, BC | first parameter of the mode in use | | known | two macro knobs |
| 8 | Knob Y (dark; labels METRONOME, SWING) | knob | HW, BC | second parameter of the mode in use | | known | two macro knobs |
| 9 | VOLUME | knob | HW | main output level | | known | master level |
| 10 | SOUND / EDIT | button | HW, M | sound mode; with SHIFT sound edit | | known | editor pages, always visible |
| 11 | MAIN / COMMIT | button | HW, M | main mode; with SHIFT commit (copy the scene) | | known | not applicable in step one (tracker is the sequencer) |
| 12 | TEMPO / LOOP | button | HW, M, F | tempo mode; with SHIFT loop | | known | tempo from the host; loop see row 77 |
| 13 | SAMPLE / CHOP | button | HW, F | sampler; with SHIFT chop | | known | sample load in the editor |
| 14 | TIMING / CORRECT | button | HW, F | timing mode; with SHIFT timing correct | | known | host function |
| 15 | FX / OUTPUT | button | HW, FX | effect mode; held: punch-in effects; with SHIFT output (master compressor) | | known | effect section and punch-in row |
| 16 | ERASE / SYSTEM | button | HW, PR | erase; with SHIFT system settings | | known | host function |
| 17 | KEYS | button | HW, PR | plays the chosen pad over the pads in a scale | | known | host keyboard does this |
| 18 | RECORD | button | HW, PR | record arm | | known | host function |
| 19 | PLAY | button | HW, PR | start and stop | | known | host function |
| 20 | Display: three characters and 66 pictures | display | SC, ST | 66 pictures; three-character text such as LSS, SAV, RES, FDR, PTN | meaning of each picture (the map is a drawing; not read) | partly | own display, text only |
| 21 | Lights beside the pads (one per pad and group) | LED | HW | present on the drawing | exact meaning per state beyond the loop rows (row 84) | partly | pad lights |
| 22 | Speaker and microphone | built in | HW, G | small speaker; microphone for sampling | microphone data | known | not applicable (computer has both) |
| 23 | POWER switch | switch | HW | on and off | | known | not applicable |

## B. Sound of a pad (sound mode and sound edit)

| # | Control | Kind | Source | What is known | Unknown | Status | Up Rough Ting plan / rebuild |
|---|---------|------|--------|---------------|---------|--------|------------------------------|
| 24 | Sound number | value | M, BC | 1 to 999; factory ranges kicks 1-99, snares 100-199, hats 200-299, percussion 300-399, bass 400-499, melodic 500-599 (product page: FX 600-699). The factory file holds 600-628 skanks, 700-754 voice and effect sounds, 800-898 loops | | known | own sound list; exact |
| 25 | Amplitude (sound mode, X) | knob | M | level of the pad | curve | known | own law |
| 26 | Pitch (sound mode, Y) | knob | M | pitch of the pad | range, step | partly | own law |
| 27 | Play mode (edit, X) | choice | M | oneshot (mono, whole sample), key (polyphonic), legato (mono, note change keeps the place), loop (runs in time in the background; pad mutes and unmutes) | | known | exact |
| 28 | Pan (edit, Y) | knob | M, WN | left to right; constant power for mono since OS 2.5 | | known | exact |
| 29 | Trim start (X) | knob | M | start point | | known | exact |
| 30 | Trim length (Y) | knob | M | length; SHIFT+SOUND held crops the file | | known | exact |
| 31 | Envelope attack (X) | knob | M | fade in | times, curve | partly | own law |
| 32 | Envelope release (Y) | knob | M | ring on or stop at once | times, curve | partly | own law |
| 33 | Time mode (X) | choice | M, WN | BPM (stretch to tempo from the sample's own tempo), BAR (fit to a bar count), reverse | stretch algorithm ("improved, ported from EP-1320") | partly | reverse exact; stretch own |
| 34 | Sample tempo or bar count (Y) | value | M | sample BPM in BPM mode, bars in BAR mode; SAMPLE+TEMPO detects | detection method | known | own |
| 35 | MIDI channel (X) | value | M | channel of the pad, 1 to 16 | | known | host |
| 36 | Root note (Y) | value | M | root of the sample | | known | exact |
| 37 | Mute group | choice | M | pads of a group cut each other; a oneshot in the group mutes loops until the next half beat after it ends | number of groups | known | exact |
| 38 | Voices | limit | ST, AW | 12 stereo or 16 mono; then voices are stolen | stealing rule | partly | own count from the Amiga budget |

## C. Supertone synth and siren

| # | Control | Kind | Source | What is known | Unknown | Status | Up Rough Ting plan / rebuild |
|---|---------|------|--------|---------------|---------|--------|------------------------------|
| 39 | Supertone choice | choice | M, PRESS, AW | hold SOUND, press dot, pads 0 to 9: ten supertones, "synthesizers and dub sirens"; press: bass and lead presets plus three pressure-controlled sirens; AltWire: nine bass and lead plus three sirens (the counts disagree) | the names; how ten splits into synths and sirens | partly | own presets with own names |
| 40 | Supertone parameter 1 (X) and 2 (Y) | knob | M | two parameters per supertone, also reachable by holding the pad in main mode | which two belong to which supertone | unknown | all parameters visible at once |
| 40a | Parameter set | list | M | age, filter cutoff, filter resonance, unison, tone, length, sweep, LFO speed, tune | range and law of each; what "age" and "tone" do | partly | own law per name |
| 40b | Synth structure | engine | P, DS | "subtractive" | oscillator count and shapes, filter type and slope, envelopes, LFO targets, voice count | unknown | own: the Hybrid subtractive voice |
| 40c | Siren under pressure | behaviour | PRESS, AW, DS | pad pressure drives the siren; light pressure little movement, hard pressure a full wail; Dubspot: pitch and intensity swell | which parameters, depths, the siren's wave and sweep shapes | partly | own siren; behaviour kept, law own |
| 40d | Vibrato | MIDI | S | controller 1 = vibrato | depth, rate | partly | own |

## D. Fader targets (printed above the pads; hold FADER and the pad)

| # | Label (pad) | Source | What is known | Unknown | Status | Rebuild |
|---|-------------|--------|---------------|---------|--------|---------|
| 41 | LEVEL (7) | HW, PR | group level, the default | | known | exact |
| 42 | PITCH (8) | HW | label only | range; whether steps or smooth | partly | own law |
| 43 | TIME (9) | HW | label only | what it changes (length, stretch or start) | unknown | own |
| 44 | LPF (4) | HW | low pass filter | slope, resonance | known | own law |
| 45 | HPF (5) | HW | high pass filter | slope, resonance | known | own law |
| 46 | arrow FX (6) | HW, FX | send of the group to the effect ("the fader sets how much FX is applied to the current group") | | known | exact |
| 47 | ATK (1) | HW | attack | range | known | own law |
| 48 | REL (2) | HW | release | range | known | own law |
| 49 | PAN (3) | HW | pan | | known | exact |
| 50 | TUNE (dot) | HW | label only | difference from PITCH | unknown | own |
| 51 | VEL (0) | HW | label only | what velocity is applied to | unknown | own |
| 52 | MOD (ENTER) | HW | label only | what is modulated | unknown | own |
| 53 | Fader recording | PR | hold RECORD and move; erase per target or all; reset with SHIFT+FADER | resolution | known | host automation |

## E. Effects

One effect at a time from seven; each group has a send to it; the sum goes through the master compressor [FX].

| # | Control | Source | X | Y | Unknown | Status | Rebuild |
|---|---------|--------|---|---|---------|--------|---------|
| 54 | Effect choice | FX | minus and plus in FX mode: delay, reverb, distortion, chorus, filter, compressor, phaser | | | known | exact |
| 55 | Delay | FX | length (time between repeats) | feedback | tempo lock, tone in the loop, stereo | known | own law |
| 56 | Reverb | FX | length (room size) | colour (darker, brighter) | algorithm | known | own law |
| 57 | Distortion | FX | drive | colour (filters and resonates highs or lows) | curve | known | own law |
| 58 | Chorus | FX | modulation rate | feedback | depth, voices | known | own law |
| 59 | Filter | FX | cutoff (left cuts highs, right cuts lows) | resonance | slope | known | own law |
| 60 | Compressor | FX | drive | speed | ratio, curve | known | own law |
| 61 | Phaser | FX | modulation rate | feedback | stages | known | own law |
| 62 | Effect solo | FX | hold FX and press group buttons | | | known | exact |
| 63 | Punch-in effects, twelve | FX, ST, AW | hold FX and press pads; pressure sensitive; can be combined; active while held | | names and sound of all twelve (not printed on the front, not in the guide) | unknown | own set |
| 64 | Input gain (main, X) | M, FX | level of the line input | | | known | Amiga: see cost file |
| 65 | Input send (main, Y) | M, FX | input into the effect | | | known | Amiga: see cost file |
| 66 | Master compressor (SHIFT+FX) | FX | drive | speed | curve | known | own law |
| 67 | Duck ("sidechain", then plus) | FX | length of the duck | shape of the duck; source = a sound of a group, target = a group; triggered by notes, not by level | shape set | known | exact in behaviour |
| 68 | Controllers 12 and 13 | S, WN | effect X and Y by MIDI | | | known | MIDI routes |

## F. Sequencer, performance, sampling (host functions for step one; needed by the Amiga program later)

| # | Function | Source | What is known | Status |
|---|----------|--------|---------------|--------|
| 69 | Tempo | M | knob 60 to 180, typed 40 to 399 with decimals; Y = metronome level | known |
| 70 | Time signature | M | MAIN+TEMPO, per scene, X and Y | known |
| 71 | Tempo match | M | SAMPLE+TEMPO listens to the input and sets the tempo | known |
| 72 | Note interval | F, BC | 1/1, 1/2, 1/4, 1/8, 1/8T, 1/16, 1/16T, 1/32 | known |
| 73 | Swing | F | Y in timing; only for 1/8 and 1/16 | known |
| 74 | Quantise or free time | F | minus = quantise, plus = free | known |
| 75 | Note repeat, held repeat, arpeggio | F, WN | TIMING + pad; with SHIFT latched; in keys mode several pads arpeggiate in press order | known |
| 76 | Timing correct | F | quantise a pad, live quantise, shift all notes of a pad | known |
| 77 | Loop | F | SHIFT+TEMPO; X length, Y slide, tempo locked | known |
| 78 | Recording | PR | count-in or direct; overdub; pattern length to 99 bars | known |
| 79 | Step entry | PR | per step; nudge by ticks (96 per beat) or steps; SHIFT+X velocity, SHIFT+Y duration (one tick to one bar) | known |
| 80 | Resolution | TS, PR | 96 ticks per quarter note; step resolution 24 | known |
| 81 | Structure | W, M | 9 projects; 4 groups; 99 patterns per group; 99 scenes; song list of 99 positions; commit | known |
| 82 | Copy, paste, undo, erase | PR, M | SHIFT + group A new pattern, B undo, C copy, D paste; erase pad notes, pattern, scene, sound | known |
| 83 | Keys mode | PR, S, WN | octave, key, scale: 12 tone, major, minor, dorian, phrygian, lydian, mixolydian, locrian, major and minor pentatonic, blues, harmonic minor, melodic minor | known |
| 84 | Loop start-up state | PR | the mute state of every loop pad is stored with the pattern | known |
| 85 | Live state | M, S | SOUND+MAIN; chosen buttons switched off; "vinyl tempo": tempo changes move pitch | known |
| 86 | Sampling | F, S, WN | sources mic, line mono or stereo or one side, resample, USB; X level, Y threshold; hands-free; rate 26.25, 32 or 46.875 kHz; mono up to 40 s | known |
| 87 | Chop | F, WN | automatic by beat tracking, equal length, by attacks, live by pad presses; X and Y in and out points | partly (tracking method unknown) |
| 88 | System settings | S | number codes 100 to 938: MIDI clock, channel, thru, sync rates, pad velocity, scale, key, metronome, scene change time, sample rate, USB input, live-state buttons | known |
| 89 | MIDI | S | notes 36-47, 48-59, 60-71, 72-83 = groups A to D; controllers 1, 12, 13, 64; bank select reaches sounds 1 to 999 | known |

## G. Connections

| # | Jack | Source | What is known | Status |
|---|------|--------|---------------|--------|
| 90 | INPUT, 3.5 mm stereo | HW, TS | 24 bit, 96 dBA, 6.5 kOhm, gain 0 to 12 dB, 2.0 Vrms | known |
| 91 | OUTPUT, 3.5 mm stereo | HW, TS | 24 bit, 98 dBA, 1.4 Vrms | known |
| 92 | SYNC in and out | HW, TS | 1/8, 1/16 or 24 per quarter on the tip, start and stop on the ring, 3.3 V | known |
| 93 | MIDI in and out, 3.5 mm type A | HW, TS | input opto-coupled | known |
| 94 | USB-C | HW, WN | MIDI, sample transfer, firmware, audio in and out since OS 2.5 | known |
| 95 | Power | G | four AAA cells or USB | known |

## H. The microphone (EP-2350 ting)

| # | Control | Kind | Source | What is known | Unknown | Status | Rebuild |
|---|---------|------|--------|---------------|---------|--------|---------|
| 96 | Handle | lever | T, AD | pushing switches on ("push to sing"); position 0 to 100 % moves the parameters named in the preset, with a depth that may be negative | | known | exact in behaviour |
| 97 | Motion | sensor | T, AD | shaking moves parameters named in the preset; accelerometer on the board | scaling | known | Amiga has none: a key or the mouse |
| 98 | Three buttons, volume, lights, output | button, knob, LED, jack | T, AD | orange: no effect, ECHO, SPRING, PIXIE, ROBOT; green: sample slot 1 to 4; white: play it (oneshot, hold, or start and stop); volume under the lid; four red and four white lights; stereo line output 2 Vrms; USB-C; two AAA cells | meaning of each light | known | exact in behaviour |
| 99 | Effect blocks of a preset | chain | T | DELAY (time 0 to 1.1, low pass, high pass, wet, dry, feedback, cross-feed, balance), DIST (amount 0 to 40, low pass, high pass, mix), HARMONY (dry, pitch 0.5 to 2.0), LOWPASS, HIGHPASS, SAMPLE (speed 0 to 4, pitch -24 to 24, level, balance), REVERB (dry, wet, time, spring mix, high pass), RING (frequency 0 to 20000, mix), SSB (frequency -20000 to 20000), BALANCE (balance; seen in a pack, not in the guide); feedback of DELAY is spelled `echo`; serial, or two side buses; an LFO (sine, square, saw, random; speed, depth, phase); samples WAV, about 1 MB in all | the law of each block | known | own law |
| 100 | The four factory presets | preset | T, PRESS | names: echo, echo+spring (button text SPRING), pixie, robot | which blocks and values make each of them (they are in the device's own settings file, which was not read) | unknown | own presets |

Disagreements between sources, left open: projects 8 [G] or 9 [W][ST]; sounds "over 300" [PRESS] or "over 400" [ST];
supertones ten [M] or nine plus three [AW]; memory "32 MB for user samples" [DS] or all 128 MB [AW]; ting cells AAA
[T] or AA [AD]; the ting was later sold as "EP-2350 FX MIC" [ST].

## Rebuild quality per sound function

| Function | From public facts | Ours |
|----------|-------------------|------|
| Sample pads, play modes, trim, pan, mute groups, loop pads | behaviour stated in full | same behaviour |
| Envelope, pitch, level | controls known, curves unknown | own curves |
| Time stretch | modes known, algorithm unknown | own, cheap form first (cost file) |
| Supertone synth | nine parameter names and the word "subtractive"; nothing else | own synth on the Hybrid voice |
| Siren | pressure makes it swell; nothing on waves or sweeps | own siren |
| Seven effects | both knobs of each known; no algorithm | own effects, same two knobs |
| Punch-in effects | count 12, pressure, combinable; no names | own set |
| Compressor and duck | duck is note-triggered with length and shape | same behaviour |
| Microphone chain | block list and ranges known; the four presets' contents unknown | own blocks and presets |

## Not applicable to Up Rough Ting (one line each, with the reason)

- SHIFT (4): a second layer hides controls; ours shows every control.
- Power switch, speaker, cells, sync jacks (22, 23, 92, 95): hardware of the box.
- Sequencer, scenes, song list, recording, system codes (69 to 89) in step one: the tracker is the sequencer. They return in the list of what the Amiga program needs (design page).
- Factory sounds, artist projects, names "riddim", "supertone", "ting" as product marks, the panel drawing and pictures: the maker's property; not used.
