# Cursor proof 3: MultiTracker, Farandole Composer, PolyTracker, DigiTrakker, FM Tracker, Digital Tracker, JayTrax

Date: 2026-12-07. Agent a75e42ac. Findings only; index.html not edited.

Result: no cursor colour is proven for any of the seven. No tracker source code or
faithful clone was found. Every available screenshot was cell-analysed; none shows a
cell that can be identified as the edit cursor. The current cur/curText values stay
guesses and must keep that label.

## Method

- Screenshot lists: WebFetch on `https://demozoo.org/productions/<id>/screenshots/`,
  originals downloaded from `https://media.demozoo.org/screens/o/...` (lossless PNG).
- Per text cell (8x8, 9x8 or 9x16): background = most common colour, foreground = second.
  Every (background, foreground) pair counted, with the rows and columns where it occurs.
- A cursor candidate = a pair that occurs in one cell or one short run, inside the
  pattern area, and not on a repeating period. Pairs that repeat every N rows are beat
  highlights; pairs in the first row above the pattern are headers.
- Images were not viewed, only counted.

## Table

| Tracker | Current cur / curText | Proven cur / curText | Source | Method and finding |
|---|---|---|---|---|
| MultiTracker | #0055aa / #ffffff | no proof | Demozoo 111816, one shot (`shots/multitracker-demozoo.png`, 640x400, 8x8 cells) | #0055aa solid bar is at cell row 2, columns 2-25: top panel, not the pattern. Row 23 (#00aaff / #000055 bar) is the channel header directly above the first pattern row (24). Rows 27, 31, ... are beat rows (inverse colours every 4 rows). #ffffff bg / #000055 text occurs at 33:3 and 43:3 (row-number column, two places, so not a unique cursor). #0055aa bg / #000000 occurs at column 60 on every second row (periodic). No unique cursor cell. |
| Farandole Composer | #28417d / #00b2ff | no proof | Demozoo 167265, one shot (`shots/farandole-composer-demozoo.png`, 720x400, 9x8 cells) | #28417d bg occurs only on row 47 (bottom status bar, black and #00b2ff text) and row 6 columns 3-57 (top panel selection, black text). Row 10 #454575 = channel header. Pattern rows hold only black and #281059 bands. No cursor cell in the pattern. Current value is a top-panel / status-bar colour. |
| PolyTracker | #515151 / #ffffff | no proof | Demozoo 335963, one shot (`shots/polytracker-demozoo.png`, 720x480, 9x8 cells) | #515151 bg / #c2c2c2 text repeats every 4 rows (30, 34, ... 54): beat rows, not the cursor. Row 26 (#828282 and #c2c2c2 bg, white 3-cell block with black arrow glyphs at columns 11-13) sits directly under the frame line and above the first pattern row: header row with channel markers. No unique cell in the pattern rows. |
| DigiTrakker | #cbcbcb / #000000 | no proof | Demozoo 111703, shots 58811, 58813, 58814, 58820, 58822 (plus local `shots/digitrakker*-demozoo.png`), 8x8 cells | #ffffff = 89 pixels in every shot: mouse pointer. #8eae9a rows repeat every 12 cell rows: beat highlight. Solid #cbcbcb cells sit on the bottom row of a pane at several channels at once: not unique. #719679 bg / #000000 text occurs in a panel list and periodically in the pattern (every 3 rows at two columns): not unique. |
| FM Tracker | #003d7d / #ffffff | no proof | Demozoo 400337, shots 394051, 394052 (= local shot), 394053, 9x16 cells | 394052: only #003d7d frame, black, #7d7d7d and #ffffff text on black, red title; no inverse cell anywhere. 394051: other screen (level meters); no inverse cell. 394053: 256-colour intro picture. #003d7d is the frame colour, never a cell background behind text. |
| Digital Tracker | #416161 / #c3c3c3 | no proof | Demozoo 140162, shots 88486 and 88487 (= local shot) | Graphical (Atari Falcon, anti-aliased greys). 88486 (690x566): no colour pair limited to one cell or one short run inside the pattern; #d3e3e3 bg / #304151 text block at rows 29-34 columns 41-62 is a panel, not a cell cursor. Proportional layout makes the 8x8 cell count weak here. |
| JayTrax | #0000cc / #ffffff | no proof | Demozoo 196902, one shot (`shots/jaytrax-demozoo.png`, 618x603, 575 colours) | Only one shot exists, lossy/anti-aliased. Earlier finding stands: #0000cc fills about 17 rows (block or active length), not a single-cell cursor. No second shot and no editor source found to separate cursor from block. |

## Not found

- Source code: none for any of the seven (one search for Farandole Composer returned
  nothing useful; the public JayTrax code is a replayer, not the editor).
- Demozoo has one shot each for MultiTracker, Farandole Composer, PolyTracker and JayTrax,
  so a second frame to compare the cursor position against does not exist there.

## Way to real proof

Run the programs: DOSBox for MultiTracker, Farandole Composer, PolyTracker, DigiTrakker
(files.scene.org digitr32.zip) and FM Tracker; Hatari for Digital Tracker; Windows for
JayTrax. Take two shots with the cursor on different cells and diff them.

## Scratch

`/private/tmp/claude-501/s/588691753991/scratchpad/cp3/` 224 KB (10 PNG), left in place (under 10 MB).
