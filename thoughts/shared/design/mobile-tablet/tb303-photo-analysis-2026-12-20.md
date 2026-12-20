---
date: 2026-12-20
topic: TB-303 reference pictures analysed for the silver DB303 mockup
tags: [design, mobile-tablet, db303, tb-303, hardware-look]
status: analysis done; applied in src/components/mobile-mock/Db303SilverLook.tsx
---

# TB-303 reference pictures: what makes them look real

Sources (scratchpad `ref303/`, not in the repo): `tb303.jpg` (studio photograph, 2826x1384),
`tb303-b.jpg` (rendering of the unit lying on a surface), `tb303-c.jpg` and `tb303-d.jpg` (1500x1500,
the two the owner named as the main reference). Colours below are 5x5 pixel averages or single
pixel runs read from the files.

Note on c and d: they are front-on renderings of a 303 (software edition: preset fields, "Position
Lock to DAW"), not photographs of the 1982 unit. They are still the target, and they are useful
because every depth cue in them is explicit and measurable.

## Case proportions
- Unit is about 2.33 : 1 (c: 1500 x 645 px). Three horizontal bands: top strip 19 % of the height,
  middle band 31 %, keyboard panel 50 %.
- The picture shows a whole object with an outside edge and space around it. It never fills its frame.

## Edges and end pieces
- Outer edge, top (c, x=700, y=425..445): `fffeff f7f5f8 efedf0 e6e4e7 cccacd afadb2 d1cfd4 f7f5fa ebe9ee dbd9de d2d0d5`:
  a soft dark line, then a bright lit lip, then the strip colour. Left edge the same in 6 px.
- Bottom (y=1041..1073): `afacb3 646168 545158 737077 86838a 959299 9e9ba2 a9a6ad afacb3 b5b2b9 bab7be bcb9c0 c5c2c9 555259`:
  a 14 px front wall, darkest directly under the top face and lighter downward, closed by a dark line.
  This is the strongest single "it is a box" cue.
- Photo a: the top strip and the middle band are separate moulded steps; b: the case throws a soft
  shadow down and right on the table.

## Seams between the bands
- Top strip to middle band (c, y=546..561): `cfcdd2 d2d0d5 dbd9de 77757a 343237 706e73 a9a7ac cfcdd2 dddbe0 e5e3e8`:
  1 px highlight, 2 px dark groove, 3 px shade ramp, then a lit edge. A step, not a printed line.
- Middle band to keyboard panel (y=747..768): groove `807d84 36333a 59565d 858289 adaab1 c7c4cb`, highlight
  `e7e4eb eae7ee`, 6 px of case colour `b7b4bb`, a second soft groove `96939a 6a676e 66636a 96939a d0cdd4`,
  then the panel `c9cbd7`. The keyboard panel is a separate inlaid plate with a double frame.

## Material and grain
- c/d: fills are flat per band; top strip `#d0cbd1..#dddbe0`, middle band `#bfbcc3`, keyboard plate
  `#c9ccd6` (cooler, bluish), white keys `#e9eaee`, black print `#3c3c3c`. All silvers lean violet-blue (B > R > G).
- Photo a: painted plastic with fine even speckle, about +-3 levels per pixel (`d0ceda cdced9 cbcbd6 cccad5 d0cbd6 d4d1db`),
  no direction. No brushed stripes anywhere: stripes were the fault of version 1.

## Light direction and falloff
- Light from the upper left. Every raised part: bright top and left edge, dark right and bottom edge,
  shadow down-right. Falloff across the case is small; depth comes from edges and cast shadows, not from big gradients.

## Knobs
- Row across a small knob (c, y=505): `dcd7db 959094 6a686b 6a686b 8e8c8f 201e21 cccacd e3e3e3 ... fdfdfd fcfcfc ececec dbdbdb c7c7c7 bababa b5b5b5 6e6e6e 808080 9b9b9d 1a1a1c`.
- Construction from outside in: printed scale marks (11, thick one at the top); light halo; grey skirt
  ring (`#6a..#95`, about 10 % of the diameter); black groove (`#1a1a1c..#242225`); top disc with a strong
  metal sheen, near white upper left to `#b5b5b5` lower right; a fine zigzag knurl ring; a raised inner cap; a short dark pointer notch near the rim.
- Shadow under the knob (y=533..548): `141416 b5b3b6 c5c3c6 cecccf d6d4d7 dcd7db`: soft, 12 px, straight below.
- Contrast range inside one knob: `#141416` to `#ffffff`. Big knobs (c, middle band) are 1.4x the small ones; rotary selectors have a bar grip.

## Keys (push buttons)
- Cap across (c, y=945): `afb0b2 757678 feffff e8e8e8 ... dddddd d5d5d5 f9f9f9 cdcdcf 0f0f11 67666b c6c5ca`:
  dark left line, 1 px white edge, face, 1 px light edge, then a black 2 px side and a soft shadow on the right.
- Cap down (y=905..985): `e7e7e9 eaeaec ebebed ... d1d1d1 cdcdcd c8c8c8 c4c4c4 b4b4b4 0c0c0c 6c6b70`: face runs
  light to darker top to bottom, black underside, soft shadow.
- Caps are tall (about 1 : 1.7), one over each key; function keys are wide. Small preset keys carry a printed digit, red when chosen.

## Lamps
- Lit `#f4554f` with a near white core and a red glow on the surface; unlit `#6b1a3b`, a dark maroon dome with a small highlight. One lamp above each cap.

## Recesses and displays
- Preset fields: sunken windows, darker top and left inner edge, pale grey-green face, dark sans text, small chrome arrow keys.

## Printing
- Thin black outlines (about 1.5 px at 1500 px) frame the cells of the keyboard plate with 2 to 3 px gaps.
- Charcoal blocks with white lettering (Keyboard, Accent, Slide) and orange lettering (Pattern, Octave) give the plate its strong black-white rhythm.
- Lettering is a plain grotesque in dark grey, centred above each control. Scale marks are printed, not embossed.

## Seams and screws
- No visible screws on the face in any of the four pictures. Structure comes from the three steps and the inlaid plate.

## Why version 2 (db303-silver-v2.png) reads as flat
1. No object: one silver fill runs to all four screen edges, so there is no case edge, no front wall, no shadow, no surroundings.
2. No steps: the sections are hairline rectangles on the same fill and the same level. The reference has grooves with a highlight and a shade ramp.
3. Value range is narrow (`#c4..#ec` for almost everything). The reference uses `#0c` to `#ff` inside every knob and key and has charcoal print blocks.
4. Knobs have no black groove, no skirt, no metal sheen and a faint offset disc as shadow: they look like stickers.
5. Keys and tabs are wide pale rectangles with a hairline border; the reference keys are small, tall, bevelled, with a black side and a cast shadow, standing on a printed field.
6. A third of the screen is empty silver below the last control: reads as a web page background, not as a panel.
7. No surface texture at all, and the drop-down fields are pale boxes instead of sunken windows.

## Case, version 4 (panels)
Owner on version 3 (`28de3401a3`): knobs, buttons and displays are approved; "can we make the panels look like 303 casing?" Later the same day: the texture must scroll with the controls, wrapped labels must not move a knob or switch, and the texture "looks a little blotchy ... needs to be more even".

### What was wrong in version 3
- The grain tile sat at 8 percent alpha: invisible. Every panel was a flat CSS fill with one linear sheen.
- Seams between header, knob band and lower plate were hard 2 px near-black lines (`#343237`, `#36333a`). The lower plate was a flat blue-grey card with a hairline frame; the body around it one flat `#b7b4bb`.
- Bevel highlights had the same brightness along their whole length, and no panel had its own light falloff.

### What the photos show (tb303.jpg, sampled)
- Paint: violet-leaning silver (blue > red > green) with a fine flake speckle, grey standard deviation about 1.9 on a 40 px patch, no direction, no clouds.
- Light falls off inside each band: header centre `#d2d1d7`, ends `#bbb9ca`; knob band centre `#c6c3cd`, ends `#adaab9` and `#a7a3af`.
- Top rim: desk `#807e83`, ridge `#fcfcfc`, plate `#d8d6db`, second ridge `#f7f7f7`, surface. Two specular ridges, no dark line.
- Step header to knob band: soft shade `#9d969d` over about 4 px, `#a9a5b6`, `#b1adbc`, one sharp highlight `#f0f6f6`, surface `#b6b2c3`. Never a black line.
- Step knob band to lower plate: shade `#a49fa6 #958c91 #908990`, band `#ada9b7`, highlight `#d3d1de`, thin warm dark line `#988686`, then the plate, lighter and cooler (`#c2c1d1`).
- Front lip: highlight `#dee3e7`, wall `#c2c1c9` down to `#a6a0aa`, lighter band `#c1c1cb`, warm dark edge `#918382`.
- Printed cell frames on the lower plate are thin warm dark lines of about 1 px, not heavy black.

### What changed
- One generated paint tile, `src/components/mobile-mock/db303-flake.png` (320 x 320, grey + alpha, about 90 KB), made by `node tools/gen-db303-flake.mjs` from a seeded random generator: fine flake noise, a 2 px soft part, sparse bright flakes, fewer pits. No pixel of any photo is used. The local mean is removed in the generator, so the tile has no clouds; it wraps without a seam and is shown at 160 px, one flake per device pixel at ratio 2.
- Each panel (header, knob band, lower plate, tablet section panels) gets the tile, a soft light pool from the upper left, a violet falloff to the far edges, a specular ridge that fades along its length and a shade ramp under each moulded step. The black seams are replaced by the measured ramp-plus-highlight steps; the lower plate is an inlaid plate with a warm 1 px line; tablet section frames are thin warm lines with a moulded edge.
- Box metrics (padding, margin, border width) of every panel are unchanged; only paint changed.
- Scroll areas use `background-attachment: local` (new class `db303-scroll` on the tab content), so the paint moves with the controls.
- Silver grid cells share three row tracks (label above, control, text below) through `subgrid`, so a wrapped label grows away from its control. The theme look keeps its old grid.
