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
