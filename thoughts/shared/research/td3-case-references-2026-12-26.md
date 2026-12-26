---
date: 2026-12-26
topic: Behringer TD-3 and TD-3-MO case colours, from product pictures
tags: [tb303, td-3, td-3-mo, hardware-ui, colours, reference]
status: final
---

# TD-3 and TD-3-MO case references

All hex values are ESTIMATES: medians of small patches of retailer JPEGs (mostly studio renders), not paint values. Positions are fractions of the case outline in a top view (width and height, front lip included), origin top left.

Pictures (designer reference only, never commit): `/private/tmp/claude-501/s/040978402612/scratchpad/td3-refs/<model>-<colour>.jpg`. Scratchpad is temporary.

## Two families

- **Opaque**: Silver, Blue, Red, Black, Yellow. Same layout, print and print blocks; only colours change.
- **Translucent** ("'90s translucent colors", Behringer's own post: https://x.com/behringer/status/1293903514846945280 , seen only as a search result): Baby Blue, Lime, Strawberry, Purple, Tangerine. Tinted see-through plastic, white print, light grey print blocks.

| Retail name | Also sold as | Code seen |
|---|---|---|
| Baby Blue | Transparent Blue (Gear4music) | TD-3-BB |
| Lime | Transparent Green, Lime Green | TD-3-LM |
| Strawberry | Transparent Red | TD-3-SB |
| Purple | Grape | TD-3-GP |
| Tangerine | Transparent Orange | TD-3-TG |
| Blue (opaque) | - | TD-3-BU |

Baby Blue is NOT a pale opaque blue: the picture a shop names "Baby Blue" shows a bright translucent azure.

## Colour table

| Case | Body / top plate | Lower (keyboard) area | Header strips and START block | Print | Knob caps / pointer | Step keys / black keys |
|---|---|---|---|---|---|---|
| TD-3 Silver | #DEDEE4 fine flake; front lip #929395 (shaded) | same plate as body | #2C2B30, white-silver text | black #1E1E1E | silver #C8C8CC / light ridge, thin dark line | #B0B0B1 / #454545 |
| TD-3 Blue | #455F9B; lip #2A3A5C | same as body | #C4C2BD, blue text | light grey #C4C3C0 | silver as Silver | #B3B3B5 / #3A3A3A |
| TD-3 Red | #CB3C3E; lip #812727 | same as body | #BDBBB9, red text | light grey #C4C3C0 | silver as Silver | #BBB9B9 / #3A3939 |
| TD-3 Black (deep grey) | #212121; lip #111111 | same as body | #C3C2C0, black text | light grey #C4C3C0 | DARKER grey #89888B / light line | dark grey #858588 / #2D2D2F |
| TD-3 Yellow (AM) | #FEBA27; lip #DA8E08 | #F8B12B (same plate, lighting) | #343434, yellow text | black #202020 | silver #CBCACC / as Silver | #B0B1B3 / #404042 |
| TD-3 Baby Blue | translucent, reads #017CAA | same | #C8C6C0, blue text | white | silver as Silver | #BABABE / #3C3C3E |
| TD-3 Lime | translucent #50AA3F (lower #42872C, edge #8CBA8B) | same, darker | #CECDC9, green text | white | silver | #B9BABE / #3C3C3E |
| TD-3 Strawberry | translucent #CE3440 (lower #A13135, edge #BC919A) | same, darker | #D3D3D0, red text | white | silver | #B9BABE / #3C3C3E |
| TD-3 Purple | translucent #462477 (edge #530096) | same | #DAD6D3, purple text | white | silver | #B9BABE / #3C3C3E |
| TD-3 Tangerine | translucent #CA5320 (lower #A74929, edge #B69778, amber front #BA7801) | same, darker | #D1D0CE, orange text | white | silver | #B9BABD / #3C3C3E |
| TD-3-MO Silver | #DCDFE4 | same | black blocks | black | BLACK knobs / RED line | black / black |
| TD-3-MO Yellow | #E8BC34 (angled photo; use TD-3 Yellow #FEBA27 for consistency if wanted) | same | black blocks | black | BLACK / RED | black / black |
| TD-3-MO Black | #333333 | same | grey blocks | grey | black / light or red line (too dark to tell) | black / black |

Common to all TD-3: black slide switches (Waveform, Distortion); black jack sockets with silver ring (MO too); key and step LEDs red (#F85F5C lit, dark grey unlit); one amber LED above the logo; wide silver selector knobs (Track/Pattern Group, Mode) with a raised bar pointer; "TD-3" moulded tone-on-tone into the front lip.

Common to all TD-3-MO: more knobs and jacks; black keys and buttons with orange-red LEDs; small chrome toggle switches; two red round buttons (SUB OSC left, ACCENT right); front lower edge dark smoked red; no Behringer logo, a smiley instead.

## Printed cases and per-case notes

### TD-3 Yellow (TD-3-AM, "Acid Smiley Edition", limited)

The smiley REPLACES the Behringer triangle and wordmark. It sits in the free area between the Mode section and the Distortion section; no control is on top of it. The amber LED sits above it (y 0.30). Everything else matches Silver, with yellow for silver and yellow text in the dark blocks.

- Centre x 0.680, y 0.423. Diameter D = 0.091 of width = 0.172 of height.
- Ring: thin circle, stroke about 0.03 D, dark brown-black (#201800 to #402300 sampled, visually black). No fill: case yellow shows through.
- Eyes: two solid dark vertical ovals, 0.10 D wide x 0.22 D high, centres at dx -0.12 D / +0.13 D, dy -0.14 D.
- Mouth: one upward smile arc, stroke about 0.045 D, ends at dx +/-0.31 D, dy +0.07 D, lowest point dy +0.30 D. Each end has a short cross tick (dimple) at right angles to the arc.

SVG in a 100 x 100 box (matches the measurements):

```
<circle cx="50" cy="50" r="48.5" fill="none" stroke="#1E1A10" stroke-width="3"/>
<ellipse cx="38" cy="36" rx="5" ry="11" fill="#1E1A10"/><ellipse cx="63" cy="36" rx="5" ry="11" fill="#1E1A10"/>
<path d="M19 57 Q50 103 81 57" fill="none" stroke="#1E1A10" stroke-width="4.5" stroke-linecap="round"/>
<path d="M15.5 59.5 L23 54.5 M77 54.5 L84.5 59.5" stroke="#1E1A10" stroke-width="4" stroke-linecap="round"/>
```

Picture: https://r2.gear4music.com/media/53/533335/1200/preview_1.jpg (flat top); pages https://www.thomann.de/be/behringer_td_3_am_yellow.htm , https://www.gearnews.com/behringer-td-3-new-colours-for-the-new-year/

### TD-3-MO Silver, Yellow, Black

All three carry a small smiley (also the silver and black ones), top centre between the FILTER jacks and the ACCENT/SLIDE IN jacks, above the Mode header.

- Centre about x 0.54, y 0.20; diameter about 0.043 of width (estimate from a tilted 600 px picture).
- Thin ring, no fill, print colour (black on silver and yellow, grey on black).
- Eyes slanted inward like a sly or "evil" grin (wedge shapes, not the TD-3's ovals); upward smile arc. Exact eye shape UNCONFIRMED: only about 22 px across. Zoom the reference picture before drawing.

Pages: https://www.thomann.de/be/behringer_td_3_mo_sr.htm , https://www.thomann.de/be/behringer_td_3_mo.htm (yellow), https://www.thomann.de/be/behringer_td_3_mo_bk.htm . Second source for Black: https://www.gear4music.com/Keyboards-and-Pianos/Behringer-TD-3-MO-Modded-Out-Analogue-Bass-Line-Synthesizer-Black/5X4E

### TD-3 translucent five

No face print beyond the standard white print and the Behringer logo. Through the plastic you see darker screw bosses and lighter round spots (internal parts): a cluster right of the jacks and above the logo (x 0.62-0.73, y 0.22-0.33, largest about 0.035 of width), a few between Tempo and Waveform (x 0.14-0.24, y 0.35-0.50) and around the Level/Volume area. Clearest on Lime, Strawberry, Baby Blue, Tangerine; faint on Purple.

## Sources and pictures per case

| File | Picture address | Page |
|---|---|---|
| td3-silver | https://r2.gear4music.com/media/51/519237/1200/preview_1.jpg | https://www.gearnews.com/behringer-td-3-synthesizer-officially-released-in-3-colours |
| td3-blue | https://r2.gear4music.com/media/51/519735/1200/preview_1.jpg | https://www.gear4music.com/us/en/Keyboards-and-Pianos/Behringer-TD-3-BU-Analog-Bass-Line-Synthesizer-Blue/374C |
| td3-red | https://r2.gear4music.com/media/51/519820/1200/preview.jpg | listed as TD-3-RD on the Gear4music Black page below |
| td3-black | https://r2.gear4music.com/media/53/533349/1200/preview_1.jpg | https://www.gear4music.com/us/en/Keyboards-and-Pianos/Behringer-TD-3-BK-Analog-Bass-Line-Synthesizer-Black/3A8X |
| td3-yellow | https://r2.gear4music.com/media/53/533335/1200/preview_1.jpg | see above |
| td3-baby-blue | https://cdn.djcity.com.au/wp-content/uploads/2020/08/27142716/TD-3-BABY-BLUE-1.jpg | https://djcity.com.au/product/behringer-td3-bass-line-synth-baby-blue/ (also lists Lime Green, Strawberry, Grape, Tangerine) |
| td3-lime | https://r2.gear4music.com/media/59/591118/1200/preview.jpg | https://www.gear4music.com/us/en/Keyboards-and-Pianos/Behringer-TD-3-Analog-Bass-Line-Synthesizer-Transparent-Green/3JPL |
| td3-strawberry | https://r2.gear4music.com/media/59/591037/1200/preview.jpg | .../Behringer-TD-3-Analog-Bass-Line-Synthesizer-Transparent-Red/3JPM (same site) |
| td3-purple | https://r2.gear4music.com/media/59/591149/1200/preview.jpg | .../Behringer-TD-3-Analog-Bass-Line-Synthesizer-Purple/3JPJ |
| td3-tangerine | https://r2.gear4music.com/media/59/591133/1200/preview.jpg | .../Behringer-TD-3-Analog-Bass-Line-Synthesizer-Transparent-Orange/3JPK |
| td3mo-silver | https://thumbs.static-thomann.de/thumb/padthumb600x600/pics/bdb/_52/523718/17009364_800.jpg | Thomann MO-SR |
| td3mo-yellow | https://thumbs.static-thomann.de/thumb/padthumb600x600/pics/bdb/_51/516310/16089803_800.jpg | Thomann MO |
| td3mo-black | https://thumbs.static-thomann.de/thumb/padthumb600x600/pics/bdb/_57/571634/18419517_800.jpg | Thomann MO-Bk |

## Other colours and models

- No official Behringer product page was read; all confirmation is retailer and press.
- All ten TD-3 colours and three MO colours now have two sources or a source plus a product picture. None left unconfirmed.
- "Blueberry" appears in a search summary of a Musician's Friend listing (the page refused the fetch): UNCONFIRMED, possibly their name for Baby Blue or Blue.
- No third Behringer 303 model and no further special edition turned up (not searched exhaustively).
