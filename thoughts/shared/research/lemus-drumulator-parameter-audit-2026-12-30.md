# Lemus Drumulator parameter audit - 2026-12-30

Upstream: https://github.com/lemus-dev/lemus @ cbbfb921ad9ddb9883ae058cafe2933d0f905153. Licence: AGPL-3.0; credit the lemus project. Not affiliated with E-mu Systems.
Sources read: machines/drumulator/plugin/PluginProcessor.cpp and .h (parameters, keys, trimmers, jumpers, power, notes, sync), HardwareView.cpp (front, rear, service), core/machine, board, analog; docs/panel.json, docs/firmware.md.

**Result: 43 of 43 rows: 39 parameters in the editor, on the machine's own panel and by MIDI; the twelve sounds and the metronome as notes; the lamps; the two displays; the ROMs.**
Synth type `LemusDrumulator`, a package in `src/packages/lemus-drumulator/`. The panel is upstream's own GUI, compiled to `public/lemus-ui/drumulator`; the engine is `public/lemus/drumulator`, adapter `lemus-wasm/src/machines/drumulator.cpp`. Values are stored in `config.lemus.params[]` in this order; the battery memory in `config.lemus.state`.

| # | Control | Kind | Range (default) | Config key | Editor control | On the panel | MIDI route |
|---|---|---|---|---|---|---|---|
| 1 | Mix Volume | continuous | 0 to 10 (7.5) | `mix` | Output: Knob | knob | `lemus.mix`, CC 7 |
| 2 | Metronome Volume | continuous | 0 to 10 (5) | `metronome` | Output: Knob | knob | `lemus.metronome`, CC 24 |
| 3 | Slider | continuous | 0 to 10 (5) | `slider` | Sequencer: Knob (needs ROM) | knob | `lemus.slider`, CC 71 |
| 4 | RT4 Lo Tom IF Trim | unit | 0 to 10 (4.69202557) | `rt4` | Service: Knob | SERVICE | `lemus.rt4`, CC 48 |
| 5 | RT3 Mid Tom IF Trim | unit | 0 to 10 (4.69202557) | `rt3` | Service: Knob | SERVICE | `lemus.rt3`, CC 51 |
| 6 | LT OSC Jumper | unit | 0 to 1 (0) | `osc_lt` | Service: Toggle | SERVICE | `lemus.osc_lt` |
| 7 | MT OSC Jumper | unit | 0 to 1 (0) | `osc_mt` | Service: Toggle | SERVICE | `lemus.osc_mt` |
| 8 | Power | switch | 0 to 1 (1) | `power` | Output: Toggle | REAR: POWER switch | `lemus.power` |
| 9 | Sync to Song | switch (upstream parameter) | 0 to 1 (0) | `sync` | Sequencer: Toggle (needs ROM) | SYNC on the bar | `lemus.sync` |
| 10 | Pad A | key | 0 to 1 (0) | `key_play_a` | Panel Keys: Button (needs ROM) | key | `lemus.key_play_a` |
| 11 | Pad B | key | 0 to 1 (0) | `key_play_b` | Panel Keys: Button (needs ROM) | key | `lemus.key_play_b` |
| 12 | Pad C | key | 0 to 1 (0) | `key_play_c` | Panel Keys: Button (needs ROM) | key | `lemus.key_play_c` |
| 13 | Pad D | key | 0 to 1 (0) | `key_play_d` | Panel Keys: Button (needs ROM) | key | `lemus.key_play_d` |
| 14 | Run/Stop | key | 0 to 1 (0) | `key_run` | Panel Keys: Button (needs ROM) | key | `lemus.key_run` |
| 15 | Foot Switch 1 | key | 0 to 1 (0) | `key_foot1` | Panel Keys: Button (needs ROM) | key | `lemus.key_foot1` |
| 16 | Foot Switch 2 | key | 0 to 1 (0) | `key_foot2` | Panel Keys: Button (needs ROM) | key | `lemus.key_foot2` |
| 17 | Cassette | key | 0 to 1 (0) | `key_cassette` | Panel Keys: Button (needs ROM) | key | `lemus.key_cassette` |
| 18 | External Clock | key | 0 to 1 (0) | `key_extclock` | Panel Keys: Button (needs ROM) | key | `lemus.key_extclock` |
| 19 | Tempo | key | 0 to 1 (0) | `key_tempo` | Panel Keys: Button (needs ROM) | key | `lemus.key_tempo` |
| 20 | Accent | key | 0 to 1 (0) | `key_accent` | Panel Keys: Button (needs ROM) | key | `lemus.key_accent` |
| 21 | Level | key | 0 to 1 (0) | `key_level` | Panel Keys: Button (needs ROM) | key | `lemus.key_level` |
| 22 | Song / Segment | key | 0 to 1 (0) | `key_song` | Panel Keys: Button (needs ROM) | key | `lemus.key_song` |
| 23 | Percussion / Drums | key | 0 to 1 (0) | `key_perc` | Panel Keys: Button (needs ROM) | key | `lemus.key_perc` |
| 24 | Select / Auto Correct | key | 0 to 1 (0) | `key_select` | Panel Keys: Button (needs ROM) | key | `lemus.key_select` |
| 25 | Repeat / Swing | key | 0 to 1 (0) | `key_repeat` | Panel Keys: Button (needs ROM) | key | `lemus.key_repeat` |
| 26 | End / Copy | key | 0 to 1 (0) | `key_end` | Panel Keys: Button (needs ROM) | key | `lemus.key_end` |
| 27 | Down / Measure Length | key | 0 to 1 (0) | `key_meas` | Panel Keys: Button (needs ROM) | key | `lemus.key_meas` |
| 28 | Up / Segment Length | key | 0 to 1 (0) | `key_seg` | Panel Keys: Button (needs ROM) | key | `lemus.key_seg` |
| 29 | Insert / Erase | key | 0 to 1 (0) | `key_insert` | Panel Keys: Button (needs ROM) | key | `lemus.key_insert` |
| 30 | Delete / Record | key | 0 to 1 (0) | `key_delete` | Panel Keys: Button (needs ROM) | key | `lemus.key_delete` |
| 31 | Enter | key | 0 to 1 (0) | `key_enter` | Panel Keys: Button (needs ROM) | key | `lemus.key_enter` |
| 32 | 1 Clave / Bass | key | 0 to 1 (0) | `key_1` | Panel Keys: Button (needs ROM) | key | `lemus.key_1` |
| 33 | 2 Cowbell / Snare | key | 0 to 1 (0) | `key_2` | Panel Keys: Button (needs ROM) | key | `lemus.key_2` |
| 34 | 3 Claps / Rim | key | 0 to 1 (0) | `key_3` | Panel Keys: Button (needs ROM) | key | `lemus.key_3` |
| 35 | 4 Hi-Hat Open / Hi Tom | key | 0 to 1 (0) | `key_4` | Panel Keys: Button (needs ROM) | key | `lemus.key_4` |
| 36 | 5 Hi-Hat Closed / Mid Tom | key | 0 to 1 (0) | `key_5` | Panel Keys: Button (needs ROM) | key | `lemus.key_5` |
| 37 | 6 Cymbal / Lo Tom | key | 0 to 1 (0) | `key_6` | Panel Keys: Button (needs ROM) | key | `lemus.key_6` |
| 38 | 7 Load / Metronome | key | 0 to 1 (0) | `key_7` | Panel Keys: Button (needs ROM) | key | `lemus.key_7` |
| 39 | 8 Save / Memory | key | 0 to 1 (0) | `key_8` | Panel Keys: Button (needs ROM) | key | `lemus.key_8` |
| 40 | Sounds | notes | 15 steps of velocity, 2.31 dB apart | none | none: the tracker, pads and MIDI play them | pads A to D and keys 1 to 6, with the operating system | notes: 35/36 bass, 38/40 snare, 37 rim, 39 claps, 41/43 low tom, 45/47 mid tom, 48/50 high tom, 42/44 closed hat, 46 open hat, 49/51 cymbal, 56 cowbell, 59 clave, 60 metronome |
| 41 | Lamps: Run/Stop, Drums, Percussion, Segment, Song, External Clock, Cassette, MIDI mode | lamps | on / off | `onLamps` | header row | lamps | - |
| 42 | Two displays of two digits | digits | segments | `onLevels` 0 to 3 | none: they need the unit's sequencer, whose keys are on the panel | displays | - |
| 43 | ROMs: the operating system and four of sounds | files | 8192 and 4 x 16384 bytes | browser store `lemus-drumulator` | the note and its button | the note above the panel | - |

## Not applicable (with the reason)

- The channel output jacks: an instrument has one output in DEViLBOX, and on the unit they do not take a sound out of the mix.
- GATE inputs A to D: they are wired beside the pads, which are here. CLOCK and CASSETTE jacks: Sync to Song stands for the clock; tape is not emulated upstream beyond its factory patterns. MIDI IN: the tracker's notes play the sounds.
- The scope of the service view: it has no signal on this page.
- Brand marks: not part of lemus, not drawn.
- The ROMs are not included and never fetched. A sound whose ROM is missing is silent; the metronome needs none. Nothing blocks playing.

## Runs live

Measured cost (native g++, 48 kHz, made up sounds): 5 % of real time with a busy pattern, 1.6 % idle. The limit for a live machine here is about 30 % for a full kit (see the TR-808 audit), so nothing is rendered ahead of time.

### Differences from upstream

- Without the operating system the CPU runs three instructions of our own, or the pulse of the metronome, which the CPU's cycles time, would never end.
- Filter states below 1e-30 are set to zero once per block. Upstream's host rounds such numbers away; wasm cannot, and a fading tom would cost 30 to 40 % of real time.
- A newly loaded operating system clears the unit's memory, about 6 s of its time, at once.


### Measured (wasm in node, 48 kHz, cloud machine shared with other jobs)

- 13 sounds on every sixteenth: 8.1 % of real time, the slowest hundredth of the blocks 10 % of a block; ringing out 3.2 %. The sounds one after another 4.9 %, asleep 2.1 %.
- The wasm equals the native build bit for bit in the five test pieces.
- Measured with noise in the ROMs' places. The sound with the real ROMs, and the unit's own sequencer with its real operating system, were not heard or run here. Not judged by ear, not run in a browser.
