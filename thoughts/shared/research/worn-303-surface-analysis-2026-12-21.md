---
date: 2026-12-21
topic: Where the wear and dirt sit on a worn TB-303 panel (Science Museum Group photo) and the rules the Silver 303 "Worn finish" layer follows
tags: [silver-303, worn-finish, theme, design, tb-303, reference-analysis]
status: complete
---

# Worn TB-303 surface analysis

Reference: `https://coimages.sciencemuseumgroup.org.uk/27/702/medium_e2011_143_1__0003_.jpg` (853x576, oblique view from
the front left). The owner named it the "perfect example on worn surface of a 303: notice the dirt and the wear around
the knobs". The photo was used to look at and to sample numbers from. No pixel of it is in the repository or the app.

Owner rules that hold over everything below: "the knobs and buttons themselves are not worn"; the wear is "around
buttons and knobs", not random; "the 303 surfaces should look dirty as well".

## Method and limits

- **Measured**: luminance and RGB sampled from the photo in a page canvas. Radial profiles in 12 directions (every 30
  degrees, 0 = right, 90 = down) from 0.7 R to 2.5 R around each knob, R = radius of the knob well.
- **Judged by eye**: shapes, outlines, and differences between controls, on enlarged crops.
- Knob centres and radii were set by eye and the view is oblique, so every ratio is approximate (about +-0.1 R).
- One photo of one unit. Shadows from the photo light fall to the upper left and mix with real dirt on that side.

## Open panel between the controls

| What | RGB (measured) | Note |
|------|----------------|------|
| Paint, centre of the panel | 197,195,194 | even matte silver |
| Paint, lower part | 191,189,186 and 192,189,188 | |
| Paint, darker left part | 176,174,172 | light falloff plus grime |
| Bare flake beside the small knobs | 236,234,230 | about 20 % lighter than the paint, slightly warm (blue about 6 lower) |
| Bare flake at the left case edge | 200,198,195 to 225,220,216 | against 176,174,172 paint there |
| Dirt at the small-knob skirt | 59,57,54 / 92,89,83 / 69,82,75 | dark warm grey, not brown |

By eye: the open panel is nearly even, with only a faint large-scale mottle. There is no speckle and no scratches
scattered over it. The step lines between panel sections are thin. So the "dirty surface" is a slow tone change, not
a texture.

## The five small knobs (TUNING, CUT OFF FREQ, RESONANCE, ENV MOD, DECAY)

Measured:

- **Light flake (paint gone, lighter than the paint)** starts at about 1.2 to 1.3 R.
  - Along the knob row (0, 30, 150, 300, 330 degrees) it runs to 2.3 R or further and merges with the flake of the next
    knob into a broken band.
  - Across the row, below the knob (60 to 120 degrees), it ends at about 1.6 to 1.8 R.
  - Above the knob (240 to 270 degrees) it spans about 1.3 to 1.7 R and then meets the print.
  - As a share of the knob diameter: the flake reaches 0.15 to 0.65 diameters past the well edge, the larger figure
    along the row.
- **Dark dirt** sits at 0.7 to 1.1 R, on the 60 to 210 degree side, 0.1 to 0.3 R wide (0.05 to 0.15 diameters). It is
  on the panel against the skirt, not on the cap.

By eye:

- The flake has hard, ragged, chipped outlines. Away from the knob it breaks up and islands of paint survive.
- Each knob differs: one has a nearly closed halo, others have one-sided blobs.
- A dark crescent hugs each well over roughly 90 to 120 degrees of arc, with a soft halo. Part of it is cast shadow.
- Tick marks mostly survive. Labels are partly torn ("CUT OFF FREQ", "ENV MOD").
- The caps themselves are clean.

## The big knobs (TEMPO, PATT. GROUP, MODE)

Measured: no flake values at all. Panel tone begins right at 1.1 R. Dark values only at or inside 1.0 R, with a soft
shadow to about 1.5 R on the 180 to 210 degree side.

So the wear is not the same on every control: the knobs that are turned all the time while playing have it, the
selector knobs do not.

## Keys and the lower panel

By eye: key faces are clean. The key area is the dark lower panel in this photo and shows no clear flaking around the
keys. The key wear in the app therefore uses the same vocabulary as the knob wear (light chipped paint, thin dark seam
dirt) at a smaller size, which is a design decision and not a measurement.

## Case edge and logo strip

By eye, with the two sampled values in the table: the left case edge and the left end of the logo strip carry a large
mottled flaked area, about 1 to 1.5 small-knob diameters wide, with ragged edges and drips. Corners are worse than
straight edges.

## Rules the CSS/SVG layer follows

1. Nothing is drawn on a control's own face or edge: buttons, tabs, selects, pads, chips, switches and knob caps are
   the same with the toggle on and off.
2. Flaked paint is light, not dark, and has hard edges. It is densest at the control and breaks into islands outwards
   (noise thresholded against a distance falloff, fixed seeds).
3. Around a knob the flake reaches further along the row than across it.
4. Each knob differs (three seeds and thresholds in rotation).
5. A thin dark warm-grey dirt crescent sits against one side of the knob skirt, outside the face.
6. Keys get the same vocabulary through a border image that paints only outside the key box, with a thin broken seam.
   A key that follows another key gets no wear on the shared side.
7. The 303 case edge flakes, heaviest in the corners.
8. The open panel stays nearly even: one slow, viewport-fixed tone layer, so nested surfaces do not stack it.
9. Print is partly rubbed off but stays readable; values, fields, displays and the pattern grid are untouched.
10. Night is a subdued version: bare patches are slightly lighter than the dark panel.
11. Knob flake is drawn only inside the 303 case, where the knobs have free panel around them. The DJ mixer knobs
    touch each other, so there is no panel between them to wear.

## What the app still does differently from the photo

- The flake outlines are rounder and more cloud-like than the chipped paint in the photo.
- All 303 knobs get flake; the photo shows it only on the five small knobs.
- The dirt crescent is fainter than in the photo.
- The slow tone change of the open panel is a little more visible than in the photo.
- The key wear is designed, not measured (see above).

## Owner verdict on the round 3 build (2026-12-21) and the state handed back

Owner, on the round 3 code as it stands uncommitted in `src/components/mobile-mock/silverAppLook.tsx`: "the worn
surface still looks like shit not all buttons and knobs should be worn only the most used ones".

This overrides rules 4, 6 and 11 above and the generic selectors in `wearCss`. Round 3 was NOT committed and the
change below is NOT built. The agent's budget ended here.

What the photo analysis already says in support: only the five small knobs are flaked, the selector knobs are not.

Rules for the next build:

1. Default is a clean surround. Remove `border-image:var(--silver-key-dirt)` from `softKey` in `controlCss` (make it
   `cleanKey` again) and remove the `nth-child` seed rules for keys and knobs.
2. Worn knobs, by explicit list, 303 case only: Cutoff and Resonance (worst), Env Mod, Decay, Tuning (lighter, the
   knob labelled "Tone"). Not Accent, Level, Tempo, selectors, effect or mixer knobs.
3. Worn keys: transport Play and Stop only, plus at most one or two keys that are hit constantly. No tabs, selects,
   settings buttons, drum pads or dialogs.
4. Each worn control has its own shape and its own strength. No shared tile in rotation.
5. The flakes in round 3 read as soft symmetric clouds (thresholded noise inside a blurred ellipse). The photo shows
   chipped paint with hard ragged outlines. Draw fixed ragged flake paths per control instead.
6. Unchanged: faces of all controls clean, open panel faintly dirty (`--silver-grime`), case-edge flake, rubbed print
   at 4.5:1, night as a subdued version.

Hooks found for the list:

- `Knob` (`src/components/controls/Knob.tsx`, the `.knob-container` element near line 644) has no attribute that
  names the parameter. The 303 panel passes `paramKey={pk('cutoff')}`, `pk('resonance')`, `pk('envMod')`,
  `pk('decay')`, `pk('tuning')` (`src/components/instruments/controls/JC303StyledKnobPanel.tsx` lines 487 to 503).
  One small attribute on the container (for example `data-param-key`) gives a stable selector. The value format of
  `pk()` was not read.
- No hook was looked up for the transport Play and Stop buttons.

The test `src/components/mobile-mock/__tests__/silverWornFinish.test.ts` (uncommitted) checks the round 3 contract,
including that no wear rule paints on a control's own face. It does not yet fail when an unlisted knob or key gets
wear; that check is still to add.

Measured on the round 3 build in a clean page (day, toggle off against on, 2 image pixels per CSS pixel): the knob
drawing is identical out to 24 CSS px from its centre (0 differing pixels); the key face differs by at most 1/255 in
its top rows; from 24 to 33 px (tick ring, where the panel shows through) the panel tone and flake differ as intended.

## Round 4 build (2026-12-21): what is in the code now

Owner rules that replace rule 6 of the list above: "the 303 surface itself should not have random wear like now",
then "the text on the worn controls could have missing parts, the surface of the 303 should look like the clean one
but it should have some scratches and grit". The knob and key faces stay clean.

Final list of worn controls (the only selectors that get wear, `KNOB_WEAR` and `KEY_WEAR` in `silverAppLook.tsx`):

- Knobs, 303 synth panel (`.db303-editor`) only, by `data-param` on `.knob-container`: `cutoff` and `resonance`
  (largest bare area), `envMod`, `decay`, `tuning` (label "Tone") lighter.
- Keys, by `data-transport` on the toolbar button: `play-song` (the same key is Stop Song while playing; there is no
  separate Stop key) and `play-pattern`, both light.
- Nothing on Accent, Level, tempo, selectors, effect or mixer knobs, tabs, selects, settings buttons, drum pads,
  dialogs, DJ view.

What is drawn:

- Per knob: one static SVG under the knob (`.knob-body::before`, z-index -1, 180 by 130 px, pointer-events none,
  masked empty inside 33 px so the cap and the tick ring keep their own paint). It holds bare-material areas with
  straight-facet ragged outlines from hand-set corners (`chipped`), paint islands left inside them, stray chips
  (`spot`) and one thin dirt crescent at the skirt. Every control has its own corner list and seed; no tile, no
  rotation, no noise filter.
- Per knob label: an SVG mask with a few small holes (`printRub`), so parts of letters are missing. Holes are set per
  label in px; each label differs.
- Per transport key: chips on the panel just outside the key (`border-image` with outset, no fill, so layout and
  face are unchanged) and one or two missing parts in the key print (`::after` with the key's own background, masked
  to the chip shapes).
- Open surface: the clean look unchanged, plus one window-fixed sheet `--silver-scratches` (14 hand-set fine
  scratches, 110 grit dots, `xMidYMid slice`, no repeat). It is on all silver surfaces of the app, not only the 303
  case.
- Night: same shapes, bare material as a dim grey at low opacity.

Layers removed from round 3: `panelTone` / `--silver-grime` (mottle sheet on panels), `caseFlake` (chips along the
case edge and corners), the seam dirt box-shadow on moulded panel steps, the generic key dirt border image on all
buttons, tabs, selects and pads (`keyDirt`, `--silver-key-dirt`), the generic knob flake with `nth-child` rotation
(`knobFlake`, `--silver-knob-flake`), the noise print mask on all knob labels, and the worn `softKey` variant.

Against the museum photo, by eye at the same scale: outlines read as chipped paint, not noise or stamps. Weaker than
the photo: the bare material is one flat tone without the photo's metal texture or shading, the chip edges have no
lifted-paint shadow, and the dirt is one crescent per knob where the photo has dirt packed along every chip edge.
The bare areas between Tone, Cutoff, Reso and Env Mod join into one band, which is more regular than the photo.

Test: `src/components/mobile-mock/__tests__/silverWornFinish.test.ts` fails when a rule outside the list carries
wear, when two controls share artwork, when the sheet without the scratch layer differs from the clean sheet, or
when the scratch sheet grows past 40 lines / 150 dots or uses noise, a pattern or animation.
