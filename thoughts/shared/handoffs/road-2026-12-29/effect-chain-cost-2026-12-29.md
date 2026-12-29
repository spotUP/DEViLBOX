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

# Cloud round of 29 December (branch worktree-effect-cost)
Nothing here is a share of the sound thread: no Chrome in the cloud. Counts are nodes that Chrome renders, counted by Chrome's own rule on the real engine in Node with Duty Cycle loaded (`src/test/audio/chromePullCensus.ts`, test `src/engine/audio/__tests__/idleSongGraph.test.ts`). A node count is not a cost.

## The cause of the stopped cost was read wrongly
Chrome's source (`audio_worklet_handler.cc`, `analyser_handler.cc`, `UpdatePullStatusIfNeeded`, read 29 December): Chrome renders by itself only (a) a worklet node with NO output connected, (b) an analyser with no output connected and an input. A worklet whose output is connected to anything is not rendered that way. The pull census of the worklet profiler listed every fed worklet, so it named 19 effect worklets that were not the cause. The census rule is corrected.
The real cause: the scope of each channel strip and the meter of each group bus are analysers with no way out. Behind the master cut they kept 1355 of 1900 nodes rendering.

## Done
| Commit | What | Nodes rendered, Duty Cycle | Sound |
|---|---|---|---|
| 64960b24de | Channel scopes, group meters and open instrument scopes leave and return with the master (`tapWhileMasterIn`) | asleep 1355 -> 87 | taps are not in the signal path; first note after a wake equal sample for sample |
| 06fc754b03 | Voice filter: one BiquadFilterNode instead of a Tone.Filter with four constant sources | playing 1884 -> 1724 | largest difference 0 (filter alone, and Synth, MonoSynth, FMSynth notes through the engine) |
| 03c4027575 | After Stop the master leaves 10 s after the gate reports silence (about 12 s after the last sample over -80 dBFS), not after 60 s (owner: "Until it is silent") | - | real echo tails played to the last audible repeat |
| DeckKeyLock commit after 03c4027575 | Bypassed pitch shifters (synth bus and every channel lane) are parked, so Chrome does not call them | playing 1724 -> 1714, asleep 87 -> 77 | not in the signal path |

## For the Mac, in this order
1. Read the sound thread with Duty Cycle: stopped after 15 s (expected: what "after the idle cut" showed before, or less), and playing. Compare with 45 to 49 %, 20 % and 69 to 99 %.
2. `sample` showed 11 % of the busy samples in `mach_absolute_time`. The owner's tab was the dev build, where the worklet profiler reads the clock twice around every `process()` of every worklet (`public/worklets/worklet-profiler.js`, DEV only). Read the same song on the live site before more work: part of the 69 to 99 % may belong to the dev build. Not proven.
3. Each native instrument (36 in Duty Cycle) exists twice: the shared instance for the keyboard, and one per channel. The shared ones are silent while the song plays but stay in the graph: 157 nodes through their own filter pair (72 biquads of `ChannelFilterManager`), and 23 worklets through their keepalive. Resting them needs a wake before a key and a tail rule per synth; it touches ToneEngine and the synth factories. Not built.
4. Per strip about 20 nodes, and the two automation filters per strip (HPF 20 Hz, LPF 20 kHz, Q 1) are not neutral: taking them out at position 0 changes the sound slightly. Owner choice.
5. A Space Echo at intensity 0.9 never falls under -80 dBFS (its hiss feeds the loop), so with one in the master chain or on the dub bus the master never rests after Stop. As before this round.
