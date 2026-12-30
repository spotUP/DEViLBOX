# Lemus TR-707 parameter audit - 2026-12-30

Upstream: https://github.com/lemus-dev/lemus @ cbbfb921ad9ddb9883ae058cafe2933d0f905153. Licence: AGPL-3.0; credit the lemus project. Not affiliated with Roland.
Sources read: machines/tr707/plugin/PluginProcessor.cpp and .h (parameters, keys, cables, power, notes, sync), HardwareView.cpp (front, rear, service, display), core/machine, lcdmap; docs/panel.json, docs/firmware.md.

**Result: 68 of 68 rows: 63 parameters in the editor, on the machine's own panel and by MIDI; the fifteen sounds as notes; the lamps; the display; the scope of the service view; the ROMs.**
Synth type `LemusTR707`, a package in `src/packages/lemus-tr707/`. It stands beside the MAME TR-707 the app has and does not replace it. The panel is upstream's own GUI, unchanged, compiled to `public/lemus-ui/tr707`; the engine is `public/lemus/tr707`, adapter `lemus-wasm/src/machines/tr707.cpp`. Values are stored in `config.lemus.params[]` in this order, knobs in the 0 to 10 of their dials; the memory of the unit and of its cartridge in `config.lemus.state`.

| # | Control | Kind | Range (default) | Config key | Editor control | On the panel | MIDI route |
|---|---|---|---|---|---|---|---|
| 1 | Accent | continuous | 0 to 10 (5) | `accent` | Sequencer: Knob (needs ROM) | knob | `lemus.accent`, CC 71 |
| 2 | BD Level | continuous | 0 to 10 (7.5) | `bd_level` | Levels: Knob | knob | `lemus.bd_level`, CC 24 |
| 3 | SD Level | continuous | 0 to 10 (7.5) | `sd_level` | Levels: Knob | knob | `lemus.sd_level`, CC 29 |
| 4 | LT Level | continuous | 0 to 10 (7.5) | `lt_level` | Levels: Knob | knob | `lemus.lt_level`, CC 48 |
| 5 | MT Level | continuous | 0 to 10 (7.5) | `mt_level` | Levels: Knob | knob | `lemus.mt_level`, CC 51 |
| 6 | HT Level | continuous | 0 to 10 (7.5) | `ht_level` | Levels: Knob | knob | `lemus.ht_level`, CC 54 |
| 7 | RIM/COW Level | continuous | 0 to 10 (7.5) | `rim_level` | Levels: Knob | knob | `lemus.rim_level`, CC 57 |
| 8 | HCP/TAMB Level | continuous | 0 to 10 (7.5) | `hcp_level` | Levels: Knob | knob | `lemus.hcp_level`, CC 60 |
| 9 | HH Level | continuous | 0 to 10 (7.5) | `hh_level` | Levels: Knob | knob | `lemus.hh_level`, CC 63 |
| 10 | Crash Level | continuous | 0 to 10 (7.5) | `crash_level` | Levels: Knob | knob | `lemus.crash_level`, CC 85 |
| 11 | Ride Level | continuous | 0 to 10 (7.5) | `ride_level` | Levels: Knob | knob | `lemus.ride_level`, CC 88 |
| 12 | Volume | continuous | 0 to 10 (7.5) | `volume` | Output: Knob | knob | `lemus.volume`, CC 7 |
| 13 | Tempo | continuous | 0 to 10 (3.5023593) | `tempo` | Sequencer: Knob (needs ROM) | knob | `lemus.tempo` |
| 14 | TM-1 Tempo | unit | 0 to 10 (3.375) | `tm1` | Service: Knob (needs ROM) | SERVICE | `lemus.tm1` |
| 15 | TM-2 Accent Min | unit | 0 to 10 (6.631) | `tm2` | Service: Knob (needs ROM) | SERVICE | `lemus.tm2` |
| 16 | TM-3 Accent Max | unit | 0 to 10 (3.486) | `tm3` | Service: Knob (needs ROM) | SERVICE | `lemus.tm3` |
| 17 | X2 Resonator | unit | 0.995 to 1.005 (1) | `resonator` | Service: Knob | SERVICE | `lemus.resonator` |
| 18 | Power | switch | 0 to 1 (1) | `power` | Output: Toggle | REAR: POWER switch | `lemus.power` |
| 19 | Sync to Song | switch (upstream parameter) | 0 to 1 (0) | `sync` | Sequencer: Toggle (needs ROM) | SYNC on the bar | `lemus.sync` |
| 20 | M-64C Cartridge | switch | 0 to 1 (0) | `cartridge` | Sequencer: Toggle (needs ROM) | switch | `lemus.cartridge` |
| 21 | Start/Stop Foot Switch | switch | 0 to 1 (0) | `foot` | Sequencer: Toggle (needs ROM) | switch | `lemus.foot` |
| 22 | BD Out Cable | cable | 0 to 1 (0) | `plug_bd` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_bd` |
| 23 | SD Out Cable | cable | 0 to 1 (0) | `plug_sd` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_sd` |
| 24 | LT Out Cable | cable | 0 to 1 (0) | `plug_lt` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_lt` |
| 25 | MT Out Cable | cable | 0 to 1 (0) | `plug_mt` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_mt` |
| 26 | HT Out Cable | cable | 0 to 1 (0) | `plug_ht` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_ht` |
| 27 | RIM/COW Out Cable | cable | 0 to 1 (0) | `plug_rim` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_rim` |
| 28 | HCP/TAMB Out Cable | cable | 0 to 1 (0) | `plug_hcp` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_hcp` |
| 29 | HH Out Cable | cable | 0 to 1 (0) | `plug_hh` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_hh` |
| 30 | Crash Out Cable | cable | 0 to 1 (0) | `plug_crash` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_crash` |
| 31 | Ride Out Cable | cable | 0 to 1 (0) | `plug_ride` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_ride` |
| 32 | Step Key 1 | key | 0 to 1 (0) | `key_1` | Panel Keys: Button (needs ROM) | key | `lemus.key_1` |
| 33 | Step Key 2 | key | 0 to 1 (0) | `key_2` | Panel Keys: Button (needs ROM) | key | `lemus.key_2` |
| 34 | Step Key 3 | key | 0 to 1 (0) | `key_3` | Panel Keys: Button (needs ROM) | key | `lemus.key_3` |
| 35 | Step Key 4 | key | 0 to 1 (0) | `key_4` | Panel Keys: Button (needs ROM) | key | `lemus.key_4` |
| 36 | Step Key 5 | key | 0 to 1 (0) | `key_5` | Panel Keys: Button (needs ROM) | key | `lemus.key_5` |
| 37 | Step Key 6 | key | 0 to 1 (0) | `key_6` | Panel Keys: Button (needs ROM) | key | `lemus.key_6` |
| 38 | Step Key 7 | key | 0 to 1 (0) | `key_7` | Panel Keys: Button (needs ROM) | key | `lemus.key_7` |
| 39 | Step Key 8 | key | 0 to 1 (0) | `key_8` | Panel Keys: Button (needs ROM) | key | `lemus.key_8` |
| 40 | Step Key 9 | key | 0 to 1 (0) | `key_9` | Panel Keys: Button (needs ROM) | key | `lemus.key_9` |
| 41 | Step Key 10 | key | 0 to 1 (0) | `key_10` | Panel Keys: Button (needs ROM) | key | `lemus.key_10` |
| 42 | Step Key 11 | key | 0 to 1 (0) | `key_11` | Panel Keys: Button (needs ROM) | key | `lemus.key_11` |
| 43 | Step Key 12 | key | 0 to 1 (0) | `key_12` | Panel Keys: Button (needs ROM) | key | `lemus.key_12` |
| 44 | Step Key 13 | key | 0 to 1 (0) | `key_13` | Panel Keys: Button (needs ROM) | key | `lemus.key_13` |
| 45 | Step Key 14 | key | 0 to 1 (0) | `key_14` | Panel Keys: Button (needs ROM) | key | `lemus.key_14` |
| 46 | Step Key 15 | key | 0 to 1 (0) | `key_15` | Panel Keys: Button (needs ROM) | key | `lemus.key_15` |
| 47 | Step Key 16 | key | 0 to 1 (0) | `key_16` | Panel Keys: Button (needs ROM) | key | `lemus.key_16` |
| 48 | Start | key | 0 to 1 (0) | `key_start` | Panel Keys: Button (needs ROM) | key | `lemus.key_start` |
| 49 | Stop/Cont | key | 0 to 1 (0) | `key_stop` | Panel Keys: Button (needs ROM) | key | `lemus.key_stop` |
| 50 | Enter | key | 0 to 1 (0) | `key_enter` | Panel Keys: Button (needs ROM) | key | `lemus.key_enter` |
| 51 | Shift | key | 0 to 1 (0) | `key_shift` | Panel Keys: Button (needs ROM) | key | `lemus.key_shift` |
| 52 | Pattern Clear | key | 0 to 1 (0) | `key_clear` | Panel Keys: Button (needs ROM) | key | `lemus.key_clear` |
| 53 | Scale | key | 0 to 1 (0) | `key_scale` | Panel Keys: Button (needs ROM) | key | `lemus.key_scale` |
| 54 | Last Step | key | 0 to 1 (0) | `key_last` | Panel Keys: Button (needs ROM) | key | `lemus.key_last` |
| 55 | Instrument/Guide | key | 0 to 1 (0) | `key_inst` | Panel Keys: Button (needs ROM) | key | `lemus.key_inst` |
| 56 | Tempo/Measure | key | 0 to 1 (0) | `key_tempo` | Panel Keys: Button (needs ROM) | key | `lemus.key_tempo` |
| 57 | Track | key | 0 to 1 (0) | `key_track` | Panel Keys: Button (needs ROM) | key | `lemus.key_track` |
| 58 | Pattern | key | 0 to 1 (0) | `key_pattern` | Panel Keys: Button (needs ROM) | key | `lemus.key_pattern` |
| 59 | Shuffle/Flam | key | 0 to 1 (0) | `key_shuffle` | Panel Keys: Button (needs ROM) | key | `lemus.key_shuffle` |
| 60 | Group A | key | 0 to 1 (0) | `key_a` | Panel Keys: Button (needs ROM) | key | `lemus.key_a` |
| 61 | Group B | key | 0 to 1 (0) | `key_b` | Panel Keys: Button (needs ROM) | key | `lemus.key_b` |
| 62 | Group C | key | 0 to 1 (0) | `key_c` | Panel Keys: Button (needs ROM) | key | `lemus.key_c` |
| 63 | Group D | key | 0 to 1 (0) | `key_d` | Panel Keys: Button (needs ROM) | key | `lemus.key_d` |
| 64 | Sounds | notes | velocity 1 to 127 | none | none: the tracker, pads and MIDI play them | step keys, with the program | notes: 35/36 BD 1/2, 38/40 SD 1/2, 41/43 LT, 45/47 MT, 48/50 HT, 37 RS, 56 CB, 39 HCP, 54 TMB, 42/44 CH, 46 OH, 49 Crash, 51 Ride |
| 65 | Lamps: 24 LEDs of the matrix, the cartridge red and green, running | lamps | on / off | `onLamps` bits 0 to 26 | header row | lamps | - |
| 66 | Display: pattern grid, digits, modes | LCD | segments | `onLevels` | none: it needs the unit's sequencer, whose keys are on the panel | display | - |
| 67 | Scope: probe, time base, volts, trigger | service tool | - | none, as upstream | none: it needs the drawn board | SERVICE | - |
| 68 | ROMs: the program and four of sounds | files | 16384 and 4 x 32768 bytes | browser store `lemus-tr707` | the note and its button | the note above the panel | - |

## Not applicable (with the reason)

- The sound of the MULTI OUT jacks: an instrument has one output in DEViLBOX. A cable takes its sound out of the mix, as on the unit, and the sound is then silent.
- DIN SYNC and MIDI jacks: Sync to Song and the tracker's notes stand for the plugs. TAPE jacks and the rim shot's trigger: DEViLBOX has nothing to plug in.
- Brand marks: not part of lemus, not drawn.
- The ROMs are not included and never fetched. A sound whose ROM is missing is silent; nothing blocks playing.

## Runs live

Measured cost (native g++, 48 kHz, made up sounds): 10.5 % of real time with a busy pattern, 1.3 % idle. The limit for a live machine here is about 30 % for a full kit (see the TR-808 audit), so nothing is rendered ahead of time and nothing differs from the live engine.


### Measured (wasm in node, 48 kHz, cloud machine shared with other jobs)

- 15 drums on every sixteenth: 9.2 % of real time, the slowest hundredth of the blocks 11 % of a block; ringing out 2.6 %. The unit's voices one after another 6.3 %, asleep 1.7 %.
- The wasm equals the native build bit for bit in the five test pieces.
- Measured with noise in the ROMs' places. The sound with the real ROMs, and the unit's own sequencer with its real program, were not heard or run here. Not judged by ear, not run in a browser.
