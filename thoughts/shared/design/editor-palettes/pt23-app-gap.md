---
date: 2026-12-07
topic: ProTracker 2.3 look, app versus mockup card
status: code landed, live check by owner pending
---

# ProTracker 2.3 look: app versus the card

Card: "Amiga: ProTracker 2.3 (DEViLBOX layout)", class `.te.ptl`, in
`thoughts/shared/design/editor-palettes/index.html`. Colours from the ProTracker 2.3
entry in `palettes.json`. App: flag `pt23LookEnabled` on, a .mod loaded.

"App before" is the spike commit b249a505ef, measured in the live page (computed
styles and theme snapshot). "App after" is what the code now sets; rows marked
"unverified" were not measured again in the page after the change.

## Why the colours were wrong

1. The palette leaves several roles unset (`rowAltBg`, `rowAltBg2`, `rowNumberBeat`,
   `volume`, `cellEmpty`, channel header). An unset role keeps the user theme's token,
   so the grid showed the user theme's beat rows (#282828), amber beat numbers
   (#b45309) and grey empty cells (#404040) on top of the ProTracker colours.
2. The spike set the accent to the scope trace yellow (#ffdd00). Every primary button,
   the selected instrument and every accent border turned yellow. The card uses yellow
   only for the scope trace.
3. The secondary and highlight accents stayed the user theme's (cyan, orange).
4. The side lists took the panel grey (#888888). The card draws them in the pattern
   colours (#000000 with #3344ff text).
5. The chrome font token was never set, so chrome text stayed Inter with smoothing.
6. The pattern grid is drawn by the worker renderer, which took neither the font nor
   the cursor style from the look: JetBrains Mono, filled cursor cell.

## Gap table

| Part | Card | App before | App after | Status |
|------|------|-----------|-----------|--------|
| Font, chrome | PT2 8px, 12px line, no smoothing, upper case | Inter, smoothed, mixed case | PT2 through the `fontFamily` token, smoothing off, upper case | closed for family; sizes stay the app's (open 1) |
| Font, pattern grid | PT2 8px | JetBrains Mono 14px | PT2 8px glyph atlas, font loaded inside the worker | closed, unverified |
| Top bar | #888888 face, 1px raised bevel (#bbbbbb top/left, #555555 bottom/right), text #bbbbbb with 1px #555555 shadow | #888888 face, flat, no shadow | raised inset bevel on navbar, toolbar and secondary panels, text shadow | closed |
| Number fields | raised panel face, value text #000000 | raised (spike), value #000000 | same | closed |
| Buttons (toolbar) | raised panel face, text #bbbbbb with shadow, pressed = sunken, no colour change | closed in spike | same | closed |
| Buttons (design system) | as above | primary = yellow #ffdd00 face, rounded | panel face for every variant, radius 0, weight 400, pressed = sunken | closed |
| Arrows | 11x11 raised buttons, pt2-clone pixel arrows | closed in spike | same | closed |
| Text inputs | not on card; treated as number fields | dark rounded field | sunken panel face, value #000000 | closed |
| Scopes | #000000 boxes, 1px sunken border, trace #ffdd00, channel number #3344ff | trace #ffdd00 (through the wrong accent), no frame, panel background | trace from `--ft-scope-trace`, box in the pattern background, 1px sunken border per box, label in row-number colour | closed per box; strip frame open (open 2) |
| VU meters | none drawn on card | #dd0044 bars, no frame | unchanged | open 3 |
| Position panel (order list) | #000000, text #3344ff, 2px raised border, current line #888888 with #000000 text | #888888 face, yellow current marker | pattern background, 2px raised frame, note-colour text, current line in current-row colours | closed, unverified |
| Sample panel (instrument list) | same as position panel | #888888 face, yellow selected line | same treatment as the order list | closed, unverified |
| Pattern frame | 2px sunken (#555555 top/left, #bbbbbb bottom/right) | none | `::after` inset frame over the editor | closed, unverified |
| Pattern background | #000000 on every row | #000000 with #282828 beat rows | every row role = `rowBg` | closed |
| Row number | #3344ff on every row | #3344ff, beat rows #b45309 | `rowNumberBeat` = `rowNumber` | closed |
| Note column | #3344ff | #3344ff | same | closed |
| Instrument column | #3344ff | #3344ff | same | closed |
| Volume column | #3344ff (not on a .mod) | user theme colour | `volume` = `note` | closed |
| Effect columns | #3344ff | #3344ff (commit 51bf864865) | same | closed |
| Empty cells | #3344ff | #404040 | `cellEmpty` = `note` | closed |
| Current row | #888888 background, #000000 text | accent glow bar | `trackerCenterLine` = `cursorRowBg`, text `cursorRowText`, no bold | closed, unverified |
| Cursor cell | outline only, #dd0044, 1px | filled #dd0044 with recoloured text | treatment `cursorOutline`: four 1px rects, no fill, no text recolour | closed, unverified |
| Channel headers | #888888 face, #bbbbbb text, raised | raised (spike), user theme colours | `channelHeaderBg` = panel, `channelHeaderText` = chrome text | closed |
| Accent (focus, selected) | #dd0044 | #ffdd00 | accent, secondary and highlight = `cursorBg` | closed |

## Open gaps

Closed 2026-12-07 (second pass): chrome font sizes (root rule, 8px everywhere, 16px headings),
scope strip 2px frame, grid row height (font `rowPx` 12, at scale 1), `readonly-pattern.worker`
font, Canvas 2D caret outline. The Accent row above is superseded: accent is now the label colour
#bbbbbb, red stays on the pattern cursor only (pt2-clone source).

Still open:

1. Grid under the FIT setting: the canvas is scaled (0.717 on a 1400px window), so the 12px rows and
   the 8px font are drawn smaller and not on whole pixels.
2. VU meters. The card draws none.
3. `selection` reads `accentGlow`, still derived from the cursor colour (red tint).
4. `ReadOnlyPatternCanvas.tsx` edit-row band still uses the base row height.
5. Structure the stylesheet cannot change: see `pt23-visual-diff.md`.

## Where it lives

- `src/stores/pt23Look.ts`: roles, token overrides, treatments, font, CSS variables.
- `src/styles/pt23-look.css`: bevels and list colours, all keyed on `panelBevel`.
- `src/stores/formatTheme.ts`, `src/engine/renderer/worker-types.ts`: snapshot fields
  `font` and `cursorOutline`.
- `src/engine/renderer/TrackerGLRenderer.ts`, `TrackerCanvas2DRenderer.ts`,
  `src/workers/tracker-render.worker.ts`: grid font and outline cursor.
- `src/components/tracker/TrackScopesStrip.tsx`,
  `src/components/arrangement/PatternOrderSidebar.tsx`: scope boxes, list hooks.
