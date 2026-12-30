# Lemus TR-909 parameter audit - 2026-12-29

Upstream: https://github.com/lemus-dev/lemus @ cbbfb921ad9ddb9883ae058cafe2933d0f905153. Licence: AGPL-3.0; credit the lemus project. Not affiliated with Roland.
Sources read: machines/tr909/plugin/PluginProcessor.cpp and .h (parameters, keys, cables, power, units, notes, control changes, sync), plugin/HardwareView.cpp and HardwareService.cpp (front, rear, service), core/machine, voiceboard, factory, revisions; docs/panel.json, docs/boards.json, docs/firmware.md.

**Result: 88 of 88 rows: 83 parameters in the editor, on the machine's own panel and by MIDI; the eleven strikes as notes; the lamps; the display; the scope of the service view; the ROMs.**
Synth type `LemusTR909`, a package in `src/packages/lemus-tr909/`. It stands beside the TR909 and ReRebirth909 the app has and replaces neither. The panel is upstream's own GUI, unchanged, compiled to `public/lemus-ui/tr909`; the engine is `public/lemus/tr909`, adapter `lemus-wasm/src/machines/tr909.cpp`. Values are stored in `config.lemus.params[]` in this order, knobs in the 0 to 10 of their dials; the battery memory in `config.lemus.state`.

| # | Control | Kind | Range (default) | Config key | Editor control | On the panel | MIDI route |
|---|---|---|---|---|---|---|---|
| 1 | BD Tune | continuous | 0 to 10 (5) | `bd_tune` | Bass Drum: Knob | knob | `lemus.bd_tune`, CC 20 |
| 2 | BD Level | continuous | 0 to 10 (7.5) | `bd_level` | Bass Drum: Knob | knob | `lemus.bd_level`, CC 24 |
| 3 | BD Attack | continuous | 0 to 10 (5) | `bd_attack` | Bass Drum: Knob | knob | `lemus.bd_attack`, CC 21 |
| 4 | BD Decay | continuous | 0 to 10 (5) | `bd_decay` | Bass Drum: Knob | knob | `lemus.bd_decay`, CC 23 |
| 5 | SD Tune | continuous | 0 to 10 (5) | `sd_tune` | Snare Drum: Knob | knob | `lemus.sd_tune`, CC 25 |
| 6 | SD Level | continuous | 0 to 10 (7.5) | `sd_level` | Snare Drum: Knob | knob | `lemus.sd_level`, CC 29 |
| 7 | SD Tone | continuous | 0 to 10 (5) | `sd_tone` | Snare Drum: Knob | knob | `lemus.sd_tone`, CC 28 |
| 8 | SD Snappy | continuous | 0 to 10 (5) | `sd_snappy` | Snare Drum: Knob | knob | `lemus.sd_snappy`, CC 26 |
| 9 | LT Tune | continuous | 0 to 10 (5) | `lt_tune` | Low Tom: Knob | knob | `lemus.lt_tune`, CC 46 |
| 10 | LT Level | continuous | 0 to 10 (7.5) | `lt_level` | Low Tom: Knob | knob | `lemus.lt_level`, CC 48 |
| 11 | LT Decay | continuous | 0 to 10 (5) | `lt_decay` | Low Tom: Knob | knob | `lemus.lt_decay`, CC 47 |
| 12 | MT Tune | continuous | 0 to 10 (5) | `mt_tune` | Mid Tom: Knob | knob | `lemus.mt_tune`, CC 49 |
| 13 | MT Level | continuous | 0 to 10 (7.5) | `mt_level` | Mid Tom: Knob | knob | `lemus.mt_level`, CC 51 |
| 14 | MT Decay | continuous | 0 to 10 (5) | `mt_decay` | Mid Tom: Knob | knob | `lemus.mt_decay`, CC 50 |
| 15 | HT Tune | continuous | 0 to 10 (5) | `ht_tune` | Hi Tom: Knob | knob | `lemus.ht_tune`, CC 52 |
| 16 | HT Level | continuous | 0 to 10 (7.5) | `ht_level` | Hi Tom: Knob | knob | `lemus.ht_level`, CC 54 |
| 17 | HT Decay | continuous | 0 to 10 (5) | `ht_decay` | Hi Tom: Knob | knob | `lemus.ht_decay`, CC 53 |
| 18 | RS Level | continuous | 0 to 10 (7.5) | `rs_level` | Rim Shot / Hand Clap: Knob | knob | `lemus.rs_level`, CC 57 |
| 19 | HC Level | continuous | 0 to 10 (7.5) | `hc_level` | Rim Shot / Hand Clap: Knob | knob | `lemus.hc_level`, CC 60 |
| 20 | HH Level | continuous | 0 to 10 (7.5) | `hh_level` | Hi-Hats: Knob | knob | `lemus.hh_level`, CC 63 |
| 21 | CH Decay | continuous | 0 to 10 (5) | `ch_decay` | Hi-Hats: Knob | knob | `lemus.ch_decay`, CC 62 |
| 22 | OH Decay | continuous | 0 to 10 (5) | `oh_decay` | Hi-Hats: Knob | knob | `lemus.oh_decay`, CC 81 |
| 23 | Crash Level | continuous | 0 to 10 (7.5) | `cr_level` | Cymbals: Knob | knob | `lemus.cr_level`, CC 85 |
| 24 | Crash Tune | continuous | 0 to 10 (5) | `cr_tune` | Cymbals: Knob | knob | `lemus.cr_tune`, CC 83 |
| 25 | Ride Level | continuous | 0 to 10 (7.5) | `rd_level` | Cymbals: Knob | knob | `lemus.rd_level`, CC 88 |
| 26 | Ride Tune | continuous | 0 to 10 (5) | `rd_tune` | Cymbals: Knob | knob | `lemus.rd_tune`, CC 86 |
| 27 | Total Accent | continuous | 0 to 10 (5) | `accent` | Sequencer: Knob (needs ROM) | knob | `lemus.accent`, CC 71 |
| 28 | Master Volume | continuous | 0 to 10 (7) | `volume` | Output: Knob | knob | `lemus.volume`, CC 7 |
| 29 | Clap Trim (TM) | unit | 0 to 10 (3) | `tm` | Service: Knob | SERVICE | `lemus.tm` |
| 30 | BD Pitch | unit | 49.35 to 54.19 (49.35) | `bdpitch` | Service: Knob | SERVICE | `lemus.bdpitch` |
| 31 | Circuit | unit | 0 to 2 (2) | `age` | Service: CustomSelect | SERVICE | `lemus.age` |
| 32 | BD Multi Out Cable | cable | 0 to 1 (0) | `plug_bd` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_bd` |
| 33 | SD Multi Out Cable | cable | 0 to 1 (0) | `plug_sd` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_sd` |
| 34 | LT Multi Out Cable | cable | 0 to 1 (0) | `plug_lt` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_lt` |
| 35 | MT Multi Out Cable | cable | 0 to 1 (0) | `plug_mt` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_mt` |
| 36 | HT Multi Out Cable | cable | 0 to 1 (0) | `plug_ht` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_ht` |
| 37 | RS Multi Out Cable | cable | 0 to 1 (0) | `plug_rs` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_rs` |
| 38 | HC Multi Out Cable | cable | 0 to 1 (0) | `plug_hc` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_hc` |
| 39 | HH Multi Out Cable | cable | 0 to 1 (0) | `plug_hh` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_hh` |
| 40 | Crash Multi Out Cable | cable | 0 to 1 (0) | `plug_cr` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_cr` |
| 41 | Ride Multi Out Cable | cable | 0 to 1 (0) | `plug_rd` | Multi Out: Toggle | REAR: click the jack | `lemus.plug_rd` |
| 42 | Power | switch | 0 to 1 (1) | `power` | Output: Toggle | REAR: POWER switch | `lemus.power` |
| 43 | Tempo | continuous | 0 to 10 (3.2941176) | `tempo` | Sequencer: Knob (needs ROM) | knob | `lemus.tempo` |
| 44 | Sync to Song | switch (upstream parameter) | 0 to 1 (0) | `sync` | Sequencer: Toggle (needs ROM) | SYNC on the bar | `lemus.sync` |
| 45 | Step Key 1 | key | 0 to 1 (0) | `key_1` | Panel Keys: Button (needs ROM) | key | `lemus.key_1` |
| 46 | Step Key 2 | key | 0 to 1 (0) | `key_2` | Panel Keys: Button (needs ROM) | key | `lemus.key_2` |
| 47 | Step Key 3 | key | 0 to 1 (0) | `key_3` | Panel Keys: Button (needs ROM) | key | `lemus.key_3` |
| 48 | Step Key 4 | key | 0 to 1 (0) | `key_4` | Panel Keys: Button (needs ROM) | key | `lemus.key_4` |
| 49 | Step Key 5 | key | 0 to 1 (0) | `key_5` | Panel Keys: Button (needs ROM) | key | `lemus.key_5` |
| 50 | Step Key 6 | key | 0 to 1 (0) | `key_6` | Panel Keys: Button (needs ROM) | key | `lemus.key_6` |
| 51 | Step Key 7 | key | 0 to 1 (0) | `key_7` | Panel Keys: Button (needs ROM) | key | `lemus.key_7` |
| 52 | Step Key 8 | key | 0 to 1 (0) | `key_8` | Panel Keys: Button (needs ROM) | key | `lemus.key_8` |
| 53 | Step Key 9 | key | 0 to 1 (0) | `key_9` | Panel Keys: Button (needs ROM) | key | `lemus.key_9` |
| 54 | Step Key 10 | key | 0 to 1 (0) | `key_10` | Panel Keys: Button (needs ROM) | key | `lemus.key_10` |
| 55 | Step Key 11 | key | 0 to 1 (0) | `key_11` | Panel Keys: Button (needs ROM) | key | `lemus.key_11` |
| 56 | Step Key 12 | key | 0 to 1 (0) | `key_12` | Panel Keys: Button (needs ROM) | key | `lemus.key_12` |
| 57 | Step Key 13 | key | 0 to 1 (0) | `key_13` | Panel Keys: Button (needs ROM) | key | `lemus.key_13` |
| 58 | Step Key 14 | key | 0 to 1 (0) | `key_14` | Panel Keys: Button (needs ROM) | key | `lemus.key_14` |
| 59 | Step Key 15 | key | 0 to 1 (0) | `key_15` | Panel Keys: Button (needs ROM) | key | `lemus.key_15` |
| 60 | Step Key 16 | key | 0 to 1 (0) | `key_16` | Panel Keys: Button (needs ROM) | key | `lemus.key_16` |
| 61 | Shift | key | 0 to 1 (0) | `key_shift` | Panel Keys: Button (needs ROM) | key | `lemus.key_shift` |
| 62 | Scale | key | 0 to 1 (0) | `key_scale` | Panel Keys: Button (needs ROM) | key | `lemus.key_scale` |
| 63 | Instrument Select | key | 0 to 1 (0) | `key_inst` | Panel Keys: Button (needs ROM) | key | `lemus.key_inst` |
| 64 | Shuffle / Flam | key | 0 to 1 (0) | `key_shuffle` | Panel Keys: Button (needs ROM) | key | `lemus.key_shuffle` |
| 65 | Last Step | key | 0 to 1 (0) | `key_last` | Panel Keys: Button (needs ROM) | key | `lemus.key_last` |
| 66 | Stop / Cont | key | 0 to 1 (0) | `key_stop` | Panel Keys: Button (needs ROM) | key | `lemus.key_stop` |
| 67 | Start | key | 0 to 1 (0) | `key_start` | Panel Keys: Button (needs ROM) | key | `lemus.key_start` |
| 68 | Clear | key | 0 to 1 (0) | `key_clear` | Panel Keys: Button (needs ROM) | key | `lemus.key_clear` |
| 69 | Track 1 | key | 0 to 1 (0) | `key_track1` | Panel Keys: Button (needs ROM) | key | `lemus.key_track1` |
| 70 | Track 2 | key | 0 to 1 (0) | `key_track2` | Panel Keys: Button (needs ROM) | key | `lemus.key_track2` |
| 71 | Track 3 | key | 0 to 1 (0) | `key_track3` | Panel Keys: Button (needs ROM) | key | `lemus.key_track3` |
| 72 | Track 4 | key | 0 to 1 (0) | `key_track4` | Panel Keys: Button (needs ROM) | key | `lemus.key_track4` |
| 73 | Pattern 1 | key | 0 to 1 (0) | `key_pattern1` | Panel Keys: Button (needs ROM) | key | `lemus.key_pattern1` |
| 74 | Pattern 2 | key | 0 to 1 (0) | `key_pattern2` | Panel Keys: Button (needs ROM) | key | `lemus.key_pattern2` |
| 75 | Pattern 3 | key | 0 to 1 (0) | `key_pattern3` | Panel Keys: Button (needs ROM) | key | `lemus.key_pattern3` |
| 76 | Enter / Total Accent | key | 0 to 1 (0) | `key_enter` | Panel Keys: Button (needs ROM) | key | `lemus.key_enter` |
| 77 | Tempo Mode / Tape Sync | key | 0 to 1 (0) | `key_tapesync` | Panel Keys: Button (needs ROM) | key | `lemus.key_tapesync` |
| 78 | Cycle / Guide | key | 0 to 1 (0) | `key_cycle` | Panel Keys: Button (needs ROM) | key | `lemus.key_cycle` |
| 79 | Available Measures | key | 0 to 1 (0) | `key_avail` | Panel Keys: Button (needs ROM) | key | `lemus.key_avail` |
| 80 | Forward | key | 0 to 1 (0) | `key_fwd` | Panel Keys: Button (needs ROM) | key | `lemus.key_fwd` |
| 81 | Back | key | 0 to 1 (0) | `key_back` | Panel Keys: Button (needs ROM) | key | `lemus.key_back` |
| 82 | Tempo Key | key | 0 to 1 (0) | `key_tempokey` | Panel Keys: Button (needs ROM) | key | `lemus.key_tempokey` |
| 83 | External Instrument | key | 0 to 1 (0) | `key_ext` | Panel Keys: Button (needs ROM) | key | `lemus.key_ext` |
| 84 | Voices | notes | velocity 1 to 127 | none | none: the tracker, pads and MIDI play them | step keys, without the CPU ROM, as printed over them | notes: 35/36 BD, 38/40 SD, 41/43 LT, 45/47 MT, 48/50 HT, 37 RS, 39 HC, 42/44 CH, 46 OH, 49 Crash, 51 Ride |
| 85 | Lamps: 40 LEDs of the matrix, running, a strike of each voice | lamps | brightness in eighths; on / off | `onLevels` 0 to 39, `onLamps` bits 0 to 11 | strikes and running in the header row | lamps and the status bar | - |
| 86 | MEAS/TEMPO display | three digits | 0 to 9, dark | `onLevels` 40 to 42 | none: it needs the unit's sequencer, whose keys are on the panel | display | - |
| 87 | Scope: probe, time base, volts, trigger, the test strike | service tool | - | none, as upstream | none: it needs the drawn boards | SERVICE | - |
| 88 | ROMs: CPU v4.0, hi-hats, crash, ride, CPU v1.0 | files | 8192, 3 x 32768, 8192 bytes | browser store `lemus-tr909` | the note and its button | the note above the panel | - |


## Not applicable (with the reason)

- The sound of the MULTI OUT jacks: an instrument has one output in DEViLBOX. A cable takes its voice out of the mix, as on the unit, and the voice is then silent.
- SYNC, TRIGGER OUT, foot switch and tape jacks: DEViLBOX has nothing to plug in. Sync to Song stands for MIDI clock.
- Memory cartridge: upstream draws the slot and has no cartridge to put in it. The STEREO / MONO jacks: the stereo output is used.
- The scope of the service view: it shows signals of the live boards, which the audio thread does not run. Its trimmers are in the table.
- MIDI hold-back (upstream delays notes by the CPU's latency so a host can line both up): notes sound at once here.
- Brand marks: not part of lemus, not drawn.
- The ROMs are not included and never fetched. Without them the rows marked "needs ROM" do nothing and the hats and cymbals are silent; nothing blocks playing.

## Rendered ahead of time (owner, 2026-12-29: slow drum machines become samples)

The live wasm costs 84 % of real time for the voices one after another and 268 % for all at once (worst block 1001 %), so it is not run live. The limit and the method are the TR-808's (`lemus-tr808-parameter-audit-2026-12-29.md`): workers run the same wasm live, strike a voice and record it until it is 80 dB down; the audio thread runs the sequencer and the strikes and plays the recordings.

- Five strengths of each hit, at velocities 20, 50, 80, 104 and 127; between them the two neighbours are mixed. The unit's own plain and accented steps are 50 and 80. Three different strikes of the snare and the claps, two of the toms, one of the others.
- A moved control renders only the hits that hear it, 30 ms after it rests; the old sound plays until the new one is there. Master Volume, POWER and the cables render nothing.
- All channels of an instrument share one set, at most 32 MB; after that fewer variants.
- A song start and an offline export wait for the first strike of every hit at velocities 50 and 80.

### Differences from the live circuits

- The noise runs free in the circuit: no two strikes of SD and HC are the same. Here three take turns.
- Softer than velocity 20 the live circuits fall faster. At velocity 10 BD is 18 dB louder here than live, SD 61 and RS 70 (live they have all but vanished), the others 3 to 9 dB. Between the rendered strengths the level is within 0.94 dB, HC 2.2.
- A voice struck again while it rings: the new hit takes the place of the old one within 2 ms. Against the live engine LT is then 2.1 dB softer, the hats 1.5, the crash 0.5, the ride 0.8 louder; what is left of BD is -31 dB.
- A knob turned while a voice rings changes the next strike, not the ringing one; the LEVEL knobs and Master Volume change both.

## Measured

All on the shared cloud machine (4 cores, other jobs running), 48 kHz, wasm in node, with sample ROMs made for the tests (none of a real unit). Not measured in a browser, not judged by ear.

- Engine: the wasm equals the native build bit for bit in six workloads (`lemus-wasm/tools/compare.mjs`).
- Live cost by voice: BD 16 % of real time, SD 43, toms 36 to 38, RS 10, HC 14, hats 14, crash 19, ride 16; idle 4.8. With rendered hits: 1.0 %.
- Rendered hit against the live engine, one strike, what is left: BD -31 dB, RS -33, CH -25, OH -31, crash -75, ride -52, toms -9 to -23 (their noise is free), SD -6 (level within 0.05 dB). HC is 0.2 to 0.55 dB off where two live strikes differ by up to 2.2. Loudness over time within 1.9 dB for all.
- A rhythm with all voices: -23.4 dBFS live and -23.8 rendered left, -20.2 and -20.9 right; per 20 ms 0.1 dB apart in the middle, 1.7 dB at 95 %.
- From a moved knob to the first new sound, 30 ms rest included, one worker (the app uses up to three): BD 0.14 to 0.35 s, SD 0.5 to 0.8, toms 0.8 to 1.8, RS 0.06 to 0.9, HC 0.15 to 0.26, CH 0.07 to 0.09, OH 0.25 to 0.32, crash 0.2 to 0.25, ride 0.24. All five strengths: BD 1.4 s, SD 2.2, toms 4.7, the others about 1. Circuit changes every hit: 25 s for the last.
- A new instrument: 12.2 s for the first strikes with one worker, 54 s for everything.
- The first strikes at the default settings are shipped as 16-bit FLAC, one file for 44.1 and one for 48 kHz (public/lemus/hits, made by tools/render-lemus-hits.ts): 352 and 362 KB. A new instrument loads the file of its rate and is ready after 0.9 s in headless Chrome on the same loaded machine, 9.5 s without the file. Each strike is tied to the wasm, its settings and the rate; a moved control, a rebuilt engine, another rate or a file that does not load renders the hit as before. The hats, the crash and the ride are not in it: they are made of the user's ROMs.
- Memory: 30.8 MB of rendered sound at the defaults, 32.4 with every decay at its longest (the limit stops further variants, it does not cut one short).
- Default's kick peaks at -2.9 dBFS with the house trim of +12 dB. The eleven presets lie between -10.7 and -12.3 dBFS RMS in one rhythm, Default at -11.4.
- Tests: `src/packages/lemus-tr909/__tests__/`, `src/packages/lemus-shared/__tests__/`. Not tested: the real sample ROMs, and the real CPU program.
