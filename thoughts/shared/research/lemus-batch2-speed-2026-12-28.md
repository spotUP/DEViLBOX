# Speed of la2a, minimoog and ms20 in WebAssembly - 2026-12-28

Step before batch 2 of `thoughts/shared/plans/2026-12-28-lemus-port.md`. Nothing is ported. Cores from lemus @ cbbfb921ad9ddb9883ae058cafe2933d0f905153, unchanged.

## In short

- All three build and run in wasm, and their output is bit equal to the native build in every workload.
- They cannot be built without SIMD: each `circuit.cpp` has an ARM branch and an SSE2 branch, and no plain one. Emscripten takes the SSE2 branch with `-msimd128 -msse2`, so no upstream file has to change. The plan's "start scalar" and "add a wasm SIMD branch" both fall away.
- On this cloud machine none of them is safe in real time. ms20 is the lightest on ordinary patches, the Minimoog is close to the limit, and the LA-2A is near it with one channel.
- This machine is about half as fast as the Mac that lemus measured on (below). Whether they run on the owner's Mac must be measured there, in the browser.

## How it was measured

- Emscripten 5.0.0, `-O3 -ffp-contract=off -fwasm-exceptions -msimd128 -msse2`, in Node 22. Native: clang 18 with libc++, musl's maths (exp, log, pow, sin and the rest, with `atan` and `cbrt`), SSE2.
- Blocks of 128 samples, 48 kHz unless named. Each block was run three times and the shortest time kept, because other work shared the machine (4 cores, Intel Xeon 2.1 GHz). The mean is the more reliable number; a single worst block can still hold a disturbance.
- Workloads: la2a and ms20 from the project's own benches. The Minimoog's bench needs JUCE, so its cases were set on the board directly, with half a second of warm-up instead of 2.5 s.
- 100 % = the block takes as long as it lasts. An audio thread that also runs the rest of DEViLBOX needs far less than that.
- Size of the test programs, with bench and full C++ library: la2a 708 KB, minimoog 938 KB, ms20 950 KB. The machines themselves will be somewhat smaller.

## LA-2A, one unit (stereo is two units)

| Workload | Native mean | Wasm mean | Wasm, 99 of 100 blocks under | Wasm worst block | Wasm blocks over their time |
|---|---|---|---|---|---|
| idle | 26.5 % | 24.9 % | 31.7 % | 41.5 % | 0.0 % |
| sine-1k-20 | 48.8 % | 58.9 % | 66.9 % | 68.5 % | 0.0 % |
| bass-bursts | 44.5 % | 59.8 % | 76.9 % | 109.8 % | 0.2 % |
| voice-heavy | 42.5 % | 79.2 % | 104.1 % | 113.1 % | 4.4 % |
| voice-heavy, 44.1 kHz | 40.7 % | 71.4 % | 95.9 % | 100.5 % | 0.1 % |
| drums-overload | 49.6 % | 65.7 % | 145.9 % | 158.4 % | 14.1 % |
| peak-sweep | 34.4 % | 42.5 % | 55.9 % | 57.3 % | 0.0 % |

## Minimoog

| Workload | Native mean | Wasm mean | Wasm, 99 of 100 blocks under | Wasm worst block | Wasm blocks over their time |
|---|---|---|---|---|---|
| idle, awake | 44.3 % | 57.4 % | 67.4 % | 68.1 % | 0.0 % |
| note | 57.2 % | 69.7 % | 110.2 % | 151.3 % | 9.3 % |
| pulses | 58.5 % | 73.8 % | 115.8 % | 185.4 % | 5.3 % |
| hard | 83.6 % | 113.9 % | 133.0 % | 232.7 % | 81.3 % |
| hard 44.1k | 83.0 % | 103.9 % | 123.4 % | 183.3 % | 81.4 % |
| emphasis 10 | 79.7 % | 102.2 % | 125.6 % | 205.2 % | 68.0 % |
| filter contour | 58.0 % | 76.2 % | 165.3 % | 219.5 % | 8.7 % |
| noise sweep | 90.5 % | 122.0 % | 145.8 % | 231.6 % | 99.6 % |
| feedback | 138.5 % | 188.2 % | 241.1 % | 313.0 % | 100.0 % |
| bass line | 58.0 % | 69.9 % | 172.3 % | 195.0 % | 6.4 % |
| knobs turned | 58.7 % | 68.6 % | 111.9 % | 187.4 % | 2.9 % |

## MS-20

The `top` and `hpftop` cases turn a filter's CUTOFF and PEAK to the end, where it rings above hearing. Upstream says to expect crackles there.

| Workload | Native mean | Wasm mean | Wasm, 99 of 100 blocks under | Wasm worst block | Wasm blocks over their time |
|---|---|---|---|---|---|
| idle-48k | 1.2 % | 1.7 % | 56.9 % | 114.0 % | 0.1 % |
| note-48k | 35.7 % | 51.3 % | 94.9 % | 160.4 % | 0.8 % |
| bass-48k | 37.8 % | 57.6 % | 145.8 % | 172.3 % | 5.1 % |
| scream-48k | 40.6 % | 55.4 % | 104.1 % | 179.8 % | 1.2 % |
| everything-44k | 66.4 % | 90.5 % | 151.5 % | 196.9 % | 24.7 % |
| selfosc-48k | 34.9 % | 46.5 % | 89.1 % | 163.5 % | 0.4 % |
| scream-rev2-48k | 76.9 % | 101.7 % | 159.8 % | 238.5 % | 45.3 % |
| everything-rev2-44k | 64.7 % | 93.3 % | 170.2 % | 219.0 % | 36.6 % |
| selfosc-rev2-48k | 50.9 % | 69.8 % | 109.1 % | 165.6 % | 2.1 % |
| top-48k | 127.2 % | 165.5 % | 292.8 % | 361.2 % | 100.0 % |
| top-peak95-48k | 118.0 % | 145.7 % | 210.1 % | 252.7 % | 100.0 % |
| top-peak9-48k | 109.9 % | 142.7 % | 195.7 % | 235.4 % | 100.0 % |
| top-cut95-48k | 107.6 % | 128.3 % | 248.2 % | 277.7 % | 98.5 % |
| hpftop-48k | 149.5 % | 177.5 % | 282.2 % | 315.3 % | 100.0 % |
| hpftop-peak5-48k | 96.6 % | 117.2 % | 169.6 % | 230.9 % | 99.9 % |
| hpftop-peak7-48k | 93.0 % | 128.1 % | 189.0 % | 228.2 % | 100.0 % |
| bothtop-48k | 194.9 % | 277.7 % | 485.0 % | 571.0 % | 100.0 % |
| top-peak85-48k | 80.9 % | 96.8 % | 154.4 % | 206.8 % | 22.5 % |

## What it means for the owner's Mac (an estimate, not a measurement)

Upstream names shares of a core on an M-series Mac. Against our native numbers here:

| | Upstream, native | Here, native | Here is slower by | Wasm against native here | Estimate for wasm on that Mac |
|---|---|---|---|---|---|
| LA-2A, voice, one unit | 17 % | 42.5 % | 2.5 | 1.9 | about 32 %, stereo about 63 % |
| Minimoog, held note | 27 % | 57 % | 2.1 | 1.2 | about 33 % |
| Minimoog, filter driven hard | 38 % | 84 % | 2.2 | 1.4 | about 52 % |
| Minimoog, feedback patch | 58 % | 139 % | 2.4 | 1.4 | about 79 % |
| MS-20, held note | 20 % | 36 % | 1.8 | 1.4 | about 29 % |
| MS-20, everything | 33 % | 66 % | 2.0 | 1.4 | about 45 % |

The Pro-One as a yardstick: its heaviest workload takes about 14 % here.

Single blocks cost two to three times the mean, mostly when a key goes down. A phone or an older laptop would not keep up with any of the three.

## Not done

- No measurement in a browser's audio thread, and none on the owner's Mac.
- No attempt to make the cores faster. Each has solver settings read from environment variables (tools only), which trade accuracy for speed; changing them would be a different sound and was not tried.
- tr606, tr808, tr909, xpander and qvgt carry the same warning in the plan and were not measured.

## Choice for the owner

1. **Measure on the Mac first (recommended):** port the MS-20 engine without a panel, play it in Chrome, then decide on all three. The MS-20 leaves the most room.
2. Leave batch 2 for later and go on with batch 3, starting with sh101 and tb303, which sound without a ROM.
3. Port all three now and mark them as heavy, for fast computers only. The LA-2A runs its two sides in stereo at double the cost.

## TR-606 and TR-808, voice mode (2026-12-29)

Nothing is ported. Voice boards of the same commit, unchanged, in wasm with the flags above, on the same shared server; two runs of 4 seconds each, one pass per block, so the worst blocks include disturbance by other jobs. No CPU board and no panel. 48 kHz, 120 BPM. "Kit" is bass drum, snare and hats.

| Workload | TR-606 wasm mean | TR-808 wasm mean |
|---|---|---|
| idle | 5 to 7 % | 4 % |
| kit | 128 to 154 % | 50 to 53 % |
| every voice on every 16th | 132 to 136 % | 210 to 217 % |

The MS-20 gives the scale: its held note takes 51 % here and 35 % on the owner's M1 Pro (wasm, `lemus-ms20-parameter-audit-2026-12-28.md`). By that factor of 0.7, an estimate and not a measurement:

- TR-808: a kit about 35 % of a core, everything at once about 150 %. Usable for ordinary patterns.
- TR-606: about 90 to 105 % as soon as it plays. Not in real time.
- Minimoog: held note about 50 %, filter driven hard about 80 %, noise sweep about 85 %, feedback about 130 %. This replaces the lower estimate in the table above.
- TR-909: not measured. Upstream gives 1.85 billion cycles a second for a busy kit.
