# TinySynth parameter audit - 2026-12-29

Upstream: https://github.com/g200kg/webaudio-tinysynth, npm `webaudio-tinysynth` 1.1.3. Licence: Apache-2.0 (LICENSE read); credit g200kg.
Sources read: `webaudio-tinysynth.js` whole, its README, and the plugin around it (`packages/tinySynth` of wam-examples @ 2179e50cf7bb), which carried the same core and always played program 1 on channel 1.

**Result: 15 of 15 controls exposed.** All 128 programs and all 47 drums, both qualities. Table: `src/packages/tiny-synth/table.ts`; engine: `engine.ts`; timbres: `timbres.ts`, taken over by script.
Stored in `config.tinySynth.params[]` in this order. MIDI route and automation lane of every row: `tinySynth.<key>`.

| # | Control | Kind | Upstream | Range (default) | Key | Editor control | MIDI controller | Status |
|---|---|---|---|---|---|---|---|---|
| 1 | Program | 128 names | `setProgram` | 1 to 128 (1) | `program` | CustomSelect | route | done |
| 2 | Drum Kit | switch | rhythm channel 10 | off, on (off) | `drums` | Toggle, with a list of keys | route | done |
| 3 | Quality | switch | `quality` | 0, 1 (1) | `quality` | CustomSelect | route | done |
| 4 | Volume | continuous | `setChVol` | 0 to 127 (100) | `volume` | Knob | 7 | done |
| 5 | Expression | continuous | `setExpression` | 0 to 127 (127) | `expression` | Knob | 11 | done |
| 6 | Pan | continuous | `setPan` | -64 to 63 (0) | `pan` | Knob | 10 | done |
| 7 | Vibrato | continuous | `setModulation` | 0 to 127 (0) | `modulation` | Knob | 1 | done |
| 8 | Pitch Bend | wheel | `setBend` | -1 to 1 (0) | `bend` | Knob | route | done |
| 9 | Bend Range | steps | `setBendRange`, RPN 0 | 0 to 24 st (2) | `bend_range` | Knob | route | done |
| 10 | Sustain Pedal | switch | `setSustain` | off, on (off) | `sustain` | Toggle | 64 | done |
| 11 | Coarse Tune | steps | RPN 2 | -64 to 63 st (0) | `coarse` | Knob | route | done |
| 12 | Fine Tune | continuous | RPN 1 | -100 to 100 ct (0) | `fine` | Knob | route | done |
| 13 | Reverb | continuous | `reverbLev`, `useReverb` | 0 to 1 (0.3) | `reverb` | Knob; 0 switches it off | 91 | done |
| 14 | Voices | steps | `voices` | 1 to 64 (64) | `voices` | Knob | route | done |
| 15 | Master Volume | continuous | `masterVol` | 0 to 1 (0.5) | `master` | Knob | route | done |

## Not applicable
- Drawn panel: a program for web pages, no unit was ever built, so there is no front to draw. An invented one would claim a machine that does not exist. The package says so (`noPanelReason`).
- MIDI file player (`src`, `loop`, `loadMIDI`, play, stop, locate) and its 300 x 32 pixel transport with position, volume bar, voice meter and file drop: the tracker is the player.
- 16 channels: every instrument of a song is its own synth, so it has one channel.
- Master coarse and fine tuning (system exclusive): the same sum as rows 11 and 12 with one channel.
- `setTimbre`: a call for programmers, "details are not yet documented"; neither the synth's page element nor the plugin has a control for it.
- `tsmode`, `internalcontext`, `debug`, `graph`, `perfmon`, `width`, `height`: page settings.
- endWorklet: the engine is oscillators and gains, there is no worklet. `dispose` stops and disconnects every node.

## Measured
`src/packages/tiny-synth/__tests__/engine.test.ts` renders the published file (`third-party/webaudio-tinysynth/`) and our engine with the same random numbers in node-web-audio-api at 44.1 kHz.
- Quality 1, all 128 programs, E4 held past its attack: largest difference -96.6 dB under the original. Quality 0: -158.9 dB.
- All 47 drums of both qualities: under -80 dB. Volume, expression, pan, vibrato, bend, bend range, coarse, fine and pedal against their MIDI messages: under -60 dB.
- Level of the held E4 at velocity 100: piano -14.4 dBFS RMS, middle of all programs -17.0. The Braids package stands at -16.6, so no entry in the volume table.

## Where it differs on purpose
- A released note stops after 7 time constants, at -61 dB. The original stopped it after 3.5, at 3 % of its level, at the next tick of a 60 ms timer.
- A note let go inside its attack fades from the level it had reached. The original took the ramp away: with a release sent ahead of time, as a tracker does, the note fell to silence at once.
- A changed setting glides over 5 ms; the noises and the reverb are shared by all instruments.
- The original's 2 semitones of bend are 201.6 cents. Kept.
