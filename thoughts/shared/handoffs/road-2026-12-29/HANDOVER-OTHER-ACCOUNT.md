# Handover to the owner's other account, 29 December 2026, 16:00 UTC

For a new cloud session on `spotUP/DEViLBOX` that has not seen the conversation. **It takes over everything.** The first session has finished its work and starts nothing new. The Mac is switched off for the whole trip; the owner works from an iPhone.

## Branches
| Branch | What it is |
|---|---|
| `main` ebbbcf04655 | release under way, run 52550479391 |
| `road/todos-2026-12-29` | notes; this folder is always newest there |
| `work/next-batch` | everything finished today and not on `main`, merged. Not released |
| `work/lemus-panels` | only needed as the base of a paused patch; its content is in `work/next-batch` |

Start: `git fetch origin road/todos-2026-12-29 work/next-batch`. Work on `work/next-batch`; merge the notes branch into it.

## First things
1. **The release** (run 52550479391). It holds the Mac's work of 29 December, the phone fixes (a tap in the instrument list only selects, one-row editor top, taller menus, long names), DJ Key Lock, no contact with plugin servers at start. Three attempts before it failed, each on another single test: read a red test before you believe it. Green: send the owner the first test list below. Red: repair the cause, push again.
2. **The next batch.** Run `npm run type-check` and `npm run test:ci` in full on `work/next-batch`; when green and the release above is out, push it to `main`. The push hook's affected tests are not enough: they miss tests that read source files as text.
3. **Phone and panel work with Fable:** `fable-paused/README.md` (patches, the owner's picks, pictures) and the work list in `fable-paused/START-OTHER-ACCOUNT.md`. Its rule about pushing only to `fable/*` falls away, since there is one session now. Base: `work/next-batch`.

## In the next batch
- Lemus SH-101 and TB-303; real panels of the Pro-One and SH-101; the Pro-One as first package; presets of all four Lemus synths in the common menu.
- Outside plugins on our own parts: Big Muff, TS-9, Stone Phaser, QuadraFuzz built in; Vox Amp 30 and Disto Machine hosted in `public/wam/`; OB-Xd, Graphic EQ and both ping pong delays on our own parts; Pedalboard gone; old songs convert with one notice.
- Up Rough Ting: Shift latch, press-order arpeggio, pressure per pad, project pads, legato glide, wavetables. Its wasm was linked with the assembled bytes of the old file: rebuild normally when vasm is at hand.
- Synths no longer come back too loud after Stop (about 100 of 183); volume on empty rows reaches later notes; OctaMED knobs; FC held notes; Harmonic Synth release; XY pad plate reverb and Squeeze.
- Less work after Stop: effects rest about 12 s after the last echo. The cost while playing is mostly untouched.
- Speech: word repairs, three more chips sing one syllable a note.

## Left, not design work
- Plugins, steps e to h (Pitch Shifter, TinySynth, Faust Flute, Synth-101 to the Lemus SH-101): `wam-rig/README.md` (in `work/next-batch`), plan in `thoughts/shared/plans/2026-12-29-wam-host-or-port.md`.
- Speech: `speech/LEFT.md`.
- Playing cost of Duty Cycle: `effect-chain-cost-2026-12-29.md` (newest version in `work/next-batch`).
- Symphonie ignores channel mute.
- `open-todos.md` here and in `../road-2026-12-28/`: most open rows only wait for the owner's ears.

## Owner's rules
- Finished batches may go to `main` without asking each time, once combined and green and the previous release is done. A push to `main` releases devilbox.uprough.net and cancels a release that is running.
- UI: before and after pictures first. UI and design work goes to Fable; without quota it waits, or ask.
- Questions with two to four concrete choices, the recommended one first; ask them, do not guess. A skipped question is not a yes. Short replies, plain English.
- Every port has real presets. Lemus machines use their own real panels, never drawn ones, and play without a ROM.
- For the outside plugins a file without a stated licence may be used until someone shows otherwise; the notices say so plainly.
- Commits: tests green, plain English, no AI attribution, no emojis, files by name, never `--no-verify`. Pattern data is never guessed.
- More: `CLAUDE.md`, `../road-2026-12-28/START.md`, `START.md` in this folder.

## Waiting for the owner
- Should DECtalk sing in the song "Robots Sing"? Asked, not answered.
- Three questions of the phone tour (`thoughts/shared/plans/2026-12-29-phone-tour.md`), before its batches 3 to 8.
- Sound files of Sam's words and of three singing chips were sent on 29 December, no answer yet.

**Test after the release, on the phone:** a tap in the instrument list only selects; one-row editor top; Add Instrument with five tabs; BBE 362 sounds at once; REC records knob moves; Key Lock with Fader Lock on; Up Rough Ting plays the volume column.
**Test after the next batch:** Stop, then Play a TB-303 song at the same loudness; XY pad plate reverb and Squeeze; SH-101 and TB-303 against the old TB-303; Pro-One and SH-101 panels and presets; the six pedals and amps, every knob; an old song with an outside plugin (one notice, and it plays); Shift latch and arpeggio in Up Rough Ting; Harmonic Synth note ends; old songs with volume on empty rows.
**Passed on 29 December:** the 303 in shared songs plays; the phone menu stays open on scroll.

## Known red, not from this work
`upRoughTingEffects` (28604 Hz), `upRoughTingPunchGaps`, two cases of `masterPresetParityEveryPreset`. On an overloaded machine `scratchParityRenderAB`, one case of `nuadeInPlaceFiveMoreFormats` and `v2mEditReachesPlayer` run out of time. `serverAnalysisStoresTheExtendedAnalysis` needs `better-sqlite3`.

## Traps
- Partial clone (if yours is one): no `git log -- <path>`, `git log -L`, `git blame`, no `--depth`. They download megabytes per second and filled the disk once.
- About 15 GB memory: one type-check at a time (4 GB). Overload makes slow tests time out.
- The live site and mainline.i3s.unice.fr are blocked by the network policy; workflow runs cannot be restarted from the session, only by a new push or by the owner on GitHub.
- Vitest runs may rewrite `version.json`, `yarn.lock` and copies in `public/`: do not commit those.
- GitHub must be connected as spotUP; another login can read but not push.
