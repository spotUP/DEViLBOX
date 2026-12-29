# Paused until Fable is back (2 January 2027, 04:00 UTC)

Owner, 29 December 2026: "Wait for Fable". All phone and panel design work stops until then. Other work goes on.
No automatic reminder is set: the owner starts it by saying so, or starts a Fable session on another account with `START-OTHER-ACCOUNT.md`.

Each patch holds the unfinished, uncommitted work of one agent, untested as a whole. Apply it on the commit named, then merge the newest work branch.

| Patch | On commit | State |
|---|---|---|
| `phone-effects-list.patch` | e7cf2ae863e6 (branch worktree-fable-phone2) | Effects on the phone, owner's pick "A: list". Half built. After it: the instrument editor, pick "A: preset row, tabs", chip synths knobs first. Then a trial picture of the curve editor tools (selection, smooth curves, point drag, all on the bars) |
| `phone-dialogs-and-browse.patch` | 6afcf7228042 (branch worktree-phone-polish) | Batches 1 and 2 of `thoughts/shared/plans/2026-12-29-phone-tour.md`: dialogs and notices fit the phone, whole file names in Browse. Code written, tests not run |
| `lemus-presets.patch` | 6b75e01db149 (branch worktree-lemus-panels) | Presets of the Lemus synths in the common preset menu. Not design work: finished by another agent meanwhile |

Also waiting: the real panel of the TB-303 (recipe in `juce-wasm/lemus-ui/README.md` on worktree-lemus-panels), knobs instead of the panel for the BBE 362 and 3630 in the narrow side panel (owner's pick A), the SH-101's POWER rocker, batches 3 to 8 of the phone tour with their three owner questions.

Decided details for the phone layouts: knobs in even columns over the full width, 3 or 4 in a row; the name once; wide panels open on their front and are swiped sideways, knobs one tap away; test at 390 x 660 (Safari's real space).
Pictures the owner chose from: `pictures/`.
