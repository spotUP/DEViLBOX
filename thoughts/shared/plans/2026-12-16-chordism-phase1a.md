# FM1-CHORDISM phase 1a: WASM engine (findings)

Plan: `thoughts/shared/plans/2026-12-16-fm1-synth-ports.md` sections 3 and 6. Phase 1b (TS synth class,
registration, panel) starts from this file.

## What landed

- `chordism-wasm/upstream/`: fm1-chordism `app/dsp/chd.c chd.h chd_presets.h` + `LICENSE` (MPL-2.0) at
  88493194b6644f52be29f0fe852395a7462e5fb6; fm1-base `include/fastmath.h` + `LICENSE` at 97bb325e54 (the
  submodule pin). Unchanged. `upstream/README.md` names both.
- `chordism-wasm/src/chordism_shim.c`: our exports, 44.1 kHz -> context-rate 4-point Hermite resampler.
- `chordism-wasm/CMakeLists.txt`: braids pattern, `-DPLAT_HOST -ffp-contract=off -O2`, `INITIAL_MEMORY=8 MB`,
  `STACK_SIZE=256 KB`, `EXPORT_NAME=createChordism`, `UTF8ToString` exported (for name strings).
- Output `public/chordism/Chordism.js` (11 KB) + `Chordism.wasm` (61 KB), committed like `public/braids/`.
- Build: buildq rc=0. Native smoke render (shim + chd.c, 48 kHz, C4 held 1 s): Init -19.4 dBFS RMS / -12.1 peak,
  Trance Arp -28.8 / -15.8, Looping Pulse -27.9 / -17.3, Jazz Comp C -39.1 / -21.8, 6/9 Shimmer -31.9 / -19.7.
  Not a committed host test yet.

## Platform handling

`-DPLAT_HOST` is upstream's own host path: no `plat.h`, no `plat_*` calls, `CHD_POOL` / `RAMC` / `C1T` empty (no
`.pool`, `.app_ram`, `.c1_text` sections), `CPU2_RUN` returns 0 (no second core; `chd_cores2` stays 0). Nothing
to stub. `fastmath.h` is the only fm1-base dependency.

## Voice model

Polyphonic, engine-managed. One key in -> a 4-voice chord (CHORD_SIZE 4); 16 voices = 4 banks so release tails
finish before a steal. A held-key stack (16) feeds the arp and legato/glide. The engine state is static: ONE
engine per WASM module. `chordism_create` refuses a second create (returns -1). So: one AudioWorkletNode per
instrument, each loading its own module (as Braids does). Not per-channel; the engine itself is polyphonic.

## Shim exports (C, all take/return plain ints/floats/pointers)

| Export | Notes |
| --- | --- |
| `chordism_create(float sr) -> int` | 0 ok, -1 already created; `chd_init` + defaults |
| `chordism_destroy()` | panic + drain |
| `chordism_process(float *L, float *R, int n)` | any n; renders 128-frame engine blocks into a FIFO |
| `chordism_note_on(note, vel)` / `note_off(note)` / `pressure(note, v)` / `all_notes_off()` | vel 0 = off |
| `chordism_set_param(i, int v)` / `get_param(i)` | integer, clamped to lo..hi; get reads a shadow copy |
| `chordism_get_num_params()` (131), `param_name(i)` (char*), `param_min/max/default(i)` | from `CHD_PARAM` |
| `chordism_get_num_presets()` (57), `preset_name(i)` (char*), `load_preset(i)` | `chd_patch`, updates shadow |
| `chordism_sounding(v)` | chord note of voice 0..3 now, -1 none (panel display) |

The engine queue is 128 events, drained at the start of each render; the shim drains with an empty render and
retries when it is full, so a full 131-param write between two blocks is safe.

## Parameters (index, enum, key, range, default)

Values are integers. 0..10000 = the original's 0..1 (four decimals); -10000..10000 bipolar; the rest counts or
choices. Defaults are upstream's (`create_instance`). Preset "Init" differs from these defaults in three fields
(filter_env_decay 7327, attack 5478, release 7327: the original read back after its preset apply); read preset rows, not
defaults, for factory sounds.

| # | enum | key | range | default |
| --- | --- | --- | --- | --- |
| 0 | CP_CHORD | chord_type | 0..15 | 6 |
| 1 | CP_SPREAD | chord_spread | 0..10000 | 5000 |
| 2 | CP_ROTATION | chord_rotation | 0..10000 | 0 |
| 3 | CP_DETUNE | detune | 0..10000 | 0 |
| 4 | CP_WIDTH | width | 0..10000 | 10000 |
| 5 | CP_TUNING | tuning_mode | 0..2 | 0 |
| 6 | CP_INT1 | interval_1 | -24..24 | 4 |
| 7 | CP_INT2 | interval_2 | -24..24 | 7 |
| 8 | CP_INT3 | interval_3 | -24..24 | 12 |
| 9 | CP_SCALE | scale_index | 0..24 | 0 |
| 10 | CP_ROOT | scale_root | 0..11 | 0 |
| 11 | CP_PC0 | chord_pc_0 | 0..15 | 6 |
| 12 | CP_PC1 | chord_pc_1 | 0..15 | 6 |
| 13 | CP_PC2 | chord_pc_2 | 0..15 | 6 |
| 14 | CP_PC3 | chord_pc_3 | 0..15 | 6 |
| 15 | CP_PC4 | chord_pc_4 | 0..15 | 6 |
| 16 | CP_PC5 | chord_pc_5 | 0..15 | 6 |
| 17 | CP_PC6 | chord_pc_6 | 0..15 | 6 |
| 18 | CP_PC7 | chord_pc_7 | 0..15 | 6 |
| 19 | CP_PC8 | chord_pc_8 | 0..15 | 6 |
| 20 | CP_PC9 | chord_pc_9 | 0..15 | 6 |
| 21 | CP_PC10 | chord_pc_10 | 0..15 | 6 |
| 22 | CP_PC11 | chord_pc_11 | 0..15 | 6 |
| 23 | CP_WAVE1 | wave_1 | 0..6 | 1 |
| 24 | CP_WAVE2 | wave_2 | 0..6 | 1 |
| 25 | CP_WAVE3 | wave_3 | 0..6 | 1 |
| 26 | CP_WAVE4 | wave_4 | 0..6 | 1 |
| 27 | CP_SHAPE1 | shape_1 | 0..10000 | 0 |
| 28 | CP_SHAPE2 | shape_2 | 0..10000 | 0 |
| 29 | CP_SHAPE3 | shape_3 | 0..10000 | 0 |
| 30 | CP_SHAPE4 | shape_4 | 0..10000 | 0 |
| 31 | CP_MIX1 | mix_1 | 0..10000 | 10000 |
| 32 | CP_MIX2 | mix_2 | 0..10000 | 10000 |
| 33 | CP_MIX3 | mix_3 | 0..10000 | 10000 |
| 34 | CP_MIX4 | mix_4 | 0..10000 | 10000 |
| 35 | CP_FM_MOD | fm_modulator | 0..3 | 0 |
| 36 | CP_FM_AMT | fm_amount | 0..10000 | 0 |
| 37 | CP_FM_POS | fm_position | 0..1 | 0 |
| 38 | CP_FM1 | fm_amount_1 | 0..10000 | 5000 |
| 39 | CP_FM2 | fm_amount_2 | 0..10000 | 5000 |
| 40 | CP_FM3 | fm_amount_3 | 0..10000 | 5000 |
| 41 | CP_FM4 | fm_amount_4 | 0..10000 | 5000 |
| 42 | CP_MORPH | morph_index | 0..10000 | 0 |
| 43 | CP_MORPH_INT | morph_intensity | 0..10000 | 0 |
| 44 | CP_PAN | pan_morph_index | 0..10000 | 0 |
| 45 | CP_PAN_INT | pan_morph_intensity | 0..10000 | 0 |
| 46 | CP_LFO_RATE | lfo_rate | 0..10000 | 0 |
| 47 | CP_LFO_DEPTH | lfo_depth | 0..10000 | 0 |
| 48 | CP_LFO_SHAPE | lfo_shape | 0..3 | 0 |
| 49 | CP_LFO_MODE | shape_lfo_mode | 0..2 | 0 |
| 50 | CP_LFO_PH1 | lfo_phase_1 | 0..10000 | 0 |
| 51 | CP_LFO_PH2 | lfo_phase_2 | 0..10000 | 2500 |
| 52 | CP_LFO_PH3 | lfo_phase_3 | 0..10000 | 5000 |
| 53 | CP_LFO_PH4 | lfo_phase_4 | 0..10000 | 7500 |
| 54 | CP_VIB_SPEED | vib_speed | 0..10000 | 5000 |
| 55 | CP_VIB_DEPTH | vib_depth | 0..10000 | 0 |
| 56 | CP_VIB_DELAY | vib_delay | 0..10000 | 2000 |
| 57 | CP_VIB_STRAY | vib_stray | 0..1 | 0 |
| 58 | CP_VIB_OSC | vib_osc_enable | 0..15 | 15 |
| 59 | CP_SWEEP_AMT | sweep_amount | -10000..10000 | 0 |
| 60 | CP_SWEEP_RATE | sweep_rate | 0..10000 | 5000 |
| 61 | CP_SWEEP_OSC | sweep_osc_enable | 0..15 | 15 |
| 62 | CP_GLIDE | glide_rate | 0..10000 | 0 |
| 63 | CP_LEGATO | glide_legato | 0..1 | 0 |
| 64 | CP_CUTOFF | filter_cutoff | 0..10000 | 10000 |
| 65 | CP_RESO | filter_resonance | 0..10000 | 0 |
| 66 | CP_FMODE | filter_mode | 0..2 | 0 |
| 67 | CP_SLOPE | filter_slope | 0..1 | 0 |
| 68 | CP_DRIVE | drive | 0..10000 | 0 |
| 69 | CP_FENV_A | filter_env_attack | 0..10000 | 0 |
| 70 | CP_FENV_D | filter_env_decay | 0..10000 | 3000 |
| 71 | CP_FENV_AMT | filter_env_depth | -10000..10000 | 0 |
| 72 | CP_FENV_MODE | fenv_mode | 0..2 | 0 |
| 73 | CP_FENV_HARD | fenv_hard_reset | 0..1 | 0 |
| 74 | CP_FLFO_RATE | filter_lfo_rate | 0..10000 | 0 |
| 75 | CP_FLFO_DEPTH | filter_lfo_depth | 0..10000 | 0 |
| 76 | CP_FLFO_SPREAD | filter_lfo_spread | 0..10000 | 0 |
| 77 | CP_FLFO_SHAPE | filter_lfo_shape | 0..3 | 0 |
| 78 | CP_FLFO_MODE | filter_lfo_mode | 0..2 | 0 |
| 79 | CP_ATTACK | attack | 0..10000 | 500 |
| 80 | CP_RELEASE | release | 0..10000 | 3000 |
| 81 | CP_VOLUME | volume | 0..10000 | 8000 |
| 82 | CP_VCA_MODE | vca_mode | 0..2 | 1 |
| 83 | CP_VCA_HARD | vca_hard_reset | 0..1 | 0 |
| 84 | CP_DRONE | vca_drone | 0..1 | 0 |
| 85 | CP_ALFO_RATE | amp_lfo_rate | 0..10000 | 0 |
| 86 | CP_ALFO_DEPTH | amp_lfo_depth | 0..10000 | 0 |
| 87 | CP_ALFO_SHAPE | amp_lfo_shape | 0..3 | 0 |
| 88 | CP_LM_RATE | lm_lfo_rate | 0..10000 | 0 |
| 89 | CP_LM_DEPTH | lm_lfo_depth | 0..10000 | 0 |
| 90 | CP_LM_SHAPE | lm_lfo_shape | 0..3 | 0 |
| 91 | CP_LM_MODE | lm_lfo_mode | 0..2 | 0 |
| 92 | CP_PM_RATE | pm_lfo_rate | 0..10000 | 0 |
| 93 | CP_PM_DEPTH | pm_lfo_depth | 0..10000 | 0 |
| 94 | CP_PM_SHAPE | pm_lfo_shape | 0..3 | 0 |
| 95 | CP_PM_MODE | pm_lfo_mode | 0..2 | 0 |
| 96 | CP_RV_MIX | reverb_mix | 0..10000 | 0 |
| 97 | CP_RV_DECAY | reverb_decay | 0..10000 | 5000 |
| 98 | CP_RV_DAMP | reverb_damp | 0..10000 | 3000 |
| 99 | CP_RV_SHIMMER | reverb_shimmer | 0..10000 | 5000 |
| 100 | CP_RV_LOWCUT | reverb_lowcut | 0..10000 | 0 |
| 101 | CP_RV_SIZE | reverb_size | 0..10000 | 5000 |
| 102 | CP_RV_MODRATE | reverb_mod_rate | 0..10000 | 0 |
| 103 | CP_RV_MODDEPTH | reverb_mod_depth | 0..10000 | 0 |
| 104 | CP_GRIND | grind | 0..10000 | 0 |
| 105 | CP_SHIFT | bit_shift | 0..10000 | 0 |
| 106 | CP_DECIM | decimator | 0..10000 | 0 |
| 107 | CP_LOFI_POS | quality_position | 0..1 | 0 |
| 108 | CP_DL_MIX | delay_mix | 0..10000 | 0 |
| 109 | CP_DL_TIME | delay_time | 0..10000 | 3000 |
| 110 | CP_DL_FB | delay_feedback | 0..10000 | 4000 |
| 111 | CP_DL_TONE | delay_tone | 0..10000 | 7000 |
| 112 | CP_DL_MODE | delay_mode | 0..5 | 0 |
| 113 | CP_DL_SHIFT | delay_mod_depth | 0..10000 | 0 |
| 114 | CP_ARP | arp_enabled | 0..1 | 0 |
| 115 | CP_ARP_TEMPO | arp_tempo | 0..10000 | 4000 |
| 116 | CP_ARP_DIR | arp_direction | 0..3 | 0 |
| 117 | CP_ARP_HOLD | arp_hold | 0..1 | 0 |
| 118 | CP_ARP_STEPS | arp_euclid_steps | 1..16 | 16 |
| 119 | CP_ARP_BEATS | arp_euclid_beats | 0..16 | 0 |
| 120 | CP_ARP_VINT | arp_variation_interval | -12..12 | 0 |
| 121 | CP_ARP_VARS | arp_variations | 1..8 | 1 |
| 122 | CP_ARP_SYNC | arp_clock_sync | 0..1 | 0 |
| 123 | CP_ARP_DIV | arp_clock_division | 0..5 | 2 |
| 124 | CP_CTRL_SRC | ctrl_source | 0..4 | 0 |
| 125 | CP_CTRL_CC | ctrl_cc | 0..127 | 1 |
| 126 | CP_CT_CUTOFF | ctrl_to_cutoff | 0..10000 | 0 |
| 127 | CP_CT_MORPH | ctrl_to_morph | 0..10000 | 0 |
| 128 | CP_CT_VIB | ctrl_to_vib | 0..10000 | 0 |
| 129 | CP_CT_SHAPE | ctrl_to_shape | 0..10000 | 0 |
| 130 | CP_CT_FM | ctrl_to_fm | 0..10000 | 0 |

Choice lists (in `chd.c`, exported as C arrays but not yet through the shim):
- chord_type / chord_pc_N (16): Octaves, Fifth, Minor, Min7, Min9, Min11, Major, Maj7, Maj9, Sus4, 6/9, Min6,
  10th, Dom7, 7b9, Half-dim.
- scale_index (25): Chromatic, Major, Minor, Harm minor, Pent major, Pent minor, Diminished, Dorian, Phrygian,
  Lydian, Mixolydian, Locrian, Blues major, Blues minor, Arabic, Arabic mix, Hijaz, Iwato, Pelog, Slendro, Folk,
  Japanese, Hungarian minor, Flamenco, Whole tone.
- wave_N (7): Off, Sine, Triangle, Saw, Square, Pulse, Wavetable.
- Other choice params (tuning_mode, filter_mode, lfo shapes/modes, delay_mode, arp_direction, arp_clock_division,
  ctrl_source, vca_mode, fenv_mode): labels are in upstream `app/ui.c` / `app/docs/MANUAL.md`, not vendored. Phase
  1b copies the labels from MANUAL.md (or vendors ui.c's tables) rather than inventing names.

## Presets

57 factory presets (`CHD_PRESET`, the original's order): Init, Lush Pad, FM Bell, Plucky Lead, Filtered Sweep,
Ambient Drone, Arp Bliss, Lo-Fi Stab, Glacial, Acid Lead, Sub Bass, EP, Synth Brass, Underwater, Trance Arp,
Phrygian Pad, Pentatonic Pluck, Wavetable Drone, Pulse Stab, Aftertouch Wow, Tape Echo, Cosmic Sweep, Dub Bass,
Random Bleeps, Lo-Fi Pad, Hungarian Lead, Coin Toss Lead, Flamenco Stab, Looping Pulse, Wavetable Glow, Mallet,
Music Box, Tine Pluck, Pulse Gate, Filter Run, Tremolo Choir, Bloom, Press Lead, Wander, Glass Bell, Vowel,
Telephone, Jazz Comp C, Pop Triads C, A Minor Keys, Neo-Soul 9ths, House Stab Em, Suspended Dream, Quartal Modern,
Power Fifths, Octave Lead, Blues Dominants, Gospel Keys, Bossa Nova, D Dorian, Cinematic Minor, 6/9 Shimmer.
Read names from the engine at runtime; nothing copied into TypeScript.

## What phase 1b needs

- `public/chordism/Chordism.worklet.js` (hand-written, sibling of `public/braids/Braids.worklet.js`; not written
  here): processor `chordism-processor`, `init` with wasmBinary/jsCode/sampleRate, messages noteOn/noteOff/
  pressure/allNotesOff/setParam(int)/loadPreset; `process` calls `_chordism_process` into two HEAPF32 buffers.
  Names come back via `UTF8ToString(_chordism_param_name(i))` / `_chordism_preset_name(i)`.
- `src/engine/chordism/ChordismSynth.ts` from `BraidsSynth.ts`; config stores the full int param vector (131) +
  preset index; registration points as listed in plan section 3 (synthType e.g. `'Chordism'`).
- Volume normalisation: smoke levels above put Init at about -19 dBFS RMS; measure all 57 in a committed host test
  (`chordism-wasm/test/`) before setting `volumeNormalization`.
- Panel: maximized editor; groups follow the param families (Chord/Scale, Oscillators, FM, Morph/Pan, LFOs,
  Vibrato/Sweep/Glide, Filter + envelope + LFO, Amp + LFO, Lo-fi, Delay, Reverb, Arp, Control).

## Open issues

1. Resampler has no lowpass: fine for 44.1/48 kHz contexts, aliases below 44.1 kHz (code comment marks it).
2. Arp clock sync (`arp_clock_sync`) needs MIDI clock via `chd_midi(0xF8..)`; not exported. Tie to tracker BPM in
   1b (either export `chd_midi` or drive `arp_tempo`).
3. CC control source (`ctrl_source` = CC) also needs `chd_midi`; same export would cover it.
4. Licence note: repo LICENSE is MPL-2.0, file headers in `chd.c`/`chd.h`/`chd_presets.h` say MIT. Both permit
   the GPL-v3 combined build; recorded in `upstream/README.md`.
5. The upstream render guard (`guard_fade`, CPU overload tail fade) is compiled out under PLAT_HOST; a heavy preset
   at 16 voices could overrun a worklet quantum on slow machines. Measure in 1b.

## Phase 1b

Standalone note-playable Chordism instrument, not tied to any format.

- Worklet `public/chordism/Chordism.worklet.js` (Braids pattern, frame-timed note queue). One module instance per node; the shim engine is static, so no handle.
- `src/engine/chordism/`: `chordismParams.ts` (131 param defs, groups, upstream choice labels, voice masks), `chordismPresets.ts` (reads the 57 factory presets from a main-thread wasm instance), `ChordismSynth.ts`.
- Editor `src/components/instruments/controls/ChordismControls.tsx`: preset dropdown, grouped Knob/Toggle/CustomSelect, credit to Charles Vestal (fm1-chordism, MPL-2.0). No hardware branding.
- Registered at every Braids point (SynthType, defaults, plugin list, store, ToneEngine, factories, editor routers).
- No shim change, so no recompile.

Open items:
- Volume offset `Chordism: 4` in volumeNormalization.ts is an estimate and has not been measured.
- chd_midi / CC / MIDI clock are not exported from the shim, so there is no MIDI clock sync for the arpeggiator.
- The vitest file passes (param table vs WASM, 57 presets). It caught two table errors: chord_spread default 5000, arp_hold is On/Off.
- The browser MCP check was not done (tool budget).
- No NKS parameter map.
- The labels Morph LFO and Pan Morph LFO for the lm/pm LFOs are inferred from the param names.
