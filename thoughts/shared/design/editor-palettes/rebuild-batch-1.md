# Editor palettes: rebuild batch 1 (measured values)

Date: 2026-12-07. Agent a3805972. Ten editors whose cards in `index.html` are fallbacks.

Method: source code or default theme file first; otherwise a screenshot sampled numerically
with PIL (exact colours for PNG; for JPEG the median of a 3-bit colour bin, so +-4 per channel).
No image was viewed. A role is listed only when its position in the shot or its name in the
source identifies it. Keys that could not be identified are listed under "Not measured" and
must stay off the card or keep an explicit fallback note. Nothing is copied from another editor.

Summary

| Editor | Source | Confidence | Pattern keys measured |
|---|---|---|---|
| Scream Tracker 2 | none found | NOT MEASURED | none |
| Renoise | shot (PNG, 3.3.1) | medium-low | bg, text, chrome, accent; no alt/beat/cursor |
| DefleMask | shot (PNG, legacy) | low | bg, beat band, text grey, chrome |
| SunVox | shot (PNG, v19b) | medium | bg, alt, cur, text colours, chrome |
| Jeskola Buzz | shot (JPEG + prior sample) | medium | bg, beat, text, chrome |
| Psycle | source code | high | all pattern keys; header is a bitmap skin |
| MadTracker 2 | shot (JPEG) + prior video frame | low | bg, light bar, text |
| CheeseCutter | source code + shot | high (text), medium (cursor) | bg, text, numbers, labels |
| SID-Wizard | shot (PNG) | medium | bg, header text, note text; other roles by column |
| Graoumf Tracker | shot (GIF frame as PNG) | medium-high | bg, alt, beat, text, chrome |

---

## Scream Tracker 2 — NOT MEASURED

No source code in the repo (`third-party/`, `wasm/`, `juce-wasm/` searched by name) and no
screenshot found. Tried in this run: English Wikipedia (the only image on the Scream Tracker
page is `File:Screamtracker 321.png`, which is ST3) and the Wikimedia Commons search API
(returned a non-JSON block page). The earlier pass already tried Commons, Exotica, Demozoo (403),
Pouet and YouTube. Keep the card marked as an unmeasured draft. Do not reuse the ST3 palette.

```js
// Scream Tracker 2: NOT MEASURED. No key list.
why:'NOT MEASURED: no source code and no screenshot of Scream Tracker 2 was found (Wikipedia, Wikimedia Commons, Exotica, Demozoo, Pouet, YouTube tried).'
```

---

## Renoise — confidence medium-low

Shot: `shots/renoise-3.3.1.png` (1920x1038, PNG, Renoise 3.3.1 default theme),
https://upload.wikimedia.org/wikipedia/commons/7/75/Renoise-3.3.1-playing-hunz-soon-soon-demo-song.png

Measured:
- `#161616` 37.7% of the image; solid in the centre editor area y347-593 (no row banding at x700-760).
- `#d7d7d7` text in the editor area (x162-1790, y416-591); `#d4d4d4` text in the block above.
- `#323232` 1 px separator lines (left strip, every 24 px) and track separators.
- `#464646` main chrome (11.3%), gradient `#494949` to `#464646` on panel bars.
- `#3d3d3d` to `#434343` 10 px gradient bars at y261-270 and y595-604 (header bars above and below the editor area).
- `#585858` to `#5e5e5e` gradient blocks at y274-345 (button or slot faces).
- `#2c2c2c` panel separators, `#1a1a1a` 1 px inner edges, `#141414` dark insets.
- `#d25d2c` orange accent (selected tab or button, top left y25-34 and right panel), dark orange `#3e1b0d` next to it.
- `#288a5a` / `#2e9060` / `#3dd088` green (meter or playing slot, y337-448).
- chrome text `#ffffff` / `#fbfbfb`, dim labels `#999999`.
- lower panel (y866-980): `#303030`, `#2a2a2a`, `#343434`.

```js
chrome:'#464646',chromeText:'#ffffff',labelText:'#999999',bevel:['#494949','#2c2c2c'],
btnBg:'#585858',btnBorder:'#1a1a1a',sideBg:'#464646',sideText:'#ffffff',
bg:'#161616',note:'#d7d7d7',num:'#d7d7d7',head:'#3d3d3d',headText:'#d7d7d7',
rawBlack:false,
why:'Measured from the Renoise 3.3.1 default-theme screenshot shots/renoise-3.3.1.png (https://upload.wikimedia.org/wikipedia/commons/7/75/Renoise-3.3.1-playing-hunz-soon-soon-demo-song.png); alt, beat, cursor and per-column text colours are not visible in that shot and are not measured.'
```

Not measured: `alt`, `beat`, `cur`, `curText`, `ins`, `vol`, `fx`, `numBeat`, `scope`.
The shot shows a nearly empty editor area (about 1700 text pixels), so the per-column
colours and highlight rows of the default theme do not appear. The orange `#d25d2c` is the
theme accent, not proven to be the cursor. The older `palettes.json` values (`#0e0e12`,
`#1d2024`) come from Renoise 2.6 and are a different default theme. The official default
`.xrnc` theme file would settle every key; it was not fetched.

---

## DefleMask — confidence low

Shot: `shots/deflemask.png` (1536x834, PNG), https://deflemask.com/img/screenshot-1.webp

Measured:
- left area x0-900, y205-742: bg `#242426` (with `#252527` dither), 12 px grey bands `#393939`
  (y345-356, y545-548, y731-735) and 12 px dark red bands `#482526` (y249-260, y441-452).
- text in that area: light grey, antialiased, median `#c2c2c4` (range `#bbbbbd` to `#c8c8ca`).
- right area x958-1506: bg `#181818`, text grey `#9e9e9e` to `#bbbbbb`, one olive line `#7c784c` at y365.
- top area: `#090909` panels, title bar `#000000`, control faces `#393939`.
- green accent `#00704f` (lines and markers), dark green `#003a26` (field at x537-838, y45-55).
- piano keys `#f7f2dd` at y752-797.

```js
chrome:'#090909',btnBg:'#393939',sideBg:'#181818',sideText:'#b7b7b7',
bg:'#242426',beat:'#393939',note:'#c2c2c4',
rawBlack:false,
why:'Measured from the official DefleMask screenshot shots/deflemask.png (https://deflemask.com/img/screenshot-1.webp); only background, highlight band and grey text could be identified, the other roles are not measured.'
```

Not measured: `chromeText`, `labelText`, `bevel`, `btnBorder`, `alt`, `cur`, `curText`, `ins`,
`vol`, `fx`, `num`, `numBeat`, `head`, `headText`, `scope`.
Open point: which of the two areas is the pattern view was not proven; the left area is
taken because it has the periodic bands. The red band `#482526` is probably the cursor or
record row, unproven. The earlier `palettes.json` entry (note `#79797b`, ins `#3c6484`,
fx `#325b84`) was not reproduced: no blue above 90 pixels in the left area.

---

## SunVox — confidence medium

Shot: `shots/sunvox-v19b.png` (1920x1080, PNG, SunVox v1.9b default theme),
https://upload.wikimedia.org/wikipedia/commons/1/1d/SunVox_v19b.png
The second shot found (SunVox 1.9.6, olive `#141400`) is a non-default theme and was not used.

Measured (pattern editor y23-270):
- bg `#0a0a28`; lighter row band `#191935` (8 px band between 24 px blocks); one band `#35354e` at y143-150 = current line.
- text on the current line `#ffde87` (matches the earlier sample); note text `#ffdc80` / `#ffde87` at x74-223.
- `#c7c7ff` at x107-252 (velocity or module digits); dim `#848493` and `#847354` across all tracks (empty cells and dim digits).
- per-track colours: `#00b3ff` / `#055e93` (x266-547), `#00fbff` / `#058293` (x600-670), `#00ff73` (x720-790), `#fe00ff` and `#ff0000` (x25-70). SunVox colours notes by module, so these are song data, not theme roles.
- chrome: panels `#151532`, `#141439`, `#191941` (right strip and lower right), title bar `#3e3e3e`, text `#ffffff`, label text `#7878dc`, borders `#323264`.

```js
chrome:'#151532',chromeText:'#ffffff',labelText:'#7878dc',bevel:['#323264','#0a0a28'],
btnBg:'#191941',btnBorder:'#323264',sideBg:'#151532',sideText:'#ffffff',
bg:'#0a0a28',alt:'#191935',cur:'#35354e',curText:'#ffde87',
note:'#ffdc80',vol:'#c7c7ff',num:'#848493',head:'#151532',headText:'#ffffff',
rawBlack:false,
why:'Measured from the SunVox v1.9b default-theme screenshot shots/sunvox-v19b.png (https://upload.wikimedia.org/wikipedia/commons/1/1d/SunVox_v19b.png); note colours follow the module colour in SunVox, so note is the colour of the first track only.'
```

Not measured: `beat` (only one band colour besides the current line), `ins`, `fx`, `numBeat`, `scope`.
`vol` and `num` are assigned by x position, not by a proven column.

---

## Jeskola Buzz — confidence medium

Shot: `shots/jeskola-buzz-pattern.jpg` (1920x1020, JPEG, pattern view),
https://upload.wikimedia.org/wikipedia/commons/9/93/Jeskola_Buzz-GUI-Pattern_view.jpg
Cross-check: Buzz 1.2 build 1503 PNG (machine view, not kept) has the same `#dad6c9` background.

Measured:
- pattern bg `#dad6ca` (96.6% of y205-975; exact PNG value in the other shot `#dad6c9`).
- beat row `#bdb5a1` (x58-143, y295-423).
- text `#322e22`.
- Windows chrome `#f0f0f0`, title area `#eff4fa`, white fields `#fdfdfd`.
- toolbar bands `#bbaa9a`, `#9c8b7b`, `#8c7b6b`, `#a49383` at y101-144 (coloured strips above the pattern).

From the earlier sample in `palettes.json` (same editor, not re-measured here): 16th-row band `#a09373`, cursor `#626c90`.

```js
chrome:'#f0f0f0',chromeText:'#000000',sideBg:'#f0f0f0',
bg:'#dad6ca',alt:'#bdb5a1',beat:'#a09373',cur:'#626c90',
note:'#322e22',ins:'#322e22',vol:'#322e22',fx:'#322e22',num:'#322e22',numBeat:'#322e22',
head:'#f0f0f0',headText:'#000000',
rawBlack:false,
why:'Measured from the Jeskola Buzz pattern-view screenshot shots/jeskola-buzz-pattern.jpg (https://upload.wikimedia.org/wikipedia/commons/9/93/Jeskola_Buzz-GUI-Pattern_view.jpg, JPEG); beat-16 band and cursor come from the earlier sample in palettes.json.'
```

Not measured: `labelText`, `bevel`, `btnBg`, `btnBorder`, `sideText`, `curText`, `scope`.
`chromeText` and `headText` `#000000` are the Windows default text colour seen as `#000000`
in the PNG, not sampled glyph by glyph. JPEG: +-4 per channel.

---

## Psycle — confidence high (pattern), header not measured

Source: `PsycleConfig::PatternView::SetDefaultColours` in
https://github.com/arnaud-neny/rePlayer/blob/main/source/Replays/Psycle/psycle/src/psycle/host/PsycleConfig.cpp
(lines about 829-854). Values are Windows COLORREF `0x00BBGGRR`, converted here.
The repo has no Psycle user-interface source (`cpsycle-wasm` is engine only).

| Source name | Value |
|---|---|
| background, separator | `#292929` |
| row | `#3e3e3e` |
| rowbeat | `#363636` |
| row4beat | `#595959` |
| font | `#cacaca` |
| fontPlay, fontCur, fontSel | `#ffffff` |
| cursor, playbar (`0x009F7B00`) | `#007b9f` |
| selection (`0x009B7800`) | `#00789b` |
| MachineParam top / fontTop | `#555555` / `#cdcdcd` |
| MachineParam bottom / fontBottom (`0x00E7BD18`) | `#444444` / `#18bde7` |
| MachineParam title / fonttitle | `#292929` / `#b4b4b4` |
| MachineView colour | `#232323` |

```js
chrome:'#292929',chromeText:'#b4b4b4',labelText:'#cdcdcd',bevel:['#555555','#292929'],
btnBg:'#555555',btnBorder:'#292929',sideBg:'#444444',sideText:'#18bde7',
bg:'#3e3e3e',alt:'#363636',beat:'#595959',cur:'#007b9f',curText:'#ffffff',
note:'#cacaca',ins:'#cacaca',vol:'#cacaca',fx:'#cacaca',num:'#cacaca',numBeat:'#cacaca',
rawBlack:false,
why:'Default colours from Psycle source PsycleConfig::PatternView::SetDefaultColours (https://github.com/arnaud-neny/rePlayer/blob/main/source/Replays/Psycle/psycle/src/psycle/host/PsycleConfig.cpp); chrome keys use the MachineParam defaults from the same file.'
```

Mapping notes: `alt` = `rowbeat`, `beat` = `row4beat`; gaps between tracks are `separator`
`#292929`. `chrome`, `btnBg`, `sideBg`, `sideText`, `labelText` reuse the parameter-window
defaults of the same file because the main window uses Windows system colours (`#d4d0c8`
in the Psycle 1.12.2 shot). Not measured: `head`, `headText` (the track header is a bitmap
skin), `scope`.

---

## MadTracker 2 — confidence low

Shot: `shots/madtracker-2.jpg` (640x480, JPEG, existing shot; see `shots/SOURCES.md`).

Measured:
- dark background `#313036` (48.6% of y76-250), darker variant `#2e2d32`, lighter stripes `#3d3c42` and `#353439` in y250-425.
- light block `#eeeeee` at y113-175 and light text `#edeced` in y276-404.
- frame `#0f0f0f` at top and bottom, light bars `#eeeeec` at y50-72.
- secondary greys `#cacaca`, `#9a9a9c`, `#8a8a8c`.

From the earlier video-frame sample in `palettes.json` (YouTube 4PYQfJmU8HE, not re-measured):
row bg `#343434`, current row bar `#f3f3f4` with text `#343434`, cursor cell `#387888`,
text `#d7d7d8`, row number `#909094`.

```js
chrome:'#eeeeec',chromeText:'#0f0f0f',
bg:'#313036',alt:'#3d3c42',cur:'#f3f3f4',curText:'#343434',
note:'#edeced',num:'#909094',
rawBlack:false,
why:'Measured from the MadTracker 2 screenshot shots/madtracker-2.jpg (JPEG, +-4 per channel); current-row bar, its text and the row-number colour come from the earlier video-frame sample in palettes.json.'
```

Not measured: `labelText`, `bevel`, `btnBg`, `btnBorder`, `sideBg`, `sideText`, `beat`, `ins`,
`vol`, `fx`, `numBeat`, `head`, `headText`, `scope`.
`alt` `#3d3c42` is a stripe colour in the lower half; its period was not proven to be a row
highlight. `chromeText` is the frame colour, not sampled glyphs. No teal `#387888` appeared
in this shot. MadTracker 2 is skinnable; that this shot shows the default skin is unproven.

---

## CheeseCutter — confidence high (text roles), medium (cursor)

Source: https://github.com/theyamo/CheeseCutter , `src/com/fb.d` `PALETTE` (16 entries, 6-bit values shifted left 2):
0 `#000000`, 1 `#fcfcfc`, 2 `#683428`, 3 `#70a4b0`, 4 `#6c3c84`, 5 `#588c40`, 6 `#342878`,
7 `#b8c46c`, 8 `#6c4c24`, 9 `#403800`, 10 `#986458`, 11 `#444444`, 12 `#6c6c6c`, 13 `#98d084`,
14 `#6c5cb4`, 15 `#949494`.

Roles from source:
- note, instrument and command text: fg 15 on bg 0; empty `---` / `--`: fg 11 (`src/ct/base.d`).
- tied notes: bg 4 `#6c3c84`.
- sequencer row numbers: fg 11, highlight rows fg 12 (`src/seq/seqtable.d` lines 185-187).
- track and position numbers: fg 1.
- info labels fg 5, values fg 13, window titles fg 1 with the hotkey letter on bg 11 (`src/ui/ui.d`, `src/ui/tables.d`).
- table row numbers: fg 12.

Shot check (`shots/cheesecutter.jpg`, JPEG): 73% `#000000`; a bar of `#353585` at x135-371,
y60-68 matches palette entry 6 `#342878`; green text `#748354` matches entry 5 after JPEG loss.

```js
font:'pet',
chrome:'#000000',chromeText:'#fcfcfc',labelText:'#588c40',sideBg:'#000000',sideText:'#98d084',
bg:'#000000',cur:'#342878',
note:'#949494',ins:'#949494',fx:'#949494',num:'#444444',numBeat:'#6c6c6c',
head:'#000000',headText:'#fcfcfc',
rawBlack:true,
why:'Palette and text roles from CheeseCutter source (https://github.com/theyamo/CheeseCutter src/com/fb.d PALETTE, src/ct/base.d, src/seq/seqtable.d, src/ui/ui.d); the bar colour #342878 is palette entry 6 confirmed in shots/cheesecutter.jpg.'
```

Not measured: `alt`, `beat` (the source highlights rows by number colour only, no band),
`curText`, `vol` (no volume column), `bevel`, `btnBg`, `btnBorder`, `scope`.
Extra measured roles for the mockup: empty cell text `#444444`, tied-note background
`#6c3c84`, hotkey letter background `#444444`. `cur`: the variables `playbackBarColor` and
`wrapBarColor` in `seqtable.d` (lines 147, 154) were not resolved to an index; the value
rests on the shot.

---

## SID-Wizard — confidence medium

Shot: `shots/sid-wizard.png` (384x272, PNG, SID-Wizard 1.7),
https://a.fsdn.com/con/app/proj/sid-wizard/screenshots/SW-1.7-screenshot.png
Every colour is an exact entry of the Pepto C64 palette.

Measured (share of the image, position):
- `#000000` 82.9% background.
- `#84c5cc` cyan 6.2%: the top lines y10-30 (title and header area) and the right column x240-342.
- `#b3b3b3` light grey 2.6%: pattern text, x44-349, y50-231.
- `#606060` dark grey 2.4%: first column of each track (x0-48, x96-144, x192-240).
- `#72b14b` green 1.5%: second column of each track (x48-96, x144-192).
- `#867ade` light blue 1.7%: left and right edges, y72-135.
- `#b3ec91` light green 1.5%: right panel x277-348.
- `#8a8a8a` mid grey 1.0%; `#99692d`, `#483aaa`, `#675200` under 0.1% (right panel details).

```js
font:'pet',
chrome:'#000000',chromeText:'#84c5cc',labelText:'#84c5cc',sideBg:'#000000',sideText:'#b3ec91',
bg:'#000000',note:'#b3b3b3',num:'#606060',ins:'#72b14b',
head:'#000000',headText:'#84c5cc',
rawBlack:true,
why:'Measured from the SID-Wizard 1.7 screenshot shots/sid-wizard.png (https://a.fsdn.com/con/app/proj/sid-wizard/screenshots/SW-1.7-screenshot.png); all values are exact Pepto palette entries, column roles are assigned by x position.'
```

Not measured: `alt`, `beat`, `cur`, `curText`, `vol`, `fx`, `numBeat`, `bevel`, `btnBg`,
`btnBorder`, `scope`. `num` `#606060` and `ins` `#72b14b` are assigned by column position
only; the earlier `palettes.json` entry calls `#72b14b` the number colour. One of the two
readings is wrong; compare with the shot by eye before pasting. The light blue `#867ade`
is probably the cursor or track frame, unproven. The SID-Wizard source was not checked
(the settings file URL tried returned 404).

---

## Graoumf Tracker — confidence medium-high

Shot: `shots/graoumf-tracker.png` (1004x897, first frame of
https://graoumftracker2.sourceforge.net/screenshot_01.gif , Graoumf Tracker 2). GIF source, so colours are exact.

Measured (pattern area y425-856, 12 px rows):
- bg `#000000`; every 4th row `#202020`; every 16th row `#404040` (y449, y641, y833).
- text `#8080ff` (4.5%) and `#a0a0a0` (7.2%), both in every track column; the row-number strip x0-84 has both.
- `#ff0000` text only at y641-650 = the current line (which sits on a `#404040` row in this shot).
- `#600060` fills x504-700 over the full height = background of the current track.
- frame: `#a0a0a0` face, `#c0c0c0` light edge, `#808080` dark edge.

Measured (upper panel y0-424): face `#a0a0a0` 46%, fields `#000000`, second face `#a0a0b0`
(with `#c0c0d0` / `#808090` edges), field text `#8080ff`, meters `#008000`, `#800000`, `#808000`.
Window frame `#d5ccbb` / `#b8a26f` belongs to the host desktop, not the editor.

```js
font:'atarist',
chrome:'#a0a0a0',chromeText:'#000000',bevel:['#c0c0c0','#808080'],
btnBg:'#a0a0b0',btnBorder:'#808090',sideBg:'#000000',sideText:'#8080ff',
bg:'#000000',alt:'#202020',beat:'#404040',cur:'#404040',curText:'#ff0000',
note:'#8080ff',fx:'#a0a0a0',num:'#a0a0a0',
head:'#a0a0a0',headText:'#000000',scope:'#008000',
rawBlack:true,
why:'Measured from the first frame of the official Graoumf Tracker 2 screenshot shots/graoumf-tracker.png (https://graoumftracker2.sourceforge.net/screenshot_01.gif); exact GIF colours, text column roles assigned by share.'
```

Not measured: `labelText`, `ins`, `vol`, `numBeat`. Open points: the split between `#8080ff`
and `#a0a0a0` text (note versus effect versus row number) is not proven per column. `cur`
`#404040` cannot be told apart from the 16-row highlight in this shot. `chromeText` and
`headText` `#000000` are the 16% black of the upper panel, which also contains black
fields. `scope` is the meter green, not a scope trace. Extra role for the mockup: current
track column background `#600060`.
