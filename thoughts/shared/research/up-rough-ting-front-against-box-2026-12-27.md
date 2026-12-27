---
date: 2026-12-27
topic: Up Rough Ting front against the real box
status: drawn, tests and type-check queued
---
# Up Rough Ting front against the real box

Ledger row TING-FRONT-LOOK. Brief: `thoughts/spot/briefs/ting-keys-look-2026-12-27.md`.

## Sources
- G1: front drawing in the owner's guide copy, `~/Desktop/DEViLBOX EP-40 guide/images/69033ff84b343523886b5edb_opt.svg` (442 x 553).
- G2: annotated overview, same folder, `69033fa28d3e222c2feda40a_opt.svg` (892 x 731).
- P1: the maker's shop photo, straight from above, 2000 x 2000, box 952 px wide (x 524..1476). Measured in a
  scratch copy, not kept in the repo.
- All numbers are fractions of the box width. Ours: box 528 wide, so 0.01 = 5.3 px.
- Not used: a dealer photo (downloaded, not studied), other shop photos, videos.

## Sound, Main, Tempo (and Sample, Timing, Effect, Erase): what the real ones are
One unit with the footprint of a pad: 0.090 wide, square, centred on the knob row.
- Upper half: a black opening in the case with one rounded key cap in it. Cap about 0.085 wide, a thin black
  margin (about 0.003 at the sides and the top, a little more at the foot), corner radius about 8 % of the cap
  width, softly domed: lit at the top, shaded at the foot. The first word stands on the cap.
- Lower half: a flat printed field, flush with the case, as wide as the opening, sharp corners, no well, no
  outline, directly under the opening with no gap. The second word stands on it.
- Colours (cap / field): Sound cream / white with green ink; Main cream / orange with white ink; Tempo cream /
  dark green with white ink; Sample orange / orange; Timing dark green / dark green; Effect and Erase cream / white.

## What was wrong in ours
| point | real | ours before | now |
|---|---|---|---|
| unit size | pad-size square, 0.090 | 53 x 49, wider than a pad | 48 x 48, same as a pad |
| well | thin margin, about 1.5 px at our size | 3 px all round | 1.5 sides and top, 2.5 foot |
| cap corners | round, about 8 % | radius 2 with a lip | radius 4, domed, no lip |
| second word | flat printed field, flush, no outline | a separate rounded rectangle with a black outline, 2 px below | flat field, no outline, no gap |
| field width | as wide as the opening | narrower than the well (47 against 53) | same width |

## Every other part
| part | real | ours | verdict | source |
|---|---|---|---|---|
| twelve pads, opening | 0.090 square | 48 = 0.091 | same (was 47 in a 53 well: corrected) | P1 |
| pad cap | 0.085, thin margin, round corners | as the keys above | corrected | P1 |
| digits | about 0.79 of the cap height, heavy | 40 px (was 32); typeface Inter, ours on purpose | size corrected | P1 |
| group pads | cream caps | cream (were white) | corrected | P1 |
| group pad words | letter and drawing | our names; "C Chords" overflowed the cap, now 9 px | ours on purpose, overflow fixed | - |
| minus, plus | cream by eye | cream (were white) | corrected, colour by eye only | G2, P1 |
| Record, Play, Enter | word at the top of the pad; Enter in orange | word at the top; Enter orange (were centred, dark) | corrected | P1 |
| dot pad | orange square mark | a dot | ours on purpose | P1 |
| Keys, Fader, Shift places | 0.582 / 0.649 / 0.916 down | same | same | P1 |
| Shift word | Shift | Fine | ours on purpose | - |
| fader slot | 0.0115 wide, 0.710..0.856 | 6 px (was wider), same span | corrected | P1 |
| fader cap | round, cream, radius 0.022 | radius 12, cream (was white, radius 10) | corrected | P1 |
| fader centre line | 0.04 each side | 21 px (was 16) | corrected | P1 |
| lamps | radius about 0.0074 | 3.5 (was 3) | corrected, small difference | P1 |
| lamp places | 0.023 left of the word; record and play lamps at 0.748 / 0.794 | same | same | P1 |
| print: Live bracket, Tempo to BPM rule | present | present | same | G1, P1 |
| print: line between BPM and Metronome | present | missing | added | P1 |
| print: Gain and Swing | a bracket from knob X to Sample with the word in its gap (orange); the same from Y to Timing (dark green) | only the turned words | brackets added | P1 |
| "Group" heading at the first lamp | not on the box | ours | left, our addition | P1 |
| knobs | hat shape | approved by the owner | not touched | - |
| display frame, speaker grille, top strip, name plate extents | - | match the earlier research | same, not measured again | earlier research |
| name on the plate | maker's name | our logo (row TING-LOGO) | ours on purpose | - |
| sockets, rear edge, screws | - | - | not settled: not measured again in this round | - |

## Not settled
- Colour of minus and plus and of the fader cap: by eye from P1 and G2 only; the pixel sampling failed.
- Lamp radius: the difference is half a pixel at our size.
- Sockets, rear edge and screws were not compared again.
- Only one photo was measured. Other photos and videos were not studied.

## Where it is drawn
- `src/components/instruments/hardware/up-rough-ting/upRoughTingKeys.tsx`: `TingKey` (opening and cap),
  `TingFaderCap`. Used by the front and by the desktop draft.
- `UpRoughTingFront.tsx`: sizes, print fields, brackets, rule, word places.
- Pictures: `~/Desktop/DEViLBOX Up Rough Ting front/` (renders of the page's own drawing; "ting" colour and
  the whole front were also seen in Chrome).
