# Amiga Hybrid (.hyb) parameter audit - 2026-12-24

Upstream: our own format and player, `amiga-hybrid/core/hy_core.s`; format in `thoughts/shared/plans/2026-12-23-amiga-hybrid-synth-format.md`, sections 9 and 10.
Sources read: the plan's parameter tables, `amiga-hybrid/core/hy_limits.h` (highest value of every byte), `hy_validate.c`, `tools/amiga-hybrid-tables.py`.

Result: 152 of 152 controls exposed (2026-12-25: the acid voice has one filter, so Accent Drive, row 119, is gone; patch byte 20 and byte 21 bit 1 are ignored; 153 before, with freeze, rows 150 to 153 (`HYBRID_FREEZE_PARAMS`, panel `AmigaHybridFreezeControls.tsx`, control list `thoughts/spot/softsynth-freeze/CONTROLS.md`); 149 before, with the vowel filter, rows 133 to 136, and the mix section, rows 137 to 149; 132 of 132 before that; control list `thoughts/spot/softsynth-merge2/CONTROLS.md`): 104 patch parameters of the three instrument kinds, 41 effect and song settings and 5 controls of the song's wavetables (`HYBRID_WAVE_PARAMS` and `HYBRID_WAVE_GENERATORS` of the same file, panel `AmigaHybridWaveControls.tsx`, tests `src/engine/__tests__/amigaHybridWaves.test.ts` and `amigaHybridSongEdits.test.tsx`). Control list of rows 123 to 132: `thoughts/spot/softsynth-waves/CONTROLS.md`. The latter are in `HYBRID_SONG_PARAMS` of the same file, tested by `src/engine/__tests__/amigaHybridSongEdits.test.tsx`.

One table holds the patch parameters for the editor, the MIDI routes and the test: `src/engine/amigahybrid/amigaHybridParams.ts`. The test `src/components/instruments/curves/__tests__/amigaHybridEditor.test.tsx` compares it with `hy_limits.h`.

Not applicable:
- (a) Faceplate, for every row: the format is our own software synth, there is no hardware panel to draw.
- (b) MIDI for the title and the instrument names: they are text.
- (c) MIDI for Add Wavetable, Remove Last Wavetable and the four starter shapes: they are buttons that write a whole wavetable, not values.
- The selectors Wavetable, Frame and Harmonic of the wavetable editor: they choose what the knobs Frames, Harmonics and Harmonic Level edit (and what their MIDI routes edit); they store nothing, so they are not in the count.
- Live dot of the ducking and live gain reduction meter of the compressor: displays, not controls. `hs_duck` and `hs_reduction` are not in the public state of the player, so the panel cannot read them; the plots show the settings only.
- Host gap: `amiga_hybrid_wasm.c` has no routine to read or write the wavetable block, so `readHybridWavetables` / `withHybridWavetables` (src/lib/import/formats/amigaHybridWasm.ts) do it in TypeScript and let `hy_wasm_check` judge the result. To move into the host beside `hy_wasm_set_sample`.
- Processor Load (cost meter) and the scope and level meter of each track: they show the player, they set nothing, so they are not in the count. Meter: `AmigaHybridSongControls.tsx`, `amigaHybridCost.ts`; scopes: the `oscData` messages of the worklet; test `src/engine/__tests__/amigaHybridMeter.test.tsx`.
- Instrument kind 3 (frozen, rendered at load) is not a sound of its own: it has every control, plot and MIDI route of the subtractive kind 1, and rows 150 to 153. Memory and load text in the Freeze section: displays, they set nothing.
- Correction table flag (header 0x06 bit 1), block size (0x0A): follow from the file and the mix rate, not choices of their own.
- Numbers of tracks, patterns and orders (0x10 to 0x14): edited in the grid and the order list, written on save (AmigaHybridExporter.ts). The number of instruments is fixed by the file.
- Sample of a sample instrument: Load Sample button in the Sample section (AmigaHybridSampleControls.tsx); no MIDI route, it is a file. A new sample has no loop, and loop points have no control yet.
- Pan has no effect in a four-channel song: the track table picks the Paula channel there. The knob stays usable.

Plots: sample waveform, amplitude envelope, waveform of each oscillator, filter response, cutoff over time (plain and accented for acid), drive curve, accent level over time, LFO on pitch, cutoff and pulse width, glide, pitch envelope, unison (cents and place of each oscillator), phase modulation (bent cycle and its partials), wavetable position (frames behind each other with the sounding one lit, position over the filter envelope, position under the LFO), wavetable editor (frames with the chosen one lit, level of each harmonic, one cycle of the frame). Vowel filter: response with the vowel and its three formants in Hz, vowel over the filter envelope, vowel under the LFO. Song effects: echoes of both delays, reverb level after each pass, reverb over time after the pre-delay, reverb motion, level of the other tracks over one beat while ducked, compressor output against input level, compressor attack and release, middle and side level, chorus delay over time, soft limit transfer curve. No plot: master level, the switches Tracks That Do Not Duck, song settings; volume, pan, tuning and sends (single levels); key follow (zero at C-4, the note the plots show).

| # | Control (panel name) | Kind | Upstream line | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|----------------------|------|---------------|------------|----------------|-------------------|------------|--------|
| 1 | Sample: voice, Volume | value | patch byte 0, 0 to 255 | `amigaHybrid.params[0]` | Knob "Volume" | not applicable (a) | `amigaHybrid.volume` | exposed |
| 2 | Sample: voice, Pan | value | patch byte 1, 0 to 255 | `amigaHybrid.params[1]` | Knob "Pan" | not applicable (a) | `amigaHybrid.pan` | exposed |
| 3 | Sample: voice, Transpose | value | patch byte 2, -128 to 127 | `amigaHybrid.params[2]` | Knob "Transpose" | not applicable (a) | `amigaHybrid.transpose` | exposed |
| 4 | Sample: voice, Fine Tune | value | patch byte 3, -128 to 127 | `amigaHybrid.params[3]` | Knob "Fine Tune" | not applicable (a) | `amigaHybrid.fineTune` | exposed |
| 5 | Sample: sends, Delay 1 | value | patch byte 4, 0 to 255 | `amigaHybrid.params[4]` | Knob "Delay 1" | not applicable (a) | `amigaHybrid.sendDelay1` | exposed |
| 6 | Sample: sends, Delay 2 | value | patch byte 5, 0 to 255 | `amigaHybrid.params[5]` | Knob "Delay 2" | not applicable (a) | `amigaHybrid.sendDelay2` | exposed |
| 7 | Sample: sends, Reverb | value | patch byte 6, 0 to 255 | `amigaHybrid.params[6]` | Knob "Reverb" | not applicable (a) | `amigaHybrid.sendReverb` | exposed |
| 8 | Sample: sends, Chorus | value | patch byte 7, 0 to 255 | `amigaHybrid.params[7]` | Knob "Chorus" | not applicable (a) | `amigaHybrid.sendChorus` | exposed |
| 9 | Sample: amplitude, Attack | value | patch byte 8, 0 to 255 | `amigaHybrid.params[8]` | Knob "Attack" | not applicable (a) | `amigaHybrid.attack` | exposed |
| 10 | Sample: amplitude, Decay | value | patch byte 9, 0 to 255 | `amigaHybrid.params[9]` | Knob "Decay" | not applicable (a) | `amigaHybrid.decay` | exposed |
| 11 | Sample: amplitude, Sustain | value | patch byte 10, 0 to 255 | `amigaHybrid.params[10]` | Knob "Sustain" | not applicable (a) | `amigaHybrid.sustain` | exposed |
| 12 | Sample: amplitude, Release | value | patch byte 11, 0 to 255 | `amigaHybrid.params[11]` | Knob "Release" | not applicable (a) | `amigaHybrid.release` | exposed |
| 13 | Sample: sample, Linear Interpolation | switch | patch byte 12 bit 0, 0 to 1 | `amigaHybrid.params[12]` | Toggle "Linear Interpolation" | not applicable (a) | `amigaHybrid.interpolation` | exposed |
| 14 | Sample: sample, Base Note | value | patch byte 13, 0 to 96 | `amigaHybrid.params[13]` | Knob "Base Note" | not applicable (a) | `amigaHybrid.baseNote` | exposed |
| 15 | Sample: filter, Filter | switch | patch byte 12 bit 1, 0 to 1 | `amigaHybrid.params[12]` | Toggle "Filter" | not applicable (a) | `amigaHybrid.filterOn` | exposed |
| 16 | Sample: filter, Filter Type | choice | patch byte 14, 0 to 2 | `amigaHybrid.params[14]` | CustomSelect "Filter Type" | not applicable (a) | `amigaHybrid.filterType` | exposed |
| 17 | Sample: filter, Cutoff | value | patch byte 15, 0 to 255: 19 Hz to 12.1 kHz since 2026-12-24 (was to 4.8 kHz), 32 steps per octave up to byte 232, then about 11 | `amigaHybrid.params[15]` | Knob "Cutoff" | not applicable (a) | `amigaHybrid.cutoff` | exposed |
| 18 | Sample: filter, Resonance | value | patch byte 16, 0 to 255 | `amigaHybrid.params[16]` | Knob "Resonance" | not applicable (a) | `amigaHybrid.resonance` | exposed |
| 19 | Sample: filter, Key Follow | value | patch byte 22, 0 to 255 | `amigaHybrid.params[22]` | Knob "Key Follow" | not applicable (a) | `amigaHybrid.keyFollow` | exposed |
| 20 | Sample: filterEnvelope, Amount | value | patch byte 17, -128 to 127 | `amigaHybrid.params[17]` | Knob "Amount" | not applicable (a) | `amigaHybrid.filterEnvelopeAmount` | exposed |
| 21 | Sample: filterEnvelope, Attack | value | patch byte 18, 0 to 255 | `amigaHybrid.params[18]` | Knob "Attack" | not applicable (a) | `amigaHybrid.filterAttack` | exposed |
| 22 | Sample: filterEnvelope, Decay | value | patch byte 19, 0 to 255 | `amigaHybrid.params[19]` | Knob "Decay" | not applicable (a) | `amigaHybrid.filterDecay` | exposed |
| 23 | Sample: filterEnvelope, Sustain | value | patch byte 20, 0 to 255 | `amigaHybrid.params[20]` | Knob "Sustain" | not applicable (a) | `amigaHybrid.filterSustain` | exposed |
| 24 | Sample: filterEnvelope, Release | value | patch byte 21, 0 to 255 | `amigaHybrid.params[21]` | Knob "Release" | not applicable (a) | `amigaHybrid.filterRelease` | exposed |
| 25 | Sample: drive, Drive | switch | patch byte 12 bit 2, 0 to 1 | `amigaHybrid.params[12]` | Toggle "Drive" | not applicable (a) | `amigaHybrid.driveOn` | exposed |
| 26 | Sample: drive, Amount | value | patch byte 23, 0 to 255 | `amigaHybrid.params[23]` | Knob "Amount" | not applicable (a) | `amigaHybrid.drive` | exposed |
| 27 | Sample: lfo, Shape | choice | patch byte 25, 0 to 3 | `amigaHybrid.params[25]` | CustomSelect "Shape" | not applicable (a) | `amigaHybrid.lfoShape` | exposed |
| 28 | Sample: lfo, Rate | value | patch byte 24, 0 to 255 | `amigaHybrid.params[24]` | Knob "Rate" | not applicable (a) | `amigaHybrid.lfoRate` | exposed |
| 29 | Sample: lfo, To Pitch | value | patch byte 26, 0 to 255 | `amigaHybrid.params[26]` | Knob "To Pitch" | not applicable (a) | `amigaHybrid.lfoToPitch` | exposed |
| 30 | Sample: lfo, To Cutoff | value | patch byte 27, 0 to 255 | `amigaHybrid.params[27]` | Knob "To Cutoff" | not applicable (a) | `amigaHybrid.lfoToCutoff` | exposed |
| 31 | Subtractive: voice, Volume | value | patch byte 0, 0 to 255 | `amigaHybrid.params[0]` | Knob "Volume" | not applicable (a) | `amigaHybrid.volume` | exposed |
| 32 | Subtractive: voice, Pan | value | patch byte 1, 0 to 255 | `amigaHybrid.params[1]` | Knob "Pan" | not applicable (a) | `amigaHybrid.pan` | exposed |
| 33 | Subtractive: voice, Transpose | value | patch byte 2, -128 to 127 | `amigaHybrid.params[2]` | Knob "Transpose" | not applicable (a) | `amigaHybrid.transpose` | exposed |
| 34 | Subtractive: voice, Fine Tune | value | patch byte 3, -128 to 127 | `amigaHybrid.params[3]` | Knob "Fine Tune" | not applicable (a) | `amigaHybrid.fineTune` | exposed |
| 35 | Subtractive: sends, Delay 1 | value | patch byte 4, 0 to 255 | `amigaHybrid.params[4]` | Knob "Delay 1" | not applicable (a) | `amigaHybrid.sendDelay1` | exposed |
| 36 | Subtractive: sends, Delay 2 | value | patch byte 5, 0 to 255 | `amigaHybrid.params[5]` | Knob "Delay 2" | not applicable (a) | `amigaHybrid.sendDelay2` | exposed |
| 37 | Subtractive: sends, Reverb | value | patch byte 6, 0 to 255 | `amigaHybrid.params[6]` | Knob "Reverb" | not applicable (a) | `amigaHybrid.sendReverb` | exposed |
| 38 | Subtractive: sends, Chorus | value | patch byte 7, 0 to 255 | `amigaHybrid.params[7]` | Knob "Chorus" | not applicable (a) | `amigaHybrid.sendChorus` | exposed |
| 39 | Subtractive: amplitude, Attack | value | patch byte 8, 0 to 255 | `amigaHybrid.params[8]` | Knob "Attack" | not applicable (a) | `amigaHybrid.attack` | exposed |
| 40 | Subtractive: amplitude, Decay | value | patch byte 9, 0 to 255 | `amigaHybrid.params[9]` | Knob "Decay" | not applicable (a) | `amigaHybrid.decay` | exposed |
| 41 | Subtractive: amplitude, Sustain | value | patch byte 10, 0 to 255 | `amigaHybrid.params[10]` | Knob "Sustain" | not applicable (a) | `amigaHybrid.sustain` | exposed |
| 42 | Subtractive: amplitude, Release | value | patch byte 11, 0 to 255 | `amigaHybrid.params[11]` | Knob "Release" | not applicable (a) | `amigaHybrid.release` | exposed |
| 43 | Subtractive: oscillator1, Wave | choice | patch byte 13, 0 to 4 | `amigaHybrid.params[13]` | CustomSelect "Wave" | not applicable (a) | `amigaHybrid.oscillator1Wave` | exposed |
| 44 | Subtractive: oscillator1, Pulse Width | value | patch byte 14, 0 to 255 | `amigaHybrid.params[14]` | Knob "Pulse Width" | not applicable (a) | `amigaHybrid.pulseWidth` | exposed |
| 45 | Subtractive: oscillator2, Oscillator 2 | switch | patch byte 12 bit 0, 0 to 1 | `amigaHybrid.params[12]` | Toggle "Oscillator 2" | not applicable (a) | `amigaHybrid.oscillator2On` | exposed |
| 46 | Subtractive: oscillator2, Wave | choice | patch byte 15, 0 to 4 | `amigaHybrid.params[15]` | CustomSelect "Wave" | not applicable (a) | `amigaHybrid.oscillator2Wave` | exposed |
| 47 | Subtractive: oscillator2, Pitch | value | patch byte 16, -128 to 127 | `amigaHybrid.params[16]` | Knob "Pitch" | not applicable (a) | `amigaHybrid.oscillator2Pitch` | exposed |
| 48 | Subtractive: oscillator2, Detune | value | patch byte 17, -128 to 127 | `amigaHybrid.params[17]` | Knob "Detune" | not applicable (a) | `amigaHybrid.oscillator2Detune` | exposed |
| 49 | Subtractive: oscillator2, Level | value | patch byte 18, 0 to 255 | `amigaHybrid.params[18]` | Knob "Level" | not applicable (a) | `amigaHybrid.oscillator2Level` | exposed |
| 50 | Subtractive: pitch, Glide Time | value | patch byte 19, 0 to 255 | `amigaHybrid.params[19]` | Knob "Glide Time" | not applicable (a) | `amigaHybrid.glide` | exposed |
| 51 | Subtractive: pitch, Envelope Amount | value | patch byte 35, -128 to 127 | `amigaHybrid.params[35]` | Knob "Envelope Amount" | not applicable (a) | `amigaHybrid.pitchEnvelopeAmount` | exposed |
| 52 | Subtractive: pitch, Envelope Decay | value | patch byte 36, 0 to 255 | `amigaHybrid.params[36]` | Knob "Envelope Decay" | not applicable (a) | `amigaHybrid.pitchEnvelopeDecay` | exposed |
| 53 | Subtractive: filter, Filter | switch | patch byte 12 bit 1, 0 to 1 | `amigaHybrid.params[12]` | Toggle "Filter" | not applicable (a) | `amigaHybrid.filterOn` | exposed |
| 54 | Subtractive: filter, Filter Type | choice | patch byte 20, 0 to 2 | `amigaHybrid.params[20]` | CustomSelect "Filter Type" | not applicable (a) | `amigaHybrid.filterType` | exposed |
| 55 | Subtractive: filter, Cutoff | value | patch byte 21, 0 to 255: 19 Hz to 12.1 kHz since 2026-12-24 (was to 4.8 kHz), 32 steps per octave up to byte 232, then about 11 | `amigaHybrid.params[21]` | Knob "Cutoff" | not applicable (a) | `amigaHybrid.cutoff` | exposed |
| 56 | Subtractive: filter, Resonance | value | patch byte 22, 0 to 255 | `amigaHybrid.params[22]` | Knob "Resonance" | not applicable (a) | `amigaHybrid.resonance` | exposed |
| 57 | Subtractive: filter, Key Follow | value | patch byte 28, 0 to 255 | `amigaHybrid.params[28]` | Knob "Key Follow" | not applicable (a) | `amigaHybrid.keyFollow` | exposed |
| 58 | Subtractive: filterEnvelope, Amount | value | patch byte 23, -128 to 127 | `amigaHybrid.params[23]` | Knob "Amount" | not applicable (a) | `amigaHybrid.filterEnvelopeAmount` | exposed |
| 59 | Subtractive: filterEnvelope, Attack | value | patch byte 24, 0 to 255 | `amigaHybrid.params[24]` | Knob "Attack" | not applicable (a) | `amigaHybrid.filterAttack` | exposed |
| 60 | Subtractive: filterEnvelope, Decay | value | patch byte 25, 0 to 255 | `amigaHybrid.params[25]` | Knob "Decay" | not applicable (a) | `amigaHybrid.filterDecay` | exposed |
| 61 | Subtractive: filterEnvelope, Sustain | value | patch byte 26, 0 to 255 | `amigaHybrid.params[26]` | Knob "Sustain" | not applicable (a) | `amigaHybrid.filterSustain` | exposed |
| 62 | Subtractive: filterEnvelope, Release | value | patch byte 27, 0 to 255 | `amigaHybrid.params[27]` | Knob "Release" | not applicable (a) | `amigaHybrid.filterRelease` | exposed |
| 63 | Subtractive: drive, Drive | switch | patch byte 12 bit 2, 0 to 1 | `amigaHybrid.params[12]` | Toggle "Drive" | not applicable (a) | `amigaHybrid.driveOn` | exposed |
| 64 | Subtractive: drive, Amount | value | patch byte 29, 0 to 255 | `amigaHybrid.params[29]` | Knob "Amount" | not applicable (a) | `amigaHybrid.drive` | exposed |
| 65 | Subtractive: lfo, Shape | choice | patch byte 31, 0 to 3 | `amigaHybrid.params[31]` | CustomSelect "Shape" | not applicable (a) | `amigaHybrid.lfoShape` | exposed |
| 66 | Subtractive: lfo, Rate | value | patch byte 30, 0 to 255 | `amigaHybrid.params[30]` | Knob "Rate" | not applicable (a) | `amigaHybrid.lfoRate` | exposed |
| 67 | Subtractive: lfo, To Pitch | value | patch byte 32, 0 to 255 | `amigaHybrid.params[32]` | Knob "To Pitch" | not applicable (a) | `amigaHybrid.lfoToPitch` | exposed |
| 68 | Subtractive: lfo, To Cutoff | value | patch byte 33, 0 to 255 | `amigaHybrid.params[33]` | Knob "To Cutoff" | not applicable (a) | `amigaHybrid.lfoToCutoff` | exposed |
| 69 | Subtractive: lfo, To Pulse Width | value | patch byte 34, 0 to 255 | `amigaHybrid.params[34]` | Knob "To Pulse Width" | not applicable (a) | `amigaHybrid.lfoToPulseWidth` | exposed |
| 70 | Acid: voice, Volume | value | patch byte 0, 0 to 255 | `amigaHybrid.params[0]` | Knob "Volume" | not applicable (a) | `amigaHybrid.volume` | exposed |
| 71 | Acid: voice, Pan | value | patch byte 1, 0 to 255 | `amigaHybrid.params[1]` | Knob "Pan" | not applicable (a) | `amigaHybrid.pan` | exposed |
| 72 | Acid: voice, Transpose | value | patch byte 2, -128 to 127 | `amigaHybrid.params[2]` | Knob "Transpose" | not applicable (a) | `amigaHybrid.transpose` | exposed |
| 73 | Acid: voice, Fine Tune | value | patch byte 3, -128 to 127 | `amigaHybrid.params[3]` | Knob "Fine Tune" | not applicable (a) | `amigaHybrid.fineTune` | exposed |
| 74 | Acid: sends, Delay 1 | value | patch byte 4, 0 to 255 | `amigaHybrid.params[4]` | Knob "Delay 1" | not applicable (a) | `amigaHybrid.sendDelay1` | exposed |
| 75 | Acid: sends, Delay 2 | value | patch byte 5, 0 to 255 | `amigaHybrid.params[5]` | Knob "Delay 2" | not applicable (a) | `amigaHybrid.sendDelay2` | exposed |
| 76 | Acid: sends, Reverb | value | patch byte 6, 0 to 255 | `amigaHybrid.params[6]` | Knob "Reverb" | not applicable (a) | `amigaHybrid.sendReverb` | exposed |
| 77 | Acid: sends, Chorus | value | patch byte 7, 0 to 255 | `amigaHybrid.params[7]` | Knob "Chorus" | not applicable (a) | `amigaHybrid.sendChorus` | exposed |
| 78 | Acid: amplitude, Attack | value | patch byte 8, 0 to 255 | `amigaHybrid.params[8]` | Knob "Attack" | not applicable (a) | `amigaHybrid.attack` | exposed |
| 79 | Acid: amplitude, Decay | value | patch byte 9, 0 to 255 | `amigaHybrid.params[9]` | Knob "Decay" | not applicable (a) | `amigaHybrid.decay` | exposed |
| 80 | Acid: amplitude, Sustain | value | patch byte 10, 0 to 255 | `amigaHybrid.params[10]` | Knob "Sustain" | not applicable (a) | `amigaHybrid.sustain` | exposed |
| 81 | Acid: amplitude, Release | value | patch byte 11, 0 to 255 | `amigaHybrid.params[11]` | Knob "Release" | not applicable (a) | `amigaHybrid.release` | exposed |
| 82 | Acid: oscillator1, Wave | choice | patch byte 12, 0 to 1 | `amigaHybrid.params[12]` | CustomSelect "Wave" | not applicable (a) | `amigaHybrid.acidWave` | exposed |
| 83 | Acid: pitch, Slide Time | value | patch byte 18, 0 to 255 | `amigaHybrid.params[18]` | Knob "Slide Time" | not applicable (a) | `amigaHybrid.glide` | exposed |
| 84 | Acid: acid, Cutoff | value | patch byte 13, 0 to 255: see `hybridAcidOctaves` | `amigaHybrid.params[13]` | Knob "Cutoff" | not applicable (a) | `amigaHybrid.cutoff` | exposed |
| 85 | Acid: acid, Resonance | value | patch byte 14, 0 to 255 | `amigaHybrid.params[14]` | Knob "Resonance" | not applicable (a) | `amigaHybrid.resonance` | exposed |
| 86 | Acid: acid, Envelope Modulation | value | patch byte 15, 0 to 255 | `amigaHybrid.params[15]` | Knob "Envelope Modulation" | not applicable (a) | `amigaHybrid.envelopeModulation` | exposed |
| 87 | Acid: acid, Decay | value | patch byte 16, 0 to 255 | `amigaHybrid.params[16]` | Knob "Decay" | not applicable (a) | `amigaHybrid.filterDecay` | exposed |
| 88 | Acid: acid, Accent | value | patch byte 17, 0 to 255 | `amigaHybrid.params[17]` | Knob "Accent" | not applicable (a) | `amigaHybrid.accent` | exposed |
| 118 | Acid: acid, Oversampling | switch | patch byte 21 bit 0: ladder twice per sample; bit 1 is ignored, other bits must be 0 | `amigaHybrid.params[21]` | Toggle "Oversampling" | not applicable (a) | `amigaHybrid.oversampling` | exposed |
| 89 | Acid: drive, Drive | value | patch byte 19, 0 to 255 | `amigaHybrid.params[19]` | Knob "Drive" | not applicable (a) | `amigaHybrid.drive` | exposed |
| 154 | Acid: drive, Grit | value | patch byte 22, 0 to 255: saturation after the ladder (the post stage's table), before the sends; 0 = off, gain 1 to 256 times into the table and its fourth root taken back, so it gets louder as it rises (added 2026-12-25, row ACID-GRIT; range widened the same day, it ended where the Distortion of the 303 songs starts) | `amigaHybrid.params[22]` | Knob "Grit" | not applicable (a) | `amigaHybrid.grit` | exposed |
| 120 | Subtractive: unison, Unison Voices | value | patch byte 37, 1 to 7; 0, as in files made before, plays as 1; the validator refuses 8 and more (since 2026-12-25) | `amigaHybrid.params[37]` | Knob "Unison Voices" | not applicable (a) | `amigaHybrid.unisonVoices` | exposed |
| 121 | Subtractive: unison, Unison Detune | value | patch byte 38, 0 to 100 cents to the outermost oscillator; the validator refuses more (since 2026-12-25) | `amigaHybrid.params[38]` | Knob "Unison Detune" | not applicable (a) | `amigaHybrid.unisonDetune` | exposed |
| 122 | Subtractive: unison, Unison Spread | value | patch byte 39, 0 to 255: mono to pairs fully left and right (since 2026-12-25) | `amigaHybrid.params[39]` | Knob "Unison Spread" | not applicable (a) | `amigaHybrid.unisonSpread` | exposed |
| 123 | Subtractive: oscillator 1, Wave: Wavetable 1 to 8 | choice | patch byte 13, 5 to 12: wavetable 1 to 8 of the song; the validator refuses one the song does not have | `amigaHybrid.params[13]` | Select "Wave"; a wavetable the song lacks is named "(not in this song)" with a warning line | not applicable (a) | `amigaHybrid.oscillator1Wave` | exposed |
| 124 | Subtractive: phase modulation, Phase Modulation Amount | value | patch byte 40, 0 to 255: 1/128 cycle to either side; needs the oscillator 2 switch | `amigaHybrid.params[40]` | Knob "Phase Modulation Amount" | not applicable (a) | `amigaHybrid.phaseModulation` | exposed |
| 125 | Subtractive: wavetable, Position | value | patch byte 41, 0 to 255: first to last frame | `amigaHybrid.params[41]` | Knob "Position" | not applicable (a) | `amigaHybrid.wavePosition` | exposed |
| 126 | Subtractive: wavetable, Position Envelope Amount | value | patch byte 42, signed -128 to 127: 1/128 of the wavetable at the top of the filter envelope | `amigaHybrid.params[42]` | Knob "Position Envelope Amount" | not applicable (a) | `amigaHybrid.wavePositionEnvelope` | exposed |
| 127 | Subtractive: wavetable, Position Low Frequency Oscillator Amount | value | patch byte 43, 0 to 255: 1/256 of half the wavetable to either side | `amigaHybrid.params[43]` | Knob "Position Low Frequency Oscillator Amount" | not applicable (a) | `amigaHybrid.wavePositionLfo` | exposed |
| 128 | Wavetables: Frames | value | wavetable block (header 0x3C), entry byte 4: 2 to 64; frames times harmonics 2048 at most | wavetable block of the song file | Knob "Frames" | not applicable (a) | `amigaHybrid.wavetableFrames` | exposed |
| 129 | Wavetables: Harmonics | choice | entry byte 5: power 0 to 7, 1 to 128 harmonics | wavetable block of the song file | Select "Harmonics" | not applicable (a) | `amigaHybrid.wavetableHarmonics` | exposed |
| 130 | Wavetables: Harmonic Level | value | one byte per harmonic of each frame: 255 full, 16 less is half, 0 off | wavetable block of the song file | Knob "Harmonic Level", for the frame and harmonic chosen beside it | not applicable (a) | `amigaHybrid.wavetableHarmonicLevel` | exposed |
| 131 | Wavetables: number of wavetables | buttons | block byte 0: 1 to 8, no block for none | wavetable block of the song file | Buttons "Add Wavetable" and "Remove Last Wavetable"; removing one an instrument plays is refused with a warning | not applicable (a) | not applicable (c) | exposed |
| 132 | Wavetables: starter shapes | buttons | our own formulas, `thoughts/spot/softsynth-waves/tests/rig.py` | wavetable block of the song file | Buttons "Saw To Square", "Growing Harmonics", "Formant Sweep", "Organ Drawbars" | not applicable (a) | not applicable (c) | exposed |
| 133 | Subtractive: vowel, Vowel | value | patch byte 44, 0 to 255: A, E, I, O, U and mixes between them | `amigaHybrid.params[44]` | Knob "Vowel" | not applicable (a) | `amigaHybrid.vowel` | exposed |
| 134 | Subtractive: vowel, Vowel Amount | value | patch byte 45, 0 to 255: share of the filter, 0 off | `amigaHybrid.params[45]` | Knob "Vowel Amount" | not applicable (a) | `amigaHybrid.vowelAmount` | exposed |
| 135 | Subtractive: vowel, Vowel Envelope Amount | value | patch byte 46, signed -128 to 127, by the filter envelope | `amigaHybrid.params[46]` | Knob "Vowel Envelope Amount" | not applicable (a) | `amigaHybrid.vowelEnvelope` | exposed |
| 136 | Subtractive: vowel, Vowel Low Frequency Oscillator Amount | value | patch byte 47, 0 to 255: up to half the way to either side | `amigaHybrid.params[47]` | Knob "Vowel Low Frequency Oscillator Amount" | not applicable (a) | `amigaHybrid.vowelLfo` | exposed |
| 90 | Effects: Delay 1 time left | value | effect byte 0 | block 0 of hy_wasm_read_block | Knob "Time Left" | not applicable (a) | `amigaHybrid.delay1Left` | exposed |
| 91 | Effects: Delay 1 time right | value | effect byte 1 | block 0 of hy_wasm_read_block | Knob "Time Right" | not applicable (a) | `amigaHybrid.delay1Right` | exposed |
| 92 | Effects: Delay 1 feedback | value | effect byte 2 | block 0 of hy_wasm_read_block | Knob "Feedback" | not applicable (a) | `amigaHybrid.delay1Feedback` | exposed |
| 93 | Effects: Delay 2 time left | value | effect byte 4 | block 0 of hy_wasm_read_block | Knob "Time Left" | not applicable (a) | `amigaHybrid.delay2Left` | exposed |
| 94 | Effects: Delay 2 time right | value | effect byte 5 | block 0 of hy_wasm_read_block | Knob "Time Right" | not applicable (a) | `amigaHybrid.delay2Right` | exposed |
| 95 | Effects: Delay 2 feedback | value | effect byte 6 | block 0 of hy_wasm_read_block | Knob "Feedback" | not applicable (a) | `amigaHybrid.delay2Feedback` | exposed |
| 96 | Effects: Reverb size | value | effect byte 8 | block 0 of hy_wasm_read_block | Knob "Size" | not applicable (a) | `amigaHybrid.reverbSize` | exposed |
| 97 | Effects: Reverb decay | value | effect byte 9 | block 0 of hy_wasm_read_block | Knob "Decay" | not applicable (a) | `amigaHybrid.reverbDecay` | exposed |
| 98 | Effects: Reverb damping | value | effect byte 10 | block 0 of hy_wasm_read_block | Knob "Damping" | not applicable (a) | `amigaHybrid.reverbDamping` | exposed |
| 99 | Effects: Chorus rate | value | effect byte 12 | block 0 of hy_wasm_read_block | Knob "Rate" | not applicable (a) | `amigaHybrid.chorusRate` | exposed |
| 100 | Effects: Chorus depth | value | effect byte 13 | block 0 of hy_wasm_read_block | Knob "Depth" | not applicable (a) | `amigaHybrid.chorusDepth` | exposed |
| 101 | Effects: Chorus base delay | value | effect byte 14 | block 0 of hy_wasm_read_block | Knob "Base Delay" | not applicable (a) | `amigaHybrid.chorusDelay` | exposed |
| 102 | Effects: Master level | value | effect byte 16 | block 0 of hy_wasm_read_block | Knob "Master Level" | not applicable (a) | `amigaHybrid.masterLevel` | exposed |
| 103 | Effects: Soft limit knee | value | effect byte 17 | block 0 of hy_wasm_read_block | Knob "Soft Limit Knee" | not applicable (a) | `amigaHybrid.softLimitKnee` | exposed |
| 137 | Effects: Reverb Pre-Delay | value | effect byte 26 | block 0 of hy_wasm_read_block | Knob "Reverb Pre-Delay" | not applicable (a) | `amigaHybrid.reverbPreDelay` | exposed |
| 138 | Effects: Reverb Motion | value | effect byte 11 | block 0 of hy_wasm_read_block | Knob "Reverb Motion" | not applicable (a) | `amigaHybrid.reverbMotion` | exposed |
| 139 | Effects: Duck Source | value | effect byte 18, 0 off, to the number of tracks | block 0 of hy_wasm_read_block | Knob "Duck Source" | not applicable (a) | `amigaHybrid.duckSource` | exposed |
| 140 | Effects: Duck Amount | value | effect byte 27 | block 0 of hy_wasm_read_block | Knob "Duck Amount"; starts at 215 with the first source | not applicable (a) | `amigaHybrid.duckAmount` | exposed |
| 141 | Effects: Duck Release | value | effect byte 19 | block 0 of hy_wasm_read_block | Knob "Duck Release"; starts at 55 with the first source | not applicable (a) | `amigaHybrid.duckRelease` | exposed |
| 142 | Effects: Tracks That Do Not Duck | 16 switches | effect byte 29 bits 0 to 7 (track 1 to 8), byte 28 bits 0 to 7 (track 9 to 16) | block 0 of hy_wasm_read_block | Toggles "Track 1" to "Track 16" | not applicable (a) | `amigaHybrid.notDucked1` to `amigaHybrid.notDucked16` | exposed |
| 143 | Effects: Compressor on | switch | effect byte 21 above 0; no bit of its own | block 0 of hy_wasm_read_block | Toggle "Compressor"; on in a new song; starts at Threshold 120, Ratio 224, Attack 32, Release 56, Makeup 64 (about 6 dB off on the kick, measured on Ladder Weather 2026-12-25) | not applicable (a) | `amigaHybrid.compressorOn` | exposed |
| 144 | Effects: Compressor Threshold | value | effect byte 20 | block 0 of hy_wasm_read_block | Knob "Compressor Threshold" | not applicable (a) | `amigaHybrid.compressorThreshold` | exposed |
| 145 | Effects: Compressor Ratio | value | effect byte 21, 0 off | block 0 of hy_wasm_read_block | Knob "Compressor Ratio" | not applicable (a) | `amigaHybrid.compressorRatio` | exposed |
| 146 | Effects: Compressor Attack | value | effect byte 22 | block 0 of hy_wasm_read_block | Knob "Compressor Attack" | not applicable (a) | `amigaHybrid.compressorAttack` | exposed |
| 147 | Effects: Compressor Release | value | effect byte 23 | block 0 of hy_wasm_read_block | Knob "Compressor Release" | not applicable (a) | `amigaHybrid.compressorRelease` | exposed |
| 148 | Effects: Compressor Makeup | value | effect byte 24 | block 0 of hy_wasm_read_block | Knob "Compressor Makeup" | not applicable (a) | `amigaHybrid.compressorMakeup` | exposed |
| 149 | Effects: Stereo Width | value | effect byte 25, signed -128 to 127 | block 0 of hy_wasm_read_block | Knob "Stereo Width" | not applicable (a) | `amigaHybrid.stereoWidth` | exposed |
| 150 | Subtractive: Freeze | switch | hy_freeze.s, instrument entry byte 0, 1 live or 3 frozen | `kind` | Toggle "Freeze" | not applicable (a) | `amigaHybrid.freeze` | exposed |
| 151 | Subtractive: Freeze Length | value | hy_freeze.s, `in_freezelength`, 1 to 100 tenths of a second | `frozen.length` | Knob "Freeze Length" | not applicable (a) | `amigaHybrid.freezeLength` | exposed |
| 152 | Subtractive: Freeze Lowest Note | value | hy_freeze.s, `in_freezelow`, 1 to 96 | `frozen.lowest` | Knob "Freeze Lowest Note" | not applicable (a) | `amigaHybrid.freezeLowest` | exposed |
| 153 | Subtractive: Freeze Highest Note | value | hy_freeze.s, `in_freezehigh`, lowest note to 96 | `frozen.highest` | Knob "Freeze Highest Note" | not applicable (a) | `amigaHybrid.freezeHighest` | exposed |
| 104 | Effects: Delay 1 on | switch | header 0x19 bit 0 | block -2 of hy_wasm_read_block | Toggle "Delay 1" | not applicable (a) | `amigaHybrid.delay1On` | exposed |
| 105 | Effects: Delay 2 on | switch | header 0x19 bit 1 | block -2 of hy_wasm_read_block | Toggle "Delay 2" | not applicable (a) | `amigaHybrid.delay2On` | exposed |
| 106 | Effects: Reverb on | switch | header 0x19 bit 2 | block -2 of hy_wasm_read_block | Toggle "Reverb" | not applicable (a) | `amigaHybrid.reverbOn` | exposed |
| 107 | Effects: Chorus on | switch | header 0x19 bit 3 | block -2 of hy_wasm_read_block | Toggle "Chorus" | not applicable (a) | `amigaHybrid.chorusOn` | exposed |
| 108 | Effects: Soft limit on | switch | header 0x19 bit 4 | block -2 of hy_wasm_read_block | Toggle "Soft Limit" | not applicable (a) | `amigaHybrid.softLimitOn` | exposed |
| 109 | Song: Four channels | value | header 0x06 bit 0 | block -2 of hy_wasm_read_block | Toggle "Four Channels" | not applicable (a) | `amigaHybrid.fourChannels` | exposed |
| 110 | Song: Mix rate | value | header 0x08 (with block size 0x0A) | block -2 of hy_wasm_read_block | CustomSelect "Mix Rate" | not applicable (a) | `amigaHybrid.mixRate` | exposed |
| 111 | Song: Target processor | value | header 0x0C | block -2 of hy_wasm_read_block | CustomSelect "Target Processor" | not applicable (a) | `amigaHybrid.processor` | exposed |
| 112 | Song: Target clock | value | header 0x0E | block -2 of hy_wasm_read_block | Knob "Target Clock" | not applicable (a) | `amigaHybrid.clock` | exposed |
| 113 | Song: Restart position | value | header 0x16 | block -2 of hy_wasm_read_block | Knob "Restart Position" | not applicable (a) | `amigaHybrid.restart` | exposed |
| 114 | Song: Ticks per row | value | header 0x18 | block -2 of hy_wasm_read_block | Knob "Ticks per Row" | not applicable (a) | `amigaHybrid.speed` | exposed |
| 115 | Song: Samples per tick | value | header 0x1A | block -2 of hy_wasm_read_block | Knob "Tempo" | not applicable (a) | `amigaHybrid.tempo` | exposed |
| 116 | Song: title | text | text block | block -1 of hy_wasm_read_block | song title of the project | not applicable (a) | not applicable (b) | exposed |
| 117 | Song: instrument names | text | text block | block -1 of hy_wasm_read_block | name field of the instrument | not applicable (a) | not applicable (b) | exposed |
