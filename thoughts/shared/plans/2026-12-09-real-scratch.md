---
date: 2026-12-09
topic: real tracker scratch (scratched audio replaces the song output)
status: design, not built
ledger: REAL-SCRATCH-REDESIGN in thoughts/spot/todos.md
---

# Real tracker scratch

## Owner quotes (2026-12-09)

- "the music seems to keep playing while i scratch as well"
- "it does keep playing the scratches overlay its not a real scratch"
- "i am not sure it leaks i think it was designed to be like that but it was a misstake in hindsight"

## Goal

While the record is held, the only song audio heard is the scratched audio. The platter
rate (TurntablePhysics, fixed in 9d016361cc) drives the scratched playback. On release the
motor carries the rate back to 1.0, and the live song takes over at the scratched position.
Double audio is never heard.

## Current design (why it overlays)

TrackerScratchController (src/engine/TrackerScratchController.ts):

- Capture: DeckScratchBuffer (TRACKER_SCRATCH_BUFFER_ID) taps ToneEngine.masterInput and
  ToneEngine.synthBus (initScratchBuffer).
- Playback: scratchBuffer.playbackGain -> masterInput.
- Mute while scratching: only replayer.getFullOutput() (the separationNode output) goes to 0.
  The controller also calls pauseNativeEnginesForScratch and sets the tempo and pitch
  multipliers to 0.001.
- Exit: resyncSchedulerToNow, restore tempo, pitch and suppressNotes (the prior value, never
  forced), restore getFullOutput gain, resumeNativeEnginesAfterScratch, then a 150 ms
  crossfade from the buffer to live.

The following paths reach the master without passing through getFullOutput, so they stay
audible during a scratch:

1. synthBus -> synthBusPitchShift -> masterEffectsInput. This carries every ToneEngine synth,
   Furnace dispatch, SID and DB303. It is never muted, and it is also captured, so it is heard
   live and again on the tape.
2. Channel strips -> masterInput, or the strip's routed effect slot
   (src/engine/tone/ChannelRouting.ts:304). This bypasses the separationNode.
3. ChannelRoutedEffects: worklet isolation outputs -> slot chain -> masterEffectsInput
   (src/engine/tone/ChannelRoutedEffects.ts:1069). These are neither muted nor captured.
4. SendBusManager returns -> masterEffectsInput. Not muted, not captured.
5. AudioInputManager input -> masterEffectsInput. This is live input; leave it audible.
6. A WASM engine that is not in replayer.routedNativeEngines is not paused. Nuade still needs
   checking.

## Design

### Single gate at the merge point (ToneEngine)

The new graph:

    every song source -> masterEffectsInput -> scratchLiveGate -> masterChainInput -> [master fx] -> blepInput
    scratch playback  ----------------------------------------->  masterChainInput

- Add two Tone.Gain nodes in ToneEngine: scratchLiveGate (gain 1) and masterChainInput.
- The master FX chain is built from masterChainInput, not masterEffectsInput. Change:
  - the default masterEffectsInput.connect(blepInput) edge;
  - the master FX chain builder;
  - the getter passed to registerSidechainResolver.
- Every connection that feeds masterEffectsInput stays as it is. These are masterInput,
  synthBus, channel-routed effects, send returns and AudioInputManager.
- AudioInputManager (live mic or line input) must stay audible during a scratch. Move its
  connection to masterChainInput.
- Expose two methods: setScratchLiveGate(on: boolean), which does a short ramp of about 5 ms
  to avoid clicks, and getScratchPlaybackInput(), which returns masterChainInput.

### Source the scratch reads

- The capture taps masterEffectsInput only, not masterInput plus synthBus. That is everything
  the song makes, including the channel-routed effect slots and send returns, before the master
  FX. The tape is then the full song, and the master FX are applied once, after the gate.
- TrackerAudioCapture already taps masterEffectsInput, so this follows its pattern.

### Mute while held

- On engage, the controller freezes the capture first (startScratch, as now), then calls
  setScratchLiveGate(false).
- The replayer keeps its role as the position clock:
  - pauseNativeEnginesForScratch and the 0.001 tempo multiplier stay, so the song does not
    run ahead while the record is held;
  - the getFullOutput mute becomes redundant; drop it.

### Release and resync

- The scratched position is already tracked: scratchStartRow / scratchStartPattern plus
  scratchRowOffset, which comes from the physics position drift.
- On exit, after the physics rate is back within 0.01 of 1.0, the order is:
  1. Seek the replayer (or the WASM engine through its seek path) to the scratched row.
     Today the song resumes where it was paused, so the drift is lost.
  2. Call resyncSchedulerToNow.
  3. Restore the tempo and pitch multipliers and the prior suppressNotes.
  4. Resume the native engines.
  5. Call setScratchLiveGate(true) while the scratch buffer ramps down. Keep the 150 ms
     crossfade.
- Never force suppressNotes (project memory: project_scratch_restores_state).
- Position drift is kept and never corrected back.

### Engine paths to check

- Sequencer samples: masterGain -> separation -> masterInput.
- libopenmpt: worklet -> separation.
- UADE and Hively: separation, plus isolation outputs through ChannelRoutedEffects.
- Nuade: check whether it is in routedNativeEngines, so that it pauses.
- Furnace dispatch and chips: synthBus.
- SID and DB303: synthBus.
- Dub bus returns and send buses.
- DJ decks use their own DeckScratchBuffer path and deck outputs. They are not affected.
  Verify that DeckEngine does not use masterEffectsInput as a chain input.

## Tests

1. Unit (ToneEngine graph, Tone mocked or OfflineAudioContext):
   - with the gate off, a tone fed into masterEffectsInput is silent at the output;
   - a tone fed into getScratchPlaybackInput() is still heard;
   - AudioInputManager stays audible.
2. Controller: enterScratchMode calls setScratchLiveGate(false) after startScratch. Exit calls
   setScratchLiveGate(true) and restores the prior suppressNotes.
3. Exit seeks to scratchStartRow + scratchRowOffset (sequencer song and a WASM-engine song).
4. Live (MCP, localhost:5174/?quiet). Hold a scratch on each of these and check that
   get_audio_level only follows the tape:
   - a MOD;
   - a Furnace song;
   - a UADE song with a channel-routed master FX preset;
   - a nuade song.

## Size

One opus agent. It changes ToneEngine, TrackerScratchController, AudioInputManager and the
master FX chain builder, and adds tests. A live check is required before it is called done.
