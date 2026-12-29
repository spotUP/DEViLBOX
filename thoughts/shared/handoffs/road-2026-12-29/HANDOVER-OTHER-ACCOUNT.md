# Handover to the owner's other account, 29 December 2026, 15:00 UTC

For a new cloud session on `spotUP/DEViLBOX` that has not seen the conversation. The Mac is switched off for the whole trip; the owner works from an iPhone.

## Which of the two applies
- **A. Both sessions run (normal case).** The other account has Fable and does the phone and panel work only. Read `fable-paused/START-OTHER-ACCOUNT.md` and follow it. Skip part "Taking over everything".
- **B. The first session has ended, or the owner says "take over everything".** Then all of this file applies, and the rule "never push to main or road/*" falls away.
Ask the owner if it is not clear.

## Owner's rules
- Finished batches may go to `main` without asking each time, once combined and green and the previous release is done. A push to `main` releases devilbox.uprough.net and cancels a release that is running.
- UI: before and after pictures first. UI and design work goes to Fable; without quota it waits.
- Questions with two to four concrete choices, the recommended one first; ask them, do not guess. A skipped question is not a yes. Short replies, plain English.
- Every port has real presets. Lemus machines use their own real panels, never drawn ones, and play without a ROM.
- For the outside plugins a file without a stated licence may be used until someone shows otherwise; the notices say so plainly.
- Commits: tests green, plain English, no AI attribution, no emojis, files by name, never `--no-verify`. Pattern data is never guessed.
- More: `CLAUDE.md`, `../road-2026-12-28/START.md`, `START.md` in this folder.

## State
| What | Where | State |
|---|---|---|
| Live site | f96d74048 | third batch of 28 December. Two later releases failed in the test gate |
| Release under way | `main` 6afcf722804, run 52538453166 | the Mac's work, phone fixes, Key Lock, no plugin contact at start. In GitHub's tests |
| Notes | `road/todos-2026-12-29` | this folder is always newest there |
| Next batch | local branch `batch-7` (cb8b8270e9a) | SH-101 and TB-303, Pro-One package, less work after Stop, Up Rough Ting gaps, engine faults, XY pad. NOT ready, see below |
| Real panels Pro-One, SH-101 | `work/lemus-panels` (6b75e01db14) | done; presets in the common menu are being finished |
| Outside plugins on our own parts | local `worktree-wam-ours` | plan: `thoughts/shared/plans/2026-12-29-wam-host-or-port.md`; four pedals built, the two hosted amps next |
| Speech | local `worktree-speech` | first word repairs in; singing check running |
| Phone and panel work | `fable-paused/` | paused, patches and pictures there |

"Local" means only on the first session's machine. Check `git ls-remote origin` for `work/*`: a branch that is not listed there cannot be taken over, and then only what this file says about it is known.

## The next batch is not ready
- `src/engine/dj/__tests__/autoDJJuggleTransitionReachesTheDecks.test.ts`, "phrase-level grids", fails on batch-7 (juggle not completed) and passes on `main`. Real, cause not found. Suspects by changed files: `src/engine/audio/masterIdle.ts`, `src/engine/dj/DeckKeyLock.ts`.
- `scratchParityRenderAB` and one case of `nuadeInPlaceFiveMoreFormats` were red in a run on an overloaded machine: run them alone before you believe it.
- Known red before all this work: `upRoughTingEffects` (28604 Hz), `upRoughTingPunchGaps`, two cases of `masterPresetParityEveryPreset` (King Tubby Filter, Ambient Space).
- Run `npm run test:ci` in full before pushing a batch. The affected-tests check of the push hook misses tests that read source files as text; that cost two releases.

## Taking over everything
1. Check the release run. Green: send the owner the test list. Red: repair the cause, push again.
2. Repair the juggle fault, finish the run, release the next batch.
3. Merge the presets, plugin and speech branches as they are finished.
4. Phone and panel work from `fable-paused/`.
5. `open-todos.md` here and in `../road-2026-12-28/`: most open rows only wait for the owner's ears.

## Waiting for the owner
- Should DECtalk sing in the song "Robots Sing"? Asked once, not answered.
- After the release, on the phone: a tap in the instrument list only selects; one-row editor top; sample list; BBE 362 sounds at once; REC records knob moves; DJ Key Lock with Fader Lock on; Up Rough Ting plays the volume column.
- After the next batch: Stop, then Play a TB-303 song at the same loudness; plate reverb and Squeeze on the XY pad; Harmonic Synth note ends; old songs with volume on empty rows; SH-101 and TB-303; Shift latch and arpeggio in Up Rough Ting.

## Traps
- Partial clone: no `git log -- <path>`, `git log -L`, `git blame`, no `--depth`. They download megabytes per second.
- About 15 GB memory: one type-check at a time (4 GB). Overload makes slow tests time out.
- The live site and mainline.i3s.unice.fr are blocked by the network policy.
- Vitest runs may rewrite `version.json`, `yarn.lock` and copies in `public/`: do not commit those.
- GitHub must be connected as spotUP; another login can read but not push.
