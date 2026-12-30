# Lemus HR-16 and HR-16:B parameter audit - 2026-12-30

Upstream: https://github.com/lemus-dev/lemus @ cbbfb921ad9ddb9883ae058cafe2933d0f905153. Licence: AGPL-3.0; credit the lemus project. Not affiliated with Alesis.
Sources read: machines/hr16/plugin/PluginProcessor.cpp and .h (parameters, keys, pads, power, sync, both models), HardwareView.cpp (front, rear), core/machine, board, dm3ag; docs/panel.json, docs/firmware.md.

**Result: 56 of 56 rows: 52 parameters in the editor, on the machine's own panel and by MIDI; the drums as notes; the lamps; the display; the ROMs of each model.**
Synth types `LemusHR16` and `LemusHR16B`, one package in `src/packages/lemus-hr16/`: the same board with another program and other recordings, so one engine and one panel module. The panel is upstream's own GUI, compiled to `public/lemus-ui/hr16`; the engine is `public/lemus/hr16`, adapter `lemus-wasm/src/machines/hr16.cpp`. Values are stored in `config.lemus.params[]` in this order; the battery memory in `config.lemus.state`.

| # | Control | Kind | Range (default) | Config key | Editor control | On the panel | MIDI route |
|---|---|---|---|---|---|---|---|
| 1 | Volume | continuous | 0 to 10 (8) | `volume` | Output: Knob | slider | `lemus.volume`, CC 7 |
| 2 | Select | continuous | 0 to 10 (5) | `slider` | Sequencer: Knob (needs ROM) | slider | `lemus.slider`, CC 71 |
| 3 | Power | switch | 0 to 1 (1) | `power` | Output: Toggle | REAR: POWER switch | `lemus.power` |
| 4 | Sync to Song | switch (upstream parameter) | 0 to 1 (0) | `sync` | Sequencer: Toggle (needs ROM) | SYNC on the bar | `lemus.sync` |
| 5 | Copy | key | 0 to 1 (0) | `key_copy` | Panel Keys: Button (needs ROM) | key | `lemus.key_copy` |
| 6 | Offset | key | 0 to 1 (0) | `key_offset` | Panel Keys: Button (needs ROM) | key | `lemus.key_offset` |
| 7 | Swing | key | 0 to 1 (0) | `key_swing` | Panel Keys: Button (needs ROM) | key | `lemus.key_swing` |
| 8 | Quantize | key | 0 to 1 (0) | `key_quant` | Panel Keys: Button (needs ROM) | key | `lemus.key_quant` |
| 9 | Length | key | 0 to 1 (0) | `key_length` | Panel Keys: Button (needs ROM) | key | `lemus.key_length` |
| 10 | Pattern | key | 0 to 1 (0) | `key_pattern` | Panel Keys: Button (needs ROM) | key | `lemus.key_pattern` |
| 11 | MIDI/Utility | key | 0 to 1 (0) | `key_midi_util` | Panel Keys: Button (needs ROM) | key | `lemus.key_midi_util` |
| 12 | Tempo | key | 0 to 1 (0) | `key_tempo` | Panel Keys: Button (needs ROM) | key | `lemus.key_tempo` |
| 13 | Delete | key | 0 to 1 (0) | `key_delete` | Panel Keys: Button (needs ROM) | key | `lemus.key_delete` |
| 14 | Insert | key | 0 to 1 (0) | `key_insert` | Panel Keys: Button (needs ROM) | key | `lemus.key_insert` |
| 15 | Song | key | 0 to 1 (0) | `key_song` | Panel Keys: Button (needs ROM) | key | `lemus.key_song` |
| 16 | Number 1 | key | 0 to 1 (0) | `key_1` | Panel Keys: Button (needs ROM) | key | `lemus.key_1` |
| 17 | Number 2 | key | 0 to 1 (0) | `key_2` | Panel Keys: Button (needs ROM) | key | `lemus.key_2` |
| 18 | Number 3 | key | 0 to 1 (0) | `key_3` | Panel Keys: Button (needs ROM) | key | `lemus.key_3` |
| 19 | Number 4 | key | 0 to 1 (0) | `key_4` | Panel Keys: Button (needs ROM) | key | `lemus.key_4` |
| 20 | Number 5 | key | 0 to 1 (0) | `key_5` | Panel Keys: Button (needs ROM) | key | `lemus.key_5` |
| 21 | Erase | key | 0 to 1 (0) | `key_erase` | Panel Keys: Button (needs ROM) | key | `lemus.key_erase` |
| 22 | Tape | key | 0 to 1 (0) | `key_tape` | Panel Keys: Button (needs ROM) | key | `lemus.key_tape` |
| 23 | Fill | key | 0 to 1 (0) | `key_fill` | Panel Keys: Button (needs ROM) | key | `lemus.key_fill` |
| 24 | Number 6 | key | 0 to 1 (0) | `key_6` | Panel Keys: Button (needs ROM) | key | `lemus.key_6` |
| 25 | Number 7 | key | 0 to 1 (0) | `key_7` | Panel Keys: Button (needs ROM) | key | `lemus.key_7` |
| 26 | Number 8 | key | 0 to 1 (0) | `key_8` | Panel Keys: Button (needs ROM) | key | `lemus.key_8` |
| 27 | Number 9 | key | 0 to 1 (0) | `key_9` | Panel Keys: Button (needs ROM) | key | `lemus.key_9` |
| 28 | Number 0 | key | 0 to 1 (0) | `key_0` | Panel Keys: Button (needs ROM) | key | `lemus.key_0` |
| 29 | Play | key | 0 to 1 (0) | `key_play` | Panel Keys: Button (needs ROM) | key | `lemus.key_play` |
| 30 | Stop/Continue | key | 0 to 1 (0) | `key_stop` | Panel Keys: Button (needs ROM) | key | `lemus.key_stop` |
| 31 | Record | key | 0 to 1 (0) | `key_record` | Panel Keys: Button (needs ROM) | key | `lemus.key_record` |
| 32 | Minus (Down) | key | 0 to 1 (0) | `key_down` | Panel Keys: Button (needs ROM) | key | `lemus.key_down` |
| 33 | Plus (Up) | key | 0 to 1 (0) | `key_up` | Panel Keys: Button (needs ROM) | key | `lemus.key_up` |
| 34 | Voice | key | 0 to 1 (0) | `key_voice` | Panel Keys: Button (needs ROM) | key | `lemus.key_voice` |
| 35 | Tune | key | 0 to 1 (0) | `key_tune` | Panel Keys: Button (needs ROM) | key | `lemus.key_tune` |
| 36 | Mix | key | 0 to 1 (0) | `key_mix` | Panel Keys: Button (needs ROM) | key | `lemus.key_mix` |
| 37 | Kick Pad | pad | 0 to 1 (0) | `pad_kick` | Pads: Button (needs ROM) | pad | `lemus.pad_kick` |
| 38 | Snare Pad | pad | 0 to 1 (0) | `pad_snare` | Pads: Button (needs ROM) | pad | `lemus.pad_snare` |
| 39 | Closed Hat Pad | pad | 0 to 1 (0) | `pad_closed_hat` | Pads: Button (needs ROM) | pad | `lemus.pad_closed_hat` |
| 40 | Mid Hat Pad | pad | 0 to 1 (0) | `pad_mid_hat` | Pads: Button (needs ROM) | pad | `lemus.pad_mid_hat` |
| 41 | Open Hat Pad | pad | 0 to 1 (0) | `pad_open_hat` | Pads: Button (needs ROM) | pad | `lemus.pad_open_hat` |
| 42 | Claps Pad | pad | 0 to 1 (0) | `pad_claps` | Pads: Button (needs ROM) | pad | `lemus.pad_claps` |
| 43 | Perc 3 Pad | pad | 0 to 1 (0) | `pad_perc_3` | Pads: Button (needs ROM) | pad | `lemus.pad_perc_3` |
| 44 | Perc 4 Pad | pad | 0 to 1 (0) | `pad_perc_4` | Pads: Button (needs ROM) | pad | `lemus.pad_perc_4` |
| 45 | Tom 1 Pad | pad | 0 to 1 (0) | `pad_tom_1` | Pads: Button (needs ROM) | pad | `lemus.pad_tom_1` |
| 46 | Tom 2 Pad | pad | 0 to 1 (0) | `pad_tom_2` | Pads: Button (needs ROM) | pad | `lemus.pad_tom_2` |
| 47 | Tom 3 Pad | pad | 0 to 1 (0) | `pad_tom_3` | Pads: Button (needs ROM) | pad | `lemus.pad_tom_3` |
| 48 | Tom 4 Pad | pad | 0 to 1 (0) | `pad_tom_4` | Pads: Button (needs ROM) | pad | `lemus.pad_tom_4` |
| 49 | Ride Pad | pad | 0 to 1 (0) | `pad_ride` | Pads: Button (needs ROM) | pad | `lemus.pad_ride` |
| 50 | Crash Pad | pad | 0 to 1 (0) | `pad_crash` | Pads: Button (needs ROM) | pad | `lemus.pad_crash` |
| 51 | Perc 1 Pad | pad | 0 to 1 (0) | `pad_perc_1` | Pads: Button (needs ROM) | pad | `lemus.pad_perc_1` |
| 52 | Perc 2 Pad | pad | 0 to 1 (0) | `pad_perc_2` | Pads: Button (needs ROM) | pad | `lemus.pad_perc_2` |
| 53 | Drums | notes | velocity 1 to 127 | none | none: the tracker, pads and MIDI play them | the 16 pads | notes 35 to 60 by the default kit's note table, the rest as they are |
| 54 | Lamps: Song, Play, Record, Voice, Tune, Mix, Tempo, MIDI, Pattern | lamps | on / off | `onLamps` | header row | lamps | - |
| 55 | Display, 2 lines of 16, with its cursor | dots | on / off | `onLevels` | none: it needs the unit's sequencer, whose keys are on the panel | display | - |
| 56 | ROMs: the program, two of sounds, the display's characters | files | see machine.ts | browser stores `lemus-hr16`, `lemus-hr16b` | the note and its button | the note above the panel | - |

## Not applicable (with the reason)

- OUT 2: an instrument has one output. What a sound is sent to there is not heard, as on a unit with no cable in it.
- FOOTSWITCH and TAPE jacks: upstream's own view has no control for them either.
- MIDI controllers, pitch bend, SysEx and MIDI OUT: the tracker plays notes and the controls have routes of their own; nothing is plugged into MIDI OUT.
- Brand marks: not part of lemus, not drawn.
- The ROMs are not included and never fetched. Without them the unit is silent; nothing blocks playing.

## Runs live

Measured cost (native g++, 48 kHz, made up sounds, a program of our own): 3.8 % of real time with a busy pattern, 1.8 % idle. A new unit starts in 0.07 s. The limit for a live machine here is about 30 % for a full kit (see the TR-808 audit), so nothing is rendered ahead of time.

### Differences from upstream

- The notes 35 to 60 go to MIDI IN as the notes of the default kit's table for those drums. Change the note table on the unit and they move with it.
- MIDI bytes wait for their place on the 31250 baud line, as on the unit: a chord of many notes in one row is spread over some milliseconds.
- Sync to Song sends Start, 24 clocks a beat and Stop as MIDI clock; upstream also sends Song Position when the song starts in the middle, here the unit starts from its own place.
- A key or pad that is pressed for less than the firmware needs to see it is held about 20 ms (lemus-wasm/src/panel_keys.h).
- A pad clicked with Shift is as strong as without: a click here is on or off. Notes carry their velocity.
- The display's characters are drawn from the dots the engine sends (lemus-wasm/src/lcd_dots.h), as the ROM is only in the worklet. Same dots.

## Measured

Wasm in node, 48 kHz, on a cloud machine shared with other jobs. It runs live.

- 16 drums on every sixteenth: 4.0 % of real time, the slowest hundredth of the blocks 18 % of a block; ringing out 3.2 %, idle 3.0 % (the unit's CPU runs all the time).
- The wasm equals the native build bit for bit in the five test pieces.
- Run with a program of our own and noise in the sound ROMs' places. The real program and sounds were not heard or run here. Not judged by ear, not run in a browser.
