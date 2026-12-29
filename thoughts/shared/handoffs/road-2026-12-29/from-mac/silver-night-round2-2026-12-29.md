# Silver 303 Night Colour, round 2: visible room light, and the controls that are still flat (Fable lane)

S = /private/tmp/claude-501/s/767449106213/scratchpad ; own scratch S/silverflat2
You run directly: do not spawn subagents. Read `finish-2026-12-28-night.md` (common rules) and
`silver-night-colour-flat-controls-2026-12-28.md` (round 1: owner's words, decisions that stay, checks, commit rules)
in this folder first. All of it still applies. Work in the main checkout, branch main. Stop after about 60 tool calls.

## State
Round 1 is commit bb2f3ddec1. A page check at 1800x1004, pixel ratio 2, found (full text: S/silverpage/result.md):
- Direction and colour of the light are right, no paint faults, no repeated hot spot.
- FAIL on strength: a side edge of 1 px at KEY_SIDE_EDGE 0.12 cannot be seen on Play Song, Tap or the spinners. The
  difference between the top row and the bottom row is faint. The owner would still call it flat.
- Still flat: slide switches; synth knobs (own top light, not by place); fader caps (volume, Zoom, Pitch); number
  windows and text fields (same black slot everywhere); scrollbars; wide keys (Login, Load Sample, Add/Edit);
  order rows and instrument rows.
- AMIGA RESTORATION and the BL key have a light outline that other keys do not have.
- OWN_SPACE `[style*="transform"]` also matches `transition: transform linear` (computed transform none), so 7 groups
  of keys, such as the Master FX rack, get the flat share without need.

## Finish line
1. At normal size, without zoom, a person sees that a key on the left of the window and a key on the right are lit
   from different sides, and that a key near the lamp is lit more than one far away.
   The owner had the edge glow of the night themes halved (55a48567a6): do not get the strength from a brighter edge
   line or glow. Get it from the form: light falling across the face, a bevel of a natural width, and a cast shadow
   that points away from the lamp. KEY_SIDE_EDGE is held at 0.12 by a test; if you change that number, say why.
2. Every kind of control in the "still flat" list takes the same room light: a raised part (cap, knob, slider,
   wide key) is lit on the lamp side, a sunk part (slot, window, field, switch track, scrollbar track) is lit on the
   far wall and shaded on the near wall. Knobs keep their shape and stay fast: no filter, no transition, no work per
   frame (docs/CONTROL_PATTERNS.md). Rows of lists are printed matter: leave them flat unless you see a good reason.
3. The two outlines and the OWN_SPACE match are fixed at their cause.
4. Fix in the shared layer (`silverAppLook.tsx`, `silverPanelLook.ts`, `hardwareLight.tsx`), not per control. No measuring
   listener per control. Other themes stay as they are.

## Checks
Tests that fail on the present code for each point. Render the sheet to pictures for your own look if you can do so
without a browser; do not start one and do not use the owner's tab. Text contrast at least 4.5:1 in each lamp colour.
Files of the Ting panel (`hardware/up-rough-ting/`) and of the Lemus synths belong to other lanes.
Tests and type-check only through the queue, with result files in your scratch:
`~/.claude/bin/buildq --purpose "silver2: tests" --result S/silverflat2/tests.rc -- nice -n 19 npx vitest run <files> --maxWorkers=2`
When only queued results remain, return and name the files. A type error in a file you did not touch: report it.
Commit your own paths only, no attribution lines, no push. Update row SILVER-NIGHT-COLOUR-FLAT with proof; do not tick it.
Delete large scratch. Reply in at most 15 lines: what gives the light its strength now, kinds of control done and not
done, files, commit, results, what must be measured on the page, and the steps for the owner.
