# Idle ModularSynth and Synare cost nothing (2026-12-22)

Ledger: IDLE-TONE-SYNTHS-LAZY in thoughts/spot/todos.md. Measured in the browser and offline; the owner delegated the listen test.

## Cause

Invariant: an instrument that sounds nothing does no audio-thread work. Both synths broke it at the instrument
lifetime level. They built and started their whole graph in the constructor, and a started oscillator, noise or Tone
Signal is rendered in every block, whether its envelope is open or not.

## Options

1. Disconnect the output while idle. Rejected: started sources are still processed.
2. Stop the sources only. Rejected: every Tone Signal is itself a running source, and a stopped oscillator cannot restart.
3. Build on the first note, dispose after the tail (`src/engine/tone/sleepingGraph.ts`). Chosen for both.

sleepingGraph serves ModularSynth unchanged. The part that differs is the drone, and that is answered from the patch:
`src/engine/modular/patchRest.ts` follows the cables back from the output. If a source reaches it without an envelope
or a gate in the way, the tail is Infinity and the graph is awake from creation. Unknown modules and audio loops count
as sounding, so a doubt costs processor time and never sound.

## Consumers checked

- ToneEngine note, polyphony and release paths. The key preview releases Synare with a note name where a time belongs;
  Synare now releases at once in that case.
- `applyConfig` and `set` while asleep write the stored settings and are heard on the next note; while awake they also
  ramp or edit the live graph.
- The editor reads the config and `get`, never live modules. Four modular test helpers did reach into the voices and
  now wake the graph first.
- Offline render: sleepingGraph never sleeps there.
- The modular worklet was loaded by the first module that needed it. ModularSynth now loads it in its constructor, and
  a loaded processor starts at once, so a note after a wake does not begin on the built-in fallback nodes.


## Cost before and after

Headless render of 12 s at 48 kHz (node-web-audio-api), 0 / 1 / 10 instances, milliseconds. Ranges are repeated runs.

| Type | State | Old | New |
|------|-------|-----|-----|
| ModularSynth | before the first note | 15-16 / 60-69 / 433-539 | 16-18 / 19-21 / 22-36 |
| Synare | before the first note | 15-19 / 108-120 / 931-1084 | 15-17 / 18-20 / 19-29 |
| ModularSynth | after a note's tail | 16 / 62 / 467 | 18 / 96 / 692 |
| Synare | after a note's tail | 17 / 113 / 934 | 16 / 45 / 285 |

**The after-tail render time does not reach the empty baseline in this renderer, and ModularSynth is slower there than
before.** Part of it is the renderer: it charges for sources that are stopped and disconnected (80 such bare
oscillators cost 34 ms, constant sources 60 ms, never started ones 11 ms). That does not fully explain 692 ms; with
garbage collection forced it was 549 ms (Synare 171 ms). Nothing was measured in a browser. The CI test therefore
checks the after-tail state by node records (every source stopped, every node uncabled), not by time.

## Audio, old against new

- ModularSynth: default config and all 66 presets render the same, for a note at creation and for later notes
  (difference below -100 dB), once the old class's worklet has loaded.
- Synare: default and 4 presets. Note at creation: difference -135 to -139 dB re peak. Later notes: level within
  0.13 dB (worst 50 ms window 0.4 dB), but the waveform differs, up to +5 dB re peak sample by sample. The oscillators
  and the noise now start at the note; before they ran free, so each hit started at an arbitrary phase.
- The comparison keeps the graph awake after its first note. Live, a modular patch restarts free-running LFOs, clocks,
  sequences and oscillator phase each time it wakes from sleep. That difference is not measured.

## Behaviour to know about

- Synare's LFO rate and depth, and two of its envelopes, drove nothing in the old class. Those dead nodes are gone; the
  knobs still do nothing, as before.
- A note played on the old ModularSynth before its worklet had loaded lost its sample-and-hold step (Hi-Hat, Clap).
  The first patch created in a session can still do so, in both versions.
- A polyphony change drops held notes of a modular patch.

## Checks

- `src/__tests__/ci/idleModularSynareCostNothing.test.ts`: 22 of 22 pass on the new code. The same file pointed at the
  old classes (from `git show HEAD:`) fails 10: idle render time, sources running while idle, node records after the
  tail and dropping the graph after the tail (each for both types), Synare sleeping without a note off, and a drone
  sleeping after a cable edit ends it. Edits while idle and while sounding, and a drone staying awake, are covered.
- `src/engine/modular/__tests__`: all pass. Four files had one helper line changed to wake the graph first.
- Type-check: no error in these files. The run exits 2 for one unused variable in the other agent's temporary
  `src/__tests__/ci/zzToneLazyProbe.test.ts`.

## Not checked

- Processor time and sound in a real browser, including after the tail.
- Live phase restart of modular LFOs, clocks and sequences after a sleep.
- Synare presets beyond the four compared.

## Browser measurement, 2026-12-22

Measured on localhost:5174 with the master muted. Levels only; nobody listened, and audio-thread load was not measured.
Synare and the Modular bass, subBass and init patches sound and read -140 dB after the tail. A pulled output cable silences a held Modular note and plugging it back restores it. The first attempt to create the init patch returned null once; cause not confirmed.
