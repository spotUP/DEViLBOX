# Rebuild batch 3 — measured pattern-view colours (14 PC tracker cards)

Date: 2026-12-07. Agent: REBUILD-BATCH-3. `index.html` not edited.

Method: no vendored editor source exists in `third-party/` for any of the 14 (directory list and name grep checked; T0AST and EasyTrax have only parsers/replayers in `src/lib/import/formats/`). No earlier shots in `shots/`. Public screenshots were downloaded and sampled by script (python3.11 + PIL, exact pixel counts, 8x8 text-cell map for the 669 shot). No image was read by eye. Sources that failed: woolyss.com (410), mirsoft.info (unreachable), demozoo.org pages and API (Cloudflare 403; only `media.demozoo.org` direct files work), Wikimedia Commons API (false positives, then rate block), web search (no usable hits), Pouet search (hits only for Farandole, Real Tracker 2, Buzzic). YouTube thumbnails were sampled for five editors; all are JPEG and most are camera photos or pillarboxed frames, so they give observations only, never key values.

| Editor | Source | Confidence | Pattern keys measured |
|---|---|---|---|
| Composer 669 | shot (PNG, 640x400 text mode, exact) | medium-high | chrome, chromeText, bg, alt, beat, note, ins/vol/fx (empty-cell colour), num, numBeat, numBg, head, headText |
| MultiTracker | none found | NOT MEASURED | - |
| Farandole Composer | Pouet shot, resampled gradient screen | NOT MEASURED | - |
| PolyTracker | none found | NOT MEASURED | - |
| Ultra Tracker | YouTube thumbnails only | NOT MEASURED | - |
| Imago Orpheus | YouTube thumbnail only | NOT MEASURED | - |
| DigiTrakker | YouTube thumbnail only | NOT MEASURED (observation) | - |
| Real Tracker | Pouet shot, downscaled 384x288 | low | chrome, bg, bevel |
| Disorder Tracker 2 | none found | NOT MEASURED | - |
| FM Tracker | YouTube thumbnail (camera photo) | NOT MEASURED | - |
| Buzzic | Pouet shots (PNG, exact, Windows classic) | medium (chrome), low (pattern roles) | chrome, chromeText, bg, note, bevel, btnBg |
| AXS | YouTube thumbnail, product identity unsure | NOT MEASURED | - |
| T0AST | none found | NOT MEASURED | - |
| EasyTrax | none found | NOT MEASURED | - |

---

## Composer 669 — confidence medium-high

Source: `shots/composer-669.png` (http://media.demozoo.org/screens/o/0e/c6/0904.58842.png, linked from the Battle of the Bits lyceum page for Composer 669). 640x400 palette PNG, 80x50 text mode with 8x8 cells, colours exact. The values match the DOSBox VGA DAC expansion `(v<<2)|(v>>4)` (for example DAC 7,14,21 gives #1c3855), so the editor reprograms the palette; these are not the stock 16 text colours.

Measured:
- Title bar (y 0-7) and bottom status bar (y 392-399): background #2c5986, text #00d3ff.
- Frame, channel separators, borders: #1c3855 (25% of the image).
- Channel header row (y 120-127): background #007d75, text #00c7be.
- Pattern area (y 128-383, 8 px rows): background #000000; every 4th row band #283441.
- Row-number column (x 8-23): text #007d75 on #000000.
- Empty-cell text #698a9a; entered note text #82bedf.
- Upper panel (y 16-111): black fields, text #698a9a, bright text #82bedf, labels #007d75.
- A 3-cell column at x 32-55 beside the row numbers has background #410082 (purple, role not identified). Purple tints #5100a2 / #6100c3 / #8200ff / #490092 appear in a few cells (y 136 in channel 3, y 104): probably cursor or highlight, not confirmed.

```js
chrome:'#1c3855', chromeText:'#00d3ff', labelText:'#007d75',
bg:'#000000', alt:'#000000', beat:'#283441',
note:'#82bedf', ins:'#698a9a', vol:'#698a9a', fx:'#698a9a',
num:'#007d75', numBeat:'#007d75', numBg:'#000000',
head:'#007d75', headText:'#00c7be',
why:'Measured from a 640x400 text-mode capture: black pattern with a slate band every 4th row, teal row numbers and header, navy frame, cyan title text on a blue bar.'
```

Mapping notes: `chromeText` #00d3ff sits on the #2c5986 bars, not on the #1c3855 frame; if the card draws chrome text on `chrome`, consider `chrome:'#2c5986'` instead. `ins`/`vol`/`fx` carry the empty-cell colour because the shot has too few entered cells to separate per-column data colours. `labelText` is the upper-panel label colour.

Not measured: cur, curText (purple candidates #410082 / #8200ff only), scope, sideBg, sideText, bevel, btnBg, btnBorder.

---

## MultiTracker — NOT MEASURED

Tried: `third-party/` (no source), `shots/`, BotB lyceum, Pouet search, Demozoo (blocked), Commons API, web search, YouTube search. No screenshot found.

```js
why:'NOT MEASURED: no source or screenshot of MultiTracker Module Editor found; current card values remain estimates.'
```

Not measured: all keys.

---

## Farandole Composer — NOT MEASURED

Tried: Pouet prod 68021 shot (https://content.pouet.net/files/screenshots/00068/00068021.png, 320x240). Black 37% plus many resampled purple shades (#3a026e, #260c55, #3f027a), blues (#2a4280, #0f8cd2) and teal #023542. The image is a resampled gradient screen; it may be the prod and not the composer, and no role (pattern, header, cursor) can be assigned by script. Not saved to `shots/`.

```js
why:'NOT MEASURED: the only shot found is a resampled gradient screen with no assignable pattern roles; black background is probable but unconfirmed.'
```

Not measured: all keys.

---

## PolyTracker — NOT MEASURED

Tried: same list as MultiTracker. No screenshot found.

```js
why:'NOT MEASURED: no source or screenshot of PolyTracker found; current card values remain estimates.'
```

Not measured: all keys.

---

## Ultra Tracker — NOT MEASURED

Tried: YouTube thumbnails of videos 6xOm7z9Zf4U and oarsQbDgOiI (JPEG 1280x720). First is 83% black with scattered grey text and small blue/green/red areas; second is a camera photo (grey gradients). No pattern-view roles assignable. Not saved.

```js
why:'NOT MEASURED: only video thumbnails found (one mostly black frame, one camera photo); no pattern roles assignable.'
```

Not measured: all keys.

---

## Imago Orpheus — NOT MEASURED

Tried: YouTube thumbnail of uIfTilhSgvs (JPEG 1280x720). Near-black navy shades (#04040c to #04142c, about 45%) and a bright blue #0474ec to #047cf4 (about 15%, upper third). Many neighbouring shades point to a gradient or photo; roles not assignable. Not saved.

```js
why:'NOT MEASURED: only a video thumbnail found; it shows near-black navy with bright blue (#0474ec range) panels, roles unconfirmed.'
```

Not measured: all keys.

---

## DigiTrakker — NOT MEASURED (observation only)

Tried: YouTube thumbnail of ZHLqZtiiufs (JPEG 1280x720, about 24% black pillarbox). Flat areas: dark purple #261d3c (17% of the frame, dominant in bands y 360-420 and y 540-660), grey-green #598876 (upper half, about 14%), pale teal #96beb6 (y 420-540 band). The flatness suggests a real capture, and #261d3c is a candidate pattern background with #96beb6 text and #598876 chrome, but JPEG (+-4 per channel) and no cell map, so no key is given. Not saved.

```js
why:'NOT MEASURED: one video thumbnail suggests a dark purple (#261d3c) field with grey-green (#598876) panels and pale teal (#96beb6) text; roles unconfirmed.'
```

Not measured: all keys. Eye check candidate: a clean capture of this video would settle bg / chrome / note.

---

## Real Tracker — confidence low

Source: `shots/real-tracker-2-pouet.png` (https://content.pouet.net/files/screenshots/00069/00069240.png, Pouet prod 69240 "Real Tracker 2", 384x288 downscaled RGB; text colours are blurred).

Measured:
- #000000 38%: pattern area (y 100-260).
- #a8a8a8 14.6%: panels (y 8-100, y 176-190, y 264-279). Stock VGA light grey.
- #00a8a8: title bar (y 0-8) and a band at y 48-63. Stock VGA cyan.
- #00007c 12.7%: right strip and bottom band; probably the surrounding border, not a UI colour.
- #545454 thin lines inside pattern rows (separators); light edge #dadada, dark edge #545454 on panels (blurred).

```js
chrome:'#a8a8a8', bg:'#000000', alt:'#000000',
head:'#00a8a8',
bevel:['#dadada','#545454'],
why:'Measured from a downscaled capture: black pattern area under VGA light-grey panels with a cyan title bar; text colours are too blurred to sample.'
```

Mapping notes: `head` is the title-bar colour, not a confirmed channel-header row. `bevel` light value #dadada is a blur of white on grey; true value is probably #fcfcfc or #ffffff.

Not measured: chromeText, labelText, beat, cur, curText, note, ins, vol, fx, num, numBeat, numBg, headText, scope, sideBg, sideText, btnBg, btnBorder.

---

## Disorder Tracker 2 — NOT MEASURED

Tried: same list as MultiTracker. No screenshot found.

```js
why:'NOT MEASURED: no source or screenshot of Disorder Tracker 2 found; current card values remain estimates.'
```

Not measured: all keys.

---

## FM Tracker — NOT MEASURED

Tried: YouTube thumbnail of GYqJktKd8xw (JPEG). Camera photo of a monitor: only grey-violet gradients (#24242c to #545464). Not usable. Not saved.

```js
why:'NOT MEASURED: the only image found is a camera photo of a monitor; no colour can be sampled.'
```

Not measured: all keys.

---

## Buzzic — confidence medium (chrome), low (pattern roles)

Source: `shots/buzzic-pouet.png` (https://content.pouet.net/files/screenshots/00048/00048898.png, Pouet prod 48898, 400x290) and `shots/buzzic-2-pouet.png` (https://content.pouet.net/files/screenshots/00054/00054407.png, Pouet prod 54407 "Buzzic 2", 388x294). Both are PNG with exact Windows classic-theme colours. The current card is an OpenMPT estimate; the real tool is a Windows classic dialog application.

Measured (Buzzic 1): #d4d0c8 70% (dialog face), #ffffff 16% (fields and bevel light), #000000 5% (text), #808080 and #404040 (bevel shadows), title bar gradient from #0a246a, single lines #008000 and #ff0000 (role not identified).

Measured (Buzzic 2): #ffffff 47% (grid background), #d4d0c8 23.5% (face), pastel cell bands inside the grid starting at x 25: #e6fff0 (9.3%, y 22-188), #e6f0ff (4.8%, y 103-229), #fffff0 (2.2%, y 155-277), #fff0ff (small, y 278-287); text #000000; selection #0a246a (274 px, inside the grid area).

```js
chrome:'#d4d0c8', chromeText:'#000000',
bg:'#ffffff', note:'#000000',
bevel:['#ffffff','#808080'], btnBg:'#d4d0c8', btnBorder:'#404040',
why:'Measured from two exact captures: a Windows classic dialog tool with a white grid, black text and pastel row tints, not an OpenMPT-style dark pattern view.'
```

Mapping notes: the pastel bands (#e6fff0 green tint, #e6f0ff blue tint, #fffff0 yellow tint, #fff0ff pink tint) colour groups of grid rows; whether they mark instrument, track or beat is not identified, so `alt` and `beat` are left out. `cur` is probably #0a246a with white text (Windows selection), not confirmed in the grid.

Not measured: labelText, alt, beat, cur, curText, ins, vol, fx, num, numBeat, numBg, head, headText, scope, sideBg, sideText.

---

## AXS — NOT MEASURED

Tried: YouTube thumbnail of DyZD3MkmoRQ ("AXS202 Synthesizer", may be a different product). JPEG, dark greys with a teal-blue #044464 field and white text bands; looks like a composed thumbnail. Not usable. Not saved.

```js
why:'NOT MEASURED: no confirmed screenshot of the AXS tracker found; one thumbnail of a possibly different AXS product was rejected.'
```

Not measured: all keys.

---

## T0AST — NOT MEASURED

Tried: repository has only `src/lib/import/formats/T0astParser.ts` (clean-room replayer, no editor UI source); no screenshot found by the searches above.

```js
why:'NOT MEASURED: no editor source or screenshot of The 0ok Amazing Synth Tracker found; current card values remain estimates.'
```

Not measured: all keys.

---

## EasyTrax — NOT MEASURED

Tried: repository has only `src/lib/import/formats/easyTraxLayout.ts` (playback via libopenmpt, no editor UI source); no screenshot found by the searches above.

```js
why:'NOT MEASURED: no editor source or screenshot of EasyTrax found; the card stays a Furnace-based estimate.'
```

Not measured: all keys.
