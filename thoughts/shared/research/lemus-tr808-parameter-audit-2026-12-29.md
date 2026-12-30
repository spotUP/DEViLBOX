# Lemus TR-808 parameter audit - 2026-12-29

Upstream: https://github.com/lemus-dev/lemus @ cbbfb921ad9ddb9883ae058cafe2933d0f905153. Licence: AGPL-3.0; credit the lemus project. Not affiliated with Roland.
Sources read: machines/tr808/plugin/PluginProcessor.cpp and .h (parameters, keys, cables, power, units, notes, control changes), plugin/HardwareView.cpp and HardwareService.cpp (front, rear, service), core/machine, voiceboard, revisions, trimmers; docs/panel.json, docs/boards.json; tr808.cpp (ROM).

**Result: 80 of 80 rows: 76 parameters in the editor, on the machine's own panel and by MIDI; the eleven voices as notes; the lamps; the scope of the service view; the ROM.**
Synth type `LemusTR808`, a package in `src/packages/lemus-tr808/`. It stands beside the TR808 (io-808) and ReRebirth808 the app has and replaces neither. The panel is upstream's own GUI, unchanged, compiled to `public/lemus-ui/tr808`; the engine is `public/lemus/tr808`, adapter `lemus-wasm/src/machines/tr808.cpp`. Values are stored in `config.lemus.params[]` in this order, knobs in the 0 to 10 of their dials.

| # | Control | Kind | Range (default) | Config key | Editor control | On the panel | MIDI route |
|---|---|---|---|---|---|---|---|
| 1 | Accent Level | continuous | 0 to 10 (7.5) | `ac_level` | Output: Knob | knob | `lemus.ac_level`, CC 71 |
| 2 | BD Level | continuous | 0 to 10 (7.5) | `bd_level` | Bass Drum: Knob | knob | `lemus.bd_level`, CC 24 |
| 3 | BD Tone | continuous | 0 to 10 (5) | `bd_tone` | Bass Drum: Knob | knob | `lemus.bd_tone`, CC 21 |
| 4 | BD Decay | continuous | 0 to 10 (5) | `bd_decay` | Bass Drum: Knob | knob | `lemus.bd_decay`, CC 23 |
| 5 | SD Level | continuous | 0 to 10 (7.5) | `sd_level` | Snare Drum: Knob | knob | `lemus.sd_level`, CC 29 |
| 6 | SD Tone | continuous | 0 to 10 (5) | `sd_tone` | Snare Drum: Knob | knob | `lemus.sd_tone`, CC 25 |
| 7 | SD Snappy | continuous | 0 to 10 (5) | `sd_snappy` | Snare Drum: Knob | knob | `lemus.sd_snappy`, CC 26 |
| 8 | LT/LC Level | continuous | 0 to 10 (7.5) | `lt_level` | Low Tom / Conga: Knob | knob | `lemus.lt_level`, CC 48 |
| 9 | LT/LC Tuning | continuous | 0 to 10 (5) | `lt_tuning` | Low Tom / Conga: Knob | knob | `lemus.lt_tuning`, CC 46 |
| 10 | MT/MC Level | continuous | 0 to 10 (7.5) | `mt_level` | Mid Tom / Conga: Knob | knob | `lemus.mt_level`, CC 51 |
| 11 | MT/MC Tuning | continuous | 0 to 10 (5) | `mt_tuning` | Mid Tom / Conga: Knob | knob | `lemus.mt_tuning`, CC 49 |
| 12 | HT/HC Level | continuous | 0 to 10 (7.5) | `ht_level` | Hi Tom / Conga: Knob | knob | `lemus.ht_level`, CC 54 |
| 13 | HT/HC Tuning | continuous | 0 to 10 (5) | `ht_tuning` | Hi Tom / Conga: Knob | knob | `lemus.ht_tuning`, CC 52 |
| 14 | RS/CL Level | continuous | 0 to 10 (7.5) | `rs_level` | Rim Shot / Claves: Knob | knob | `lemus.rs_level`, CC 57 |
| 15 | CP/MA Level | continuous | 0 to 10 (7.5) | `cp_level` | Clap / Maracas: Knob | knob | `lemus.cp_level`, CC 60 |
| 16 | CB Level | continuous | 0 to 10 (7.5) | `cb_level` | Cowbell: Knob | knob | `lemus.cb_level`, CC 88 |
| 17 | CY Level | continuous | 0 to 10 (7.5) | `cy_level` | Cymbal: Knob | knob | `lemus.cy_level`, CC 85 |
| 18 | CY Tone | continuous | 0 to 10 (5) | `cy_tone` | Cymbal: Knob | knob | `lemus.cy_tone`, CC 83 |
| 19 | CY Decay | continuous | 0 to 10 (5) | `cy_decay` | Cymbal: Knob | knob | `lemus.cy_decay`, CC 84 |
| 20 | OH Level | continuous | 0 to 10 (7.5) | `oh_level` | Hi-Hats: Knob | knob | `lemus.oh_level`, CC 82 |
| 21 | OH Decay | continuous | 0 to 10 (5) | `oh_decay` | Hi-Hats: Knob | knob | `lemus.oh_decay`, CC 81 |
| 22 | CH Level | continuous | 0 to 10 (7.5) | `ch_level` | Hi-Hats: Knob | knob | `lemus.ch_level`, CC 63 |
| 23 | Master Volume | continuous | 0 to 10 (7) | `volume` | Output: Knob | knob | `lemus.volume`, CC 7 |
| 24 | Low Conga | switch | 0 to 1 (0) | `lc` | Low Tom / Conga: Toggle | slide switch | `lemus.lc` |
| 25 | Mid Conga | switch | 0 to 1 (0) | `mc` | Mid Tom / Conga: Toggle | slide switch | `lemus.mc` |
| 26 | Hi Conga | switch | 0 to 1 (0) | `hc` | Hi Tom / Conga: Toggle | slide switch | `lemus.hc` |
| 27 | Claves | switch | 0 to 1 (0) | `cl` | Rim Shot / Claves: Toggle | slide switch | `lemus.cl` |
| 28 | Maracas | switch | 0 to 1 (0) | `ma` | Clap / Maracas: Toggle | slide switch | `lemus.ma` |
| 29 | Circuit | unit | 0 to 1 (1) | `revision` | Service: CustomSelect | SERVICE: CIRCUIT row | `lemus.revision` |
| 30 | BD Decay Max | part | 0.804 to 1.185 (0.804) | `bddecaymax` | Service: Knob | SERVICE: PARTS row | `lemus.bddecaymax` |
| 31 | TM3 C.P. Offset | trimmer | 0 to 10 (3.7) | `tm_cp` | Service: Knob | SERVICE: trimmer row and the trimmer on the board | `lemus.tm_cp` |
| 32 | TM4 W.N. Level | trimmer | 0 to 10 (6.5907907) | `tm_noise` | Service: Knob | SERVICE: trimmer row and the trimmer on the board | `lemus.tm_noise` |
| 33 | TM1 Cowbell Freq.1 | trimmer | 0 to 10 (9.158062) | `tm_cb1` | Service: Knob | SERVICE: trimmer row and the trimmer on the board | `lemus.tm_cb1` |
| 34 | TM2 Cowbell Freq.2 | trimmer | 0 to 10 (8.1989145) | `tm_cb2` | Service: Knob | SERVICE: trimmer row and the trimmer on the board | `lemus.tm_cb2` |
| 35 | BD Multi Out Cable | cable | 0 to 1 (0) | `plug_bd` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_bd` |
| 36 | SD Multi Out Cable | cable | 0 to 1 (0) | `plug_sd` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_sd` |
| 37 | LT/LC Multi Out Cable | cable | 0 to 1 (0) | `plug_lt` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_lt` |
| 38 | MT/MC Multi Out Cable | cable | 0 to 1 (0) | `plug_mt` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_mt` |
| 39 | HT/HC Multi Out Cable | cable | 0 to 1 (0) | `plug_ht` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_ht` |
| 40 | RS/CL Multi Out Cable | cable | 0 to 1 (0) | `plug_rs` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_rs` |
| 41 | CP/MA Multi Out Cable | cable | 0 to 1 (0) | `plug_cp` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_cp` |
| 42 | CB Multi Out Cable | cable | 0 to 1 (0) | `plug_cb` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_cb` |
| 43 | CY Multi Out Cable | cable | 0 to 1 (0) | `plug_cy` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_cy` |
| 44 | OH Multi Out Cable | cable | 0 to 1 (0) | `plug_oh` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_oh` |
| 45 | CH Multi Out Cable | cable | 0 to 1 (0) | `plug_ch` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_ch` |
| 46 | Power | switch | 0 to 1 (1) | `power` | Output: Toggle | POWER button | `lemus.power` |
| 47 | Tempo | continuous | 0 to 10 (6.2893402) | `tempo` | Sequencer: Knob (needs ROM) | dial | `lemus.tempo` |
| 48 | Fine | continuous | 0 to 10 (5) | `fine` | Sequencer: Knob (needs ROM) | knob | `lemus.fine` |
| 49 | Mode | rotary switch | 0 to 5 (3) | `mode` | Sequencer: CustomSelect (needs ROM) | rotary knob | `lemus.mode` |
| 50 | Instrument / Rhythm Track | rotary switch | 0 to 11 (0) | `instrument` | Sequencer: CustomSelect (needs ROM) | rotary knob | `lemus.instrument` |
| 51 | Auto Fill In | rotary switch | 0 to 5 (0) | `autofill` | Sequencer: CustomSelect (needs ROM) | rotary knob | `lemus.autofill` |
| 52 | Basic Variation | switch | 0 to 2 (0) | `variation` | Sequencer: CustomSelect (needs ROM) | lever | `lemus.variation` |
| 53 | I/F Variation | switch | 0 to 1 (0) | `ifvariation` | Sequencer: CustomSelect (needs ROM) | lever | `lemus.ifvariation` |
| 54 | Pre-Scale | switch | 0 to 3 (2) | `prescale` | Sequencer: CustomSelect (needs ROM) | slide switch | `lemus.prescale` |
| 55 | TM1 INT Clock | trimmer | 0 to 10 (5) | `tm_int` | Service: Knob (needs ROM) | SERVICE: trimmer row and the trimmer on the board | `lemus.tm_int` |
| 56 | TM2 Tempo Clock | trimmer | 0 to 10 (5) | `tm_tempo` | Service: Knob (needs ROM) | SERVICE: trimmer row and the trimmer on the board | `lemus.tm_tempo` |
| 57 | Start/Stop | key, latching | 0 to 1 (0) | `run` | Sequencer: Toggle (needs ROM) | START/STOP key | `lemus.run` |
| 58 | Sync to Song | switch (upstream parameter) | 0 to 1 (0) | `sync` | Sequencer: Toggle (needs ROM) | SYNC on the bar | `lemus.sync` |
| 59 | Step Key 1 | key | 0 to 1 (0) | `key_1` | Panel Keys: Button (needs ROM) | key | `lemus.key_1` |
| 60 | Step Key 2 | key | 0 to 1 (0) | `key_2` | Panel Keys: Button (needs ROM) | key | `lemus.key_2` |
| 61 | Step Key 3 | key | 0 to 1 (0) | `key_3` | Panel Keys: Button (needs ROM) | key | `lemus.key_3` |
| 62 | Step Key 4 | key | 0 to 1 (0) | `key_4` | Panel Keys: Button (needs ROM) | key | `lemus.key_4` |
| 63 | Step Key 5 | key | 0 to 1 (0) | `key_5` | Panel Keys: Button (needs ROM) | key | `lemus.key_5` |
| 64 | Step Key 6 | key | 0 to 1 (0) | `key_6` | Panel Keys: Button (needs ROM) | key | `lemus.key_6` |
| 65 | Step Key 7 | key | 0 to 1 (0) | `key_7` | Panel Keys: Button (needs ROM) | key | `lemus.key_7` |
| 66 | Step Key 8 | key | 0 to 1 (0) | `key_8` | Panel Keys: Button (needs ROM) | key | `lemus.key_8` |
| 67 | Step Key 9 | key | 0 to 1 (0) | `key_9` | Panel Keys: Button (needs ROM) | key | `lemus.key_9` |
| 68 | Step Key 10 | key | 0 to 1 (0) | `key_10` | Panel Keys: Button (needs ROM) | key | `lemus.key_10` |
| 69 | Step Key 11 | key | 0 to 1 (0) | `key_11` | Panel Keys: Button (needs ROM) | key | `lemus.key_11` |
| 70 | Step Key 12 | key | 0 to 1 (0) | `key_12` | Panel Keys: Button (needs ROM) | key | `lemus.key_12` |
| 71 | Step Key 13 | key | 0 to 1 (0) | `key_13` | Panel Keys: Button (needs ROM) | key | `lemus.key_13` |
| 72 | Step Key 14 | key | 0 to 1 (0) | `key_14` | Panel Keys: Button (needs ROM) | key | `lemus.key_14` |
| 73 | Step Key 15 | key | 0 to 1 (0) | `key_15` | Panel Keys: Button (needs ROM) | key | `lemus.key_15` |
| 74 | Step Key 16 | key | 0 to 1 (0) | `key_16` | Panel Keys: Button (needs ROM) | key | `lemus.key_16` |
| 75 | Clear | key | 0 to 1 (0) | `key_clear` | Panel Keys: Button (needs ROM) | key | `lemus.key_clear` |
| 76 | Tap / Fill In | key | 0 to 1 (0) | `key_tap` | Panel Keys: Button (needs ROM) | key | `lemus.key_tap` |
| 77 | Voices | notes | plain, accented | none | none: the tracker, pads and MIDI play them | step keys 2 to 12, without the ROM | notes: 36 BD, 38 SD, 41/43 LT, 45/47 MT, 48/50 HT, 37 RS, 39 CP, 56 CB, 49/57 CY, 46 OH, 42/44 CH |
| 78 | Lamps: 16 steps, Variation A and B, 1st and 2nd Part, running, a strike of each voice | lamps | on / off | `onLamps` bits 0 to 31 | lamps in the header row | lamps and the status bar | - |
| 79 | Scope: probe, time base, volts, trigger, the clap test | service tool | - | none, as upstream | none: it needs the drawn boards | SERVICE | - |
| 80 | CPU ROM d650c-085.ic4 | file | 2048 bytes | browser store `lemus-tr808` | the note and its button | the note above the panel | - |

## Not applicable (with the reason)

- The sound of the MULTI OUT jacks: an instrument has one output in DEViLBOX. A cable takes its voice out of the mix, as on the unit, and the voice is then silent.
- DIN SYNC jack and its switch: DIN Sync to Song stands for the plug. TRIGGER OUT jacks and foot switches: DEViLBOX has nothing to plug in; Tap and Start/Stop are keys on the front.
- Serial numbers between the two units: upstream's service view offers Early and Late only.
- MIDI hold-back (upstream delays notes by the CPU's latency so a host can line both up): notes sound at once here.
- Brand marks: not part of lemus, not drawn.
- The ROM is not included and never fetched. Without it the rows marked "needs ROM" do nothing; nothing blocks playing.

## Rendered ahead of time (owner, 2026-12-29: slow drum machines become samples)

Measured cost of the live voicing board on the cloud machine (native g++, 48 kHz), share of real time: BD 10 to 13 %, SD 21 to 24, toms 9 to 16, CP 21, CB 16, CY 26 to 29, OH 36 to 40, CH 33; an ordinary pattern about 50 %, all voices about 210 %. A machine runs live here only while a full kit stays under about 30 % of real time on that machine and the slowest hundredth of the blocks under 60 % of a block: the tracker runs one voice per channel beside everything else, and one late block is a click.

So up to three workers run the same wasm in its live mode, strike a voice and record it until it is 80 dB down. The audio thread runs the sequencer, the strikes and the end of the mixer, and plays the recordings. Shared code: `src/packages/lemus-shared/hits/`, `public/shared/hitKit.js`.

- Each hit is rendered plain and accented; four different strikes of the voices with noise or free oscillators, two of the toms, one of BD and RS, which strike alike.
- A moved control renders only the hits that hear it, 30 ms after it rests; the old sound plays until the new one is there. LEVEL knobs act at once by a measured curve until then. Master Volume, POWER and the cables render nothing.
- All channels of an instrument share one set; it goes with the last of them, also in the middle of a render. At most 32 MB per instrument, after that fewer variants.
- A song start and an offline export wait for the first strike of every hit.

### Differences from the live circuits

- Noise and the metal oscillators run free in the circuit: no two strikes are the same. Here two or four strikes take turns.
- A voice struck again while it rings: the circuit goes on from its charge, here the new hit is added to the ringing one, or the old one gives way (BD in 4 ms, CY in 250 ms, OH in 40 ms). What is left against the live engine: SD -33 to -41 dB, toms -16 to -23, CP -22 to -32, CH -23 to -32, CB -9 (62 ms apart) to -27, CY -22; BD -2 to -5 dB at 62 to 94 ms apart, -11 to -13 at 125 to 250 ms, -38 at 500 ms. A fast kick roll is the one place where the difference may be heard.
- CH after OH: the open hat fades with a time constant of 40 ms; -10 to -13 dB is left against the live engine.
- Different voices on one step sum exactly (-78 to -86 dB). OH and CH on one step share an envelope and have a hit of their own.
- A knob turned while a voice rings changes the next strike, not the ringing one; LEVEL and Master Volume change both.
- After POWER the unit is mute for 1.5 s, as measured on the live board; the thumps of its supply are left out.

## Measured

All on the shared cloud machine (4 cores, other jobs running), 48 kHz, wasm in node. Not measured in a browser, not judged by ear.

- Engine: the wasm equals the native build bit for bit in five workloads (`lemus-wasm/tools/compare.mjs`: each voice, the same at 44.1 kHz, all at once, the other sounds on the early board, idle).
- Live cost of the wasm: 35 % of real time for voices one after another, 193 % for all at once (worst block 573 %). With rendered hits: 2 to 3 % for eleven voices on every sixteenth.
- Rendered hit against the live engine, one strike: BD and RS leave -76 to -91 dB. The voices with noise or free oscillators never strike twice alike in the live engine either; over four strikes their level is within 0.15 dB (live strikes differ by up to 1.3 dB among themselves) and their loudness over time within 1.9 dB.
- A rhythm of two beats with all voices: -33.0 dBFS live, -33.2 rendered; per 20 ms 0.2 dB apart in the middle, 2.1 dB at 95 %.
- From a moved knob to the new sound, 30 ms rest included, one worker (the app uses up to three): BD 0.25 s, SD 0.26, toms 0.23 to 0.28, RS 0.08, CP 0.54, CB under 0.75, CH 0.26, OH 0.34, CY 0.95 to 1.2. Accented hits follow at up to the same time again. Accent Level and the noise and cowbell trimmers change many hits: 3 to 5.5 s for the last of them. LEVEL knobs are heard at once by their curve.
- A new instrument: 5.7 s for the first strike of every hit with one worker, 23 s for all variants. The song start and the export wait for the first strikes only.
- The first strikes at the default settings are shipped as 16-bit FLAC, one file for 44.1 and one for 48 kHz (public/lemus/hits, made by tools/render-lemus-hits.ts): 557 and 584 KB. A new instrument loads the file of its rate and is ready after 1.5 to 2.4 s in headless Chrome on the same loaded machine, 12.2 s without the file. Each strike is tied to the wasm, its settings and the rate; a moved control, a rebuilt engine, another rate or a file that does not load renders the hit as before.
- Memory: 12.7 MB of rendered sound at the defaults, 17.1 MB with every decay at its longest; the limit is 32 MB.
- Default's kick peaks at -25.5 dBFS, accented at -16.7; the house trim is +23 dB. The ten presets are within 1 dB of Default in one rhythm.
- Tests: `src/packages/lemus-tr808/__tests__/`, `src/packages/lemus-shared/__tests__/`. Not tested: the unit's own sequencer, which needs the user's ROM.
