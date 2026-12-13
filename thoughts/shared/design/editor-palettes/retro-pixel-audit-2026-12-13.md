---
date: 2026-12-13
topic: Retro skins - one art pixel, one border rule
status: fix landed; remaining items listed
---

# Retro pixel audit, 2026-12-13

Owner report: "our retro skins use different pixel sizes and i see mixed usage, some
inputs/buttons/labels have borders some have not".

Owner decisions: one art-pixel size per retro skin for text, icons, borders, gaps and control
heights; inputs and buttons carry a border exactly one art pixel wide; plain labels carry none;
one shared rule, no per-editor patch.

## Method

Live page `http://localhost:5174/?quiet`, viewport 1509x878, one song per skin. A DOM probe
counted every visible button, select, text input and label/badge: border widths, and values
(position, width, height, padding, border) that are not a whole multiple of the art pixel.
The art pixel is 1 CSS px inside the zoomed root in every measured look.

## Before / after

| Skin (song) | Buttons bordered/unbordered | Button off-grid values | Inputs bordered | Labels/badges bordered | Icons | Horizontal overflow containers |
|---|---|---|---|---|---|---|
| CheeseCutter (abaddon-trouble.ct) | 73/71 -> 146/0 | 50 -> 50 | 3 of 6 -> 6 of 6 | 1 -> 0 | 16x16 | 3 -> same 3 (one grew 520 -> 526 px of content in 415) |
| AHX (aces_high.ahx) | 120/14 -> 135/0 | 38 -> 37 | 0 of 3 -> 3 of 3 | 1 -> 0 | 16x16 | 2 -> same 2 |
| JamCracker (freehand-spreadtro.jam) | 57/56 -> 113/0 | 52 -> 51 | 0 of 3 -> 3 of 3 | 1 -> 0 | 16x16 | 1 -> same 1 |
| GoatTracker Ultra ($3jammar-akhbar.sng) | 136/21 -> 166/0 | 25 -> 33 (9 more controls visible in the after run) | 0 of 3 -> 7 of 7 | 1 -> 0 | 16x16 | 1 -> 0 |
| Hively (hexplosion.hvl) | 120/14 -> 135/0 | 92 -> 34 (90 two-pixel borders gone) | 0 of 3 -> 3 of 3 | 1 -> 0 | 16x16 | 2 -> same 2 |
| SID Factory II (Driver 11 Test - Filter.sf2) | 93/23 -> 116/0 | 83 -> 23 (82 two-pixel borders gone) | 0 of 3 -> 3 of 3 | 1 -> 0 | 16x16 | 2 -> same 2 |
| ProTracker 2.3 (break the box.mod) | 41/82 -> 41/82 (its bevel frame is the border; rule not applied) | 30 -> 28 | 0 of 4 -> 0 of 4 (bevel frame) | 1 -> 0 | 12, 14, 10, 16, 9, 11 px mixed -> 16x16 (75) | 0 -> 0 |

The document itself never scrolls horizontally (1509 of 1509) before or after. No new
overflowing container appeared; the ones listed existed before the change.

Text: 8px/8px in the C64 looks, 16px/16px in the Topaz looks, 8px/12px in ProTracker 2.3
(plus one PT2Big 16px/24px headline) - unchanged, already one size per look.

## What changed (shared layer only)

- `src/stores/cardLooks.ts`: every card with a bitmap face gets `pixelGrid` (was PETSCII and
  Topaz only). Press Start 2P, VGA, Atari ST, ZX, MSX, PC-98 and the other platform faces now
  sit on the same virtual-pixel grid, row height = cell, no 2x large face.
- `src/styles/card-look.css`:
  - one-pixel solid border on every button, select and text input in a `pixelGrid` look
    (the `buttonFace` two-pixel border and the unbordered ghost buttons both end here);
  - border 0 on labels and badges, in `pixelGrid` and in ProTracker 2.3;
  - badges (instrument type, loaded-format chip): padding 2px 4px, regular weight;
  - spinner arrow pair: no gap, one shared border line;
  - lucide icons pinned to 16x16 in ProTracker 2.3 too.
- `src/components/layout/ActiveTabSongInfo.tsx`: the loaded-format chip carries
  `data-ui="badge"` so the label rule reaches it.

## Owner screenshot findings (ProTracker 2.3 look, break the box.mod)

1. "SAMPLER" is the instrument-type badge, a label, not a tab. Same 8 px face as the buttons;
   it looked smaller and lighter because of `font-bold` on a bitmap face plus a 1 px border on
   a dark fill. Now: no border, weight 400, padding 2px 4px, 64x16.
2. "PROTRACKER MOD" chip: had a 1 px accent border and padding 0 4px (122x14). Now a badge:
   no border, padding 2px 4px, 120x16. Kept as a borderless label (owner decision 2) instead
   of a bordered control.
3. Glyph after "BY SPOT": not located in the DOM (the author span is exactly "by Spot", no
   icon sibling in the tab button). Likely a pixel icon scaled to 9-12 px before the 16x16
   pin; unverified. "#01 SPOT / UP ROUGH": computed style now shows no text-shadow, no
   filter, whole-pixel position on both the selected and the unselected row; the blur was
   not reproduced. Unverified by eye.

## Remaining off-grid (not fixed)

- Fractional flex positions of buttons (14 to 47 per skin): centred or `flex: 1` children
  land on half pixels. Needs a layout pass per container, not a border rule.
- Spinner arrow heights (18 to 20 per skin): two `flex: 1` arrows in an odd-height box.
- Select widths (3 per Topaz look), text input width/position (CheeseCutter 3, GoatTracker 4).
- Device looks (Game Boy and the other cases) scale their own screen and are not on `pixelGrid`.
- Platform cards newly on the grid (Press Start 2P, VGA, Atari ST, ZX, MSX ...) were not
  measured live.
- A button with a transparent border colour has a one-pixel border that does not show.
