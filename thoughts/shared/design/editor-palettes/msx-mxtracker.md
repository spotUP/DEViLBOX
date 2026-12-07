# MSX card: colours measured from MXTracker

Date: 2026-12-07. Owner order: "use this as the msx ref instead: https://shrek128.itch.io/mxtracker-zx-spectrum-next".

Source: 7 screenshots from the itch.io page (640x512 PNG, 80x32 tilemap of 8x16 cells; shot 7 is a duplicate of shot 1).
The page and every shot show the ZX Spectrum Next build only. There is no MSX version of MXTracker on the page;
the card stays named MSX with font 'msx' and the MSX logo, by owner order.

Method: PIL pixel counts. Whole-image histogram for all 7 shots, then per character cell (8x16) the most common
colour (background) and second most common (text) for shot 1 (main pattern screen). Shot 1 saved as
`shots/platform-msx.png` (replaces the 556-byte placeholder).

## Measured (shot 1, cell rows/columns are 0-based character cells)

| Key | Hex | Where measured |
|-----|-----|----------------|
| bg, sideBg | #000024 | most common colour in every shot (206166 px in shot 1) |
| alt | #000024 | no alternate row band exists; equals bg |
| beat | #000049 | full-width band on every 4th pattern row (rows 17, 21, 29) |
| numBeat | #dbdbff | all text on those beat rows |
| cur | #006d24 | full-width green bar, pattern row 23; also selected instrument in the list (row 7, cols 56-79) |
| curText | #ffffff | text on the green bar |
| note | #49dbff | note columns of chip 1 (cols 3-5, 18-20, 27-29), drawn on a #002449 lane |
| ins, vol | #ffffff | filled digits in all parameter columns (cols 7-10, 12-16, 22-25 ...); empty cells are #49496d |
| num | #b6b6db | row numbers, cols 0-1 |
| head, chrome | #244992 | top menu bar, row 0, full width |
| headText, chromeText | #ffffff | menu bar text |
| sideText | #b6b6db | order list / instrument list text (rows 6-12) |

## Guessed or borrowed (colour is real, mapping to the key is a choice)

| Key | Hex | Reason |
|-----|-----|--------|
| fx | #ffdb49 | MXTracker draws effect digits white like ins/vol. Yellow is the note colour of the second AY chip lanes (cols 36-38, 45-47, 54-56, on #494900); borrowed so the card keeps an accent |
| btnBg | #496ddb | selected-field highlight (row 4 cols 1-10, order-list cursor row 9), white text |
| btnText | #ffffff | text on that highlight |
| btnBorder | #496d92 | divider line colour (rows 3 and 13, column 37 and 55 rules) |
| scope | #24ff49 | green title text, row 1 cols 1-5 |

## Seen but not used

- #24246d: second full-width bar, pattern row 25, white text (role unknown: play position or block mark).
- #920000: one-cell edit cursor inside the order list (row 9 col 22).
- #242449 with #ffff6d text: value fields (row 4).
- #49496d: dim labels and empty-cell dots on bg. Not used as labelText: that key colours labels on the chrome bar (#244992), where the shot has white text.
- #002449 / #494900: note-lane background tints for chip 1 / chip 2. No card key for a per-column lane tint.
- Keys left out: numBg, bevel, btnBevel (UI is flat, no bevels).

## Side change outside the card

`index.html` reference-caption regex `/^platform-(msx|atari-2600|...)` marked platform-msx as "weak: tiny or game
screen"; `msx|` removed because the file is now a real tracker screen.
