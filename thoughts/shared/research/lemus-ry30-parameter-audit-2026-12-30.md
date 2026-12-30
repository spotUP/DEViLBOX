# Lemus RY30 parameter audit - 2026-12-30

Upstream: https://github.com/lemus-dev/lemus @ cbbfb921ad9ddb9883ae058cafe2933d0f905153. Licence: AGPL-3.0; credit the lemus project. Not affiliated with Yamaha.
Sources read: machines/ry30/plugin/PluginProcessor.cpp and .h (parameters, keys, pads, foot switch, power, sync), HardwareView.cpp (top, rear), core/machine, board, tg; docs/panel.json, docs/firmware.md.

**Result: 56 of 56 rows: 52 parameters in the editor, on the machine's own panel and by MIDI; the drums as notes; the lamps; the display; the ROMs.**
Synth type `LemusRY30`, a package in `src/packages/lemus-ry30/`. The panel is upstream's own GUI, compiled to `public/lemus-ui/ry30`; the engine is `public/lemus/ry30`, adapter `lemus-wasm/src/machines/ry30.cpp`. Values are stored in `config.lemus.params[]` in this order; the battery memory in `config.lemus.state`.

| # | Control | Kind | Range (default) | Config key | Editor control | On the panel | MIDI route |
|---|---|---|---|---|---|---|---|
| 1 | Volume | continuous | 0 to 10 (8) | `volume` | Output: Knob | knob | `lemus.volume`, CC 7 |
| 2 | Data | continuous | 0 to 10 (5) | `data` | Performance: Knob (needs ROM) | slider | `lemus.data`, CC 71 |
| 3 | Control Wheel | continuous | -5 to 5 (0) | `wheel` | Performance: Knob (needs ROM) | wheel | `lemus.wheel`, CC 72 |
| 4 | Parameter Selector | switch | 0 to 4 (0) | `selector` | Performance: CustomSelect (needs ROM) | slide switch | `lemus.selector` |
| 5 | Power | switch | 0 to 1 (1) | `power` | Output: Toggle | REAR: POWER switch | `lemus.power` |
| 6 | Sync to Song | switch (upstream parameter) | 0 to 1 (0) | `sync` | Sequencer: Toggle (needs ROM) | SYNC on the bar | `lemus.sync` |
| 7 | Foot Switch | switch | 0 to 1 (0) | `foot` | Sequencer: Toggle (needs ROM) | REAR: foot switch jack | `lemus.foot` |
| 8 | Pattern | key | 0 to 1 (0) | `key_pattern` | Panel Keys: Button (needs ROM) | key | `lemus.key_pattern` |
| 9 | Song | key | 0 to 1 (0) | `key_song` | Panel Keys: Button (needs ROM) | key | `lemus.key_song` |
| 10 | Utility | key | 0 to 1 (0) | `key_utility` | Panel Keys: Button (needs ROM) | key | `lemus.key_utility` |
| 11 | Number 7 | key | 0 to 1 (0) | `key_7` | Panel Keys: Button (needs ROM) | key | `lemus.key_7` |
| 12 | Number 8 | key | 0 to 1 (0) | `key_8` | Panel Keys: Button (needs ROM) | key | `lemus.key_8` |
| 13 | Number 9 | key | 0 to 1 (0) | `key_9` | Panel Keys: Button (needs ROM) | key | `lemus.key_9` |
| 14 | Tempo | key | 0 to 1 (0) | `key_tempo` | Panel Keys: Button (needs ROM) | key | `lemus.key_tempo` |
| 15 | Pad Bank | key | 0 to 1 (0) | `key_pad_bank` | Panel Keys: Button (needs ROM) | key | `lemus.key_pad_bank` |
| 16 | Voice Edit | key | 0 to 1 (0) | `key_voice_edit` | Panel Keys: Button (needs ROM) | key | `lemus.key_voice_edit` |
| 17 | Number 4 | key | 0 to 1 (0) | `key_4` | Panel Keys: Button (needs ROM) | key | `lemus.key_4` |
| 18 | Number 5 | key | 0 to 1 (0) | `key_5` | Panel Keys: Button (needs ROM) | key | `lemus.key_5` |
| 19 | Number 6 | key | 0 to 1 (0) | `key_6` | Panel Keys: Button (needs ROM) | key | `lemus.key_6` |
| 20 | Macro Record | key | 0 to 1 (0) | `key_macro_rec` | Panel Keys: Button (needs ROM) | key | `lemus.key_macro_rec` |
| 21 | Page - | key | 0 to 1 (0) | `key_page_minus` | Panel Keys: Button (needs ROM) | key | `lemus.key_page_minus` |
| 22 | Page + | key | 0 to 1 (0) | `key_page_plus` | Panel Keys: Button (needs ROM) | key | `lemus.key_page_plus` |
| 23 | Number 1 | key | 0 to 1 (0) | `key_1` | Panel Keys: Button (needs ROM) | key | `lemus.key_1` |
| 24 | Number 2 | key | 0 to 1 (0) | `key_2` | Panel Keys: Button (needs ROM) | key | `lemus.key_2` |
| 25 | Number 3 | key | 0 to 1 (0) | `key_3` | Panel Keys: Button (needs ROM) | key | `lemus.key_3` |
| 26 | Macro | key | 0 to 1 (0) | `key_macro` | Panel Keys: Button (needs ROM) | key | `lemus.key_macro` |
| 27 | Exit | key | 0 to 1 (0) | `key_exit` | Panel Keys: Button (needs ROM) | key | `lemus.key_exit` |
| 28 | Enter | key | 0 to 1 (0) | `key_enter` | Panel Keys: Button (needs ROM) | key | `lemus.key_enter` |
| 29 | Page | key | 0 to 1 (0) | `key_page` | Panel Keys: Button (needs ROM) | key | `lemus.key_page` |
| 30 | Number 0 | key | 0 to 1 (0) | `key_0` | Panel Keys: Button (needs ROM) | key | `lemus.key_0` |
| 31 | Minus / Space | key | 0 to 1 (0) | `key_minus` | Panel Keys: Button (needs ROM) | key | `lemus.key_minus` |
| 32 | Record | key | 0 to 1 (0) | `key_rec` | Panel Keys: Button (needs ROM) | key | `lemus.key_rec` |
| 33 | Stop/Continue | key | 0 to 1 (0) | `key_stop` | Panel Keys: Button (needs ROM) | key | `lemus.key_stop` |
| 34 | Start | key | 0 to 1 (0) | `key_start` | Panel Keys: Button (needs ROM) | key | `lemus.key_start` |
| 35 | Decrease | key | 0 to 1 (0) | `key_dec` | Panel Keys: Button (needs ROM) | key | `lemus.key_dec` |
| 36 | Increase | key | 0 to 1 (0) | `key_inc` | Panel Keys: Button (needs ROM) | key | `lemus.key_inc` |
| 37 | Cursor Left | key | 0 to 1 (0) | `key_left` | Panel Keys: Button (needs ROM) | key | `lemus.key_left` |
| 38 | Cursor Right | key | 0 to 1 (0) | `key_right` | Panel Keys: Button (needs ROM) | key | `lemus.key_right` |
| 39 | Sense | key | 0 to 1 (0) | `key_sense` | Panel Keys: Button (needs ROM) | key | `lemus.key_sense` |
| 40 | Clear | key | 0 to 1 (0) | `key_clear` | Panel Keys: Button (needs ROM) | key | `lemus.key_clear` |
| 41 | Pad A Tom 1 | pad | 0 to 1 (0) | `pad_a` | Pads: Button (needs ROM) | pad | `lemus.pad_a` |
| 42 | Pad B Tom 2 | pad | 0 to 1 (0) | `pad_b` | Pads: Button (needs ROM) | pad | `lemus.pad_b` |
| 43 | Pad C Tom 3 | pad | 0 to 1 (0) | `pad_c` | Pads: Button (needs ROM) | pad | `lemus.pad_c` |
| 44 | Pad D Open Hi-hat | pad | 0 to 1 (0) | `pad_d` | Pads: Button (needs ROM) | pad | `lemus.pad_d` |
| 45 | Pad E Ride | pad | 0 to 1 (0) | `pad_e` | Pads: Button (needs ROM) | pad | `lemus.pad_e` |
| 46 | Pad F Percussion 1 | pad | 0 to 1 (0) | `pad_f` | Pads: Button (needs ROM) | pad | `lemus.pad_f` |
| 47 | Pad G Bass Drum | pad | 0 to 1 (0) | `pad_g` | Pads: Button (needs ROM) | pad | `lemus.pad_g` |
| 48 | Pad H Snare Drum | pad | 0 to 1 (0) | `pad_h` | Pads: Button (needs ROM) | pad | `lemus.pad_h` |
| 49 | Pad I Tom 4 | pad | 0 to 1 (0) | `pad_i` | Pads: Button (needs ROM) | pad | `lemus.pad_i` |
| 50 | Pad J Closed Hi-hat | pad | 0 to 1 (0) | `pad_j` | Pads: Button (needs ROM) | pad | `lemus.pad_j` |
| 51 | Pad K Crash | pad | 0 to 1 (0) | `pad_k` | Pads: Button (needs ROM) | pad | `lemus.pad_k` |
| 52 | Pad L Percussion 2 | pad | 0 to 1 (0) | `pad_l` | Pads: Button (needs ROM) | pad | `lemus.pad_l` |
| 53 | Drums | notes | velocity 1 to 127 | none | none: the tracker, pads and MIDI play them | the 12 pads | notes 35 to 59 strike the pads by what is printed at them; 0 to 34 and 60 to 95 are the unit's voices 100 + N |
| 54 | Lamps: Beat, Sense, and whether the sequencer runs | lamps | on / off | `onLamps` | header row | lamps | - |
| 55 | Display, 2 lines of 24, with its cursor | dots | on / off | `onLevels` | none: it needs the unit's sequencer, whose keys are on the panel | display | - |
| 56 | ROMs: the program, two of waves, the display's characters | files | see machine.ts | browser store `lemus-ry30` | the note and its button | the note above the panel | - |

## Not applicable (with the reason)

- INDIV OUT 1 and 2: an instrument has one output. A voice that is sent only there is not heard, as on a unit with no cable in it.
- The WAVE CARD and data card slots and TAPE IN/OUT: upstream does not emulate them; the unit's memory is in the song.
- MIDI controllers, pitch bend, SysEx and MIDI OUT: the tracker plays notes and the controls have routes of their own; nothing is plugged into MIDI OUT.
- Brand marks: not part of lemus, not drawn.
- The ROMs are not included and never fetched. Without them the unit is silent; nothing blocks playing.

## Runs live

Measured cost (native g++, 48 kHz, made up waves, a program of our own): 2.9 % of real time with a busy pattern, 2.1 % idle. A new unit starts in 0.11 s. The limit for a live machine here is about 30 % for a full kit (see the TR-808 audit), so nothing is rendered ahead of time.

### Differences from upstream

- The unit's own notes 0 to 95 are its voices in their order, which is no drum map. So the notes 35 to 59 strike the pads, with the velocity as the strength. The voices 135 to 159 are reached through the pad banks, not by a note.
- The unit measures one strength for all pads that go down together, so pads struck at the same moment share the last one's velocity.
- Sync to Song sends Start, 24 clocks a beat and Stop as MIDI clock; upstream also sends Song Position when the song starts in the middle, here the unit starts from its own place.
- A key or pad that is pressed for less than the firmware needs to see it is held about 20 ms (lemus-wasm/src/panel_keys.h).
- A pad clicked with Shift is as strong as without: a click here is on or off. Notes carry their velocity.
- The display's characters are drawn from the dots the engine sends (lemus-wasm/src/lcd_dots.h), as the ROM is only in the worklet. Same dots.

## Measured

Wasm in node, 48 kHz, on a cloud machine shared with other jobs. It runs live.

- 12 drums on every sixteenth: 5.6 % of real time, the slowest hundredth of the blocks 12 % of a block; ringing out 4.3 %, idle 3.9 % (the unit's CPU runs all the time).
- The wasm equals the native build bit for bit in the five test pieces.
- Run with a program of our own and noise in the wave ROMs' places. The real program and waves were not heard or run here. Not judged by ear, not run in a browser.
