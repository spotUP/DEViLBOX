# Lemus TR-606 parameter audit - 2026-12-30

Upstream: https://github.com/lemus-dev/lemus @ cbbfb921ad9ddb9883ae058cafe2933d0f905153. Licence: AGPL-3.0; credit the lemus project. Not affiliated with Roland.
Sources read: machines/tr606/plugin/PluginProcessor.cpp and Service.h (parameters, trimmers, pulses, notes, sync, power), HardwareView.cpp and HardwareService.cpp (front, service), core/machine, tempo, voiceboard; docs/panel.json, docs/firmware.md.

**Result: 41 of 41 rows: 37 parameters in the editor, on the machine's own panel and by MIDI; the seven voices as notes; the lamps; the scope of the service view; the ROM.**
Synth type `LemusTR606`, a package in `src/packages/lemus-tr606/`. It stands beside the other drum machines of the app and replaces none. The panel is upstream's own GUI, unchanged, compiled to `public/lemus-ui/tr606`; the engine is `public/lemus/tr606`, adapter `lemus-wasm/src/machines/tr606.cpp`. Values are stored in `config.lemus.params[]` in this order, knobs in the 0 to 10 of their readouts; the pattern memory in `config.lemus.state`.

| # | Control | Kind | Range (default) | Config key | Editor control | On the panel | MIDI route |
|---|---|---|---|---|---|---|---|
| 1 | Accent Level | continuous | 0 to 10 (5) | `ac_level` | Levels: Knob | knob | `lemus.ac_level`, CC 71 |
| 2 | BD Level | continuous | 0 to 10 (7) | `bd_level` | Levels: Knob | knob | `lemus.bd_level`, CC 24 |
| 3 | SD Level | continuous | 0 to 10 (7) | `sd_level` | Levels: Knob | knob | `lemus.sd_level`, CC 29 |
| 4 | L/H Tom Level | continuous | 0 to 10 (7) | `tom_level` | Levels: Knob | knob | `lemus.tom_level`, CC 48 |
| 5 | CY Level | continuous | 0 to 10 (7) | `cy_level` | Levels: Knob | knob | `lemus.cy_level`, CC 85 |
| 6 | O/C Hi-Hat Level | continuous | 0 to 10 (7) | `hh_level` | Levels: Knob | knob | `lemus.hh_level`, CC 63 |
| 7 | Power / Volume | continuous | 0 to 10 (7) | `volume` | Output: Knob | knob | `lemus.volume`, CC 7 |
| 8 | Tempo | continuous | 0 to 10 (4.5579635) | `tempo` | Sequencer: Knob | knob | `lemus.tempo` |
| 9 | TM3 Noise Generator | unit | 0 to 10 (5) | `tm3` | Service: Knob | SERVICE | `lemus.tm3` |
| 10 | TM2 Tempo Clock | unit | 0 to 10 (4.2432217) | `tm2` | Service: Knob | SERVICE | `lemus.tm2` |
| 11 | Mode | switch | 0 to 3 (2) | `mode` | Sequencer: CustomSelect (needs ROM) | switch | `lemus.mode` |
| 12 | Track / Instrument | switch | 0 to 7 (0) | `instrument` | Sequencer: CustomSelect (needs ROM) | switch | `lemus.instrument` |
| 13 | Scale | switch | 0 to 3 (0) | `scale` | Sequencer: CustomSelect (needs ROM) | switch | `lemus.scale` |
| 14 | TM1 INT Clock | unit | 0 to 10 (5) | `tm1` | Service: Knob (needs ROM) | SERVICE | `lemus.tm1` |
| 15 | T1 CPU Clock | unit | 0 to 10 (5) | `t1` | Service: Knob (needs ROM) | SERVICE | `lemus.t1` |
| 16 | Run/Stop | switch | 0 to 1 (0) | `run` | Sequencer: Toggle (needs ROM) | switch | `lemus.run` |
| 17 | Sync to Song | switch (upstream parameter) | 0 to 1 (0) | `sync` | Sequencer: Toggle (needs ROM) | SYNC on the bar | `lemus.sync` |
| 18 | Step Key 1 | key | 0 to 1 (0) | `key_1` | Panel Keys: Button (needs ROM) | key | `lemus.key_1` |
| 19 | Step Key 2 | key | 0 to 1 (0) | `key_2` | Panel Keys: Button (needs ROM) | key | `lemus.key_2` |
| 20 | Step Key 3 | key | 0 to 1 (0) | `key_3` | Panel Keys: Button (needs ROM) | key | `lemus.key_3` |
| 21 | Step Key 4 | key | 0 to 1 (0) | `key_4` | Panel Keys: Button (needs ROM) | key | `lemus.key_4` |
| 22 | Step Key 5 | key | 0 to 1 (0) | `key_5` | Panel Keys: Button (needs ROM) | key | `lemus.key_5` |
| 23 | Step Key 6 | key | 0 to 1 (0) | `key_6` | Panel Keys: Button (needs ROM) | key | `lemus.key_6` |
| 24 | Step Key 7 | key | 0 to 1 (0) | `key_7` | Panel Keys: Button (needs ROM) | key | `lemus.key_7` |
| 25 | Step Key 8 | key | 0 to 1 (0) | `key_8` | Panel Keys: Button (needs ROM) | key | `lemus.key_8` |
| 26 | Step Key 9 | key | 0 to 1 (0) | `key_9` | Panel Keys: Button (needs ROM) | key | `lemus.key_9` |
| 27 | Step Key 10 | key | 0 to 1 (0) | `key_10` | Panel Keys: Button (needs ROM) | key | `lemus.key_10` |
| 28 | Step Key 11 | key | 0 to 1 (0) | `key_11` | Panel Keys: Button (needs ROM) | key | `lemus.key_11` |
| 29 | Step Key 12 | key | 0 to 1 (0) | `key_12` | Panel Keys: Button (needs ROM) | key | `lemus.key_12` |
| 30 | Step Key 13 | key | 0 to 1 (0) | `key_13` | Panel Keys: Button (needs ROM) | key | `lemus.key_13` |
| 31 | Step Key 14 | key | 0 to 1 (0) | `key_14` | Panel Keys: Button (needs ROM) | key | `lemus.key_14` |
| 32 | Step Key 15 | key | 0 to 1 (0) | `key_15` | Panel Keys: Button (needs ROM) | key | `lemus.key_15` |
| 33 | Step Key 16 | key | 0 to 1 (0) | `key_16` | Panel Keys: Button (needs ROM) | key | `lemus.key_16` |
| 34 | Pattern Clear | key | 0 to 1 (0) | `key_clear` | Panel Keys: Button (needs ROM) | key | `lemus.key_clear` |
| 35 | Function | key | 0 to 1 (0) | `key_function` | Panel Keys: Button (needs ROM) | key | `lemus.key_function` |
| 36 | Pattern Group | key | 0 to 1 (0) | `key_group` | Panel Keys: Button (needs ROM) | key | `lemus.key_group` |
| 37 | Tap | key | 0 to 1 (0) | `key_tap` | Panel Keys: Button (needs ROM) | key | `lemus.key_tap` |
| 38 | Voices | notes | plain, accented from velocity 100 | none | none: the tracker, pads and MIDI play them | step keys 2 to 8, without the ROM, as printed at TRACK/INSTRUMENT | notes: 35/36 BD, 38/40 SD, 41/43/45 LT, 47/48/50 HT, 49 CY, 46 OH, 42/44 CH |
| 39 | Lamps: 16 steps, pattern groups I and II, running, a strike of each voice | lamps | on / off | `onLamps` bits 0 to 25 | header row | lamps | - |
| 40 | Scope: probe, time base, volts, trigger, the test strike | service tool | - | none, as upstream | none: it needs the drawn boards | SERVICE | - |
| 41 | ROM: the CPU program | file | 2048 bytes | browser store `lemus-tr606` | the note and its button | the note above the panel | - |

## Not applicable (with the reason)

- PHONES, OUTPUT and the DC jack: an instrument has one output in DEViLBOX and no power supply.
- DIN SYNC jack and its switch: Sync to Song stands for the plug. TRIGGER OUT and the foot switch: DEViLBOX has nothing to plug in; Tap and Run/Stop are on the front.
- Batteries: the pattern memory is saved with the song.
- MIDI hold-back (upstream delays notes by the CPU's latency so a host can line both up): notes sound at once here.
- Brand marks: not part of lemus, not drawn.
- The ROM is not included and never fetched. Without it the rows marked "needs ROM" do nothing; nothing blocks playing.

## Rendered ahead of time (owner, 2026-12-29: slow drum machines become samples)

Measured cost of the live board on the cloud machine (native g++, 48 kHz), share of real time: BD 17 %, SD 32, LT 25, HT 27, CY 49, OH 57, CH 47, all 107 %, the slowest hundredth of the blocks up to twice a block. The limit for a live machine here is about 30 % for a full kit (see the TR-808 audit). So its hits are rendered by the shared module of the TR-808 and TR-909.

- Each hit is rendered plain and accented; four different strikes of the voices with noise, two of the toms, one of BD.
- LEVEL knobs act at once by a curve measured on the board until the new hit is there. Volume renders nothing.
- Tempo and TM2 render the open hat again: the pulses of the unit's clock end its envelope. From 38 to 312 bpm it falls by 30 dB in 1256 to 291 ms.

### Differences from the live circuits

- The noise runs free in the circuit: no two strikes are the same. Here four strikes take turns, two for the toms.
- A voice struck again while it rings: the new hit is added to the ringing one, but for the low tom, where the old one gives way in 5 ms. Left against the live engine: BD -87 dB; HT -26; LT -11 at 62 ms, -17 at 125, -26 at 250. The voices of noise never match sample for sample, live or rendered.
- CH after OH: the open hat fades with a time constant of 80 ms. Live it falls faster at first and slower from 25 dB down, so 0.2 s later the rest of an accented open hat is up to 10 dB lower here, more than 30 dB under the rhythm. The closed hat that cuts an open one is 2 to 4 dB louder live for its first 40 ms: it charges an envelope that is not empty.
- Different voices on one step sum exactly (-43 to -52 dB; both toms -25), but for two pairs, which have a hit of their own: OH and CH share an envelope, and CY and CH the metal oscillators, so together they are 2.7 dB louder than two strikes apart. CY and OH on one step are the sum of two.
- A knob turned while a voice rings changes the next strike, not the ringing one; LEVEL and Volume change both.


### Measured (node, 48 kHz, one render thread, cloud machine shared with other jobs)

- First strikes after opening: 11.1 s. The whole kit: 35.9 s, 10.42 MB; at the slowest Tempo 12.60 MB.
- The first strikes at the default settings are shipped as 16-bit FLAC, one file for 44.1 and one for 48 kHz (public/lemus/hits, made by tools/render-lemus-hits.ts): 528 and 562 KB. A new instrument loads the file of its rate and is ready after 1.7 s in headless Chrome on the same loaded machine, 17.6 s without the file. Each strike is tied to the wasm, its settings and the rate; a moved control, a rebuilt engine, another rate or a file that does not load renders the hit as before.
- From a turned knob to the new sound: BD Level 0.1 s; SD Level 0.2 to 0.3; L/H Tom Level 0.3 to 1.1; CY Level 1.2 to 2.6; O/C Hi-Hat Level 0.5 to 5.6; Accent Level 0.4 to 4.6; Tempo 0.6 to 2.1; TM3 0.3 to 1.7; TM2 0.4 to 2.4. LEVEL knobs are heard at once by the curve.
- Seven voices on every sixteenth: 2.7 % of real time in the worklet. The live board in wasm: 47 % for the voices one after another, 172 % for all at once (worst block 440 %).
- The wasm equals the native build bit for bit in the five test pieces.
- Not judged by ear, not run in a browser.
