Finding: request structure as briefed (2 quanta), but start-to-start only times the first quantum of each request; engines that work in every second quantum are missed. sample stopped 45-46 %, start-gap meter 27-35 %. Adding an end node (automatic pull, after the destination) to time every quantum.
Final method: per quantum, first worklet call to last worklet return (end node after the destination); works. sample vs meter: stopped 47,47,46 vs 44-50 | 40x10 filters 63,65,79 vs 60-63,60-65,66-80 | 70x10 (master idle) 65,65,66 vs 62-65,60-65,62-65 | 130x10 95,(100 unreadable stack)
Song playing, muted: sample 99,99,99,99 vs meter 100

# WRAP-UP 2026-12-29 (final; supersedes older notes above)
Method: public/worklets/worklet-profiler.js times each quantum from the first worklet process() call to the last worklet return
(a profiler end node with an input and no output runs after the destination graph), plus the pause between quanta of the same
device request, plus message-handler ms. src/lib/audio/songLoad.ts turns that into busy percent. Requests of 1 quantum or
resampled sizes cannot be measured: the meter shows "--" and the tooltip says so.
Numbers, `sample` on the renderer's audio thread against the meter:
- stopped: 47,47,46 / 44-50
- +40 chains of 10 biquads: 63,65,79 / 60-63,60-65,66-80
- +70 chains: 65,65,66 / 62-65,60-65,62-65
- +130 chains: 95 / 87-96 (second sample unreadable)
- song "Duty Cycle" playing, muted: 99,99,99,99 / 100
Old start-gap version: 27-35 where the thread was 45-46.
Remaining steps:
1. npx vitest run src/lib/audio/__tests__/songLoad.test.ts src/engine/__tests__/replacedSongLeavesNoWorklets.test.ts src/engine/__tests__/droppedWorkletsStopRunning.test.ts src/engine/wasm/__tests__/standaloneKeyIsHeard.test.ts --maxWorkers=2
2. type-check (npm run type-check), fix errors in the files below
3. not checked: output device change while running, "--" on real 1-quantum/resampled devices, other browsers, overload warning text beside the meter. Limits 70/90 are chosen, not measured.
Commit paths:
public/worklets/worklet-profiler.js
src/engine/audio/workletProfiler.ts
src/lib/audio/songLoad.ts
src/components/tracker/SongLoadMeter.tsx
src/lib/audio/__tests__/songLoad.test.ts
State of the two queued jobs at wrap-up:
Tis 29 Dec 2026 12:21:55 CET
t.rc: not finished
tsc.rc: not finished
resume when /private/tmp/claude-501/s/767449106213/scratchpad/loadmeter/t.rc and /private/tmp/claude-501/s/767449106213/scratchpad/loadmeter/tsc.rc exist (0 = pass; output in t.rc.log and tsc.rc.log). If absent, run steps 1 and 2.
# RESULTS 12:25 (queued jobs finished)
songLoad.test.ts, droppedWorkletsStopRunning, standaloneKeyIsHeard pass. Two more commit paths, tests adapted to the profiler:
src/engine/__tests__/replacedSongLeavesNoWorklets.test.ts (two profiler nodes) and src/engine/wasm/__tests__/standaloneKeyIsHeard.test.ts (currentFrame in the fake scope)
Still red: replacedSongLeavesNoWorklets - an extra "signalsmith-stretch" worklet; not from the meter files, likely e1f980eec6 (synth-bus pitch shifter), cause not proven.
Type-check rc=2, one error, not in the meter files: src/components/effects/hardware/__tests__/lemusPanelRig.tsx(22,7) TS6133 'LEFT' unused.
