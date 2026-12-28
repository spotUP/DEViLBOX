# Handover, 28 December 2026, 21:40 UTC

For a session that has not seen the conversation. Read this first, then `START.md` (rules), `MAC-LIST.md` (work only the Mac can do) and `open-todos.md` (all rows, owner answers and owner tests).

## Before anything on the Mac
1. `git status` in the DEViLBOX folder. The Mac may hold unsaved edits from before the trip. Keep them; never overwrite, stash or reset them without asking the owner.
2. `git fetch origin road/todos-2026-12-28`, then work from that branch, in a separate worktree if the folder has edits.
3. Never use `--depth` when fetching.

## Where things are
| Batch | State |
|---|---|
| 1 and 2 | Released on the live site |
| 3 (`main` f96d74048) | On `main`; deploy run 52382314201 was still building when this was written. Check it. |
| 4 (`road/todos-2026-12-28`) | Merged and pushed to the work branch, NOT on `main` |

Batch 4 holds: level of rendered takes, live pattern export, mono to both sides; folded phone menu with Settings and Groove under Open and Mixer second; Lemus RAT and 3630; the Silver light and switches; mixer and Dub Deck panels that fit; one effects view for instrument, channel and master.

Combined test run of batch 4: 628 passed, 1 failed. That one (`oneEffectsView.test.tsx`) looked for old button names; it is corrected and passes alone, 21 of 21. The full combined run was not repeated afterwards. In the Lemus run two more were red: `lemusProOne` "hears every parameter" ran out of time under load (it passed alone), and `failedEffectLoadTellsTheUser` is unsteady.

## Still running in the cloud session
These agents work in the cloud container. Their unfinished work is NOT on GitHub, so do not start the same work on the Mac.
- Phone: one-row editor header, synth rows, one Category menu. Before and after pictures go to the owner before it goes live.
- Pro-One as the first synth package (plan: `thoughts/shared/plans/2026-12-28-modular-synth-packages.md`).
- Lemus SH-101 and TB-303 engines, without front panels. The panels are drawn afterwards.
- XY pad programs and DJ Key Lock.

The cloud session merges these into the work branch. A Mac session should use its own branch, so that the two do not push over each other. Only one session at a time pushes to `main`, and a new push cancels a deploy that is still running.

## What the owner has decided
- Batches may go to `main` without asking each time, once they are combined and green and the previous release is done.
- UI changes: before and after pictures to the owner first. UI and design work goes to Fable.
- A skipped question is not a yes. Ask it again.
- Lemus machines must play without a ROM as far as possible. A missing ROM never blocks playing. No ROM is shipped or fetched.
- Every port comes with real presets.
- Packages: outside plugins ask before loading; a synth can be added to the song or the device; new users get everything; old songs use the newest version.
- Amiga Hybrid: F1 to F8 mute, F9 and F10 change bank.
- Ting: loop pads start with slices, the loop keeps playing over Keys, packs keep their settings, all three play on keys.
- SID Acid Trip: echo back to about 1.1 seconds. It waits for the reverb patch.

## Known open facts
- The nightly run stays red until the reverb presets are measured on the Mac (`MAC-LIST.md`, 4).
- Why the owner's 303 is silent in shared songs is not known.
- Two Ting tests are just over their limits in the cloud; Harmonic "Hollow Square" was silent once; the TR-707 faceplate test was reported red before this work.
- After batch 3 and 4: BBE 362 as second package, then the rest of the triage lists.
