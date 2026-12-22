# Idle Tone.js factory synths: fix (2026-12-22)

Status: measured in the browser and offline; the owner delegated the listen test. Row IDLE-TONE-SYNTHS-LAZY in `thoughts/spot/todos.md`.
Audit: `idle-synth-cost-audit-2026-12-21.md`.

## Cause and fix

Every Tone.Signal is a running ConstantSource, and a Tone voice starts its oscillators' signals at construction. An idle
instrument therefore cost the audio thread as much as a sounding one.

`src/engine/tone/sleepingSynth.ts` is one shared stand-in for all these types. It keeps the settings, builds the real
synth on the first note through the existing `sleepingGraph.ts` (not changed), and disposes it after the tail.
`set`, `volume`, `detune`, `filter` and chain edits are stored while asleep and forwarded while awake.

Changed: `ToneJSSynthFactory.ts`, `toneSynthKnobs.ts`, `toneVoiceProbe.ts`, `registry/builtin/tone.ts`, `ToneEngine.ts`
(the tracker-channel SuperSaw's MonoSynth is wrapped too; portamento wakes it; the mono release and poly detune paths
recognise the stand-in). An offline render (export) never sleeps after a note, as with the Dub Siren.

## Idle cost before the first note

10 idle instances, 4 s at 48 kHz, milliseconds; no instance = 5 to 6. Old = the HEAD code, same harness.

| Type | Old | New |
|---|---|---|
| PWMSynth | 230 | 7 |
| SuperSaw | 203 | 11 |
| StringMachine | 200 | 6 |
| Organ | 183 | 7 |
| DuoSynth | 192 | 7 |
| MetalSynth | 381 | 7 |
| MonoSynth | 65 | 7 |
| ToneAM | 83 | 7 |
| FMSynth | 75 | 9 |
| ChipSynth | 57 | 14 |
| Kick / Snare / Hihat / Clap | 76 / 50 / 341 / 84 | 7 / 7 / 7 / 6 |
| Tom / Conga / Rimshot / Cowbell | 34 / 44 / 110 / 86 | 7 / 7 / 7 / 7 |
| Clave / Maracas / Cymbal | 107 / 28 / 379 | 7 / 7 / 7 |

The Mac was busy, so a single run varies: a later one gave ChipSynth 26 and Clave 28.

## After the tail: proven by structure, not by time

The brief asked for a render time near the empty baseline after a tail. The headless renderer cannot show that: 28 s with
100 bare oscillators that were started, stopped and disconnected, with no Tone and no synth, takes 66 ms against 2 ms.
100 disconnected gains or filters take 2 ms. The renderer charges for stopped sources. The same effect probably explains
the high after-tail time noted for ModularSynth.

The test therefore records every native node of the instance and checks that, after the tail, no source runs and no node
made for the note is still cabled. All types pass, with two exceptions that are Tone's own:

- Tone's shared constants (`context.getConstant`, one per value per context) keep running. Their number does not grow
  with the number of instances.
- Tone's BitCrusher never uncables one empty gain from its worklet's `bits` parameter (ChipSynth). It has no source.

The load after a tail in a real browser is not measured.

## Old and new sound

Same note, one-call note, edit while idle, and edit while sounding, old code against new, largest sample difference:

- Exactly 0: PWMSynth, SuperSaw, StringMachine, Organ, ChipSynth, DuoSynth, FMSynth, ToneAM, MonoSynth, MetalSynth,
  Hihat, Conga, Cowbell, Clave, Cymbal.
- Kick: note and one-call note exactly 0. The old code throws `cannot assign curve twice` on an edit in this harness, so
  edited Kick and Rimshot notes could not be compared with the old code. The new code's edits are tested by themselves.
- Random noise, so two renders of the OLD code differ as well (old-new / old-old): Snare 3.78 / 3.16, Clap 0.76 / 0.53,
  Tom 0.29 / 0.22, Rimshot 0.46 / 0.49, Maracas 1.64 / 1.84 (one-call 2.70 / 2.09). Their levels are close; a sample
  comparison cannot prove them equal.

One intended difference: an edit made at the very moment of the first note is heard at once; the old code was still
ramping to it (StringMachine, Cowbell, Clave).

Comparison made offline, where the graph never sleeps after a note. Oscillators start at the note in both versions.

## Proof

`src/__tests__/ci/idleToneSynthsCostNothing.test.ts`, 8 tests for each of 21 kinds. New code: 168 of 168 pass.
Old code: 92 of 168 fail (21 idle cost, 20 no sources at start, 21 sources stopped after the tail, 21 graph dropped,
7 dispose, 2 retrigger).

Full type-check (`tsc -b`) on the final code: exit 0.

Sixteen existing test files were run: 21 tests in 4 files failed because of this change. Repairs:

- `sleepingSynth.ts` now also shows `_availableVoices` (read by `chipSynthArpSurvivesPlayStart.test.ts`, not edited).
- `toneSynthKnobs.test.ts` and `polySynthPlaysItsEditorFields.test.ts` wake the synth before they read voice internals.
- `chipSynthPresetArpeggio.test.ts`: the Tone mock gained `Gain` and a context. Its assertions changed: it now counts
  attacks (0 at key press, more after each clock step), because the stand-in splits triggerAttackRelease into attack
  and release.

Rerun after the repairs: passed, see the browser section at the end.

## Not checked

A real browser, speakers, a knob turned on a sounding Kick or Rimshot against the old code, and the audio-thread load
after a tail in Chrome.

## Browser measurement, 2026-12-22

Measured on localhost:5174 with the master muted. Levels only; nobody listened, and audio-thread load was not measured.
Tone types and all 11 drums sound on note 1, read -140 dB after the tail, and note 2 matches within 0.3 dB (rimshot 2.1 dB, noise based). Edited Kick and Rimshot sound. The ChipSynth arpeggio steps, stops and restarts. The repaired tests pass: 225 in the first run, and chipSynthPresetArpeggio after its mock was fixed.
