# TR-909 parameter audit — 2026-12-26

Upstream: https://github.com/andremichelle/tr-909 (adapted in `src/engine/tr909/TR909Synth.ts`). Licence: MIT; credit André Michelle.
Sources read: `src/engine/tr909/TR909Synth.ts` (TR909Params, hitGain, triggerBassdrum, triggerSnaredrum, triggerBasicVoice,
`_triggerImmediate` dispatch table: which of tune / decay each voice takes), `src/engine/tr909/createTR909Instrument.ts`
(what the instrument reads from the config), `src/engine/drumNoteMap.ts` (TR909_KIT), `src/constants/synthLayouts/tr909.ts` (the knob page).
The upstream repository was not re-read; the control list is the engine as it stands in this project.

Result: 38 of 38 controls exposed (27 knobs, 11 drum triggers). Not applicable: 12 (below).

Count checked twice: 27 knob controls in `TR909_LAYOUT` (test asserts the number and that panel keys = page keys), and against the
dispatch table in `_triggerImmediate`: kick 4, snare 4, three toms 3 each, rim 1, clap 1, two hats 2 each, crash 2, ride 2 = 27
(`hasTune` false and `decayMapping` null are the reason rim, clap, hats and cymbals have fewer).

Config key: `instrument.tr909.<drum>.<param>`, 0-100. Editor control: Knob on the page (DOMSynthPanel, `TR909_LAYOUT`).
Faceplate control: EurorackKnob in `TR909Hardware.tsx`. MIDI route: the same id as the config key (`storedPathOfLane`, tested per knob).

| # | Control (panel name) | Kind | Engine line | Config key / MIDI route | Editor control | Faceplate control | Status |
|---|----------------------|------|-------------|-------------------------|----------------|-------------------|--------|
| 1 | Bass Drum Tune | knob | triggerBassdrum `params.tune` | `tr909.kick.tune` | Knob TUNE | knob | exposed |
| 2 | Bass Drum Level | knob | hitGain `params.level` | `tr909.kick.level` | Knob LEVEL | knob | exposed |
| 3 | Bass Drum Attack | knob | triggerBassdrum `params.attack` | `tr909.kick.attack` | Knob ATTACK | knob | exposed |
| 4 | Bass Drum Decay | knob | triggerBassdrum `params.decay` | `tr909.kick.decay` | Knob DECAY | knob | exposed |
| 5 | Snare Drum Tune | knob | triggerSnaredrum `params.tune` | `tr909.snare.tune` | Knob TUNE | knob | exposed |
| 6 | Snare Drum Level | knob | hitGain | `tr909.snare.level` | Knob LEVEL | knob | exposed |
| 7 | Snare Drum Tone | knob | triggerSnaredrum `params.tone` | `tr909.snare.tone` | Knob TONE | knob | exposed |
| 8 | Snare Drum Snappy | knob | triggerSnaredrum `params.snappy` | `tr909.snare.snappy` | Knob SNAPPY | knob | exposed |
| 9 | Low Tom Tune | knob | triggerBasicVoice, hasTune | `tr909.tomLow.tune` | Knob TUNE | knob | exposed |
| 10 | Low Tom Level | knob | hitGain | `tr909.tomLow.level` | Knob LEVEL | knob | exposed |
| 11 | Low Tom Decay | knob | tomDecayMapping | `tr909.tomLow.decay` | Knob DECAY | knob | exposed |
| 12 | Mid Tom Tune | knob | as 9 | `tr909.tomMid.tune` | Knob TUNE | knob | exposed |
| 13 | Mid Tom Level | knob | hitGain | `tr909.tomMid.level` | Knob LEVEL | knob | exposed |
| 14 | Mid Tom Decay | knob | as 11 | `tr909.tomMid.decay` | Knob DECAY | knob | exposed |
| 15 | High Tom Tune | knob | as 9 | `tr909.tomHigh.tune` | Knob TUNE | knob | exposed |
| 16 | High Tom Level | knob | hitGain | `tr909.tomHigh.level` | Knob LEVEL | knob | exposed |
| 17 | High Tom Decay | knob | as 11 | `tr909.tomHigh.decay` | Knob DECAY | knob | exposed |
| 18 | Rim Shot Level | knob | hitGain | `tr909.rimshot.level` | Knob LEVEL | knob | exposed |
| 19 | Hand Clap Level | knob | hitGain | `tr909.clap.level` | Knob LEVEL | knob | exposed |
| 20 | Closed Hi-Hat Level | knob | hitGain | `tr909.closedHat.level` | Knob LEVEL | knob | exposed |
| 21 | Closed Hi-Hat Decay | knob | closedHihatMapping | `tr909.closedHat.decay` | Knob DECAY | knob | exposed |
| 22 | Open Hi-Hat Level | knob | hitGain | `tr909.openHat.level` | Knob LEVEL | knob | exposed |
| 23 | Open Hi-Hat Decay | knob | openedHihatMapping | `tr909.openHat.decay` | Knob DECAY | knob | exposed |
| 24 | Crash Cymbal Level | knob | hitGain | `tr909.crash.level` | Knob LEVEL | knob | exposed |
| 25 | Crash Cymbal Tune | knob | triggerBasicVoice, hasTune | `tr909.crash.tune` | Knob TUNE | knob | exposed |
| 26 | Ride Cymbal Level | knob | hitGain | `tr909.ride.level` | Knob LEVEL | knob | exposed |
| 27 | Ride Cymbal Tune | knob | triggerBasicVoice, hasTune | `tr909.ride.tune` | Knob TUNE | knob | exposed |
| 28-38 | Trigger of each drum: kick, snare, low / mid / high tom, rim shot, hand clap, closed hat, open hat, crash, ride | gate/trigger | `trigger(drumType)`; note from TR909_KIT | none stored; MIDI = the note (C to A# of octave 4) | test keyboard / pattern | 16 keys (two velocities for bass drum, snare and toms) | exposed |

## Not applicable (one line each, with the reason)

Controls of the real machine with nothing behind them in this engine:
- Accent knob and accent step: no accent bus in the engine; a hit's strength is the note velocity (`params.velocity`), which the two-key pairs play at 0.5 and 1.
- Master Volume: the instrument volume belongs to the editor header and the mixer (one entry point per action).
- Tempo, Shuffle / Flam, Scale, Last Step, Shift, Clear, Start / Stop, Tap, pattern / track / bank keys, the display: the engine has no sequencer; the tracker is the sequencer.
- Tape, cartridge, MIDI, sync, trigger-out and the separate output jacks: no engine counterpart (one output to the mixer).
- One Hi-Hat Level for both hats (real machine): the engine keeps a level for each hat, so the panel has two knobs (rows 20 and 22).

Engine settings that are not controls of this panel:
- `drumMachine.noteMode` (kit / pitch) and `parameters.tr909Type`: how tracker notes map to drums; set by presets and the drum pad wizard, no control on the knob page either. With a preset that sets `tr909Type` every note, and so every key of the panel, plays that one drum at the key's pitch.
- `drumMachine.<drum>` values read by `extractTR909Params`: starting values of older DrumMachine presets; the `tr909` block overrides them per hit.
- `pitchMultiplier`: comes from the note played, not a setting.
- LED above each key: shows the key pressed last; it has no stored value.

## Plots

None: every voice is a sample or a sample pair played with level, rate and one decay constant; a per-voice envelope plot was not in the brief and the knob page has none. The editor header's scope views stay.
