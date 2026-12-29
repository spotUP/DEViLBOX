# EFFECT-CHAIN-COST: song "Duty Cycle" overloads the sound thread with effects
Owner: "optimize the shit out of devilbox". Song: 47 instruments, 16 channels, effects on every channel, 16 routed slots.
Measured on the owner's tab: sound thread busy 51 % with the song STOPPED, 99 % and 69 % playing; underruns 17 s in 555 s. Worklets are only 11 % of the thread; the rest is Chrome's own nodes: about 1470 pulled each quantum (Gain 1000+, dbGainFilter 60 biquads + 120 gains, TapeSaturation, tonejs effects 136 gains, TrackerReplayer 81 gains, SendBusManager 56, StereoSeparation, DJ DeckKeyLock 33 gains in the tracker view, a speech synth per instrument, 13 V2 worklets).
Evidence: /private/tmp/claude-501/s/767449106213/scratchpad/fxcost/{stopped,playing1,playing2}.sample.txt, reader /private/tmp/claude-501/s/767449106213/scratchpad/fxcost/thr.py.
Goal: the sound does not change; stopped cost close to zero; playing cost at least halved. Work by measured cost, largest first:
1. Which node kinds cost the time (bench in an OfflineAudioContext or a live A/B; the samples have few symbol names).
2. Chains and buses that carry silence must not be pulled (existing sleep code: src/engine/tone/sleepingSynth.ts, masterFxGraph.ts, workletKeepalive.ts). Tails must ring out before sleep and the first note after sleep must be complete.
3. DJ, dub, send and speech nodes that the song does not use must not be connected.
Earlier finished work: grep EFFECT-CHAIN-FAST and AUDIO-LEAK-UNDERRUN in thoughts/spot/todos.md. Read them first; do not redo.
Proof: offline render before and after equal (state the tolerance), node count and thread share before and after, tests for sleep, wake and tail. CLAUDE.md rule: endWorklet(node), never a bare disconnect on a worklet node.
Not your files: src/lib/audio/songLoad.ts, workletProfiler.ts, SongLoadMeter.tsx (another agent), src/components/effects/** and juce-wasm/** (another agent).
