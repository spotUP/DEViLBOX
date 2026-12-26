# Fairlight CMI (MAMECMI) parameter audit — 2026-12-25

Upstream: MAME `src/mame/fairlight/cmi.cpp` and `cmi01a` (our port: `wasm/chip-players/mame-wasm/cmi/CMISynth.cpp`). Licence and credit: as in the MAME sources (BSD-3-Clause, Phil Bennett; check the file header at build).
Sources read: CMISynth.cpp (enum CMIParam line 473, setParameter 1239, loadSample 1285, loadSampleAll 1296, controlChange 1381, bindings 1462), `src/engine/cmi/CMISynth.ts`, `useCMIPanel.ts`, `cmi-dsp-utils.ts`, `cmiComputedWaves.ts`, `CMIControls.tsx`, `chipParameters.ts` (MAMECMI, line 971). Real machine: see `fairlight-cmi-panel-2026-12-25.md` section 2 (manual itself not read).

This is the inventory for the PROPOSED panel (layout A; layout B places the same controls). Nothing is built. "Place" = where the row sits on the proposed panel.

Result, part 1 (what our engine and editor have): 17 of 19 have a place. Not applicable: 2 (rows 16, 17).
Result, part 2 (real machine): 7 of 20 pages served (1, 2, 4, 5, 6, 7, D); 13 not served today, left out as the owner decided. Of the hardware parts, 5 of 6 have a place.

## Part 1: engine and editor settings

| # | Setting | Kind | Source line | Config key | Editor control today | Place on the proposed panel | MIDI route | Status |
|---|---------|------|-------------|------------|----------------------|-----------------------------|------------|--------|
| 1 | Level | knob | CMISynth.cpp PARAM_VOLUME | `parameters.volume` | Knob "Volume" | Fader "Level" + Page 7 row LEVEL | modulation lane `parameters.volume`; engine CC 7 | place |
| 2 | Filter | knob | PARAM_FILTER_CUTOFF | `parameters.filter_cutoff` | Knob "Cutoff" | Fader "Filter" + Page 7 row FILTER + response graph | `parameters.filter_cutoff`; engine CC 1 and 74 | place |
| 3 | Filter key track | knob | PARAM_FILTER_TRACK | `parameters.filter_track` | Knob | Fader "Key Track" + Page 7 row | `parameters.filter_track` | place |
| 4 | Attack | knob | PARAM_ATTACK_TIME | `parameters.attack_time` | Knob | Fader "Attack" + Page 7 row + envelope graph | `parameters.attack_time` | place |
| 5 | Release (real name: Damping) | knob | PARAM_RELEASE_TIME | `parameters.release_time` | Knob | Fader "Release" + Page 7 row | `parameters.release_time` | place |
| 6 | Envelope rate (ours, no real counterpart) | knob | PARAM_ENVELOPE_RATE | `parameters.envelope_rate` | Knob | Fader "Envelope Rate" + Page 7 row | `parameters.envelope_rate` | place |
| 7 | Envelope mode Gate / Trigger / Loop | switch | PARAM_ENV_MODE | `parameters.env_mode` | select | Three keys "Envelope Mode" + Page 7 row | none found | place |
| 8 | Wave 0 to 71 | select | PARAM_WAVE_SELECT; cmiComputedWaves.ts | `parameters.wave_select` | Knob, wrongly capped at 8 | Wave readout + Previous / Next + Page 7 row + Page 2 list | `parameters.wave_select` | place (fix the cap) |
| 9 | Wave memory, 16384 bytes | data | loadSampleAll 1296 | none: NOT STORED (seen in source, not traced) | sample view | Page 6 (draw, FILL) and Page D (display) | not applicable (data) | place; needs a stored field |
| 10 | Loop start | value | setSampleLoopStart (binding 1474) | none; set only from computed waves | none | Page 7 row LOOP START + Page 4 loop bar | none | place; needs a config key |
| 11 | 32 harmonic levels | sliders | cmi-dsp-utils.ts generateFromHarmonics | none: React state only (useCMIPanel.ts 246) | harmonic bars (tab "7 HARMONIC") | Page 5 Waveform Generation | not applicable (data) | place; needs a stored field |
| 12 | Harmonic level per segment | curves | none yet | none | none | Page 4: shown now by analysing the wave memory; pen editing needs a TypeScript-side "profiles to wave memory" compute like cmiComputedWaves.ts, then loadSampleAll | not applicable | place for display; editing is new work, not engine work |
| 13 | Load a sample file | action | useCMIPanel loadSampleFromFile | - | file drop / button | Page 2 Disk Control | not applicable | place |
| 14 | Library browser (category, sample, audition) | list | useCMIPanel library* | - | two selects + keys | Page 2 Disk Control | not applicable | place |
| 15 | Presets | list | mameChipPresets.ts | - | preset select | Page 2 Disk Control (and the editor header as today) | not applicable | place |
| 16 | Wave per single voice | data | loadSample(voice) 1285 | none | none | none | - | not applicable now (belongs to Page 3) |
| 17 | Pitch bend, program change | MIDI | bindings 1477, 1479 | - | - | none (played, not set) | engine | not applicable |
| 18 | Voice status, 16 voices | LED | getVoiceStatus 1480 | - | voice display | 16 lamps "Voices" | not applicable | place |
| 19 | Filter response and envelope plots | plot | cmi-dsp-utils.ts | - | tabs "F FILTER", "E ENVELOPE" | Two graphs on Page 7; the two invented tabs go away | not applicable | place |

MIDI route column: the editor's knobs use `modulationLane="parameters.<key>"`. I found no MAMECMI entry in a `parameterRouter` table (searched the name only; UNVERIFIED). The build must give every fader a `paramKey` and a route.

## Part 2: the real machine

| # | Real control or page | Kind | Place on the proposed panel | Status |
|---|----------------------|------|-----------------------------|--------|
| 20 | Page 1 Index | menu page | Monitor; lists only the pages that work | served |
| 21 | Page 2 Disk Control | menu page | Monitor: presets, library, file load | served |
| 22 | Page 3 Keyboard Control | menu page | none | not served: needs register allocation and tuning in the engine |
| 23 | Page 4 Harmonic Envelopes | menu page | Monitor (row 12) | served for display; pen editing is row 12 |
| 24 | Page 5 Waveform Generation | menu page | Monitor (row 11) | served |
| 25 | Page 6 Waveform Drawing: pen field, POINT, LEVEL, segment slider, triangle / sawtooth / square, FILL, GAIN, INVERT, REVERSE, ZERO, NOISE, MERGE | menu page | Monitor (row 9); all are operations on our copy of the wave memory, then loadSampleAll | served once row 9 is stored |
| 26 | Page 6: REFLECT, ROTATE, BLEND, MIX, ADD, JOIN, PLOT | commands | not drawn | later |
| 27 | Page 7: Level, Filter, Attack, Damping | parameters | Monitor rows + faders (rows 1, 2, 4, 5) | served |
| 28 | Page 7: Vibrato Speed, Vibrato Depth, Portamento, Glissando, Speed, Constant Time, Slur, Sustain, Control 1/2 loop length, Start Segment, key velocity, Mode, companding, patching to faders and switches | parameters | not drawn | not served: each needs an engine parameter |
| 29 | Page 8 Sound Sampling | menu page | none (file load is on Page 2) | not served: no audio input path |
| 30 | Page 9 Keyboard Sequencer | menu page | none | not served |
| 31 | Page A Analog Interface | menu page | none | not served |
| 32 | Page C MCL Composer | menu page | none | not served |
| 33 | Page D Waveform Display, formats A and B, FROM / TO / STEP | menu page | Monitor | served |
| 34 | Page F User Functions | menu page | none | not served |
| 35 | Page I SMPTE | menu page | none | not served |
| 36 | Page L Disk Library | menu page | folded into Page 2 | not served as its own page |
| 37 | Page M MIDI | menu page | none (the app has its own MIDI settings) | not served |
| 38 | Page R Real Time Composer | menu page | none (the tracker is the sequencer) | not served |
| 39 | Page S Screen Print | menu page | none | not served |
| 40 | Pages G and T (hidden) | menu page | none; voice lamps show the status | not served |
| 41 | Light pen | pointer | The pointer or finger on the monitor; reverse-video words are targets | place |
| 42 | Alphanumeric keyboard | keys | The command line: P1..PD and the Page 6 commands, only while the pointer is over the monitor (owner decision 4); drawn in layout B | place |
| 43 | Music keyboard | keys | Drawn and playable in layout B; in layout A the app's own keyboard | place |
| 44 | 3 faders, 2 switches, numeric keypad | controls | The strip: six faders, Envelope Mode keys, wave Previous / Next | place (six faders instead of three, as there is no patching yet) |
| 45 | Disk drives | slot | Layout B: click opens Page 2; layout A: the Page 2 key | place |
| 46 | Key switch (power) | switch | none | not applicable: nothing to switch |

## Not applicable (one line each, with the reason)

- Row 16, wave per single voice: only meaningful with Page 3 registers; one sound fills all voices today.
- Row 17, pitch bend and program change: played from MIDI, not a panel setting.
- Row 46, key switch: a power switch has no function in the app; drawing it as a control would be a button that does nothing.

## Needed before the build can call Pages 4, 5 and 6 done

1. A stored field for the wave memory (16384 bytes) and the 32 harmonics per instrument, with a schema migration if the song format changes; today they are not saved (seen in source, to be confirmed by a save and reload).
2. A config key for the loop start.
3. Wave knob cap 8 corrected to 71 (CMIControls.tsx lines 313, 363, 457).
4. Tab page numbers corrected to the real ones.
