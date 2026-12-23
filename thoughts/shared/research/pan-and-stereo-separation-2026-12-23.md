---
date: 2026-12-23
topic: Mixer pan knobs and the stereo separation setting
status: fixed, not yet heard by the owner
ledger: PAN-KNOBS-VS-STEREO-SEPARATION
---

# Pan knobs and stereo separation

Owner report: "the pan knobs dont work together with our stereo separation settings".

## Rule

Separation sets how wide the song's own panning is. A pan the user sets on a channel or a group lands where the knob
shows. At the centre, with the separation unchanged, the song sounds exactly as before.

"The song's own panning" is the panning in the file: channel defaults, 8xx, E8x and XM/IT pan. It stays narrowed by the
separation, as in OpenMPT and the ProTracker clone. "The user's pan" is the mixer strip, the pan column, the pan
automation lane, the MIDI pan knob and the group pan. This is a product choice, made here as the default.

## Causes

- **A.** Separation was one node over the whole mix (`ToneEngine.masterSeparation`), behind every pan. It narrowed the
  user's pan too; at separation 0 the knob did nothing.
- **B.** The strip pan never reached a channel that a player engine renders (libopenmpt, UADE, nuade, Furnace). Such a
  channel only got a panner when the pattern had a pan column.
- **C.** When a pan column let go, the slot went to the centre and not back to the strip's pan.
- **D.** A pan automation lane wrote the song's channel pan, not the mixer's.
- **E.** The MIDI pan knob wrote the instrument's pan, which nothing reads while a song plays.

## Where separation and pan were, and are

| Engine path | Before | After, once the channel has been panned |
|---|---|---|
| Synth and sampler strips (.dbx, ToneEngine) | strip pan, then separation | separation, then strip pan |
| Player engines with channel slots (libopenmpt, UADE, nuade, Furnace, others) | separation only; pan not wired | separation, then slot pan |
| Pattern pan column on a slot | slot pan, then separation | separation, then slot pan |
| Mixer group | group pan, then separation | separation, then group pan; separation moves to the group's entry once a member is panned |
| Engines without slots (SunTronic and others) | separation only | unchanged, the knob cannot reach them |

A channel nobody has panned keeps its old path. A channel that has been panned stays on the new path at the centre,
because rewiring it there would cut a sounding note.

## Fix

- `src/engine/songSeparation.ts` (new): a separation stage for one panned channel or group. All stages follow the setting.
- `ToneEngine.songMix`: the mix behind the master separation. Panned strips, panned slots and groups join there.
- `ToneEngine.setMixerChannelPan` is the one entry for a user pan. It sets the strip and the slot.
- The scratch tape, the capture tap and the master meter moved to `songMix`, so they still hear the whole song.
- The Drop and Toast dub moves also duck the new strip input.

## Levels (left right, RMS, channel 1)

| Source | Separation | Pan | Before | After |
|---|---|---|---|---|
| MOD (libopenmpt, micro15-goto80.mod) | 0 | -100 | 0.0965 0.0965 | 0.1930 0.0000 |
| MOD (libopenmpt, micro15-goto80.mod) | 0 | 0 | 0.0965 0.0965 | 0.0965 0.0965 |
| MOD (libopenmpt, micro15-goto80.mod) | 0 | 100 | 0.0965 0.0965 | 0.0000 0.1930 |
| MOD (libopenmpt, micro15-goto80.mod) | 20 | -100 | 0.1062 0.0869 | 0.1930 0.0000 |
| MOD (libopenmpt, micro15-goto80.mod) | 20 | 0 | 0.1062 0.0869 | 0.1062 0.0869 |
| MOD (libopenmpt, micro15-goto80.mod) | 20 | 100 | 0.1062 0.0869 | 0.0000 0.1930 |
| MOD (libopenmpt, micro15-goto80.mod) | 100 | -100 | 0.1448 0.0483 | 0.1930 0.0000 |
| MOD (libopenmpt, micro15-goto80.mod) | 100 | 0 | 0.1448 0.0483 | 0.1448 0.0483 |
| MOD (libopenmpt, micro15-goto80.mod) | 100 | 100 | 0.1448 0.0483 | 0.0000 0.1930 |
| SpeedySystem (nuade, pauker_rap_2.ss) | 0 | -100 | 0.1254 0.1254 | 0.2507 0.0000 |
| SpeedySystem (nuade, pauker_rap_2.ss) | 0 | 0 | 0.1254 0.1254 | 0.1254 0.1254 |
| SpeedySystem (nuade, pauker_rap_2.ss) | 0 | 100 | 0.1254 0.1254 | 0.0000 0.2507 |
| SpeedySystem (nuade, pauker_rap_2.ss) | 20 | -100 | 0.1254 0.1254 | 0.2507 0.0000 |
| SpeedySystem (nuade, pauker_rap_2.ss) | 20 | 0 | 0.1254 0.1254 | 0.1254 0.1254 |
| SpeedySystem (nuade, pauker_rap_2.ss) | 20 | 100 | 0.1254 0.1254 | 0.0000 0.2507 |
| SpeedySystem (nuade, pauker_rap_2.ss) | 100 | -100 | 0.1254 0.1254 | 0.2507 0.0000 |
| SpeedySystem (nuade, pauker_rap_2.ss) | 100 | 0 | 0.1254 0.1254 | 0.1254 0.1254 |
| SpeedySystem (nuade, pauker_rap_2.ss) | 100 | 100 | 0.1254 0.1254 | 0.0000 0.2507 |
| Game Boy .dmf (Furnace, 7_grand_cop.dmf) | 0 | -100 | 0.0583 0.0583 | 0.1166 0.0000 |
| Game Boy .dmf (Furnace, 7_grand_cop.dmf) | 0 | 0 | 0.0583 0.0583 | 0.0583 0.0583 |
| Game Boy .dmf (Furnace, 7_grand_cop.dmf) | 0 | 100 | 0.0583 0.0583 | 0.0000 0.1166 |
| Game Boy .dmf (Furnace, 7_grand_cop.dmf) | 20 | -100 | 0.0583 0.0583 | 0.1166 0.0000 |
| Game Boy .dmf (Furnace, 7_grand_cop.dmf) | 20 | 0 | 0.0583 0.0583 | 0.0583 0.0583 |
| Game Boy .dmf (Furnace, 7_grand_cop.dmf) | 20 | 100 | 0.0583 0.0583 | 0.0000 0.1166 |
| Game Boy .dmf (Furnace, 7_grand_cop.dmf) | 100 | -100 | 0.0583 0.0583 | 0.1166 0.0000 |
| Game Boy .dmf (Furnace, 7_grand_cop.dmf) | 100 | 0 | 0.0583 0.0583 | 0.0583 0.0583 |
| Game Boy .dmf (Furnace, 7_grand_cop.dmf) | 100 | 100 | 0.0583 0.0583 | 0.0000 0.1166 |
| Synth channel of a .dbx song (mono) | 0 | -100 | 0.2122 0.2122 | 0.4244 0.0000 |
| Synth channel of a .dbx song (mono) | 0 | 0 | 0.2122 0.2122 | 0.2122 0.2122 |
| Synth channel of a .dbx song (mono) | 0 | 100 | 0.2122 0.2122 | 0.0000 0.4244 |
| Synth channel of a .dbx song (mono) | 20 | -100 | 0.2547 0.1698 | 0.4244 0.0000 |
| Synth channel of a .dbx song (mono) | 20 | 0 | 0.2122 0.2122 | 0.2122 0.2122 |
| Synth channel of a .dbx song (mono) | 20 | 100 | 0.1698 0.2547 | 0.0000 0.4244 |
| Synth channel of a .dbx song (mono) | 100 | -100 | 0.4244 0.0000 | 0.4244 0.0000 |
| Synth channel of a .dbx song (mono) | 100 | 0 | 0.2122 0.2122 | 0.2122 0.2122 |
| Synth channel of a .dbx song (mono) | 100 | 100 | 0.0000 0.4244 | 0.0000 0.4244 |
| Stereo source, left side only | 0 | -100 | 0.1061 0.1061 | 0.2122 0.0000 |
| Stereo source, left side only | 0 | 0 | 0.1061 0.1061 | 0.1061 0.1061 |
| Stereo source, left side only | 0 | 100 | 0.1061 0.1061 | 0.0000 0.2122 |
| Stereo source, left side only | 20 | -100 | 0.1273 0.0849 | 0.2122 0.0000 |
| Stereo source, left side only | 20 | 0 | 0.1273 0.0849 | 0.1273 0.0849 |
| Stereo source, left side only | 20 | 100 | 0.0849 0.1273 | 0.0000 0.2122 |
| Stereo source, left side only | 100 | -100 | 0.2122 0.0000 | 0.2122 0.0000 |
| Stereo source, left side only | 100 | 0 | 0.2122 0.0000 | 0.2122 0.0000 |
| Stereo source, left side only | 100 | 100 | 0.0000 0.2122 | 0.0000 0.2122 |

Regression tests: `src/engine/__tests__/panKnobLandsAtEverySeparation.test.ts` (7 of 9 cases failed on the old code; the
other two check the recentred knob) and `panLaneAndMidiMoveTheMixerPan.test.ts`.

## Limits

- The first pan move on a player engine's channel builds its slot. A held note can drop until the next note.
- An engine with four slots can pan at most four channels. The existing notice names the others.
- Send returns and dub taps of a panned channel still pass the master separation.
- A stereo effect on a group can change width when a member channel is panned.
- Auto gain does not meter panned strips.
- UADE shares the slot code with the measured engines and was not rendered itself.
