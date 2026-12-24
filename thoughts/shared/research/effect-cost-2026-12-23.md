---
date: 2026-12-23
topic: Cost of each effect, and why Phuture - Acid Traxx (Voices) is heavy
tags: [performance, effects, reverb, io808, dub-bus, audio-thread]
status: song load down; about 95 worklet effects and 26 failing ones still unmeasured
---

# Effect cost, 2026-12-23

## Broken invariant

An audio block must render in clearly less time than it lasts. In "Phuture - Acid Traxx (Voices)" Chrome's render
capacity averaged 0.82 and reached 0.99, so any other load on the machine made it drop out. The main thread was not the
bottleneck (longest task 103 ms).

## The song, whole 215 s, the real page in headless Chrome

| Run | Mean | Median | 95th percentile | Worst | Seconds above 0.9 |
|---|---|---|---|---|---|
| Before | 0.824 | 0.833 | 0.960 | 0.993 | 43 of 200 |
| After, run 1 | 0.699 | 0.703 | 0.831 | 0.917 | 4 of 207 |
| After, run 2 | 0.615 | 0.620 | 0.751 | 0.843 | 0 of 202 |

Same code in both runs after; other sessions were loading the machine, so the spread of 0.08 is noise. There is only one
run before. Values are one-second averages of render capacity, not single blocks. The working tree also held other
sessions' edits.

At about 12 s into the song (separate runs): 0.594 before, 0.372 after; active nodes 1136 before, 829 after the first
three changes below.

## What was changed

| Change | Cost before | Cost after | Sound |
|---|---|---|---|
| Reverb, response cut at -100 dB, decay 7 s | 10.7 % | 7.2 % | largest difference -78 dB below the peak (same response, rendered in Node) |
| Reverb default 8.6 s | 14.1 % | 8.1 % | same rule |
| JCReverb | 12.2 % | 7.5 % | same rule |
| Tape saturation, plain biquad for its tone filter | 0.35 % | 0.22 % | bit-identical render |
| 808 drums, voice ends when its envelope has closed | sources ran 1 to 2 s per hit | 0.08 to 0.47 s, cymbal 1.18 s (decay 50) | 9 of 16 drums within -69 dB, cymbal -59.6 dB; clap, maracas, snare and toms use random noise and were compared by level only |
| 808 noise, one shared buffer per context | 192 KB made per noise hit | none | a random place in the same noise |
| Switched-off dub bus leaves the graph while a song plays, 30 s after its last sound | its worklets ran | they do not run (worklet profile) | off bus, silent |
| Effect scopes tap the signal only while a scope reads them | always | on demand | not in the signal path |

Reverbs with a decay under about 4.5 s are above -100 dB to their end and are unchanged. Offline figures overstate long
reverbs: in the live app Chrome renders the late part of a response on background threads.

## Cost of one instance, before the changes

Offline render in Chrome, stereo, 48 kHz, 5 s, best of two, registry default settings, wet 50 %. Percent of real time,
with an empty graph subtracted. Silence costs as much as music.

| Effect | Music | Silence |
|---|---|---|
| Reverb | 14.13 | 14.54 |
| JCReverb | 12.16 | 12.03 |
| SpaceEcho | 6.28 | 6.41 |
| BiPhase | 5.33 | 5.45 |
| Phaser | 4.47 | 4.14 |
| AutoWah | 2.11 | 1.28 |
| AutoTune | 2.03 | 1.85 |
| PitchShift | 1.68 | 1.67 |
| FrequencyShifter | 1.65 | 1.50 |
| TapeDegradation | 1.34 | 1.38 |
| Tremolo | 1.20 | 1.04 |
| AmbientDelay | 1.17 | 1.18 |
| Chorus | 1.16 | 1.09 |
| AutoFilter | 0.95 | 0.97 |
| ReRebirthDistortion | 0.95 | 0.95 |
| StereoWidener | 0.86 | 0.75 |
| AutoPanner | 0.69 | 0.73 |
| Vibrato | 0.68 | 0.63 |
| BitCrusher | 0.64 | 0.64 |
| DubFilter | 0.50 | 0.49 |
| PingPongDelay | 0.39 | 0.36 |
| TapeSaturation | 0.33 | 0.30 |
| Chebyshev | 0.28 | 0.28 |
| Distortion | 0.26 | 0.21 |
| Delay | 0.26 | 0.26 |
| FeedbackDelay | 0.25 | 0.27 |
| Compressor | 0.25 | 0.18 |
| EQ3 | 0.23 | 0.23 |
| ReRebirthDelay | 0.18 | 0.11 |
| Filter | 0.17 | 0.18 |

**Not measured.**
- About 95 worklet and WASM effects read 0.01 to 0.11 %, nearly all the same figure. They were most likely still passing
  the signal through. A second run that held the context for 400 ms gave the same, so the bench does not load them.
  These figures are not costs.
- 26 effects failed in the bench: SidechainCompressor, AmigaSoundEnhancer, ReRebirthCompressor, Neural (needs a model)
  and 22 Buzz effects (nodes from another context).

The song uses none of them: its worklet profile at the heaviest part shows no effect worklet.

## The song's settings, one instance, before

Reverb 7 s 10.7 %, Reverb 2.5 s 4.0 %, Phaser 3.7 %, Reverb 1.4 s 2.3 %, FrequencyShifter 1.5 %, AutoFilter 1.1 %,
tape 0.35 %, echo 0.25 %, compressor 0.25 %, EQ3 0.22 %, filter 0.20 %.

## What remains, at row 1280 (1 s trace, tracing overhead included)

Convolvers 194 ms, worklets 156 ms (libopenmpt 64 and DB303 39 in a separate profile: the music itself), gains 153 ms,
biquads 134 ms, wave shapers 40 ms. About 7 reverbs sound at once there.

## Owner decision

Phaser with its filters updated once per block instead of once per sample: 3.6 % to 2.4 %. The difference is -26 dB
against the signal, so it may be audible, with a risk of zipper noise at fast rates. Not done. The exact alternative is a
worklet that computes one coefficient per sample for all ten stages: larger work, same sound expected.
The same trial on AutoFilter, FrequencyShifter gave too little to matter.

## Memory, and the Chrome crash

- 215 s of play: script heap 270 to 420 MB, audio nodes rise and fall between about 4000 and 15000, 30 worklets
  throughout. No steady growth.
- Physical footprint of the page: 1.35 GB idle before any song, 2.3 GB peak while this song loads, 1.55 GB after.
- Four loads of the same song: 1555, 1602, 1602, 1668 MB, one more worklet (32 to 35) and about 100 more audio nodes
  per load. A small leak on load; its owner was not looked for.
- WASM memory is inside the footprint and was not separated.

Nothing here explains a crash on its own. No crash report was read. The 2.3 GB load peak is the figure to suspect when
several tabs or a short machine are involved.

## Second round

Agent fxfast, 2026-12-23, ledger row EFFECT-CHAIN-FAST. Songs: `303-alt/Acid Pattern 8 (Alt).dbx` (37 effects),
`303-dirty/Twin Solder (Dirty).dbx` (51), `303-alt/Phuture - Acid Traxx (Voices).dbx` (87).

Broken invariant: one audio block must render in clearly less time than it lasts. In these songs the convolution
reverbs take about two thirds of the effect time, and a third of those convolvers were heard by nobody.

### Where the time goes (before)

Offline render in headless Chrome, 6 s stereo 48 kHz, best of 3, drum-like looping input, percent of real time, every
unique effect setting of the three songs (101 settings), multiplied by its number of uses.

| Song | Total | Instrument chains | Channel chains | Group | Send | Master | Dub bus |
|------|-------|-------------------|----------------|-------|------|--------|---------|
| Acid Pattern 8 | 33.6 % | 11.2 | 22.5 | none | none | none | off |
| Twin Solder | 20.9 % | 11.2 | 8.5 | 0.3 | 1.0 | none | off |
| Phuture Acid Traxx | 50.1 % | 39.9 | 10.3 | none | none | none | off |

| Effect type | Acid Pattern 8 | Twin Solder | Phuture |
|-------------|----------------|-------------|---------|
| Reverb | 17.2 (5 uses) | 1.0 (1) | 32.4 (13) |
| SpaceEcho | 10.6 (2) | 10.6 (2) | 5.3 (1) |
| EQ3 | 1.3 (6) | 2.2 (11) | 1.7 (8) |
| Compressor | 1.3 (6) | 1.6 (8) | 1.2 (6) |
| Filter | 1.2 (8) | 1.6 (11) | 3.9 (27) |
| TapeSaturation | 0.8 (6) | 0.9 (7) | 2.0 (16) |
| Distortion | 0.6 (2) | 2.2 (7) | 1.2 (4) |
| FeedbackDelay | 0.2 (1) | small | 2.1 (11) |
| AutoPanner, Chebyshev, BitCrusher | 0.4 | 0.6 | small |

Reverb cost follows the decay: 0.9 s 1.65 %, 2 s 3.1 %, 3 s 4.5 %, 3.2 s 4.8 % per instance. With truly silent input
every effect rests (EQ3 0.22 % to about 0.02 %), so Chrome's silence rule works for these chains.

Realtime check: the effect set alone in a muted headless Chrome (each effect fed by its own looping source, no
instruments, no mixer, no master), render capacity read through the DevTools protocol (`WebAudio.getRealtimeData`),
mean of 8 seconds. Realtime load is about 1.2 to 2 times the offline figure.

| Set | Mean before | Worst second before | Mean after | Worst second after |
|-----|-------------|---------------------|------------|--------------------|
| Acid Pattern 8, all 37 effects | 0.417 | 0.442 | 0.264 | 0.308 |
| its 2 Space Echoes | 0.118 | 0.131 | 0.042 | 0.048 |
| its 5 Reverbs | 0.205 | 0.226 | unchanged | unchanged |
| its other 30 effects | 0.099 | 0.109 | unchanged | unchanged |
| Twin Solder, all 51 effects | 0.303 | 0.358 | 0.195 | 0.225 |
| Phuture, all 87 effects | 0.786 | 0.853 | 0.648 | 0.788 |

Bare `ConvolverNode`, 5 instances, realtime mean: response 0.25 s 0.024, 0.5 s 0.066, 1 s 0.076, 2 s 0.156, 4 s 0.283;
a mono response or a mono input saves nothing. So a convolver costs about 3 % of the audio thread per 2 s of response,
and the nodes Tone.Reverb wraps around it add about a quarter on top. Why the cost grows with the length in realtime
(Chrome should move the long stages to a background thread) was not found.

### Removed: the Space Echo reverb nobody hears

`src/engine/effects/SpaceEchoEffect.ts` fed its 2.5 s convolution reverb on every mode; modes 1 to 4 are echo only and
a gain of 0 threw the result away. All five echoes of the three songs run mode 4, and so does the default dub bus.
Now `setMode` connects the input to the reverb only in modes 5 to 12, and disconnects it 0.2 s after a switch back
(after the existing 0.1 s fade).

- Cost per echo, offline: 5.3 % to 2.6 %. Realtime, two echoes: 0.118 to 0.042.
- Sound: old graph against new graph, mode 4, same wow rate, 6 s: largest difference 2.98e-8 of peak 0.478 (-144 dB),
  equal to the difference between two runs of the same graph. Modes 5 to 12: graph unchanged.
- One thing differs on purpose: after a live switch from an echo-only mode to a reverb mode, the reverb starts empty and
  no longer carries the tail of the 2.5 s played before the switch.
- Note for anyone comparing echo renders: the wow rate is `0.5 + Math.random() * 0.2`, so two instances differ by up to
  0.07 of peak. Pin `Math.random` and discard the first render of a page.
- Test: `src/engine/effects/__tests__/spaceEchoReverbOnlyWhenHeard.test.ts` (counts the connections to the reverb).

**Superseded 2026-12-24 (owner: "Tail must be there").** The reverb is fed in every mode again; `reverbGain` is 0 in modes 1 to 4,
so a live switch to a reverb mode brings the tail. The saving above was measured on the native `ConvolverNode`. The reverb is
now the one-node worklet, which rests by itself. Same method as "Cost" below, 2.5 s response, before = 0 (not fed): one echo
0.0022 of real time (5.9 us per block, worst 0.008), two echoes 0.0049, five 0.0145. It rests 2.93 s after the input ends.
Tests: `spaceEchoReverbOnlyWhenHeard.test.ts`, `src/engine/dub/__tests__/spaceEchoReverbRestsOnIdleBus.test.ts`.

### Not ported, with the reason

The brief expected gain from moving tape, dB-gain filter, EQ3, compressor and distortion into one worklet. Measured,
those 30 instances of Acid Pattern 8 are 0.099 together, less than one reverb pair. A worklet kernel would save part
of that at best, so no port was made. The cost sits in the convolvers.

### What remains, in order of cost (owner decisions)

1. Reverb inserts: Acid Pattern 8 0.205 (5), Phuture about 0.45 (13: seven with decay 1.4 wet 22, two with decay 2.5
   wet 25). No exact saving exists: each Tone.Reverb holds its own random response. Choices, each changes the sound:
   (a) one shared reverb per equal setting (same character, not sample-equal; Phuture 13 to about 5 convolvers);
   (b) an algorithmic reverb in a worklet for inserts (MVerb is in the tree), a different reverb sound, far cheaper;
   (c) cut the response earlier than -100 dB.
2. Tone.Reverb wrapper nodes: about 0.04 of the 0.205. An equal-output lean wet/dry mix is possible; not done.
3. The 30 small effects, 0.099: port to one worklet only if 1 is solved and the target is still missed.
4. Each TB303 worklet about 7 % of a core after its first note (see `idle-worklet-cost-2026-12-23.md`); two in every
   song here; the owner decision there is still open.

### Not checked

- The target (mean under 0.35, worst second under 0.6) is for the real page with instruments, mixer and master chain.
  That was not measured: the owner's page is in use and a second full page was not started. Effects alone are now
  0.264 for Acid Pattern 8; two TB303 worklets add about 0.14, so the song is probably near the limit, not under it.
- Leftovers of earlier songs and chains pulled by unconnected worklets: one read-only profile of the owner's tab
  (another song playing) showed only small analysers as extra pullers (at most 4 nodes each). The large extra pullers
  named in the brief were not reproduced and not traced.
- Peaks at chain wake and automation writes.
- Sibling convolvers not read for the same fault (fed while their gain is 0): `src/engine/dub/DubBus.ts` (club and
  master convolver), `src/engine/dj/scratch/scratchBus.ts`, `src/engine/tour/TourEngine.ts`. None is in the graph of
  these three songs while the dub bus is off.

## Round REVERB-FAST: the reverb itself (2026-12-23, evening)

Owner: "about reverbs etc we shall not "fix" the songs the effects needs to be optimized we need to fix the root issue".
No song file was changed, no setting lowered, nothing shared between channels.

### Root cause

One `Tone.Reverb` cost 1.65 % (0.9 s), 3.1 % (2 s), 4.5 % (3 s), 4.8 % (3.2 s) of real time offline in Chrome (table
above), and about 4 % of the audio thread in real time. Two parts:

- Chrome's `ConvolverNode`: about three quarters. Its cost grows in a straight line with the response length. A
  convolution that keeps the input spectra and sums partitions in the frequency domain does not: it pays one forward
  and one inverse transform per partition size, plus one cheap product per partition. Not read in Chrome's source this
  round (the structure is recalled, not verified); the straight-line growth is the measured fact.
- Tone's wrapper: input gain, effect send, convolver wrapper, effect return, crossfade (two gains, a panner-based
  signal split, a merger): eight nodes per reverb, about one quarter of the cost.
- Response length against decay: no waste left. The response is already cut where it falls below -100 dB
  (`audibleReverbSeconds`). Channels: the response is stereo by design (two
  independent noise channels), so two convolutions per reverb are needed for the same sound.
- Silence: a `ConvolverNode` rests by itself when its input and tail are silent; the wrapper nodes do not matter then.

### Candidates

| Candidate | Cost | Sound |
|-----------|------|-------|
| (a) same response, trimmed, lean graph (fxfast round) | saves the wrapper quarter at most; the convolver stays | same |
| (b) own partitioned convolution in one WASM worklet | about one tenth, see below | same: difference -132 dB or less |
| (c) existing WASM reverbs (MVerb, Dattorro and the like) | lower still | a different reverb: option for the owner only, not built |

(b) was built.

### What was built

- `convolver-wasm/src/convolver.c` + `convolver-wasm/build.sh` -> `public/convolver/Convolver.wasm` (37 kB). Uniform
  partitioned FFT convolution with three partition sizes, 128 / 1024 / 8192 samples, on pffft
  (`third-party/surge-xt/libs/pffft`, its SSE path on WASM SIMD, 4 floats wide). The first size starts at sample 0,
  so there is no latency. A stage with partition P starts at response offset 2P-256: that gives it a whole period to
  compute, so its transforms and partition products are cut into even work units over its P/128 blocks. The input is
  transformed once per size and kept; the response spectra are computed once, one transform per block, when a response
  arrives. An instance number shifts the block phase of each reverb, so many reverbs do not peak in the same block.
- `public/convolver/Convolver.worklet.js`: processor `convolution-reverb`, one WASM instance per worklet scope for all
  reverbs. Dry/wet mix inside, with Tone's equal-power law (dry cos, wet sin), from an a-rate `wet` parameter. A new
  response (decay or pre-delay knob) fades out and in over one block each: no click. Wet-path calibration gain is a
  message. Returns false when input and tail are silent, and for good on `dispose`.
- `src/engine/effects/leanReverb.ts`: `createReverb` still returns a `Tone.Reverb` (same `decay`, `preDelay`, `wet`,
  `ready`, so presets, automation, `EffectParameterEngine` and saved songs are untouched). `generate()` renders the
  response as before (`renderResponse`, `src/engine/tone/keptReverb.ts`, now with a pre-delay argument), scales it as
  `ConvolverNode` would (`normalizationScale`), and hands it to the worklet. `wet` is the same `Tone.Signal`, now
  connected to the worklet parameter. Ended with `endWorklet(node)`. Where the worklet or the WASM cannot load (some
  offline or test contexts) it falls back to the fxfast path (one native convolver), so nothing goes silent.
- `src/engine/factories/EffectFactory.ts` `applyWetGain`: an effect with `setWetPathGain` is asked first (the reverb
  mixes inside itself now).
- `src/engine/effects/SpaceEchoEffect.ts`: its 2.5 s reverb comes from `createReverb` too (same response rule).
- Users that get it without a change: Reverb and JCReverb in `EffectFactory.ts` and `registry/effects/tonejs.ts`,
  `vocoder/VocoderEngine.ts`.

### Sound

Kernel against a direct double-precision convolution, random stereo input and response (node probe): difference
-133.0 dB (100 samples), -134.7 (1792), -134.3 (1793), -134.0 (16128), -132.4 (40000), -132.8 (96000). Limit -90 dB.
In the graph, against a real `Tone.Reverb` with the same noise draws, wet-path gain included:
`src/__tests__/ci/reverbConvolvesInOneNode.test.ts` (settings of the three songs). Result per setting
(decay / pre-delay / wet): shape of the reverb tail -142.5 dB (2 / 0.02 / 0.24), -152.0 (0.9 / 0.01 / 0.1), -135.8
(3.2 / 0.03 / 0.46), -134.2 (0.4 / 0.003 / 1, wet-path gain 1.26). Wet level within 0.0008 dB: `ConvolverNode` sums
the power of its response in single precision, this code in double. That level offset alone gives a plain
sample difference of -86.6 to -109.4 dB; it is not a difference in sound.

### Cost

The processor itself (kernel + mix), all reverbs of a song run block by block in V8, the engine Chrome's worklet runs
(node 128-sample blocks, 48 kHz, drum-like input, least time of four equal passes per block to remove scheduler noise
of a loaded machine; fraction of real time):

| Song | Reverbs | Before (Chrome realtime, table above) | After: mean | worst second | worst single block |
|------|---------|---------------------------------------|-------------|--------------|--------------------|
| Acid Pattern 8 (Alt) | 5 | 0.205 / 0.226 | 0.0156 | 0.0163 | 0.028 |
| Twin Solder (Dirty) | 1 | part of 0.195 | 0.0024 | 0.0025 | 0.011 |
| Phuture - Acid Traxx (Voices) | 13 | about 0.45 | 0.0428 | 0.0440 | 0.068 |
| one 7 s reverb | 1 | - | 0.0040 | 0.0041 | 0.010 |

Derived, not measured in Chrome: effects of Acid Pattern 8 (Alt) 0.264 - 0.205 + 0.016 = about 0.08 (target under
0.15); Phuture 0.648 - 0.45 + 0.043 = about 0.24. Chrome adds a fixed cost per worklet node and block that this
figure does not hold; the 303 worklets of the same songs give its size (small against 0.2).

### Not done, not checked

- No realtime figure from Chrome for the new reverb: the common rules of this round forbid a headless Chrome, and the
  owner's page is in use. The before column is Chrome, the after column is the processor in node: not the same
  instrument. Main should take one muted headless reading when the machine is free.
- (Settled in the fourth round, below.) The other convolvers still used `ConvolverNode`: `KeptReverb` (`src/engine/tone/keptReverb.ts`, Space Laser and Dub
  Siren, one each), `src/engine/dub/DubBus.ts` (club and master), `src/engine/dj/scratch/scratchBus.ts`,
  `src/engine/tour/TourEngine.ts`. One instance each, none in these three songs. The worklet takes any stereo response
  (`processorOptions.left/right`), so they can move with the sound equal.
- Step 4 (tape, filter, EQ3, compressor, distortion, panner, delay wrapper nodes): not started.
- The owner's ear: the reverb in the running page, and a decay knob moved while a note rings.

## Fourth round: rest in silence, plain filters, the other convolvers (convrest, 2026-12-23)

Costs in this section are from node (node-web-audio-api, or the processor in V8), not from Chrome, unless marked.

### Downfall against Chicago On Acid

Both songs rendered block by block through the reverb processor with their own notes. Both columns use the new tape
curve, so the true "before" is somewhat worse.

| Song | Reverbs | Awake at once, before | after | Reverb cost, before | after | Largest difference |
|------|---------|-----------------------|-------|---------------------|-------|--------------------|
| Armando - Downfall (Voices) | 11 | 4.53 | 3.54 | 2.02 % | 1.72 % | -138 dB |
| Rob Threezy - Chicago On Acid (Voices) | 13 | 5.03 | 2.44 | 2.19 % | 1.30 % | -141 dB |

The reverbs did not rest promptly, for two reasons, both fixed:

- The processor rested only on exact zero. An echo or filter in front fades for tens of seconds. It now rests below
  -140 dBFS once its tail has ended.
- The tape curve gave about -205 to -217 dB for silence at some drives (0.2, 0.35, 0.5, 0.6 and 1 among them): a direct
  current that kept everything after it running for ever. The same fault was in `src/lib/dub/tapeSatCurve.ts`.

Downfall's own effects are not heavier than Chicago's. Summed from the Chrome figures per effect, all running at once:
Downfall 20.5 %, Chicago 24.3 % (Fatboy Slim 47.1, Acid Traxx 33.7, Slag Hammer 26.3). No cause that belongs to this song
was found for "too heavy to play". Not measured: the synths, the drawing of the page, other load on the Mac, and the
automatic master effects, which are off by default.

### Fixed

- Filter effect (1025 in 114 of 117 songs, all one stage): Tone.Filter runs four constant sources per filter, and they
  make the biquad read its settings sample by sample. `FilterEffect` (`src/engine/factories/dbGainFilter.ts`) holds plain
  biquads. 0.204 % to 0.097 % per filter; output bit-identical for 7 types x 4 rolloffs and for a knob sweep.
- `createConvolution` (`src/engine/audio/convolution.ts`): a normalising ConvolverNode's sound from the convolution
  worklet, with a ConvolverNode where the kernel is not loaded or dies. Used by both dub bus rooms and by `KeptReverb`
  (Space Laser, Dub Siren). Difference for the rooms -75 dB (2.5 s), -85 dB (1.2 s), -96 dB (0.4 s). The likely reason
  is the single-precision level ConvolverNode computes, as in the reverb round; not separated here.
- CLUB button off: the 2.5 s convolver kept convolving the whole mix, unheard, until the page closed. It now leaves the
  graph after the fade, and is disposed with the bus.
- Pad Vocoder and Freeze rest after ten seconds of silence (`public/worklets/idle-gate.js`).

### Left

- `scratchBus.ts`: one ConvolverNode per DJ deck, fed only while the deck's scratch send is up. No tracker song uses it.
  Moved to the worklet 2026-12-24 (reverbrest); see the ledger row REVERB-FAST.
- `TourEngine.ts`: tour only, dropped at its end.
- SpaceEcho is the dearest effect left (157 in 113 songs): three modulated delays, a wow oscillator and a hiss source that
  always run, so it never rests. Mode 4 does not use head 1, but taking head 1 out would start it with an empty tape on
  a mode change, which is a change in sound.
- Tone's effect wrapper: Tone.Distortion costs 0.132 %, a bare shaper 0.022 %, Tone.CrossFade alone 0.085 %. The crossfade
  (a constant source, two shapers, a panner, gains) is most of the cost of Distortion (413 uses), and FeedbackDelay (287),
  PingPongDelay (56) and AutoPanner (45) hold it too. A leaner one must keep `wet` as a signal that ramps and accepts connections.
- EQ3 and Compressor are native nodes with nothing to remove.
