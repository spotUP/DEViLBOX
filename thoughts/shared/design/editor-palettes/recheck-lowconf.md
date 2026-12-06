# Second-source check of low-confidence tracker cards

Date: 2026-12-07. Scope: the twelve cards in `index.html` whose `why` text marks values as low confidence.
`index.html` was not edited. Every "verified value" below is a recommendation for the next edit.

Method: source code palette or theme tables first, then screenshots measured with PIL
(`/opt/homebrew/bin/python3.11`). No executables or archives were downloaded. New image files are listed in
`shots/SOURCES.md`.

Confidence scale: high = value read from source code or a theme file; medium = measured from a lossless
screenshot at a known position; low = one lossy or scaled screenshot, or role not proven.

Total: 39 values recommended to change, 1 key recommended to add, across 6 cards. 6 cards have no change.

## Renoise (12 changes, high)

Source: the default theme file of Renoise, `Default.xrnc`, as mirrored in
https://raw.githubusercontent.com/esaruoho/paketti/HEAD/Themes/Default.xrnc

| Key | Current | Verified | Theme entry | Confidence |
|---|---|---|---|---|
| chrome | #464646 | #464646 (same) | Main_Back | high |
| chromeText | #ffffff | #ffffff (same) | Main_Font | high |
| labelText | #999999 | #999999 (same) | Alternate_Main_Font | high |
| bg | #161616 | #151515 | Pattern_Default_Back | high |
| alt | #1d2024 | #151515 | no banding in the default theme | high |
| beat | #1d2024 | #292929 | Pattern_HighlightedBack | high |
| cur | #383a40 | #282828 | Pattern_Centerbar_Back (edit row) | high |
| curText | #f6f6f6 | #ffffff | Pattern_Centerbar_Font | high |
| note | #d7d7d7 | #949494 | Pattern_Default_Font | high |
| ins | #adafb4 | #949494 | Pattern_Default_Font | high |
| vol | #8dbc93 | #d4ce2a | Pattern_Default_Font_Volume | high |
| fx | #adab72 | #fd9715 | Pattern_Default_Font_Global | medium (role) |
| num | #d7d7d7 | #949494 | Pattern_Default_Font | medium |
| numBeat | #f6f6f6 | #ffffff | Pattern_Highlighted_Font | medium |
| btnBg | #585858 | #5b5b5b | Button_Back | high |
| head | #3d3d3d | keep | not a theme entry | unchanged, low |

The effect column has several colours in Renoise: global commands #fd9715, pitch #b45022, other #ba68bb,
DSP effects #dbdbdb, panning #9ed68c, delay #42c1ea. One `fx` key cannot show all of them; #fd9715 is the
most common in a pattern. Extras for later: play position bar #994000, selection #803918, selected button
#da602d.

## SID-Wizard (4 changes, high)

Source: `native/sources/include/displayer2.inc` lines 1051-1075, DEFAULT theme, in
https://raw.githubusercontent.com/anarkiwi/sid-wizard/HEAD/native/sources/include/displayer2.inc
(a 1.9 fork; the card shot is 1.7). Colours are C64 palette indexes, converted with the Pepto palette the
card already uses.

| Key | Current | Verified | Confidence |
|---|---|---|---|
| num | #606060 | #606060 (same, not swapped with ins) | high |
| ins | #72b14b | #84c5cc | high |
| numBeat | #72b14b | #8a8a8a | high |
| fx | #b3b3b3 | #8a8a8a | high |
| vol | #b3b3b3 | #8a8a8a (the editor has no volume column) | medium |
| note | #b3b3b3 | #b3b3b3 (same) | high |
| cur | #484848 | not in source: the cursor is a flashing sprite | low, unchanged |

Answer to the open question: num and ins were not swapped. `num` was right; `ins` was wrong.

## Velvet Studio (0 changes, 1 key to add, medium-high)

Source: `Code/COLORS.ASM` lines 80-96 and about 369 in https://github.com/Patosc/VelvetStudio
(VGA 6-bit values converted with v*255/63).

| Key | Current | Verified | Confidence |
|---|---|---|---|
| note / ins / vol / fx | #e7e7e7 | #e7e7e7 (same): the pattern uses one font colour, palette index 1 | high |
| cur | #a2a2a2 | #a2a2a2 (same): "Bars in patterndata", palette index 2 | medium |
| chrome / head | #596559 | #596559 (same), the surface colour | high |
| btnBg | #756d6d | #756d6d (same) | high |
| bevel | not set | [#dbd2d2, #100808] | high |
| alt / beat | #302c28 | no source entry found | low, unchanged |

Answer to the open question: the role mapping was not a guess that needs fixing. The program has only one
pattern text colour, so note, ins, vol and fx are the same colour by design.

## Sawteeth (0 changes, high for the grid)

Source: https://github.com/pulkomandy/Sawteeth `Source/stTrackerEntry.h` lines 10-11,
`Source/stTrackerEntry.cpp` lines 340-400, `Source/stSeqView.cpp` lines 17 and 243,
`Source/stMainWindow.cpp` line 254.

| Key | Current | Verified | Confidence |
|---|---|---|---|
| bg / alt | #d8d8d8 | #d8d8d8 (same), ST_LOW_COLOR {216,216,216} | high |
| text | #000000 | #000000 (same), ST_HIGH_COLOR {0,0,0} | high |
| cur | #323cdc | #323cdc (same), SetLowColor(50,60,220) | high |
| curText | #ffffff | #ffffff (same) | high |
| sideBg | #a8a8a8 | #a8a8a8 (same), SetViewColor(168,168,168) | high |
| chrome #242424, head #303033, btnBg #163757 | | not in source | low, unchanged |

Answer to the open question: the source has no chrome or head colour. The program uses native BeOS/Haiku
controls, so panel and title colours come from the operating system. The card values are a shot of one
system theme and cannot be raised above low. Extras: sequence highlight (255,200,40) at half alpha,
slider fill #ff6428.

## BeRoTracker (0 changes, medium-high)

Source: `shots/berotracker.gif`, neighbours of the #d4d0c8 button face.

| Key | Current | Verified | Confidence |
|---|---|---|---|
| bevel | [#ffffff, #808080] | [#ffffff, #808080] (same) | medium-high |

Light edge above and left is #ffffff; dark edge below and right is #808080 with an outer #404040 line.
This is the Windows classic bevel. If the card supports an outer dark line, use #404040.

## Graoumf Tracker (0 changes, medium-low)

| Key | Current | Verified | Source | Confidence |
|---|---|---|---|---|
| cur | #404040 | #404040 (same) | `shots/graoumf-tracker.png`, current line y641-652 | medium-low |
| curText | #ff0000 | #ff0000 (same) | same shot, 1100 px on that line | medium |
| chrome #a0a0a0, btnBg #a0a0b0, alt #202020 | | same | `shots/pouet-95981.png` | medium |

The second shot (`shots/pouet-95981.png`, 400x300, scaled down) also has red text on one line, but the
dominant background on that line is #202020, not #404040. #404040 exists elsewhere in that shot (983 px).
The scaling makes this unreliable, so `cur` stays unsure: #404040 or #202020. Extra from the first shot:
the current track column has background #600060.

## Composer 669 (2 changes, low-medium)

Source: `shots/composer-669.png` (no second shot found).

| Key | Current | Verified | Confidence |
|---|---|---|---|
| cur | #ffdf86 | #283441 | low-medium |
| curText | #000000 | #82bedf | low-medium |

Findings: #ffdf86 does not occur in the shot at all. #410082 is a fixed 3-cell column strip on every
pattern row (cells 4-6), so it is a column marker, not a row cursor. #8200ff and #6100c3 are glyph colours
on single cells, not a bar. Rows 16 and 32 have background #283441 (already the `beat` value) and row 16
has brighter text #82bedf. The real edit cursor is not visible as a bar in this shot. If the mockup wants
a column marker, #410082 is the right colour for it.

## Buzzic (0 changes, low)

Source: `shots/buzzic-pouet.png`, `shots/buzzic-2-pouet.png`.

| Key | Current | Verified | Confidence |
|---|---|---|---|
| cur | #c0c0c0 | not found | low, unchanged |

Findings: #0a246a is not a grid cursor. It is the Windows title bar gradient start and one selected text
field inside a sunken edit box. #c0c0c0 has 3 pixels in shot 1 and none in shot 2, so the current value
has no support either. Shot 2 shows pastel column backgrounds #e6fff0, #e6f0ff, #fffff0, #fff0ff. If a
selection colour is needed, #0a246a with #ffffff text is the Windows classic selection and is the most
defensible choice.

## Real Tracker (1 change, medium)

Source: `shots/real-tracker-2-pouet.png` (384x288, appears scaled). No second shot found.

| Key | Current | Verified | Confidence |
|---|---|---|---|
| head | #00a8a8 | #00a8a8 (same): window title bars at y1-8 and y50-58 | medium |
| headText | #514528 | #fcfcfc | medium |

The title bars sit on a #00007c desktop. Title text is light (#fcfcfc, anti-aliased to #b9e6e6), not the
dark brown the card uses.

## MadTracker 2 (7 changes, medium)

Sources: `shots/madtracker-2-site-pattern.gif` (910x736, lossless, Windows XP, from the vendor site) and
`shots/pouet-17648.gif` (340x300, scaled, 2.5.0 RC6). The two agree. The first card shot was a JPG.

| Key | Current | Verified | Confidence |
|---|---|---|---|
| bg | #313036 | #36362f | medium |
| alt | #3d3c42 | #36362f (no background banding) | medium |
| beat | #434343 | #36362f (beat rows change text colour, not background) | medium |
| note | #edeced | #aca899 (on beat rows #ece9d8) | medium |
| ins / vol / fx | #d7d7d8 | #aca899 | medium |
| chrome | #eeeeec | keep; it is the operating system face colour (#ece9d8 on Windows XP) | medium |
| cur | #f3f3f4 | not located in either shot | low, unchanged |

Empty cells are #68665d (#848278 on beat rows). Every fourth row is a beat row. Each track has a white
#ffffff separator column. The purple tint of the current card values (#313036, #3d3c42) is not present in
either lossless shot and is most likely a JPG artefact.

## DefleMask (0 changes, low)

Sources: `shots/deflemask-site-1.webp`, `shots/deflemask-site-2.webp` (vendor site, 1024x556, lossy).

| Key | Current | Verified | Confidence |
|---|---|---|---|
| chrome | #090909 | #080808 seen, keep | medium |
| bg | #242426 | #242424 seen, keep | medium |
| sideBg | #181818 | #181818 (same) | medium |
| beat / btnBg | #393939 | #383838 seen, keep | medium |
| note, ins, vol, fx, alt, cur | | not verified | low, unchanged |

Site shot 1 has the same aspect ratio as the existing card shot and is probably the same image scaled, so
it is not an independent source. Site shot 2 shows a different, teal skin (#101818, #385c60, #006c88,
#ececec), which proves DefleMask ships more than one skin and the card shows only one of them. The
existing shot has a #393939 band at y345-356 and a red-tinted row #462626 at y445; neither could be tied
to a role. No public source code exists.

## TCB Tracker (12 changes, medium)

Source: `shots/pouet-50034.png` (320x200, native Atari ST low resolution, v2.0s). The shot has exactly six
colours, all on the ST 3-bit grid: #804040, #a06060, #000000, #602020, #c08080, #e0a0a0. The current card
values are the same colours blurred by a scaled shot.

| Key | Current | Verified | Confidence |
|---|---|---|---|
| chrome / head / btnBg | #82433d / #82433d / #82433c | #804040 | medium-high |
| bevel light | #a2635c | #a06060 | medium-high |
| bevel dark | #682923 | #602020 | medium-high |
| chromeText / headText | #a86868 | #a06060 | medium |
| note / ins / vol / fx / num | #956768 | #a06060 (thin glyph pixels on black are all #a06060) | medium-high |
| bg | #000000 | #000000 (same); pattern area y137-195 | high |
| cur | #a56664 | #a06060 | low-medium |

Row y169 inside the pattern area is the only row with #e0a0a0, so the current row most likely shows
brighter text #e0a0a0; #c08080 appears at y13 in the top panel. The exact cursor look (bar or bright
text) is not proven.

## Still unsure after this pass

- DefleMask text colours, alt and cur.
- Buzzic cur.
- Composer 669 real edit cursor.
- MadTracker 2 cur.
- Graoumf Tracker cur (#404040 or #202020).
- Sawteeth chrome and head (system colours, not in source).
- TCB Tracker cursor look.
- Renoise head (not a theme entry).
