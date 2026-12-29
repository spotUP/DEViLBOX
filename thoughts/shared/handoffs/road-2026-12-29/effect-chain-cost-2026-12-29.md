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

# Findings of 29 December (Mac, own tab, Duty Cycle loaded, never played)
| State | Sound thread busy |
|---|---|
| Stopped, first 60 s, master connected | 45 / 46 / 49 % (886 to 944 nodes pulled by the output) |
| Stopped, after the existing idle cut (`src/engine/audio/masterIdle.ts`) | 20 % (one good sample; 4 nodes pulled by the output) |
| Context suspended | 0 % |
| Playing | not measured in this run |

- Cause of the 20 % that is left: Chrome runs every worklet node that has a connected input, with everything before it, also when the output does not hear it. 19 effect worklets (master chain, send buses, dub bus) keep 460 to 680 nodes running each. The analysers of ChannelRouting and InstrumentAnalyser do the same.
- One cut is not enough: a cut between `masterEffectsInput` and `masterSeparation` gave 20 to 22 %.
- Proposed fix, NOT BUILT: one helper beside `src/engine/audio/workletKeepalive.ts` that connects the input of every effect worklet and analyser through `followMasterPlug`. These connections then leave with the master and return in `wakeMaster()` before the first note. Tests for sleep, wake and tail go beside `src/engine/audio/__tests__/masterIdleUnplug.test.ts`. Expected about 2 % while stopped; that is an estimate.
- The cloud can build and test this. The thread share needs the Mac.
- The cost while PLAYING (69 to 99 %) is the owner's complaint and is still untouched: instrument chains, send buses, dub bus, DeckKeyLock gains in the tracker view, speech synths that run while silent.
- Owner question (ask with choices): the first 60 s after Stop still cost 45 to 49 %. Shorten that time after a manual Stop?
