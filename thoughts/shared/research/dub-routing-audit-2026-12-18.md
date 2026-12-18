---
date: 2026-12-18
topic: Dub deck routing audit (every control reaches the heard signal?)
status: partial - code + offline tests; no live browser session (owner tab busy, MCP down)
---

# Dub deck routing audit, 2026-12-18

Owner report: "the cutoff knob does nothing. the dub deck is firing stuff that are not properly routed."
Owner live test of 01e5fed723: "all visible no jumps but nothing happens to the audio".

## Engine families (from routing code, not per format)

| Family | Path into the bus | Evidence |
|---|---|---|
| A. Isolating worklet engines (libopenmpt, UADE, Hively, Furnace, TFMX, MusicLine...) | worklet output[DUB_OUTPUT_BASE+ch] -> channelDubGains[ch] -> PerChannelDubFx (ChannelRoutedEffects) -> bus | ChannelRoutedEffects.ts `_activateDubChannelInner`, `_ensureDubChannel` |
| B. Tone synth channels inside family A songs | `_tapStrip` into the same channel gain | ChannelRoutedEffects.ts `_tapStrip` call in `_activateDubChannelInner` |
| C. jsSID per-voice taps | voice -> tapGain -> panner -> PerChannelDubFx built by DubBus | DubBus.ts `registerSidVoiceTaps` (~3066), NativeEngineRouting.ts ~1063 |
| D. Whole-mix only (websid, GTUltra, PreTracker, engines with `supportsDubSends() === false` or no isolation engine) | one whole-mix tap, no per-channel chain | C64SIDEngine.ts:296, GTUltraEngine.ts:256, PreTrackerEngine.ts:492, DubBus.ts `registerWholeMixTap` (~5964) |

## Control x family

| Control | A | B | C (jsSID) | D (whole mix) | Evidence |
|---|---|---|---|---|---|
| Shape slot kind + cutoff/param knob | PASS | PASS | FIXED | OWNER-DECISION | useMixerStore.ts `setChannelDubShape` -> `applyChannelShape`; test channelShapeChangesOnlyItsSend (real DubBus, offline) |
| Shape Amount while Off | PASS (by design: stores the start value, no audio) | PASS | PASS | n/a | channelShape.ts `off` spec |
| Channel reverb (Rvb) | PASS | PASS | FIXED | OWNER-DECISION | useMixerStore.ts `setChannelDubReverbSend` -> `getPerChannelFx` |
| Channel sweep amount / params | PASS | PASS | FIXED | OWNER-DECISION | useMixerStore.ts `setChannelDubSweepAmount` / `setChannelDubSweepParams` |
| Channel send fader | PASS | PASS | PASS (setSidVoiceDubSend) | PASS (whole-mix send) | useMixerStore.ts `setChannelDubSend` |
| AutoDub channelShape move | PASS (writes through the store, same path as the knob) | PASS | FIXED | OWNER-DECISION | moves/channelShape.ts |
| MIDI CC86 / lane shape | PASS (routeDubParameter -> setChannelDubShape) | PASS | FIXED | OWNER-DECISION | parameterRouter.ts ~620 |
| Mic gain | not audited live (needs a mic input) | | | | |
| AutoDub Intensity | no audio by design while AutoDub is off | | | | |
| Sweep Rate | no audio by design while sweep amount is 0 | | | | |

Counts: PASS 17, FIXED 6 (jsSID column), FAIL 0 open in code, OWNER-DECISION 5 (whole-mix column).

## FIXED: jsSID per-voice chains never heard the deck

DubBus builds one PerChannelDubFx per SID voice, but the store's shape, reverb and sweep setters only
looked in ChannelRoutedEffects' own map, which is empty in SID mode, and the SID chains were never seeded
from the store. `ChannelRoutedEffectsManager.getPerChannelFx` now falls back to
`dubBus.getSidPerChannelFx(ch)`, and NativeEngineRouting seeds each voice chain via the new
`seedPerChannelFx` when the taps register. Test: src/engine/dub/__tests__/sidVoiceChainHearsTheDeck.test.ts.

## Cutoff "does nothing": what the code says

The per-channel chain (family A) is wired and proven by an offline render through the real DubBus.
The slot is on the channel's dub SEND only, by design: the dry channel is never filtered
(test channelShapeChangesOnlyItsSend asserts the master is identical with the return closed).
So the knob is audible only as a change in that channel's echo/reverb tail, and only when:
- the channel's send fader is up (with the send at 0, the chain processes silence);
- the bus return is up;
- the song's engine isolates channels (family A). In family D the per-channel chain gets no audio at all.

Not confirmed live which of these applied to the owner's song. The owner's step 4 controls
(Intensity with AutoDub off, Sweep Rate with sweep at 0) are inaudible by design in those states.

## Owner decisions

1. Shape on the send only vs as an insert on the channel itself (dry heard). Today the slot never
   touches the dry channel; a Low Pass on 'skank' changes only its echo. Insert would make the
   knob plainly audible but changes the dub concept (and the existing test's invariant).
2. Whole-mix engines (family D): per-channel shape, reverb and sweep have no audio to work on. Options:
   show the strip state as "whole mix, per-channel colour unavailable" or route the whole-mix tap
   through one chain driven by channel 1's controls. Not faked here.
