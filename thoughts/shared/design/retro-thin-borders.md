# Retro looks: shared components that still drew the flat 1px border

Owner 2026-12-08: "some components in our retro themes still dont have retro components for some
components. check screenshot ... identify them by their thin borders". Shot (Audio Sculpture look):
`thoughts/shared/design/amiga-hardcore/shots/CleanShot 2026-12-08 at 23.40.54.png`.

## Cause

The card looks (`src/stores/cardLooks.ts` -> `data-format-treatments`) skin through
`src/styles/treatment-tokens.css` (colours) and `src/styles/card-look.css` (structure). The `bevel`
treatment listed only buttons (`.ft2-btn`, `.ft2-arrow`, `[data-ui="button"]`, `[data-ui="select"]`,
tabs). Every other shared part kept the app's own `border: 1px solid var(--color-border)` and its
rounded corners. Only ProTracker 2.3 (`panelBevel`) and cards with `inBevel` (`insetInput`: OpenMPT)
covered them.

## Fixed (shared skin layer, gate: `bevel` treatment, 41 platforms)

| Part in the shot | Component / hook | Now |
|---|---|---|
| Value boxes 008 / 004 / 01 | `.ft2-numeric-value` (FT2 toolbar numeric fields) | sunken bevel pair, square; second bevel pixel as inset shadow where buttons are 2px (`buttonFace`) |
| Zoom slider slot | `Fader` `[data-ui="fader-track"]` | sunken bevel, square |
| Pitch handle | `[data-ui="pitch-handle"]` | raised bevel on the button face colour, square |
| Key lock switch | `Toggle` `.toggle-switch` / `.toggle-thumb` | sunken square slot, raised square thumb |
| Channel header "+" and other inline bordered buttons | `button.border` outside the design system | raised bevel pair, square; pressed (`aria-pressed`, `:active`) swaps the pair |
| Text / number fields, textarea, native select (not in the shot) | element selectors | sunken bevel, square; a focused field keeps its ring colour; borderless inline fields stay borderless |
| Scrollbar thumb (not in the shot) | `::-webkit-scrollbar-thumb` | raised bevel, square |
| `<Button>` / `<CustomSelect>` in bevel looks with no button face (FamiTracker, Delta Music, AHX group, ...) | `[data-ui="button"]`, `[data-ui="select"]` | had a 0px border, so no bevel at all; now 1px |

New tokens in `treatment-tokens.css` part 1: `--ft-input-border` for `bevel` (the pair swapped; a
card's `insetInput` still overrides it), `--ft-input-shadow`, `--ft-raised-shadow`.

## Checked (LOCAL http://localhost:5174/?quiet, computed styles read through the DEViLBOX MCP)

- Audio Sculpture (`pixelFont buttonFace bevel textShadow`, the owner's active look when the check ran):
  value box, fader slot, toggle, thumb, pitch handle, inline button all carry #993300 / #ffbb55, radius 0.
- FastTracker 2 (`pixelFont buttonFace bevel labelText`): same parts #3c3c3c / #cbcbd3, radius 0.
- FamiTracker (`pixelFont bevel`): same parts #808080 / #ffffff, radius 0; `<Button>` border 0px -> 1px.
- No screenshot compare: the Chrome extension was not connected ("Browser extension is not connected").
  The owner eye check is still due.

## Not fixed

- Looks with no `bevel` treatment keep the flat rounded 1px parts: their design card has no bevel
  (Impulse Tracker 2, Vortex Tracker II, Furnace, SID Factory II, Fred Editor, GoatTracker 2,
  DefleMask, JayTrax, Scream Tracker 2 group, MadTracker 2, Oktalyzer, Sound FX group, Composer 669,
  Monotone, NerdTracker II, TFM Music Maker). What these get instead is a card decision.
- `bevel` + `flat` cards (Sawteeth, Sound Factory): `flat` blanks the raised border, the sunken parts
  still bevel. Not looked at on screen.
- Pitch groove (3px line, no border) and knobs: unchanged.
- Raw controls that bypass the design system (`src/components/**/*.tsx`), not swapped (not a mechanical
  swap: layout and value mapping differ per use):
  - `<input type="range">`: 62 uses in 34 files (SettingsModal 7, GTSoundDesigner 4, GTDAWView 4, DubDeckStrip 4). Not skinned by any look.
  - `<input type="checkbox">`: 23 uses in 11 files (NibblesGame 5, DubBusPanel 4, DJVocoderControl 4, CleanupDialog 3). Not skinned.
  - `<input type="number">`: 91 uses in 43 files; native `<select>`: 14 uses in 10 files. Both now take the sunken bevel through the element rule.
  - Boxes with `border border-dark-border` + `rounded`: 957 uses in 306 files (panels, chips, inline buttons). Inline buttons are covered; panel boxes keep their flat frame outside ProTracker 2.3.
