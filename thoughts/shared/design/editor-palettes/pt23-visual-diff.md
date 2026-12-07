# ProTracker 2.3 look: app against the design card, by screenshot

Date 2026-12-07. Card: `.te.ptl` in `index.html` (this folder). App: http://localhost:5174/?quiet,
LOCAL, flag `pt23LookEnabled` on, song `public/data/songs/mod/break the box.mod`, window 1400x854.
Two rounds: screenshot, list, fix, screenshot again. The screenshots were not saved to disk.

## Colours: ground truth and live values

Source: `third-party/pt2-clone-master/src/pt2_palette.c`. `palettes.json` editors[0] and the card
use the same values; nothing had to change there.

| Role | pt2-clone | Live value (look on) | Verdict |
|------|-----------|----------------------|---------|
| Chrome panel (GENBKG) | 888888 | `--color-bg`, `--color-bg-secondary` #888888; toolbar and button fill rgb(136,136,136) | match |
| Bevel light (BORDER) | BBBBBB | `--color-border-light` #bbbbbb | match |
| Bevel dark (GENBKG2) | 555555 | `--color-border` #555555 | match |
| Fixed labels | BBBBBB over a 555555 shadow (tracker.bmp) | `--color-text`, `--color-text-muted` #bbbbbb, text-shadow 1px 1px 0 rgb(85,85,85) | match |
| Dynamic values (GENTXT) | 000000 | `--ft-value-text` #000000 on value boxes, inputs, select values, current list row | match |
| Pattern background (BACKGRD) | 000000 | `--color-tracker-row-even` #000000 | match |
| Pattern text (PATTXT) | 3344FF | `--color-cell-note` #3344ff; 168 list and grid-side text nodes rgb(51,68,255) | match |
| Current row | 888888, text 000000 | `--color-tracker-row-current` #888888; order list current row rgb(136,136,136) with rgb(0,0,0) text | match |
| Pattern cursor (PATCURSOR) | DD0044, outline | 1px outline, seen in the zoomed screenshot | match, by eye only |
| Accent | none in the chrome | was #dd0044, now `--color-accent` #bbbbbb | fixed |
| Scope trace (QADSCP) | FFDD00 | `--ft-scope-trace` #ffdd00 | match |
| Marked text (TEXTMARK) | 770077 | not used by the look | not mapped |

Why the wrong value won: `formatTheme.ts` derives the chrome accent from the cursor colour
(`out.accent = caret`), so every accent-coloured element (title, COLS buttons, badges, slider, values)
was #dd0044. pt2-clone has that red on the pattern cursor only. Fix at the source: `pt23Look.ts` sets
accent, accentSecondary and accentHighlight to the label colour; the grid caret reads
`trackerCursorBg` and is not affected. Second wrong winner: the value colour (black) was applied to
primary buttons, selected tabs and accent-background buttons, which gave mixed black and grey button
text. Now every button label is BBBBBB with the shadow.

Label colour: the request said chrome text must be black. The source says otherwise for fixed labels:
they are part of tracker.bmp and are BBBBBB with a 555555 shadow. Text the program draws at run time
(numbers, names) is black (`pt2_textout.c:45-46`). The look follows the source. One line in
`pt23Look.ts` (`colors.text`) turns every label black if the owner prefers that.

The names `--color-text-primary` and `--color-accent-primary` do not exist; the tokens are
`--color-text` and `--color-accent`.

Canvas pixels (grid, scopes) were checked by eye only: the grid is drawn by WebGL in a worker and
cannot be read back from the page.

## The 10 biggest differences

| # | Difference in round 1 | State after round 2 |
|---|-----------------------|---------------------|
| 1 | Chrome fonts 9 to 16px, PT2 scaled unevenly, labels cut off | Fixed. All 324 visible text nodes are 8px PT2, upper case |
| 2 | Red accent on title, values, COLS buttons, badge, slider | Fixed. Accent is the label colour; red only on the pattern cursor |
| 3 | Button text mixed black and grey | Fixed. One label colour with shadow |
| 4 | Grid small and blurred | Open. Rows are 12px at scale 1; the user's FIT setting scales the canvas to 0.717, so the 8px font is drawn at about 6px |
| 5 | Beat stripes, orange beat numbers | Fixed in the palette roles. The red tint on a selected channel may remain: `selection` reads `accentGlow`, still derived from the cursor colour |
| 6 | Bars the card does not have: nav bar, song tab bar, instrument strip, pitch fader, AI assistant column, dub deck bar | STRUCTURAL |
| 7 | Channel headers: icon buttons, not the text "CHANNEL 1 MUTE SOLO" | STRUCTURAL |
| 8 | Sample list: 36px rows with SAMPLER buttons and type badges; card has plain 12px text rows | Partly. Rows are 18px now (padding removed). Buttons and badges are STRUCTURAL |
| 9 | Position list: "SEQ", 56px wide, two-line cells; card has "PATTERN ORDER" with one-line rows | STRUCTURAL |
| 10 | Toolbar numeric row tall with large value boxes | Partly. Value box 44x20 (was 52x26). Toolbar is 78px for two rows; card is 2 x 26px |

Count: 10 before. After: 4 fixed (1, 2, 3, 5), 2 partly (8, 10), 1 open (4), 3 fully STRUCTURAL (6, 7, 9).

## STRUCTURAL: CSS cannot reach these

| Item | Component file |
|------|----------------|
| Nav bar (version, desktop app, tips, tour, settings, sign in) | `src/components/layout/NavBar.tsx` |
| Song tab bar | `src/components/ui/TabStrip.tsx`, `src/components/layout/ActiveTabSongInfo.tsx` |
| Channel headers as icon buttons | `src/components/tracker/PatternEditorCanvas.tsx` (`data-channel-header`) |
| Sample list rows with SAMPLER button and type badge | `src/components/instruments/InstrumentList.tsx` |
| Position list layout and "SEQ" header | `src/components/arrangement/PatternOrderSidebar.tsx` |
| AI assistant column | `src/components/ai/AIPanel.tsx`, `src/components/layout/responsive/ResponsivePanel.tsx` |
| Instrument strip above the scopes, pitch fader beside the grid, dub deck bar under the grid | not located by name; start in `src/components/layout/AppLayout.tsx` and the tracker view |
| Toolbar: two rows of mixed controls against the card's fixed 2 x 26px rows | the `.ft2-toolbar` component |

## Small colour leftovers (hardcoded in components)

Green rgb(34,197,94) on 4 status texts, violet rgb(139,92,246) on 1, orange rgb(245,158,11) at 0.6 on 1,
the blue SAMPLER badge in the instrument strip, the orange mark on the pitch fader thumb, light blue VU
marks. Each needs a token in its component.

## Checks with numbers (round 2, look on)

- `document.fonts.check('8px PT2')` true. Font sizes: 8px x 324. Text-transform: uppercase x 324.
- Elements with a non-zero radius: 0. Bevelled panels: 38; bevelled panel inside a bevelled panel: 0.
- Sample list row 470x18. Toolbar 1444x78.
- Look off afterwards: `data-format-treatments` absent, button radius 4px, button font sizes 9 to 16px.
