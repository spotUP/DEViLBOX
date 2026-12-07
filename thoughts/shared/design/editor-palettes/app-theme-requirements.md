---
date: 2026-12-07
topic: What the app theme system needs to carry the per-format editor themes
status: infrastructure landed, no palette data in the app
related:
  - thoughts/shared/design/editor-palettes/index.html
  - thoughts/shared/design/editor-palettes/palettes.json
  - src/stores/formatTheme.ts
  - src/stores/useThemeStore.ts
---

# App theme requirements for per-format editor themes

Owner 2026-12-06: no mockup palettes in the app yet. Owner 2026-12-07: the themes
are advanced, "it will not be a straight color import". This file lists what the
mockup themes use, what the app theme system could carry before, what it carries
now, and what is still missing. Game Boy is the first worked case (owner
2026-12-07: "especially the gameboy themes needs work").

Colour values quoted here come from the mockup and stay in this file. None of
them is in app code.

## 1. What the mockup themes use beyond flat colours

Source: `index.html` (card data after line 245, CSS lines 150-243) and
`palettes.json` (schema 3, 109 editors, 17 roles).

### 1.1 Pattern roles (palettes.json)

`rowBg, rowAltBg, rowAltBg2, cursorRowBg, cursorRowText, cursorBg, cursorText,
note, instrument, volume, effect, effectParam, rowNumber, rowNumberBeat,
separator, channelHeaderBg, channelHeaderText`. A value is a hex string or null
(null = editor has no such element, or it was not found).

### 1.2 Chrome roles (card keys in index.html, count of cards using each)

| Key | Cards | Meaning |
|---|---|---|
| chrome, chromeText | 148 | window or device body and its text |
| head, headText | 42 / 148 | channel header |
| sideBg, sideText | 43 / 30 | side panel (instrument list, order list) |
| btnBg, btnBorder, btnText | 33 / 30 / 10 | button face, 2 px border, label |
| labelText | 28 | panel label colour |
| numBg | 22 | row number gutter background |
| listSel, listSelText | 1 | list selection |
| grid | 11 | grid lines |
| scope | 18 | oscilloscope trace |
| hud | 73 | status readout colour |

### 1.3 Treatments (CSS classes, not colours)

| Mockup class / key | Cards | What it does |
|---|---|---|
| `strict` | 1 (Game Boy) | fixed hardware palette: no color-mix, no opacity shades |
| `flat` | 16 | no bevel, no shadow |
| `bevel`, `btnBevel` | 39 / 3 | raised buttons from a light and a dark edge colour |
| `panelBevel`, `panelGap` | 3 / 1 | raised panels, gap colour between them |
| `inBevel`, `dkin` | 1 / 4 | sunken input, dark input |
| `vec` | Vectrex | vector screen: transparent fills, glow and halo text-shadow |
| `echo` | 1 (MMDSP X68000) | half-bright copy of each glyph one pixel right |
| `shadow`, `textShadow` | 10 / 3 | one pixel drop shadow on panel text (ProTracker, AHX) |
| `rawBlack` | 28 | true black screen, no theme tint |
| `device` | 6 | handheld case around the screen (section 2) |

### 1.4 Fonts

145 of 148 cards name a bitmap font: NEC PC-98, FM Towns, PETSCII, VIC-20, IBM
VGA 16 px, Topaz 500 / Topaz 16 px, Press Start 2P, Unscii 8, ProTracker 2.
Each has a fixed 8 or 16 px cell, no smoothing, `font-synthesis:none` (no faked
bold), upper case only for PET and VIC. Font files and licences:
`fonts/FONT_SOURCES.md`.

### 1.5 Other

- `logo` (100 cards): platform logo SVG in the chrome.
- `shot` (31): reference screenshot. Tinted console card art in `shots/platform-*`.
- `draft` (49): hand-picked, not measured. Not ready to ship as fact.
- One card falls back on purpose: "Amiga: Sound Factory" uses the DEViLBOX
  Modern theme (owner 2026-12-07, the sampled look was poor). The resolver needs
  a per-format fallback switch, not only a fixed chain.

## 2. First worked case: the Game Boy family

### 2.1 What the mockup has

| Card | Device | State | Screen |
|---|---|---|---|
| Game Boy (hUGETracker, LSDj on DMG) | `dmg` | strict four-shade set | dark pixels on a light panel |
| Game Boy Color | `cgb` | draft, hand-picked | dark screen, light inks (owner 2026-12-07: dark pattern background), colours pre-washed for the CGB TFT |
| Game Boy Advance | `gba` | landscape, indigo shell | |
| WonderSwan, Lynx, Pokemon mini | `wsw`, `lynx`, `pkm` | landscape, same code path | |
| Game Boy Pocket | none | NO CARD in the mockup | open decision, section 7 |

Layers of the DMG card, each one a thing the app must carry:

1. Strict palette. Four shades (`#9bbc0f #8bac0f #306230 #0f380f`). Every
   pattern role is one of the four. No fifth shade may appear: no alpha tint, no
   lightened highlight, no blended hover.
2. LCD role mapping. Light panel as row background, second shade for the beat
   row, darkest shade for cursor and note, third shade for instrument, volume,
   row number and header, inverted cursor text.
3. Device case. Case body takes the chrome colour (`#c4c4bc`), lens frame around
   a recessed screen (`--lens --lensT --lensL`), two lens stripes (`--l1 --l2`),
   lens label text ("DOT MATRIX WITH STEREO SOUND"), round A/B buttons with a
   radial gradient (`--ab --abT --abG`), slanted Start/Select rubber
   (`--ss --ssT`), direction pad (`--dp`), case and lens corner radii
   (`--case --rad`), bezel widths (`--lt --lx --lb`), case width beside the lens
   (`--cx`), pressed state at 68 % brightness. GBA adds shoulder buttons,
   WonderSwan two four-button diamonds.
4. Dot matrix overlay. Pixel grid over the screen (`--dot --pitch --gap`,
   repeating-linear-gradient). Mockup shortcut: 1.5 px pitch is crisp only on 2x
   displays.
5. LCD ghosting. Soft text-shadow on glyphs.
6. Bitmap font. Unscii 8, 8 px cell.
7. Logo in the chrome.

The CGB card uses layers 2 to 7 with a dark screen and no strict palette (CGB
has 15-bit colour; the limit is per-tile, not modelled).

### 2.2 How each Game Boy layer maps onto the app now

| Layer | Carried by | State |
|---|---|---|
| Role colours | `FormatThemeDescriptor.roles` to theme tokens (`FORMAT_ROLE_TOKENS`) | resolver done, tested |
| Chrome colours (case, side panel, text) | `FormatThemeDescriptor.colors` (any `ThemeColors` key) | resolver done |
| Strict palette | `layers.palette`; `themeSnapshot` snaps its one derived shade to it; `treatments: ['strict']` sets `data-format-treatments` | data path done; renderer alpha tints NOT yet palette-safe (gap G3) |
| Device case | `layers.device` sets `data-format-device` on `<html>`; case measurements go in `layers.cssVars` (`--ft-*`) | data path done; no case CSS or markup built (gap G6) |
| Dot matrix, LCD ghost | `treatments: ['dotMatrix', 'lcdGhost']` plus `--ft-*` vars | data path done; no CSS, and no overlay in the WebGL grid (gap G4) |
| Font | `layers.font` drives `--theme-font-mono` for DOM text | DOM done; WebGL grid font is fixed (gap G2); font files not bundled (gap G7) |
| Platform sharing (DMG, CGB, GBA share case logic) | `registry.platforms` + `descriptor.platform` | resolver done, tested |
| Instrument editor | section 4 | tokens + graph roles done; hardcoded colours remain (gap G8) |

Nothing in this table is visible: the registry is empty and the flag is off.

## 3. The app theme system

### 3.1 Before this change

- One store, `src/stores/useThemeStore.ts`: `Theme { id, name, colors }`,
  `ThemeColors` (36 colour tokens plus font, knob style, button radius and
  style), built-in Modern, the hardcore skins and one custom theme.
- `applyTheme()` writes about 35 CSS variables on `<html>`; `tailwind.config.js`
  maps them to the token classes in the CLAUDE.md allowlist.
- Pattern grid: `PatternEditorCanvas` and `ReadOnlyPatternCanvas` each built a
  20-field `ThemeSnapshot` (identical copies, each with its own `lightenHex`)
  and posted it to the WebGL worker. `TrackerGLRenderer` parses it once.
- No notion of format or platform. No layers beyond colour. Theme changes only
  on user pick or hardcore mode.

### 3.2 Model (landed)

```
useFormatStore (activeFormatId, songFormat)
        | subscribe
        v
useThemeStore.activeFormatKeys + formatThemesEnabled (flag, default off)
        |
        v
resolveTheme(userTheme, modernTheme, selection, registry)   src/stores/formatTheme.ts
        |  format descriptor > platform descriptor > user theme > Modern
        v
resolved Theme { colors, layers }
   |               |                         |
   v               v                         v
getCurrentTheme()  applyTheme(): CSS vars,   themeSnapshot(): ThemeSnapshot
(all consumers)    data-format-* attrs       to the WebGL worker
```

- A format theme is an overlay, not a full theme. `FormatThemeDescriptor`:
  `platform?`, `fallback?` ('platform' default, 'user', 'modern'), `roles?`
  (the 17 palettes.json roles, null allowed), `colors?` (any theme token),
  `layers?` (device, treatments, palette, font, cssVars).
- Resolution per token: format descriptor, then its platform descriptor (unless
  `fallback` is 'user' or 'modern'), then the user's theme (Modern when
  `fallback` is 'modern'), then Modern. A null or missing role falls through.
- The resolver returns the user's theme object itself when the flag is off, no
  song is loaded or the format has no entry. That is the "look identical" proof:
  same object, same CSS variables, same snapshot.
- The theme id stays the user's theme id, so `data-theme` CSS and the settings
  UI do not change.
- One-slot memo: `getCurrentTheme()` returns a stable object.
- New optional tokens (unset in every shipped theme, each consumer falls back to
  what it used before): `trackerRowHighlight2, trackerCursorText, trackerNote,
  trackerEffectParam, trackerLineNumber, trackerLineNumberBeat, trackerHeaderBg,
  trackerHeaderText, graphBg, graphLine, graphFill, graphGrid, knobBody,
  knobIndicator`. Their CSS variables (`OPTIONAL_COLOR_VARS`) are set only when
  a theme defines them, so `var(--color-graph-line, var(--color-accent))` works.
- Registry keys: lower-case `activeFormatId`, then `songFormat`. Registry ships
  empty.
- Flag: `useThemeStore.getState().setFormatThemesEnabled(true)`. Persisted. No
  UI.

### 3.3 Renderer feed

`themeSnapshot(theme)` in `formatTheme.ts` is the one mapping from a resolved
theme to `ThemeSnapshot`; both canvases call it. Note text reads `trackerNote`,
row numbers read `trackerLineNumber` / `trackerLineNumberBeat`, the second
highlight reads `trackerRowHighlight2`; each falls back to the old source. The
main canvas re-posts the theme when the flag or the active format changes.

## 4. Instrument editors

Owner 2026-12-07: instrument editors are themed too.

### 4.1 How they get colours today

Hardcoded colour occurrences (hex or rgb()) in `src/components/instruments`:

| Directory | Files | Hardcoded |
|---|---|---|
| controls/ | 121 | 1033 |
| editors/ | 30 | 697 |
| hardware/ | 43 | 336 |
| rebirth/ | 2 | 173 |
| shared/ | 23 | 80 |
| curves/ | 7 | 36 |
| sid/ | 4 | 31 |
| synths/ | 15 | 30 |
| arpeggio/ | 5 | 27 |

Per format (hardcoded / token-class lines / canvas uses):

| Format | Component | Hardcoded | Tokens | Canvas |
|---|---|---|---|---|
| Future Composer | editors/UADEFCEditor.tsx | 0 | 19 | 0 |
| Future Composer | controls/FCControls.tsx | 0 | 10 | 0 |
| Game Boy (hUGE, LSDj, Furnace GB) | editors/FurnaceEditor.tsx (no Game Boy specific editor exists) | 86 | 217 | 2 |
| Furnace chips | hardware/Furnace{Wave,PSG,PCM,Macro,InsEd,FM}Hardware.tsx | 0 | 0 | WASM-drawn |
| SID | sid/UnifiedSIDEditor.tsx + 3 sections | 31 in dir | mixed | yes |
| TFMX | controls/TFMXControls.tsx, tfmx/TFMXMacroEditor.tsx | 25 / 25 | 24 / 37 | 0 |
| SidMon | controls/SidMonControls.tsx | 19 | 3 | 2 |
| SoundMon | controls/SoundMonControls.tsx | 15 | 6 | 4 |
| Hively / AHX | controls/HivelyControls.tsx | not counted | | |

Canvas-drawn views read colours three ways today: hardcoded literals,
`getComputedStyle(...).getPropertyValue('--color-accent')` (InstrumentList,
SampleSpectrumFilter, wavetable DrawCanvas and LivePanels), or a prop.

### 4.2 How the format theme reaches them

- Panels, text, borders, buttons: editors that use token classes (FC is fully
  on tokens since 293fe444fe) follow the resolved theme with no code change,
  because the resolver writes the same CSS variables. A descriptor sets them via
  `colors` (bg, bgSecondary, border, text, accent ...).
- Knobs: `knobBody`, `knobIndicator` tokens and the existing `knobStyle`.
- Envelope, wave and table graphs: `graphBg, graphLine, graphFill, graphGrid`.
  DOM/SVG reads `var(--color-graph-line, var(--color-accent))`. Canvas code
  calls `instrumentGraphColors(getCurrentTheme())`, which returns the six
  colours with fallbacks to bgTertiary, accent, accentGlow, border, bgSecondary.
- Strict palette and device case reach instrument editors through the same
  `data-format-*` attributes on `<html>`.

### 4.3 Game Boy instrument editor, worked

Game Boy songs open `FurnaceEditor.tsx`. For the DMG look it needs: panel and
text from the four shades (works for its 217 token lines), 86 hardcoded colours
moved to tokens, its 2 canvases switched to `instrumentGraphColors`, wave and
envelope views on `graph*` roles, no opacity variants (`bg-accent-primary/10`
produces a fifth shade under `strict`), Unscii for labels. The WASM-drawn
Furnace hardware panels paint their own pixels and need a palette input in the
C++ layer.

## 5. Gaps

| Id | Gap | Where | Needed for |
|---|---|---|---|
| G1 | Renderer has no effectParam, cursor text or channel header colours. Tokens exist (`trackerEffectParam`, `trackerCursorText`, `trackerHeaderBg/Text`); `ThemeSnapshot` and `TrackerGLRenderer` do not read them | src/engine/renderer | effectParam, cursorText, header roles |
| G2 | Grid font fixed: `FONT_FAMILY`, `FONT_SIZE_PX = 14`, glyph atlas built once (TrackerGLRenderer.ts:52, :419) | renderer | every bitmap-font theme |
| G3 | Renderer blends: active-channel accent tint (alpha 0.05), centre line band, selection rgba. Each makes an off-palette shade | renderer | Game Boy strict |
| G4 | No overlay pass in the WebGL grid (dot matrix, LCD ghost, vector glow, echo) | renderer | Game Boy, Vectrex, MMDSP |
| G5 | `readonly-pattern.worker.ts` has a hardcoded `DEFAULT_THEME` (lines 66-87) shown until the first theme message | worker | flash of Modern in a format theme |
| G6 | No CSS or markup for device case, bevel, panel bevel, sunken input, text shadow. Only the `data-format-device` / `data-format-treatments` attributes and `--ft-*` variables are set | src/index.css, layout | all treatments |
| G7 | Bitmap fonts not bundled or @font-face declared | public/fonts | fonts |
| G8 | About 2400 hardcoded colours in instrument editors (section 4.1) | src/components/instruments | instrument theming |
| G9 | Tailwind allowlist has no classes for the new tokens. Adding them changes `tailwind.config.js` and the CLAUDE.md allowlist | config, CLAUDE.md | DOM use of new roles |
| G10 | No format-to-platform map. `FormatDefinition` (formatRegistryData.ts) has no platform field; palettes.json keys editors by registry label, the resolver by format id | import step | registry fill |
| G11 | Chrome roles with no token yet: side panel text, button face/border/text, label text, row-number gutter background, list selection, scope trace, HUD. Until added they travel as `layers.cssVars` | useThemeStore | chrome fidelity |
| G12 | No settings UI for the flag, no per-format opt-out | settings | release |
| G13 | Custom theme editor (`THEME_TOKEN_GROUPS`) does not list the new optional tokens | settings | user themes that set them |
| G14 | WASM-drawn hardware instrument panels take no palette | C++ hardware UI modules | Game Boy, Furnace chips |

## 6. Changes needed in files this task could not touch

Two other agents were editing these; nothing was changed there.

- `TrackerView`, `EditorControlsBar`, `useChannelMenuItems`: the channel header
  is drawn here. It must read `var(--color-tracker-header-bg, <current token>)`
  and `var(--color-tracker-header-text, <current token>)` (G1, DOM half).
- `FT2Toolbar.tsx`, `StatusBar.tsx`, `MobileMenu.tsx`: chrome for bevel, text
  shadow and device case (G6) and a place for the platform logo.
- `src/lib/formats/songCapabilities.ts`: candidate home for the format-to-platform
  fact (G10) if it should sit beside the other per-format facts.
- No change needed in `useEffectInput.ts`, `useNoteInput.ts`,
  `EditorBehavior.ts`, `useMobileTrackerInput.ts`.

## 7. Owner decisions still open

1. Hardcore skin against format theme. Now: with the flag on, a format theme
   overlays whatever theme is active, hardcore skins included.
2. Game Boy Pocket: no mockup card. Share the DMG card with a grey-green set, or
   its own card.
3. Custom user theme against format theme: same question as 1.
4. Which roles of a `draft` card (49 cards, hand-picked) may ship.
5. Device case scope: around the pattern grid only, or the whole app window.

## Owner decisions (2026-12-07)

- Precedence: format theme wins over the user's custom theme when format themes are on, but the user can override it (owner: "format theme wins but can be overridden"). Needed: an override control (keep my theme for this format) in theme settings; resolver must honour it before the format layer.
- Game Boy Pocket shares the Game Boy card palette; no separate Pocket mockup.
