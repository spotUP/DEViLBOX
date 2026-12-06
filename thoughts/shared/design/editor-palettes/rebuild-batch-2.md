# Editor palette rebuild, batch 2

Measured or source-cited colours for ten cards in `index.html`. Only keys with a source are listed;
a key that is missing here has no evidence and must not be invented. Shots were sampled with PIL
(dominant colour bucket per region), not eyeballed.

Summary: 3 from editor source code, 3 from screenshots, 4 with no source.

## MONOTONE

- Source: https://github.com/MobyGamer/MONOTONE/blob/master/MTSRC/MT_EDIT.PAS lines 635-640
  (`normalRowCol=(black shl 4)+green; currentRowCol=(lightgray shl 4)+black; currentCellCol=(blue shl 4)+yellow;
  activeFrameCol=(black shl 4)+White; passiveFrameCol=(black shl 4)+LightGray`). Cross-checked against `shots/monotone.jpg`.
- Keys:
```js
chrome:'#000000',chromeText:'#FFFFFF', labelText:'#AAAAAA', rawBlack:true, flat:true,
sideBg:'#000000', sideText:'#00AA00',
bg:'#000000',alt:'#000000',beat:'#000000', cur:'#AAAAAA',curText:'#000000',
note:'#00AA00',ins:'#00AA00',vol:'#00AA00',fx:'#00AA00',num:'#00AA00',numBeat:'#00AA00',
head:'#000000',headText:'#FFFFFF',
```
- why: `'MT_EDIT.PAS:635-640 text attributes in the standard 16-colour text palette: green on black rows, light grey current row, white active frame.'`
- Notes: the source has no row tinting, so `alt` and `beat` equal `bg` (the current card tints them green: wrong).
  The cell under the cursor is blue `#0000AA` with yellow `#FFFF55` text; the card format has no key for it.
  The inactive panel frame is light grey `#AAAAAA` (used for `labelText`).
- Confidence: high.

## Sawteeth

- Source: https://github.com/pulkomandy/Sawteeth
  - `Source/stTrackerEntry.h:10-11`: `ST_HIGH_COLOR = {0,0,0,255}`, `ST_LOW_COLOR = {216,216,216,255}`
  - `Source/stTrackerEntry.cpp:340-341` (also 362, 379, 395): focused field `SetLowColor(50,60,220); SetHighColor(255,255,255)`
  - `Source/stChannelView.cpp:17-18`: channel strips `222 - (channel & 1) * 10`, so `#dedede` and `#d4d4d4`
  - `Source/stSeqView.cpp:17`: `SetViewColor(168,168,168)`; `stSeqView.cpp:243`: highlight `SetHighColor(255,200,40,128)`
- Keys:
```js
bg:'#d8d8d8',alt:'#d8d8d8', cur:'#323cdc',curText:'#ffffff',
note:'#000000',ins:'#000000',vol:'#000000',fx:'#000000',num:'#000000',numBeat:'#000000',
sideBg:'#a8a8a8', sideText:'#000000', flat:true,
```
- why: `'stTrackerEntry.h:10-11 black text on grey 216; stTrackerEntry.cpp:340 focused field blue 50,60,220 with white text; stSeqView.cpp:17 grey 168.'`
- Notes: channel strips alternate `#dedede` / `#d4d4d4` (per channel, not per row). The sequence view highlight is
  `#ffc828` at 50 percent alpha. Window chrome, buttons and headers are native BeOS/Haiku controls and are not
  defined in this source: no `chrome`, `head`, `beat`, `bevel` or `btn*` values. No screenshot found.
- Confidence: high for the listed keys.

## Velvet Studio

- Source: https://github.com/Patosc/VelvetStudio/blob/HEAD/Code/COLORS.ASM lines 8-16, table `ColorSetupen`
  (default preset, 6-bit colour values, converted with v*255/63):
  Background 0,0,0; Button 29,27,27; Surface 22,25,22; Font on background 57,57,57; Font on surface 59,61,59;
  Peg in sample editor 50,49,33; Mouse 59,59,59; Bars in pattern 40,40,40.
- Keys:
```js
chrome:'#596559',chromeText:'#eff7ef', btnBg:'#756d6d', rawBlack:true,
bg:'#000000', cur:'#a2a2a2',
note:'#e7e7e7',ins:'#e7e7e7',vol:'#e7e7e7',fx:'#e7e7e7',num:'#e7e7e7',numBeat:'#e7e7e7',
head:'#596559',headText:'#eff7ef',
```
- why: `'COLORS.ASM:8-16 default colour setup: black background, surface 22,25,22, button 29,27,27, font 57,57,57, pattern bars 40,40,40 (6-bit values).'`
- Notes: the colour values are exact; the mapping of table rows to card keys is a reading of the row comments
  ("Surface" = chrome and header, "Bars in patt." = cursor bar). Each row has a 4th "shade" byte whose meaning is
  not verified, so no `bevel`, `alt`, `beat` or `curText` values. Other presets follow at lines 24-75. No screenshot found.
- Confidence: medium (values high, role mapping unverified).

## BeRoTracker

- Source: https://static.kvraudio.com/i/b/berotracker.gif, saved as `shots/berotracker.gif` (800x576, GIF, exact
  palette colours, Windows classic theme, pattern view visible).
- Keys:
```js
chrome:'#d4d0c8',chromeText:'#000000', btnBg:'#d4d0c8', bevel:['#ffffff','#808080'],
bg:'#1e2c44',alt:'#1e2c44',beat:'#476074', cur:'#b9ccd7',curText:'#1e2c44',
note:'#d2f3f7',ins:'#d2f3f7',vol:'#d2f3f7',fx:'#d2f3f7',num:'#d2f3f7',numBeat:'#d2f3f7',numBg:'#1e2c44',
head:'#1e2c44',headText:'#d2f3f7',
```
- why: `'Sampled from shots/berotracker.gif (KVR listing): navy rows 1e2c44, every 4th row 476074, current row b9ccd7, one text colour d2f3f7.'`
- Notes: empty-cell dots are `#384758`, cell separators `#4e5963`. Order list: white cells, current `#000080`,
  first entry `#800000`, both with white text. `chrome` and `btnBg` are measured; the `bevel` pair is the standard
  Windows classic 3D pair, not sampled.
- Confidence: high for the pattern view, medium for bevel.

## TCB Tracker

- Source: `shots/tcb-tracker.jpg` (existing shot, video frame from YouTube cybwrk1DZaE, 800x450 JPEG).
- Keys:
```js
chrome:'#82433d',chromeText:'#a86868', btnBg:'#82433c', bevel:['#a2635c','#682923'], rawBlack:true,
bg:'#000000',alt:'#000000',beat:'#000000', cur:'#a56664',curText:'#000000',
note:'#956768',ins:'#956768',vol:'#956768',fx:'#956768',num:'#956768',numBeat:'#956768',
head:'#82433d',headText:'#a86868',
```
- why: `'Sampled from shots/tcb-tracker.jpg (video frame): chrome 82433d, button light edge a2635c, dark 682923, pattern text 956768 on black.'`
- Notes: pattern cell background measured `#060100`, taken as black. No row tinting is visible, so `alt` and `beat`
  equal `bg` (the current card tints them). The frame is a blurred, compressed video capture: hues are approximate.
  `chromeText`, `curText` and `headText` are kept from the current card, not re-measured.
- Confidence: low to medium.

## NerdTracker II

- Source: `shots/nerdtracker-ii.jpg` (existing shot, video frame from YouTube q6lZcxr2xeA, 490x480 JPEG).
- Keys:
```js
chrome:'#bababa',chromeText:'#777777', rawBlack:true, flat:true,
sideBg:'#01047b', sideText:'#dae4fe',
bg:'#000000',alt:'#000000',beat:'#000000', cur:'#780a03',
head:'#bababa',headText:'#777777',
```
- why: `'Sampled from shots/nerdtracker-ii.jpg (video frame): light grey bars bababa, black pattern, dark red cursor row 780a03, blue side panel 01047b.'`
- Notes: the current card has black chrome and header; the shot shows light grey `#bababa` bars and a blue
  instrument panel `#01047b` (values in it are cyan `#88c5c8`). Some pattern columns carry a dark blue tint
  `#030215` to `#050326`. Note, instrument and effect text colours could not be measured (small text, JPEG blur):
  no `note`, `ins`, `vol`, `fx`, `num`, `curText` values. Keep or drop the current card's green as a known unknown.
- Confidence: medium for the listed keys.

## Digital Symphony

no source. No vendored editor source (only the OpenMPT loader `Load_dsym`), no pattern-view screenshot found
(computinghistory.org.uk has catalogue pages only).

## Digital Tracker

no source. No vendored editor source (only the OpenMPT loader `Load_dtm`), no screenshot of the Atari Falcon
editor found.

## JayTrax

no source. jaytrax.com has no images, the Wayback Machine has no capture with a screenshot.

## TFM Music Maker

no source. The author's site no longer hosts it; no screenshot on Battle of the Bits, the gendev forum threads,
chipmusic.org or Wayback.
