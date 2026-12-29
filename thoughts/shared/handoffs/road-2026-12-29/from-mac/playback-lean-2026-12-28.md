# Playback lean and mean: ranked list (2026-12-28)

Song: `public/data/songs/devilbox/Duty Cycle.dbx` (16 channels, 47 instruments), playing in the owner's tab at localhost:5174.
Machine load while measuring: Discord 164 %, a tsc run 66 %, Chrome renderer 99 %, coreaudiod 37 %. The tab was hidden (requestAnimationFrame gave 0 frames), so frame rate and redraw cost could NOT be measured.
1000 ms of worklet time a second = the whole audio thread.

## Before (measured, song playing)

| # | Item | Cost | Cause (measured) | Repair | Saving |
|---|---|---|---|---|---|
| 1 | `libopenmpt-processor` | 104.7 ms/s, 1 instance | The module is only the clock (every sample is replaced by a synth: `lastRenderRms 0`, `module-rendered-silence`), yet `activeIsolationSlots 15`: 16 full module renders a quantum, all silence | BUILT: a slot that sounds no instrument rests (`public/chiptune3/chiptune3.worklet.js`) | expected about 98 ms/s (15 of 16 renders); NOT measured after |
| 2 | `v2-synth-processor` | 48.5 ms/s playing, 46.7 ms/s stopped, 13 instances | `process()` runs the whole engine for silence | BUILT: engine sleeps after 2 s of silence with no key held (`public/V2Synth.worklet.js`) | 46.7 ms/s stopped; playing: whatever share of the 13 is silent; NOT measured after |
| 3 | Native graph | 1482 to 2754 nodes pulled by the destination each quantum (it moves with the notes), 5202 alive. Not timed: Chrome has no per-node timer and `renderCapacity` is absent | see below | NEXT | unknown until timed |
| 4 | Other worklets | 21 ms/s together: votrax 4.2, bit-crusher 2.7, sp0250 2.7, mea8000 2.7, tms5220 2.5, pink trombone 2.2, scratch-capture 2.2, plaits 2.0 | each runs when idle | NEXT: same sleep as item 2; scratch-capture is a DJ worklet running in the tracker view | up to about 20 ms/s |
| 5 | Off-output pullers | ToneArmEffect worklet keeps 34 nodes running that the output never hears; 16 ChannelRouting analysers keep 3 each | Chrome renders every worklet with inputs and every analyser | NEXT | about 80 nodes |
| 6 | Main thread | 91 % idle over 5 s. Tone `deepMerge` 3.2 % (options of every new Tone node per note), libopenmpt `handleMessage` 2.8 % (375 position messages a second, each with a new `chLevels` array) | | NEXT: post position on row change and levels at frame rate | about 3 % |

Worklets total before: 174.4 ms/s. Underruns in a 10 s window while playing: 0 (`AudioContext.playbackStats`).

## Leads checked

- DJ, dub and master effect worklets (MVerb, RingMod, Bitta, convolution, Fil4Eq, DubBus, Aelapse, CalfPhaser): the nodes are alive, but none of them had a `process()` call in the profile while the song played. Only scratch-capture (2.2 ms/s) and scratch-reverse (0.0) run. No cost found, apart from ToneArm in item 5.
- 52 analysers of InstrumentEffectsChain: already off the graph unless read (`tapWhileRead`). No cost.
- 13 V2 worklets: confirmed, item 2.
- Main thread 33 fps: not reproduced, tab hidden. JS is 91 % idle, so the drop is not script time in this state.

## Native graph, what is known (item 3)

Alive by creator while playing: Gain tone.js 689 and rising, Oscillator tone.js 467 then 916, Oscillator IO808 250, Gain ChannelRouting 185, Gain IO808 182, Gain effects/tonejs 168, Gain CommunitySynthFactory 161, Gain dbGainFilter 126, Biquad IO808 105, Gain TrackerReplayer 81, Gain DubBus 73.

- Tone oscillators are never collected: +61 created and +61 alive in 10 s, 916 of 1056 created still alive. IO808 oscillators are collected (2082 created, 274 alive). Something keeps a reference to every stopped Tone oscillator. Whether they are still joined to the output is the next reading.
- CommunitySynthFactory makes 280 gains and 162 constant sources in 10 s, Tone 430 gains: a new node set per note.
- DubBus keeps 73 gains, 22 filters, 15 analysers and 3 worklets alive in the tracker view.

`readPullCensus()` now also returns `pulledByCreator` (the nodes the output pulls, counted by creator). Read it first in the next round; it says which of the above are rendered and which are only memory.

## Next, in order

1. Reload the tab, load the song, repeat the profile stopped and playing: confirm items 1 and 2.
2. Read `pulledByCreator`; cut the largest group. Candidates: the Tone oscillator retention, resting silent instrument effect chains (`restEffectChain` / `wakeEffectChain` in `src/engine/tone/InstrumentEffectsChain.ts`, about 368 us a block in the earlier offline measurement, `thoughts/spot/reports/duty-cycle-load-2026-12-28.md`).
3. Items 4 to 6.

## Risks of the two repairs

- V2: a sleeping engine's clock stands still. No voice sounds then, so nothing audible depends on it. The threshold is -180 dBFS for 2 s with no key held and no note queued.
- libopenmpt: a slot rests only after 1 s of exactly zero output. A note of a just-replaced instrument that still rings at exactly zero for a second (volume 0, then a slide up) would be taken as ended. When an instrument sounds again the slot is put on main's sample with `syncToMain_`, the path a slot made mid-song already uses.
