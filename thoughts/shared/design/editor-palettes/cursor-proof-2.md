# Cursor bar proof, round 2 (2026-12-07)

Follow-up to `recheck-cursor.md`. Question: real `cur` (cursor background) and
`curText` (cursor text) for DefleMask, Buzzic, Composer 669 and MadTracker 2.
Method: lossless PNG/GIF only, colours counted with PIL in the cursor row.
`index.html` was not edited.

## Summary

| Editor | cur | curText | Confidence |
|---|---|---|---|
| MadTracker 2 | `#ece9d8` (row bar), `#4d6185` (cell block) | `#000000` | high for the shot; the bar is a Windows system colour |
| DefleMask | `#00c41d` outline row, `#00a91f` row-number cell, `#4f4f4f` edit cell | not measured (normal text `#efefef`) | medium-high |
| Composer 669 | no proof | no proof | none |
| Buzzic | no proof | no proof | none |

## MadTracker 2

Source: `https://www.madtracker.org/img/ss_main1.gif` (vendor site, 910x736
GIF, lossless palette image; a different file from
`shots/madtracker-2-site-pattern.gif`).

Current row 85 (y 486-500):

- Row bar: `#ece9d8`, 11535 px.
- Row-number text on the bar: `#000000`.
- Cell cursor block in track 05: `#4d6185`, 264 px, with `#99a4b9` detail (24 px).
- Dotted empty-cell marks on the bar: `#858378`.

`#ece9d8` is the Windows XP Luna 3D-face system colour (COLOR_3DFACE). The bar
therefore follows the Windows theme. The card value `#f3f3f4` fits a later
Windows theme, not a MadTracker constant. For a fixed card value, the XP shot
is the only measured one: cur `#ece9d8`, curText `#000000`, cell block
`#4d6185`.

## DefleMask

Source: `https://img.itch.zone/aW1hZ2UvNjQ4NDQ2LzEwMzg3MjI0LnBuZw==/original/SegBF2.png`
(1920x1042 PNG, official itch.io page
`https://pareidolabs.itch.io/windows-deflemask`, default skin, song playing).

- Current row 039: 1 px outline `#00c41d`; row-number cell fill `#00a91f`;
  the row interior stays the pattern background `#242426`.
- Edit cursor cell (row 040, x 815-840, one character cell): fill `#4f4f4f`,
  234 px, on highlight row `#393938`. The cell is empty, so cursor text was
  not measured.
- Other measured values: background `#242426`, separators `#181818`,
  highlight rows `#393938` and `#462626`, note text `#efefef`, instrument
  text `#2da0ff`.

Second source: `https://www.deflemask.com/manual.pdf` (v2.0.0), page 21 image
extracted with `pdfimages -png` (1976x944). Stopped pattern, same layout:
outlined current row at row 010 and a filled row-number cell. Colours there
differ (cell fill `#33a733`, outline area `#339c34` / `#2c4f2d`, background
`#29292a`), so that image is another skin or a recoloured render. It confirms
the shape (outline row plus filled number cell, no solid bar), not the hex.

The manual states that more than 40 skins exist (Window, Skins; F9/F10) and
that "Colors are only for reference, they depend on the color theme".

Card advice: DefleMask has no solid cursor bar. Use `#00c41d` as the cursor
outline, `#4f4f4f` as the edit-cell fill, text unchanged `#efefef`
(curText unproven).

## Composer 669

No proof.

- `http://media.demozoo.org/screens/o/0e/c6/0904.58842.png` is byte-identical
  to `shots/composer-669.png` (md5 e353cda88b4237af5fcda33134239601). No new
  shot found.
- The shot uses exactly 16 colours: `#000000 #2c5986 #1c3855 #283441 #007d75
  #00c7be #00d3ff #698a9a #82bedf #410082 #490092 #5100a2 #5900b2 #6100c3
  #7100e3 #8200ff`. No bar cursor is visible. The purple at row 18 is effect
  text (`c5`), not a cursor.
- `COMPOSD.DOC` (discmaster.textfiles.com/view/21901/composer.zip/COMPOSD.DOC)
  documents 8 user-editable colour sets (`/c` switch 0-7), so colours are
  configuration data.
- `COMPOSD.EXE` (19142 bytes) holds no plain 6-bit DAC palette triples and no
  colour-set names; the data is packed or stored elsewhere.

Any cursor bar must be one of the 16 colours above or the hardware text-mode
cursor. Which one: unknown. The card value `#283441` stays unproven.

## Buzzic

No proof.

- `https://files.scene.org/get/demos/artists/stan_1901/buzzic.zip` ships
  `Buzzic.png`, pixel-identical in content to the Pouet shot (400x290). No
  cursor visible.
- `Buzzic.exe` is a .NET WinForms assembly. Referenced members: `SystemColors`,
  `get_Control`, `get_Black`, `get_White`, `get_Red`, `get_Green`,
  `get_LightBlue`, `get_LightGray`, `FromArgb`, `FillRectangle`,
  `DrawRectangle`, `DrawString`, `get_Focused`. No `get_Highlight` /
  `get_HighlightText`.
- Neither LightBlue `#add8e6` nor LightGray `#d3d3d3` occurs in any of the
  three shots (`Buzzic.png`, `shots/buzzic-pouet.png`,
  `shots/buzzic-2-pouet.png`). Green `#008000` and Red `#ff0000` occur only as
  1 px lines in the first shot. `#0a246a` (classic Windows highlight / title
  colour) occurs, 200 and 274 px, not located to a pattern cell.

Candidates only, low confidence: focused cell LightBlue `#add8e6` or LightGray
`#d3d3d3` with Black text. Proof needs an IL decompile of `Buzzic.exe`
(no monodis/ilspycmd on this machine) or a screenshot with the grid focused.
The card value `#c0c0c0` stays unproven.
