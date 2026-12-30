# Lemus SP-12 parameter audit - 2026-12-30

Upstream: https://github.com/lemus-dev/lemus @ cbbfb921ad9ddb9883ae058cafe2933d0f905153. Licence: AGPL-3.0; credit the lemus project. Not affiliated with E-mu Systems.
Sources read: machines/sp12/plugin/PluginProcessor.cpp and .h (parameters, keys, sync keys, cables, power, voice mode), HardwareView.cpp (front, rear), core/unit, board, analog, voicemode; docs/panel.json, docs/firmware.md.

**Result: 67 of 67 rows: 63 parameters in the editor, on the machine's own panel and by MIDI; the 24 sounds as notes; the lamps; the display; the ROMs.**
Synth type `LemusSP12`, a package in `src/packages/lemus-sp12/`. The panel is upstream's own GUI, compiled to `public/lemus-ui/sp12`; the engine is `public/lemus/sp12`, adapter `lemus-wasm/src/machines/sp12.cpp`. Values are stored in `config.lemus.params[]` in this order; the battery memory in `config.lemus.state`.

| # | Control | Kind | Range (default) | Config key | Editor control | On the panel | MIDI route |
|---|---|---|---|---|---|---|---|
| 1 | Mix Volume | continuous | 0 to 10 (8.5) | `mix` | Output: Knob | knob | `lemus.mix`, CC 7 |
| 2 | Metronome Volume | continuous | 0 to 10 (5) | `metronome` | Output: Knob (needs ROM) | knob | `lemus.metronome`, CC 24 |
| 3 | Slider 1 | continuous | 0 to 10 (0) | `slider_1` | Sliders: Knob (needs ROM) | slider | `lemus.slider_1`, CC 71 |
| 4 | Slider 2 | continuous | 0 to 10 (0) | `slider_2` | Sliders: Knob (needs ROM) | slider | `lemus.slider_2`, CC 72 |
| 5 | Slider 3 | continuous | 0 to 10 (0) | `slider_3` | Sliders: Knob (needs ROM) | slider | `lemus.slider_3`, CC 73 |
| 6 | Slider 4 | continuous | 0 to 10 (0) | `slider_4` | Sliders: Knob (needs ROM) | slider | `lemus.slider_4`, CC 74 |
| 7 | Slider 5 | continuous | 0 to 10 (0) | `slider_5` | Sliders: Knob (needs ROM) | slider | `lemus.slider_5`, CC 75 |
| 8 | Slider 6 | continuous | 0 to 10 (0) | `slider_6` | Sliders: Knob (needs ROM) | slider | `lemus.slider_6`, CC 76 |
| 9 | Slider 7 | continuous | 0 to 10 (0) | `slider_7` | Sliders: Knob (needs ROM) | slider | `lemus.slider_7`, CC 77 |
| 10 | Slider 8 | continuous | 0 to 10 (0) | `slider_8` | Sliders: Knob (needs ROM) | slider | `lemus.slider_8`, CC 78 |
| 11 | Power | switch | 0 to 1 (1) | `power` | Output: Toggle | REAR: POWER switch | `lemus.power` |
| 12 | Sync to Song | switch (upstream parameter) | 0 to 1 (0) | `sync` | Sequencer: Toggle (needs ROM) | SYNC on the bar | `lemus.sync` |
| 13 | Out 1 Cable | cable | 0 to 1 (0) | `plug_1` | Channel Outputs: Toggle | REAR: click the jack | `lemus.plug_1` |
| 14 | Out 2 Cable | cable | 0 to 1 (0) | `plug_2` | Channel Outputs: Toggle | REAR: click the jack | `lemus.plug_2` |
| 15 | Out 3 Cable | cable | 0 to 1 (0) | `plug_3` | Channel Outputs: Toggle | REAR: click the jack | `lemus.plug_3` |
| 16 | Out 4 Cable | cable | 0 to 1 (0) | `plug_4` | Channel Outputs: Toggle | REAR: click the jack | `lemus.plug_4` |
| 17 | Out 5 Cable | cable | 0 to 1 (0) | `plug_5` | Channel Outputs: Toggle | REAR: click the jack | `lemus.plug_5` |
| 18 | Out 6 Cable | cable | 0 to 1 (0) | `plug_6` | Channel Outputs: Toggle | REAR: click the jack | `lemus.plug_6` |
| 19 | Out 7 Cable | cable | 0 to 1 (0) | `plug_7` | Channel Outputs: Toggle | REAR: click the jack | `lemus.plug_7` |
| 20 | Out 8 Cable | cable | 0 to 1 (0) | `plug_8` | Channel Outputs: Toggle | REAR: click the jack | `lemus.plug_8` |
| 21 | Run/Stop Foot Switch | switch | 0 to 1 (0) | `foot_run` | Panel Keys: Toggle (needs ROM) | REAR: jack | `lemus.foot_run` |
| 22 | Step/End Repeat Foot Switch | switch | 0 to 1 (0) | `foot_step` | Panel Keys: Toggle (needs ROM) | REAR: jack | `lemus.foot_step` |
| 23 | Tap/Auto Repeat Foot Switch | switch | 0 to 1 (0) | `foot_tap` | Panel Keys: Toggle (needs ROM) | REAR: jack | `lemus.foot_tap` |
| 24 | Set-up | key | 0 to 1 (0) | `key_set_up` | Panel Keys: Button (needs ROM) | key | `lemus.key_set_up` |
| 25 | Cassette/Disk | key | 0 to 1 (0) | `key_cass_disk` | Panel Keys: Button (needs ROM) | key | `lemus.key_cass_disk` |
| 26 | Sync Key | key | 0 to 1 (0) | `key_sync` | Panel Keys: Button (needs ROM) | key | `lemus.key_sync` |
| 27 | Sample | key | 0 to 1 (0) | `key_sample` | Panel Keys: Button (needs ROM) | key | `lemus.key_sample` |
| 28 | Tempo | key | 0 to 1 (0) | `key_tempo` | Panel Keys: Button (needs ROM) | key | `lemus.key_tempo` |
| 29 | Left | key | 0 to 1 (0) | `key_left` | Panel Keys: Button (needs ROM) | key | `lemus.key_left` |
| 30 | Right | key | 0 to 1 (0) | `key_right` | Panel Keys: Button (needs ROM) | key | `lemus.key_right` |
| 31 | Enter | key | 0 to 1 (0) | `key_enter` | Panel Keys: Button (needs ROM) | key | `lemus.key_enter` |
| 32 | Key 0 | key | 0 to 1 (0) | `key_0` | Panel Keys: Button (needs ROM) | key | `lemus.key_0` |
| 33 | Key 1 | key | 0 to 1 (0) | `key_1` | Panel Keys: Button (needs ROM) | key | `lemus.key_1` |
| 34 | Key 2 | key | 0 to 1 (0) | `key_2` | Panel Keys: Button (needs ROM) | key | `lemus.key_2` |
| 35 | Key 3 | key | 0 to 1 (0) | `key_3` | Panel Keys: Button (needs ROM) | key | `lemus.key_3` |
| 36 | Key 4 | key | 0 to 1 (0) | `key_4` | Panel Keys: Button (needs ROM) | key | `lemus.key_4` |
| 37 | Key 5 | key | 0 to 1 (0) | `key_5` | Panel Keys: Button (needs ROM) | key | `lemus.key_5` |
| 38 | Key 6 | key | 0 to 1 (0) | `key_6` | Panel Keys: Button (needs ROM) | key | `lemus.key_6` |
| 39 | 7 / No | key | 0 to 1 (0) | `key_7` | Panel Keys: Button (needs ROM) | key | `lemus.key_7` |
| 40 | Key 8 | key | 0 to 1 (0) | `key_8` | Panel Keys: Button (needs ROM) | key | `lemus.key_8` |
| 41 | 9 / Yes | key | 0 to 1 (0) | `key_9` | Panel Keys: Button (needs ROM) | key | `lemus.key_9` |
| 42 | Song/Segment | key | 0 to 1 (0) | `key_song_segment` | Panel Keys: Button (needs ROM) | key | `lemus.key_song_segment` |
| 43 | Trigger / Metronome | key | 0 to 1 (0) | `key_prog_trigger` | Panel Keys: Button (needs ROM) | key | `lemus.key_prog_trigger` |
| 44 | Repeat / Swing | key | 0 to 1 (0) | `key_prog_repeat` | Panel Keys: Button (needs ROM) | key | `lemus.key_prog_repeat` |
| 45 | Subsong / Copy | key | 0 to 1 (0) | `key_prog_subsong` | Panel Keys: Button (needs ROM) | key | `lemus.key_prog_subsong` |
| 46 | End / Time Signature | key | 0 to 1 (0) | `key_prog_end` | Panel Keys: Button (needs ROM) | key | `lemus.key_prog_end` |
| 47 | Insert / Segment Length | key | 0 to 1 (0) | `key_prog_insert` | Panel Keys: Button (needs ROM) | key | `lemus.key_prog_insert` |
| 48 | Delete / Erase | key | 0 to 1 (0) | `key_prog_delete` | Panel Keys: Button (needs ROM) | key | `lemus.key_prog_delete` |
| 49 | Tempo Change / Auto Correct | key | 0 to 1 (0) | `key_prog_tempo_change` | Panel Keys: Button (needs ROM) | key | `lemus.key_prog_tempo_change` |
| 50 | Mix Change / Step Program | key | 0 to 1 (0) | `key_prog_mix_change` | Panel Keys: Button (needs ROM) | key | `lemus.key_prog_mix_change` |
| 51 | Slider Function | key | 0 to 1 (0) | `key_slider_function` | Panel Keys: Button (needs ROM) | key | `lemus.key_slider_function` |
| 52 | Bank Select | key | 0 to 1 (0) | `key_bank_select` | Panel Keys: Button (needs ROM) | key | `lemus.key_bank_select` |
| 53 | Play 1 | key | 0 to 1 (0) | `key_play_1` | Panel Keys: Button (needs ROM) | key | `lemus.key_play_1` |
| 54 | Play 2 | key | 0 to 1 (0) | `key_play_2` | Panel Keys: Button (needs ROM) | key | `lemus.key_play_2` |
| 55 | Play 3 | key | 0 to 1 (0) | `key_play_3` | Panel Keys: Button (needs ROM) | key | `lemus.key_play_3` |
| 56 | Play 4 | key | 0 to 1 (0) | `key_play_4` | Panel Keys: Button (needs ROM) | key | `lemus.key_play_4` |
| 57 | Play 5 | key | 0 to 1 (0) | `key_play_5` | Panel Keys: Button (needs ROM) | key | `lemus.key_play_5` |
| 58 | Play 6 | key | 0 to 1 (0) | `key_play_6` | Panel Keys: Button (needs ROM) | key | `lemus.key_play_6` |
| 59 | Play 7 | key | 0 to 1 (0) | `key_play_7` | Panel Keys: Button (needs ROM) | key | `lemus.key_play_7` |
| 60 | Play 8 | key | 0 to 1 (0) | `key_play_8` | Panel Keys: Button (needs ROM) | key | `lemus.key_play_8` |
| 61 | Tap/Repeat | key | 0 to 1 (0) | `key_tap_repeat` | Panel Keys: Button (needs ROM) | key | `lemus.key_tap_repeat` |
| 62 | Run/Stop | key | 0 to 1 (0) | `key_run_stop` | Panel Keys: Button (needs ROM) | key | `lemus.key_run_stop` |
| 63 | Record/Edit | key | 0 to 1 (0) | `key_record_edit` | Panel Keys: Button (needs ROM) | key | `lemus.key_record_edit` |
| 64 | Sounds | notes | 24 sounds, the unit's steps of velocity | none | none: the tracker, pads and MIDI play them | the eight play buttons | notes 35 to 58, order in `sp12.cpp` (`kNoteOf`) |
| 65 | Lamps | lamps | on / off | `onLamps` | header row | lamps | - |
| 66 | Display, 2 lines of 16 | dots | on / off | `onLevels` | none: it needs the unit's sequencer, whose keys are on the panel | display | - |
| 67 | ROMs: two of the program, six of sounds, the level PROM, the display's characters | files | see machine.ts | browser store `lemus-sp12` | the note and its button | the note above the panel | - |

## Not applicable (with the reason)

- SAMPLE IN, its gain and the sampling itself: an instrument in DEViLBOX has no audio input. The sample memory stays empty and is not saved.
- The channel outputs 1 to 8: a cable takes the channel out of the mix, as on the unit, and leads nowhere. An instrument has one output.
- CLOCK, CASSETTE, DISK and COMPUTER jacks: Sync to Song stands for the clock; upstream has no storage behind the others that a song needs: its memory is in the song.
- MIDI controllers, pitch bend, SysEx and MIDI OUT: the tracker plays notes and the controls have routes of their own; nothing is plugged into MIDI OUT.
- Brand marks: not part of lemus, not drawn.
- The ROMs are not included and never fetched. Without them the unit is silent; nothing blocks playing.

## Runs live

Measured cost (native g++, 48 kHz, made up sounds): 21 % of real time with a busy pattern. The limit for a live machine here is about 30 % for a full kit (see the TR-808 audit), so nothing is rendered ahead of time.

### Differences from upstream

- Without the two program ROMs the sounds play from notes as in upstream's voice mode, and the play buttons play the first bank.
- Notes 35 to 58 are the drums at the places the app's other machines have them; the unit has them at 36 to 59 in an order of its own.
- Sync to Song sends Start, 24 clocks a beat and Stop as MIDI clock; upstream also sends Song Position when the song starts in the middle, here the unit starts from its own place.
- A key or pad that is pressed for less than the firmware needs to see it is held about 20 ms (lemus-wasm/src/panel_keys.h).
- A pad clicked with Shift is as strong as without: a click here is on or off. Notes carry their velocity.
- The unit's sixteen loudnesses are steep: a song's plain notes play at velocity 110 and accented ones at 127, 6 dB apart.
- Filter states below 1e-30 are set to zero once per block. Upstream's host rounds such numbers away; wasm cannot, and a kit that rings out would cost 94 % of real time.
- The display's characters are drawn from the dots the engine sends (lemus-wasm/src/lcd_dots.h), as the ROM is only in the worklet. Same dots.

## Measured

Wasm in node, 48 kHz, on a cloud machine shared with other jobs. It runs live.

- One sound of each of the eight outputs on every sixteenth: 25.7 % of real time, the slowest hundredth of the blocks 28 % of a block; ringing out 9.0 %. The 24 sounds one after another 13 %, asleep 3.3 %. The limit for a live machine here is about 30 %.
- The wasm equals the native build bit for bit in the five test pieces.
- Measured with noise in the ROMs' places. The sound with the real ROMs, and the unit's own sequencer with its real program, were not heard or run here. Not judged by ear, not run in a browser.
