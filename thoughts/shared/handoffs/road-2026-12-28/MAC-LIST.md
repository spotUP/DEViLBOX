# What waits for the Mac (written 28 December 2026, evening)

Work branch: `road/todos-2026-12-28`. Fetch it before anything else; it is ahead of `main`. Check for edits left on the Mac first (`git status`), and keep them.

## Builds (need emcc through buildq, vasmm68k_mot, or both)
1. Amiga Hybrid mute: `patches/mute.patch` (never assembled), run the core tests, rebuild the Hybrid wasm, republish `public/amiga-adf`. Write the disk keys: F1 to F8 mute the eight tracks of the bank, F9 and F10 change the bank, Shift solos.
2. Up Rough Ting loops, both or neither: first `patches/ting-loop-pads-start-with-slices...`, then `patches/ting-keys-over-hand-loop-and-slice-gaps...`; build up-rough-ting-wasm and the Amiga program; run all upRoughTing tests.
3. Ting pack projects: `patches/project-synth-pads.NEEDS-CORE-AND-WASM-BUILD.patch`.

## Live page, makes sound
4. Reverb presets: `patches/reverb-mix.NEEDS-LIVE-LEVEL-MEASUREMENT.patch`, `npm run dev:fullstack`, open the page, click once, transport stopped, `npx tsx tools/master-fx-preset-calibration.ts`, then with `--write`; both preset tests; then `patches/sid-acid-trip-echo.WAITS-FOR-REVERB-PATCH.patch`. Turns the nightly run green.
5. Two Ting tests just over their limits in the cloud (row TING-TWO-RED-LIMITS): are they green on the Mac?
6. How heavy are RAT, 3630 and later the MS-20 engine on the Mac (`thoughts/shared/research/lemus-batch2-speed-2026-12-28.md`).

## Listening
All rows with OWNER TEST of 28 December in `open-todos.md`.
