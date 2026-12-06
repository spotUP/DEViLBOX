# Rebuild batch 4 — second source hunt for the unmeasured PC cards + Scream Tracker 2

Date: 2026-12-07. Agent a1d7e15d. Ledger row: PALETTE-SOURCES-UNMEASURED.

Source route that worked: Demozoo. `demozoo.org` pages answer 403 to curl but load through a
normal page fetch; `https://demozoo.org/productions/<id>/screenshots/` lists every shot of a
production, and the originals under `https://media.demozoo.org/screens/o/...png` download with curl.
The originals are emulator captures with exact palettes (5 to 16 colours), so hex values below are
exact pixel values unless a block says otherwise. No source-code palette tables were found for any
of these editors (all closed source). No executables or archives were downloaded.

Measured with `/opt/homebrew/bin/python3.11` + PIL: whole-image histogram (percent of all pixels)
plus a per-16-pixel-band histogram for the pattern shots. Role mapping (which colour is which key)
is by band position and by eye from a contact sheet; where a role is a guess the block says so.

| Editor | Source | Confidence | Pattern keys measured |
|---|---|---|---|
| Scream Tracker 2 | Demozoo 133068, 2 shots (pattern + order list) | high | bg, beat, cur, curText, note, head, headText, chrome |
| MultiTracker | Demozoo 111816, 1 shot (pattern visible) | high (palette), medium (roles) | bg, alt, cur, note, fx, num, head |
| Farandole Composer | Demozoo 167265, 1 shot (pattern visible) | high (palette), medium (roles) | bg, beat, cur, note, num, head |
| PolyTracker | Demozoo 335963, 1 shot (pattern visible) | high (palette), medium (roles) | chrome, bg, beat, note, num, bevel |
| Ultra Tracker | Demozoo 112101, 1 shot, resized 533x400 | medium | bg, cur, num, chrome text (pattern empty) |
| Imago Orpheus | Demozoo 371485, 1 shot (pattern visible) | high (palette), medium (roles) | chrome, bg, beat, note, num, bevel |
| DigiTrakker | Demozoo 111703, 2 shots (pattern + instrument editor) | high (palette), medium (roles) | chrome, bg, note, bevel, btnBg |
| Disorder Tracker 2 | Demozoo 124265, 2 shots (pattern + song overview) | high (palette), medium (roles) | bg, alt, beat, cur, note, head |
| FM Tracker | Demozoo 400337 (V1.1, Davey W. Taylor), 1 shot | medium | chrome, bg, note, num |
| Digital Tracker | Demozoo 140162 (Atari Falcon V1.1 demo), 1 shot | high (palette), medium (roles) | chrome, bg, note, bevel |
| JayTrax | Demozoo 196902 (V2.2, Windows), 1 shot | medium | chrome, grid cell, selection |
| TFM Music Maker | — | NOT MEASURED | — |
| Digital Symphony | — | NOT MEASURED | — |
| AXS | — | NOT MEASURED | — |
| T0AST | — | NOT MEASURED | — |
| EasyTrax | — | NOT MEASURED | — |

11 of 16 cards measured.

---

## Scream Tracker 2 — confidence high

Source: `shots/scream-tracker-2-pattern-demozoo.png` (pattern editor, 640x400, 7 colours) and
`shots/scream-tracker-2-demozoo.png` (order list screen, 640x400, 6 colours). Demozoo production
133068 "Scream Tracker V2.2". Standard EGA/VGA text palette, exact.

Measured (pattern shot):
- `#000000` 48.6% — pattern cell background, info panel background
- `#a85400` 28.3% — brown: frame around and between pattern columns, header line background
- `#a80000` 6.8% — red: title bar (top row) and status bar (bottom row)
- `#545454` 6.7% — dark grey: highlighted row background, every 4th row (bands y160, y288, y352)
- `#a8a8a8` 5.8% — grey: all pattern text, header line text, status bar text
- `#00a8a8` 3.2% — cyan: cursor row background (band y224, 55% of band); also info panel text
- `#fcfc54` 0.5% — yellow: title bar text

```js
{ chrome:'#a85400', chromeText:'#a8a8a8', labelText:'#00a8a8',
  bg:'#000000', alt:'#000000', beat:'#545454', cur:'#00a8a8', curText:'#000000',
  note:'#a8a8a8', ins:'#a8a8a8', vol:'#a8a8a8', fx:'#a8a8a8',
  num:'#a8a8a8', numBeat:'#a8a8a8', numBg:'#a85400',
  head:'#a80000', headText:'#fcfc54', sideBg:'#000000', sideText:'#00a8a8',
  why:'Demozoo 133068 pattern shot, exact text-mode palette' }
```

Mapping notes: row numbers sit on the brown frame (numBg brown). The order list screen uses a full
brown field (67.9%) with black number cells. Menu drop-downs in two other shots (82922, 82923) are
blue `#0000a8` with cyan highlight; not copied into shots/.
Not measured: scope (scope screen 82926 shows green dots on black, 320x200, not saved), bevel,
btn* (text-mode program has no buttons).

## MultiTracker — confidence high (palette), medium (roles)

Source: `shots/multitracker-demozoo.png`, Demozoo production 111816 "MultiTracker Module Editor
V1.01 beta", 640x400, 9 colours, exact.

Measured:
- `#000000` 47.3% — pattern background and panel fields
- `#000055` 28.9% — dark navy: panel / alternate column background
- `#00aaff` 7.0% — cyan-blue: note text, sample names
- `#ffffff` 5.3% — track headers ("Track 1..8"), row numbers, cursor text
- `#0000aa` 3.6% — blue: frame / header fill
- `#5500ff` 3.0% — purple: effect column stripes
- `#0055aa` 2.1% — cursor row / title bar
- `#55aaff` 2.1% — light blue text
- `#5555ff` 0.8% — accent text

```js
{ chrome:'#000055', chromeText:'#ffffff', labelText:'#55aaff',
  bg:'#000000', alt:'#000055', beat:'#000055', cur:'#0055aa', curText:'#ffffff',
  note:'#00aaff', ins:'#55aaff', vol:'#55aaff', fx:'#5500ff',
  num:'#ffffff', numBeat:'#ffffff', numBg:'#000055',
  head:'#0000aa', headText:'#ffffff', sideBg:'#000055', sideText:'#00aaff',
  why:'Demozoo 111816, exact 9-colour palette; roles by eye' }
```

Mapping notes: roles were read from the full-size view, not sampled per region. beat is a guess
(no distinct beat band was confirmed).
Not measured: ins/vol split (guess), scope, bevel, btn*.

## Farandole Composer — confidence high (palette), medium (roles)

Source: `shots/farandole-composer-demozoo.png`, Demozoo production 167265 "Farandole Composer
v1.00 r12", 720x400, 11 colours, exact. Replaces the resampled Pouet shot rejected in batch 3.

Measured:
- `#000000` 65.4% — pattern background
- `#281059` 16.7% — dark purple: highlighted row every 4 rows, panel fill
- `#28417d` 5.4% — blue: title bar, status bar, cursor row
- `#39006d` 4.7% — purple panel fill
- `#454575` 2.5% — channel header blocks
- `#2d2455` 2.4% — panel shade
- `#3996df` 1.8% — light blue: row numbers and text
- `#00b2ff` 0.8% — bright cyan: note text, dots
- `#009abe`, `#6100c2`, `#8200ff` — under 0.5% each: accents

```js
{ chrome:'#39006d', chromeText:'#3996df', labelText:'#00b2ff',
  bg:'#000000', alt:'#000000', beat:'#281059', cur:'#28417d', curText:'#00b2ff',
  note:'#00b2ff', ins:'#3996df', vol:'#3996df', fx:'#009abe',
  num:'#3996df', numBeat:'#3996df', numBg:'#000000',
  head:'#454575', headText:'#3996df', sideBg:'#281059', sideText:'#3996df',
  why:'Demozoo 167265, exact 11-colour palette; roles by eye' }
```

Not measured: ins/vol/fx split (guess), curText, scope, bevel, btn*.

## PolyTracker — confidence high (palette), medium (roles)

Source: `shots/polytracker-demozoo.png`, Demozoo production 335963 "Polytracker V2.03", 720x480,
8 colours, exact.

Measured:
- `#000000` 49.9% — pattern background, panel fields; also menu text on grey
- `#c2c2c2` 33.5% — light grey chrome
- `#515151` 7.5% — highlighted row band every 4 rows; dark bevel edge
- `#828282` 5.5% — row numbers, dim text
- `#ffffff` 3.1% — pattern text, light bevel edge
- `#820000` 0.3% — dark red: menu hotkey letters, logo
- `#c24141` — VU bars

```js
{ chrome:'#c2c2c2', chromeText:'#000000', labelText:'#820000',
  bg:'#000000', alt:'#000000', beat:'#515151', cur:'#515151', curText:'#ffffff',
  note:'#ffffff', ins:'#ffffff', vol:'#ffffff', fx:'#ffffff',
  num:'#828282', numBeat:'#828282', numBg:'#000000',
  head:'#c2c2c2', headText:'#000000', scope:'#c24141', sideBg:'#000000', sideText:'#ffffff',
  bevel:['#ffffff','#515151'], btnBg:'#c2c2c2', btnBorder:'#515151', btnText:'#000000',
  why:'Demozoo 335963, exact 8-colour palette; roles by eye' }
```

Not measured: cur (no cursor row identified; set equal to beat as a guess), btnBevel.

## Ultra Tracker — confidence medium

Source: `shots/ultra-tracker-demozoo.png`, Demozoo production 112101 "Ultra Tracker V1.6". The
only shot is resized to 533x400 (255 colours), so values are near the VGA text palette but not
exact: `#0000a9` is `#0000aa`, `#a9a9a9` is `#aaaaaa`, `#a90000` is `#aa0000`.

Measured (dominant values):
- `#000000` 71.1% — background
- `#0000a9` 5.8% — blue: menu buttons, cursor row bar
- `#383859` 4.8% — sample panel fill (blend; true value not known)
- `#a9a9a9` 3.7% — grey text
- `#fefefe` — bright text
- `#f2f22c` — yellow labels and arrows (true value likely `#ffff55`)
- `#a90000` — red panel borders
- `#00aa00` — green row numbers
- `#48f2f2` — cyan headings (true value likely `#55ffff`)

```js
{ chrome:'#000000', chromeText:'#aaaaaa', labelText:'#ffff55',
  bg:'#000000', alt:'#000000', cur:'#0000aa', curText:'#ffffff',
  note:'#aaaaaa', num:'#00aa00', numBeat:'#00aa00', numBg:'#000000',
  head:'#0000aa', headText:'#ffffff', sideBg:'#000000', sideText:'#55ffff',
  btnBg:'#0000aa', btnBorder:'#aa0000', btnText:'#ffffff',
  why:'Demozoo 112101, resized shot snapped to VGA text palette' }
```

Mapping notes: hex in the js block is snapped to the 16-colour VGA text palette, on the assumption
that the program is plain text mode. The pattern in the shot is empty.
Not measured: note/ins/vol/fx colours (no pattern data visible), beat, scope, bevel.

## Imago Orpheus — confidence high (palette), medium (roles)

Source: `shots/imago-orpheus-demozoo.png`, Demozoo production 371485 "Imago Orpheus V1.00",
640x400, 7 colours, exact.

Measured:
- `#000000` 39.9% — pattern background
- `#2c5d7d` 37.9% — steel-blue chrome
- `#282c30` 8.9% — highlighted row band every 4 rows; channel header bar
- `#cfd7df` 4.7% — pattern text, header text
- `#24384d` 3.5% — dark blue: label text on chrome, dark bevel edge
- `#34383c` 2.9% — second dark grey band
- `#458ebe` 2.2% — light blue: light bevel edge, row numbers

```js
{ chrome:'#2c5d7d', chromeText:'#cfd7df', labelText:'#24384d',
  bg:'#000000', alt:'#000000', beat:'#282c30', cur:'#34383c', curText:'#cfd7df',
  note:'#cfd7df', ins:'#cfd7df', vol:'#cfd7df', fx:'#cfd7df',
  num:'#458ebe', numBeat:'#458ebe', numBg:'#000000',
  head:'#282c30', headText:'#cfd7df', sideBg:'#2c5d7d', sideText:'#cfd7df',
  bevel:['#458ebe','#24384d'], btnBg:'#2c5d7d', btnBorder:'#24384d', btnText:'#cfd7df',
  why:'Demozoo 371485, exact 7-colour palette; roles by eye' }
```

Not measured: cur (`#34383c` assigned as a guess), scope, btnBevel.

## DigiTrakker — confidence high (palette), medium (roles)

Source: `shots/digitrakker-pattern-demozoo.png` (pattern editor, 640x480, 9 colours) and
`shots/digitrakker-demozoo.png` (instrument editor, 640x480, 8 colours). Demozoo production 111703
"Digitrakker V3.2". Exact. Note: the program ships several predefined palettes (config screen
58814/58815 lists them); these shots show the default blue one.

Measured (pattern shot):
- `#000000` 56.8% — pattern background (about 80% of each pattern band)
- `#305579` 22.2% — blue chrome
- `#183051` 9.0% — dark blue: dark bevel edge, bottom tab bar fill
- `#557dbe` 5.5% — light blue: light bevel edge
- `#719679` 2.8% — grey-green: pattern text
- `#cbcbcb` 2.1% — light grey: chrome text, tab bar text
- `#f7cb00` 0.9% — yellow: numeric values in the top panels
- `#8eae9a` 0.7% — lighter grey-green: text on a few bands (y128, y320, y416), likely the
  highlighted rows
- `#ffffff` — trace

```js
{ chrome:'#305579', chromeText:'#cbcbcb', labelText:'#f7cb00',
  bg:'#000000', alt:'#000000', beat:'#000000', curText:'#cbcbcb',
  note:'#719679', ins:'#719679', vol:'#719679', fx:'#719679',
  num:'#719679', numBeat:'#8eae9a', numBg:'#000000',
  head:'#305579', headText:'#cbcbcb', sideBg:'#305579', sideText:'#cbcbcb',
  bevel:['#557dbe','#183051'], btnBg:'#305579', btnBorder:'#183051', btnText:'#cbcbcb',
  btnBevel:true,
  why:'Demozoo 111703 pattern + instrument shots, default palette, exact' }
```

Mapping notes: highlighted rows change text colour (`#8eae9a`), not background, as far as the band
histogram shows; this is a reading of percentages, not a confirmed row index.
Not measured: cur (cursor background not isolated), scope.

## Disorder Tracker 2 — confidence high (palette), medium (roles)

Source: `shots/disorder-tracker-2-pattern-demozoo.png` (pattern editor, 1056x688, 10 colours) and
`shots/disorder-tracker-2-demozoo.png` (song overview with dialog, 16 colours). Demozoo production
124265 "Disorder Tracker V2.0 alpha". Exact.

Measured (pattern shot):
- `#000051` 39.0% — navy: screen background and the gaps between pattern columns
- `#000000` 24.4% — pattern cell background on normal rows
- `#004151` 8.9% — dark teal: cell background of one block of columns/rows (y176 to y432), looks
  like a marked block
- `#ffffff` 7.1% — note text; top menu bar fill (band y0 is 83% white with black text)
- `#202061` 7.0% — highlighted row background every 4 rows (bands y112, y176, y240, ...)
- `#00c3c3` 4.5% — cyan: values / effect text
- `#a2a2a2` 3.9% — grey: label and dim text
- `#4151ff` 2.6% — bright blue: channel header band (y48), status bar segments
- `#0000c3` 1.3% — medium blue: status bar, fields
- `#414141` 1.2% — grey row band at y512: current row

```js
{ chrome:'#000051', chromeText:'#a2a2a2', labelText:'#00c3c3',
  bg:'#000000', alt:'#000000', beat:'#202061', cur:'#414141', curText:'#ffffff',
  note:'#ffffff', ins:'#00c3c3', vol:'#a2a2a2', fx:'#00c3c3',
  num:'#a2a2a2', numBeat:'#ffffff', numBg:'#000051',
  head:'#4151ff', headText:'#ffffff', sideBg:'#000051', sideText:'#a2a2a2',
  btnBg:'#0000c3', btnBorder:'#4151ff', btnText:'#ffffff',
  why:'Demozoo 124265 pattern shot, exact 10-colour palette' }
```

Mapping notes: the top menu bar is white with black text (not in the card keys; use head for the
channel header). ins/vol/fx assignment between cyan and grey is a guess. Selection colour:
`#004151` (pattern block), `#4151ff` (list selection in the overview shot).
Not measured: scope, bevel, btnBevel.

## FM Tracker — confidence medium

Source: `shots/fm-tracker-1-1-demozoo.png`, Demozoo production 400337 "FM Tracker V1.1" by Davey
W. Taylor, 720x400, 5 colours, exact. Medium because only one shot exists and it is unconfirmed
that this is the editor the card means. A second Demozoo entry, 96104 "FM Tracker V1.0" by Storm
Masters, is a different program (player screen); its shot was rejected and removed.

Measured:
- `#000000` 52.6% — panel and pattern background
- `#003d7d` 44.2% — blue chrome
- `#7d7d7d` 1.9% — dim text, pattern rows
- `#ffffff` 1.2% — bright text, current row text
- `#ff0000` 0.1% — title text

```js
{ chrome:'#003d7d', chromeText:'#ffffff', labelText:'#ff0000',
  bg:'#000000', alt:'#000000', curText:'#ffffff',
  note:'#7d7d7d', ins:'#7d7d7d', vol:'#7d7d7d', fx:'#7d7d7d',
  num:'#7d7d7d', numBeat:'#7d7d7d', numBg:'#000000',
  head:'#003d7d', headText:'#ffffff', sideBg:'#000000', sideText:'#7d7d7d',
  why:'Demozoo 400337 (V1.1, Taylor), exact 5-colour palette' }
```

Not measured: beat, cur background, scope, bevel, btn*.

## Digital Tracker — confidence high (palette), medium (roles)

Source: `shots/digital-tracker-demozoo.png`, Demozoo production 140162 "Digital Tracker V1.1 (Demo
Version)" by Frontier Software, Atari Falcon, 740x480, 16 colours, exact.

Measured:
- `#000000` 33.4% — pattern background
- `#717179` 20.8% — grey chrome
- `#515151` 20.1% — darker grey panel fill
- `#414149` 8.1% — dark bevel edge, pressed button
- `#a2a2aa` 4.9% — light bevel edge
- `#416161` 3.2% — teal: pattern text
- `#92929a`, `#c3c3c3` — label text, bright text
- `#143030`, `#003030` — dark teal: display (LCD-style) fields
- `#618282` — teal label text in display fields
- `#929241` — olive: mouse pointer
- `#a23000` — red LED

```js
{ chrome:'#717179', chromeText:'#c3c3c3', labelText:'#92929a',
  bg:'#000000', alt:'#000000', curText:'#c3c3c3',
  note:'#416161', ins:'#416161', vol:'#416161', fx:'#416161',
  num:'#618282', numBeat:'#618282', numBg:'#000000',
  head:'#515151', headText:'#c3c3c3', scope:'#618282', sideBg:'#143030', sideText:'#618282',
  bevel:['#a2a2aa','#414149'], btnBg:'#717179', btnBorder:'#414149', btnText:'#c3c3c3',
  btnBevel:true,
  why:'Demozoo 140162 (Falcon V1.1 demo), exact 16-colour palette; roles by eye' }
```

Not measured: beat, cur background, num (assigned by eye), scope (guess).

## JayTrax — confidence medium

Source: `shots/jaytrax-demozoo.png`, Demozoo production 196902 "Jaytrax V2.2" by Klaar, Windows,
618x603, 575 colours (anti-aliased text; flat fills are exact). The window chrome is the Windows
theme of the capturing machine (Windows 10 style), not a JayTrax colour. Only the grid colours are
drawn by the program.

Measured:
- `#f0f0f0` 41.6% — Windows dialog background (OS theme)
- `#ffffff` 19.0% — edit fields, list background; grid text
- `#0000cc` 10.0% — blue: filled grid cells (bands y200 to y320, 31 to 34%)
- `#000044` 8.6% — dark navy: empty grid area (bands y360 to y440)
- `#000000` 6.7% — text on chrome
- `#a0a0a0` 2.4%, `#646464`, `#696969`, `#e3e3e3` — Windows control edges
- `#0077ff` 2.1% — bright blue band at y160 (32%): grid header / selection
- `#0078d7` 0.2% — Windows accent (OS theme)

```js
{ chrome:'#f0f0f0', chromeText:'#000000', labelText:'#000000',
  bg:'#000044', alt:'#000044', cur:'#0000cc', curText:'#ffffff',
  note:'#ffffff', ins:'#ffffff', vol:'#ffffff', fx:'#ffffff',
  num:'#ffffff', numBeat:'#ffffff', numBg:'#000044',
  head:'#0077ff', headText:'#ffffff', sideBg:'#ffffff', sideText:'#000000',
  btnBg:'#e3e3e3', btnBorder:'#a0a0a0', btnText:'#000000',
  why:'Demozoo 196902 (V2.2), app-drawn grid exact; chrome is OS theme' }
```

Mapping notes: the shot shows the song/pattern grid inside a dialog-style window. Whether
`#0000cc` is "cell with data" or "selected cell" was not confirmed; it is assigned to cur.
Not measured: beat, scope, bevel, btnBevel.

---

## TFM Music Maker — NOT MEASURED

Looked: Demozoo production 345863 exists but has no screenshot. Batch 2 and 3 found only YouTube
thumbnails (lossy). Web search this round found no lossless shot. No source palette (closed
source). Follow-up: a capture from a real run, or the Shiru site archive if it has PNG shots.

## Digital Symphony — NOT MEASURED

Looked: Demozoo search "digital symphony" and "symphony archimedes": no production entry. Web
search: nothing lossless. Follow-up: an Acorn emulator capture (RPCEmu / Arculator) is the only
route seen.

## AXS — NOT MEASURED

Looked: Demozoo search: no entry. Web search: no screenshot found.

## T0AST — NOT MEASURED

Looked: Demozoo search for "T0AST" and "0ok Amazing Synth Tracker": no results. Web search: no
screenshot. In repo only `src/lib/import/formats/T0astParser.ts` (format, no UI colours).

## EasyTrax — NOT MEASURED

Looked: Demozoo search: no results. Web search: no screenshot. In repo only `easyTraxLayout.ts`
(layout, no UI colours).

## Other dead ends this round

- helllabs.org tracker history page: 404.
- textmod.es: no tracker shots.
- Wikimedia Commons API search: false positives only.

## Unviewed at full size (possible second sources)

All under `https://media.demozoo.org/screens/o/<path>.png`:
- Scream Tracker 2 (133068): 82917 to 82926, 82927 used. 82922/82923 show the pattern screen with
  menus open; 82924 the instrument list; 82926 the scope.
- DigiTrakker (111703): 58811 to 58825. 58811, 58813, 58820, 58822 also show the pattern editor;
  58814/58815 the palette configuration screen (lists the predefined palettes).
- Disorder Tracker 2 (124265): 71369, 71370, 71372 (71370 is a second pattern shot).

## Sampled fixes 2026-12-07 (supersede the js blocks above)

Per text cell sampling of the shots (PIL, background and foreground per 8 or 9 px cell). Every key below is "sampled"; the cards in index.html carry these values.

- Scream Tracker 2 (sampled): numBg #000000 (was brown; row numbers are grey on black on normal, beat and cursor rows). head #a85400, headText #a8a8a8 (channel header line; red/yellow is the title bar). beat, cur, curText confirmed.
- MultiTracker (sampled): beat and alt #000000 (no background tint; every fourth row uses brighter text #00aaff / #55aaff). ins #0000aa, vol #5555ff, fx #5500ff, note #00aaff. head #000055, headText #00aaff. num white on #000055 confirmed. cur #0055aa still a guess (top panel selection bar only).
- Farandole Composer (sampled): note, ins, vol, fx all #3996df (no #00b2ff or #009abe inside pattern rows; dim #454575 for empty fields). headText #000000. beat #281059 confirmed. cur still a guess (no cursor row in shot).
- PolyTracker (sampled): note, ins, vol, fx #c2c2c2 (not white). numBg #c2c2c2. head #828282, headText #c2c2c2. beat #515151 confirmed. cur still a guess.
- Ultra Tracker (sampled, resized shot, medium): note, ins, vol, fx #00aa00 (green is the empty pattern fields, not only numbers). num, numBeat #555555. curText #ffff55 (first row is a #0000aa bar with yellow text, taken as cursor). beat #000000.
- Imago Orpheus (sampled): #34383c is the every sixteenth row band, not the cursor. cur #458ebe, curText #000000 (one cell, medium). num #24384d on numBg #2c5d7d, numBeat #458ebe. head #24384d.
- DigiTrakker (sampled): numBeat #8eae9a confirmed; the whole row text brightens, no background tint. Separators #557dbe. cur #cbcbcb is a guess from solid cells on one row.
- Disorder Tracker 2 (sampled): ins #a2a2a2, vol #ffffff, fx #00c3c3, note #ffffff. numBeat #00c3c3 (was white). cur #414141, beat #202061, head #4151ff confirmed. Block mark #004151.
- FM Tracker (sampled): text #7d7d7d and #ffffff on black inside #003d7d frame confirmed; columns, beat and cursor cannot be separated in this shot. beat and cur stay guesses.
- Digital Tracker (sampled): num, numBeat #416161 on numBg #000000 (was #618282 by eye). Pattern text #416161 confirmed. cur and scope stay guesses.
- JayTrax (sampled): header #0077ff with white text and row numbers white on #000044 confirmed. #0000cc covers about 17 rows across all channels: block or active length, cur stays a guess.
