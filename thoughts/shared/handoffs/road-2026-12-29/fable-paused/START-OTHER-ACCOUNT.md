# Work list for the phone and panel work

**Since 16:00 UTC one session has everything: read `../HANDOVER-OTHER-ACCOUNT.md` first. The part "Rules between the two sessions" no longer applies; the Lemus presets are finished and in `work/next-batch`.**

The owner's first account has no Fable left until 2 January 2027. This session does the phone and panel work with Fable. The first session (branch `road/todos-2026-12-29`) goes on with sound, engines, plugins, speech, and with all releases.

## Rules between the two sessions
- This session pushes only to its own branches, named `fable/<topic>`. Never to `main`, never to `road/*` or `work/*`. A push to `main` releases the live site and cancels a release that is running.
- When something is finished: push the branch and tell the owner its name. The owner passes it to the first session, which tests, merges and releases it.
- The sessions cannot talk to each other. Shared state is what is on GitHub.
- Not for this session: the common preset menu of the Lemus synths, the outside plugins (WAM), speech, engines, Up Rough Ting. Others are on them. Leave `lemus-presets.patch` alone.

## Read, in this order
1. `CLAUDE.md`, then `README.md` in this folder: what is paused, the patches, the owner's picks. `pictures/` holds what the owner chose from.
2. `thoughts/shared/plans/2026-12-29-phone-tour.md`: the tour of every phone view.
3. `../open-todos.md`: rows PHONE-MASTER-FX-VIEW, PHONE-EDITOR-ONE-VIEW, PHONE-TOUR, OWNER-PICKS-PHONE, LEMUS-REAL-PANELS.
4. `../../road-2026-12-28/START.md` for the owner's standing rules.

## Work, in this order
1. Effects on the phone, "A: list". Branch from e7cf2ae863e6 (it is inside `work/lemus-panels`), apply `phone-effects-list.patch`, read it critically, finish it, then merge `road/todos-2026-12-29`.
2. Instrument editor on the phone, "A: preset row, tabs", chip synths knobs first.
3. Dialogs, notices and Browse on the phone: branch from 6afcf7228042, apply `phone-dialogs-and-browse.patch`, finish.
4. Knobs for the BBE 362 and 3630 in the narrow side panel; then the real panel of the TB-303 (from `work/lemus-panels`, recipe in `juce-wasm/lemus-ui/README.md`).
5. Trial picture of the curve editor tools, before building.
6. Batches 3 to 8 of the tour, after its three owner questions.
1, 2 and 3 may run side by side: 3 stays out of the effects view and the instrument editor.

## The owner's way of working
- Before and after pictures before anything goes live, side by side, few and large. Questions with concrete choices, the recommended one first. A skipped question is not a yes. Short replies in plain English.
- The owner tests on an iPhone in Safari: usable space about 390 x 660.
- Fable does the UI and design work. Say so at once if Fable has no quota here either; do not go on with another model without asking.
- No AI attribution lines in commits, no emojis, files added by name, never `--no-verify`.

## Traps
- The clone is partial (tree:0). Never use `git log -- <path>`, `git log -L` or `git blame`: each downloads megabytes per second and has filled the disk once. Never fetch with `--depth`.
- One type-check needs about 4 GB. Run one heavy thing at a time.
- The site devilbox.uprough.net may be blocked by the network policy: look at pictures from a local server, not the live site.
- `rig/` holds the scripts for the headless browser and the trial layouts (`fxtrial.js`, `trial.js`) as they lay over the running app. Paths in them point to the first session's scratch folder: change them.
- A headless browser proves layout only, never sound or touch feel.
