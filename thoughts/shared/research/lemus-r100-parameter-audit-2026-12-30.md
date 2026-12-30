# Lemus R-100 parameter audit - 2026-12-30

Upstream: https://github.com/lemus-dev/lemus @ cbbfb921ad9ddb9883ae058cafe2933d0f905153. Licence: AGPL-3.0; credit the lemus project. Not affiliated with Kawai.
Sources read: machines/r100/plugin/PluginProcessor.cpp and .h (parameters, keys, pads, kits, metronome cable, power, sync), HardwareView.cpp, HardwareRear.cpp, HardwareService.cpp, core/machine, board, pcm, metronome; docs/panel.json, docs/board.json, docs/firmware.md.

**Result: 55 of 55 rows: 51 parameters in the editor, on the machine's own panel and by MIDI; the drums as notes; the lamps; the display; the ROMs.**
Synth type `LemusR100`, a package in `src/packages/lemus-r100/`. The panel is upstream's own GUI, compiled to `public/lemus-ui/r100`; the engine is `public/lemus/r100`, adapter `lemus-wasm/src/machines/r100.cpp`. Values are stored in `config.lemus.params[]` in this order; the battery memory in `config.lemus.state`.

| # | Control | Kind | Range (default) | Config key | Editor control | On the panel | MIDI route |
|---|---|---|---|---|---|---|---|
| 1 | Stereo Volume | continuous | 0 to 10 (10) | `volume` | Output: Knob | knob | `lemus.volume`, CC 7 |
| 2 | Metronome Volume | continuous | 0 to 10 (5) | `metronome` | Output: Knob (needs ROM) | knob | `lemus.metronome`, CC 71 |
| 3 | Kit | switch | 0 to 2 (0) | `kit` | Performance: CustomSelect (needs ROM) | SERVICE: the ROM socket | `lemus.kit` |
| 4 | Metronome Cable | switch | 0 to 1 (0) | `cable` | Output: Toggle (needs ROM) | REAR: click the jack | `lemus.cable` |
| 5 | Power | switch | 0 to 1 (1) | `power` | Output: Toggle | REAR: POWER switch | `lemus.power` |
| 6 | Sync to Song | switch (upstream parameter) | 0 to 1 (0) | `sync` | Sequencer: Toggle (needs ROM) | SYNC on the bar | `lemus.sync` |
| 7 | Group Select | key | 0 to 1 (0) | `key_group` | Panel Keys: Button (needs ROM) | key | `lemus.key_group` |
| 8 | Multi | key | 0 to 1 (0) | `key_multi` | Panel Keys: Button (needs ROM) | key | `lemus.key_multi` |
| 9 | Instrument Select | key | 0 to 1 (0) | `key_inst` | Panel Keys: Button (needs ROM) | key | `lemus.key_inst` |
| 10 | Erase and Note | key | 0 to 1 (0) | `key_erase` | Panel Keys: Button (needs ROM) | key | `lemus.key_erase` |
| 11 | Command 1 Up | key | 0 to 1 (0) | `key_cmd1_up` | Panel Keys: Button (needs ROM) | key | `lemus.key_cmd1_up` |
| 12 | Command 1 Down | key | 0 to 1 (0) | `key_cmd1_down` | Panel Keys: Button (needs ROM) | key | `lemus.key_cmd1_down` |
| 13 | Command 2 Up | key | 0 to 1 (0) | `key_cmd2_up` | Panel Keys: Button (needs ROM) | key | `lemus.key_cmd2_up` |
| 14 | Command 2 Down | key | 0 to 1 (0) | `key_cmd2_down` | Panel Keys: Button (needs ROM) | key | `lemus.key_cmd2_down` |
| 15 | Command 3 Up | key | 0 to 1 (0) | `key_cmd3_up` | Panel Keys: Button (needs ROM) | key | `lemus.key_cmd3_up` |
| 16 | Command 3 Down | key | 0 to 1 (0) | `key_cmd3_down` | Panel Keys: Button (needs ROM) | key | `lemus.key_cmd3_down` |
| 17 | Command 4 Up | key | 0 to 1 (0) | `key_cmd4_up` | Panel Keys: Button (needs ROM) | key | `lemus.key_cmd4_up` |
| 18 | Command 4 Down | key | 0 to 1 (0) | `key_cmd4_down` | Panel Keys: Button (needs ROM) | key | `lemus.key_cmd4_down` |
| 19 | Command 5 Up | key | 0 to 1 (0) | `key_cmd5_up` | Panel Keys: Button (needs ROM) | key | `lemus.key_cmd5_up` |
| 20 | Command 5 Down | key | 0 to 1 (0) | `key_cmd5_down` | Panel Keys: Button (needs ROM) | key | `lemus.key_cmd5_down` |
| 21 | Command 6 Up | key | 0 to 1 (0) | `key_cmd6_up` | Panel Keys: Button (needs ROM) | key | `lemus.key_cmd6_up` |
| 22 | Command 6 Down | key | 0 to 1 (0) | `key_cmd6_down` | Panel Keys: Button (needs ROM) | key | `lemus.key_cmd6_down` |
| 23 | Command 7 Up | key | 0 to 1 (0) | `key_cmd7_up` | Panel Keys: Button (needs ROM) | key | `lemus.key_cmd7_up` |
| 24 | Command 7 Down | key | 0 to 1 (0) | `key_cmd7_down` | Panel Keys: Button (needs ROM) | key | `lemus.key_cmd7_down` |
| 25 | Command 8 Up | key | 0 to 1 (0) | `key_cmd8_up` | Panel Keys: Button (needs ROM) | key | `lemus.key_cmd8_up` |
| 26 | Command 8 Down | key | 0 to 1 (0) | `key_cmd8_down` | Panel Keys: Button (needs ROM) | key | `lemus.key_cmd8_down` |
| 27 | Number 7 | key | 0 to 1 (0) | `key_7` | Panel Keys: Button (needs ROM) | key | `lemus.key_7` |
| 28 | Number 8 | key | 0 to 1 (0) | `key_8` | Panel Keys: Button (needs ROM) | key | `lemus.key_8` |
| 29 | Number 9 | key | 0 to 1 (0) | `key_9` | Panel Keys: Button (needs ROM) | key | `lemus.key_9` |
| 30 | Number 4 | key | 0 to 1 (0) | `key_4` | Panel Keys: Button (needs ROM) | key | `lemus.key_4` |
| 31 | Number 5 | key | 0 to 1 (0) | `key_5` | Panel Keys: Button (needs ROM) | key | `lemus.key_5` |
| 32 | Number 6 | key | 0 to 1 (0) | `key_6` | Panel Keys: Button (needs ROM) | key | `lemus.key_6` |
| 33 | Number 1 | key | 0 to 1 (0) | `key_1` | Panel Keys: Button (needs ROM) | key | `lemus.key_1` |
| 34 | Number 2 | key | 0 to 1 (0) | `key_2` | Panel Keys: Button (needs ROM) | key | `lemus.key_2` |
| 35 | Number 3 | key | 0 to 1 (0) | `key_3` | Panel Keys: Button (needs ROM) | key | `lemus.key_3` |
| 36 | Off and Down | key | 0 to 1 (0) | `key_dec` | Panel Keys: Button (needs ROM) | key | `lemus.key_dec` |
| 37 | Number 0 | key | 0 to 1 (0) | `key_0` | Panel Keys: Button (needs ROM) | key | `lemus.key_0` |
| 38 | On and Up | key | 0 to 1 (0) | `key_inc` | Panel Keys: Button (needs ROM) | key | `lemus.key_inc` |
| 39 | Tempo | key | 0 to 1 (0) | `key_tempo` | Panel Keys: Button (needs ROM) | key | `lemus.key_tempo` |
| 40 | Timing Adjust | key | 0 to 1 (0) | `key_timing` | Panel Keys: Button (needs ROM) | key | `lemus.key_timing` |
| 41 | Tap and Enter | key | 0 to 1 (0) | `key_tap` | Panel Keys: Button (needs ROM) | key | `lemus.key_tap` |
| 42 | Start | key | 0 to 1 (0) | `key_start` | Panel Keys: Button (needs ROM) | key | `lemus.key_start` |
| 43 | Stop and Continue | key | 0 to 1 (0) | `key_stop` | Panel Keys: Button (needs ROM) | key | `lemus.key_stop` |
| 44 | Pad 1 Bass Drum | pad | 0 to 1 (0) | `pad_bd` | Pads: Button (needs ROM) | pad | `lemus.pad_bd` |
| 45 | Pad 2 Snare Drum | pad | 0 to 1 (0) | `pad_sd` | Pads: Button (needs ROM) | pad | `lemus.pad_sd` |
| 46 | Pad 3 High Tom | pad | 0 to 1 (0) | `pad_tom_hi` | Pads: Button (needs ROM) | pad | `lemus.pad_tom_hi` |
| 47 | Pad 4 Mid Tom | pad | 0 to 1 (0) | `pad_tom_mid` | Pads: Button (needs ROM) | pad | `lemus.pad_tom_mid` |
| 48 | Pad 5 Low Tom | pad | 0 to 1 (0) | `pad_tom_lo` | Pads: Button (needs ROM) | pad | `lemus.pad_tom_lo` |
| 49 | Pad 6 Hi-Hat | pad | 0 to 1 (0) | `pad_hh` | Pads: Button (needs ROM) | pad | `lemus.pad_hh` |
| 50 | Pad 7 Ride | pad | 0 to 1 (0) | `pad_ride` | Pads: Button (needs ROM) | pad | `lemus.pad_ride` |
| 51 | Pad 8 Crash | pad | 0 to 1 (0) | `pad_crash` | Pads: Button (needs ROM) | pad | `lemus.pad_crash` |
| 52 | Drums | notes | velocity 1 to 127 | none | none: the tracker, pads and MIDI play them | the 8 pads | notes 35 to 59 by the factory's note table (`kNoteOf` in `r100.cpp`), the rest as they are |
| 53 | Lamps: 16 on the front | lamps | on / off | `onLamps` | header row | lamps | - |
| 54 | Display, 2 lines of 16 | dots | on / off | `onLevels` | none: it needs the unit's sequencer, whose keys are on the panel | display | - |
| 55 | ROMs: two of the program (revision C or B), the sounds, the display's characters; extras: the electronic kit, the jazz/fusion kit, the factory memory (SysEx) | files | see machine.ts | browser store `lemus-r100` | the note and its button; extras: Load kits beside Kit | the note above the panel | - |

## Not applicable (with the reason)

- OUTPUTS 1 to 8 and the METRONOME jack's own signal: an instrument has one output. The cable in METRONOME takes the click out of the mix, as on the unit.
- CLOCK, TAPE, SYNC, START/STOP, HH and TRIG jacks: upstream's own view has no control for them; Sync to Song stands for the clock.
- The SAVE/LOAD lamp: upstream has not traced it to a pin and draws it dark. The CS-100 cartridge: upstream has none.
- MIDI controllers, pitch bend, SysEx and MIDI OUT: the tracker plays notes and the controls have routes of their own; nothing is plugged into MIDI OUT.
- Brand marks: not part of lemus, not drawn.
- The ROMs are not included and never fetched. Without them the unit is silent; nothing blocks playing.

## Runs live

Measured cost (native g++, 48 kHz, made up sounds, a program of our own): 2.4 % of real time with a busy pattern, 1.7 % idle. A new unit starts in 0.11 s. The limit for a live machine here is about 30 % for a full kit (see the TR-808 audit), so nothing is rendered ahead of time.

### Differences from upstream

- The factory's note table is no drum map (38 is a bass drum, 44 the closed hat), so the notes 35 to 59 go to MIDI IN as the unit's notes for the drums other machines have there. Change the note table on the unit and they move with it. Rim shot and cowbell have no known place in that table: 37 plays the third bass drum, 54 and 56 the rides.
- The factory memory goes in only when the unit starts new, never over the memory a song has.
- SERVICE names the program's revision C whichever is loaded: only the worklet has the file.
- Sync to Song sends Start, 24 clocks a beat and Stop as MIDI clock; upstream also sends Song Position when the song starts in the middle, here the unit starts from its own place.
- A key or pad that is pressed for less than the firmware needs to see it is held about 20 ms (lemus-wasm/src/panel_keys.h).
- A pad clicked with Shift is as strong as without: a click here is on or off. Notes carry their velocity.
- The display's characters are drawn in the worklet and come as dots (lemus-wasm/src/lcd_dots.h). Same dots.

## Measured

Wasm in node, 48 kHz, on a cloud machine shared with other jobs. It runs live.

- 16 drums on every sixteenth: 4.1 % of real time, the slowest hundredth of the blocks 6 % of a block; ringing out 4.0 % (the unit's CPU runs all the time).
- The wasm equals the native build bit for bit in the test pieces.
- Run with a program of our own and made up sounds in the ROMs' places. The real program and sounds were not heard or run here. Not judged by ear, not run in a browser.
