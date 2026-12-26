# Synare 3 parameter audit — 2026-12-26

Upstream: none. The engine is DEViLBOX's own Tone.js model (`src/engine/SynareSynth`), not a port of firmware or of a
circuit emulation. The inventory is therefore the engine's config (`SynareConfig`, `src/types/instrument/tonejs.ts`) plus
the actions of the editor (`src/components/instruments/controls/SynareControls.tsx`).
Sources read: `SynareControls.tsx` (whole file), `SynareConfig`, `DEFAULT_SYNARE` (`src/types/instrument/defaults.ts`),
`PARAMETER_ROUTES` (`src/midi/performance/parameterRouter.ts`).

Result: 24 of 24 controls exposed. Not applicable: MIDI route of the 6 switches, the pad and the throw button (reasons below).

Panel: `src/components/instruments/hardware/SynareHardware.tsx` (16 knobs in a ring around the pad, switches beside the
saucer). Test: `src/components/instruments/hardware/__tests__/synarePanelReachesConfig.test.tsx`.

| # | Control (panel name) | Kind | Upstream line | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|----------------------|------|---------------|------------|----------------|-------------------|------------|--------|
| 1 | Tune | knob | n/a (own engine) | `oscillator.tune` | Knob "Tune" | ring knob | `synare.tune` | exposed |
| 2 | Fine | knob | n/a | `oscillator.fine` | Knob "Fine" | ring knob | `synare.fine` (new) | exposed |
| 3 | Oscillator 2 (mix; zero = off) | knob | n/a | `oscillator2.mix` + `oscillator2.enabled` | Knob "Osc 2" | ring knob | `synare.osc2Mix` | exposed |
| 4 | Detune | knob | n/a | `oscillator2.detune` | Knob "Detune" | ring knob | `synare.osc2Detune` (new) | exposed |
| 5 | Sweep Range | knob | n/a | `sweep.amount` | Knob "Range" | ring knob | `synare.sweepAmount` | exposed |
| 6 | Sweep Time | knob | n/a | `sweep.time` | Knob "Time" | ring knob | `synare.sweepTime` | exposed |
| 7 | Noise Mix | knob | n/a | `noise.mix` | Knob "Mix" | ring knob | `synare.noiseMix` (new) | exposed |
| 8 | Noise Color | knob | n/a | `noise.color` | Knob "Color" | ring knob | `synare.noiseColor` (new) | exposed |
| 9 | Cutoff | knob | n/a | `filter.cutoff` | Knob "Cutoff" | ring knob | `synare.filterCutoff` | exposed |
| 10 | Resonance | knob | n/a | `filter.resonance` | Knob "Reso" | ring knob | `synare.filterReso` | exposed |
| 11 | Envelope (filter envelope amount) | knob | n/a | `filter.envMod` | Knob "Env Mod" | ring knob | `synare.filterEnvMod` | exposed |
| 12 | Filter Decay | knob | n/a | `filter.decay` | Knob "F-Decay" | ring knob | `synare.filterDecay` | exposed |
| 13 | Decay | knob | n/a | `envelope.decay` | Knob "Decay" | ring knob | `synare.decay` (new) | exposed |
| 14 | Sustain | knob | n/a | `envelope.sustain` | Knob "Sustain" | ring knob | `synare.sustain` (new) | exposed |
| 15 | Modulation Rate | knob | n/a | `lfo.rate` | Knob "Rate" | ring knob | `synare.lfoRate` (new) | exposed |
| 16 | Modulation Depth | knob | n/a | `lfo.depth` | Knob "Depth" | ring knob | `synare.lfoDepth` (new) | exposed |
| 17 | Wave (Square / Pulse) | switch | n/a | `oscillator.type` | wave buttons | two buttons with lamps | n/a (see below) | exposed |
| 18 | Sweep on/off | switch | n/a | `sweep.enabled` | Toggle | rocker | n/a | exposed |
| 19 | Modulation on/off | switch | n/a | `lfo.enabled` | Toggle | rocker | n/a | exposed |
| 20 | Noise on/off | switch | n/a | `noise.enabled` | Toggle | rocker | n/a | exposed |
| 21 | Noise Type (White / Pink) | switch | n/a | `noise.type` | type buttons | two buttons with lamps | n/a | exposed |
| 22 | Modulation Target (Pitch / Filter / Both) | switch | n/a | `lfo.target` | target buttons | three buttons with lamps | n/a | exposed |
| 23 | Pad | gate/trigger | n/a | none (plays note C4, velocity 1) | none (keyboard and pattern play it) | round pad, held = note held | n/a (MIDI notes play it) | exposed |
| 24 | Reverb Throw | button | n/a | none (`throwInstrumentToEffect`) | momentary button | push button, held = send open | n/a | exposed |

## Not applicable (one line each, with the reason)

- MIDI route, rows 17 to 22: the values are stored as true/false or as a word (`'pink'`); a config route writes a number. The editor has no route for them either.
- MIDI route, row 23: a pad hit is a note; MIDI notes already play the instrument.
- MIDI route, row 24: an action on the channel's reverb send, not a stored value.
- Controls of the real Synare 3 that the engine does not model: not listed, because no source for the real knob list was read. The panel draws the machine's shape (saucer, pad, knob ring), not its exact legend. See "Not checked".

## Not checked

- The real Synare 3 knob names and positions were not compared with a photo or a manual.
- The existing route `synare.tune` is linear (20 to 1000 Hz) while the knob turns in octaves (40 to 1000 Hz); the routes `synare.filterCutoff` (to 20 kHz) and `synare.sweepTime` (5 to 500 ms) also differ from the knob ranges. All three are older than this panel.
