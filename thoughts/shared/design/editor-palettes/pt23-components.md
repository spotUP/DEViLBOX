# ProTracker 2.3 look: shared components

Date: 2026-12-07. Ledger row: PT23-ALL-COMPONENTS (thoughts/spot/todos.md).
Reference: card "Amiga: ProTracker 2.3 (DEViLBOX layout)", class `.te.ptl`, in
`thoughts/shared/design/editor-palettes/index.html`.

Rules live in `src/styles/pt23-components.css`, imported in `src/main.tsx` after
`pt23-look.css`. Every rule hangs off `[data-format-treatments~="panelBevel"]`
(set by `useThemeStore` when `pt23LookEnabled` is on), so with the flag off no rule
matches. Bevel recipes `--ft-raised` / `--ft-sunken`, `--ft-value-text` and the PT2
font come from `pt23-look.css` / `pt23Look.ts`; this file defines no colours.

Frame technique is the card's: `border-color: transparent; background-origin: border-box`
plus the bevel background, so a component with a 1px border keeps its size.

## Global

| What | Card look | Rule |
|------|-----------|------|
| Corners | square everywhere | `border-radius: 0 !important` on `body *` and pseudo-elements |
| Soft shadows | none | `box-shadow: none` on Tailwind `shadow*` classes (not on focused elements; not global, because pt23-look.css draws arrows and channel headers with box-shadow) |
| Gradients, blur | none | `bg-gradient-*` image off, `backdrop-blur*` off |
| Scrollbars | 11px, sunken track, raised thumb | `::-webkit-scrollbar*`; `scrollbar-color/-width` reset to `auto` so Chrome uses them |

## Components

| Component | Hook (existing unless marked NEW) | Look under the flag |
|-----------|-----------------------------------|---------------------|
| Button, all variants | `data-ui="button"` (`.ft2-btn` excluded: pt23-look.css owns it) | raised grey bevel, PT2 capitals, weight 400, card text colour, text shadow; pressed = sunken. `primary` differs only by value colour (`--ft-value-text`), `danger` by `--color-error`, `ghost`/`icon` look like `default` |
| Modal | `data-ui="modal"` | raised panel, no shadow, no blur |
| ModalHeader | `data-ui="modal-header"`, `data-ui="modal-close"` | raised strip, title PT2 capitals with text shadow; close = raised button |
| ModalFooter | NEW `data-ui="modal-footer"` | raised strip |
| TabStrip | `role="tab"`, `aria-selected` | raised tabs; selected = sunken + value colour |
| AnchoredPopover | `data-anchored-popover` | raised panel |
| HoverTooltip | `role="tooltip"` | raised panel |
| ToastNotification | NEW `data-ui="toast"` | raised panel, no shadow |
| BottomSheet | NEW `data-ui="bottom-sheet"` | raised panel, title PT2 capitals. Height transition kept (drag feel) |
| LongPressContextMenu | NEW `data-ui="menu"` | raised panel; row hover = sunken + value colour |
| ContextMenu / dropdown menus | `data-context-menu`, `role="menuitem"` | same as above; keyboard-highlight row (`bg-dark-bgHover`) = sunken + value colour, because every surface is the one panel grey |
| CustomSelect trigger | `data-ui="select"` | raised value box, value colour, PT2 capitals (card `.bar .f u`) |
| Text / number inputs, textarea, native select | element selectors (not checkbox/radio/range/color/file) | sunken box (pt2-clone `drawFramework2`), value colour, 1px accent outline on focus |
| Knob | `.knob-body`, `.knob-label`, `.knob-value` | stays round; flat disc in panel colour with dark outline, no glow filter, butt caps, label weight 400, value in value colour. No transition, no idle drop-shadow (docs/CONTROL_PATTERNS.md) |
| Fader | NEW `data-ui="fader-track"` | sunken slot |
| Toggle | `.toggle-switch`, `.toggle-on`, `.toggle-thumb` | raised when off, sunken when on, square thumb (text colour off, value colour on). `!important` because Toggle.tsx sets colours inline |
| Switch3Way | `.switch3way-*` | sunken slot, no indicator glow, PT2 capitals |
| Generic panels / side bars | `.panel`; any element with `border` + `border-dark-border` or `border-dark-borderLight` | raised frame |
| Inline buttons (not through `<Button>`) | `button` with a `bg-*` class or `border` | raised, PT2 capitals; tinted accent background (`bg-accent-primary/20` etc.), `aria-pressed="true"`, `aria-checked="true"` = sunken |

## Decisions the owner may veto

1. All Button variants are the same raised grey; primary/danger differ only by text colour.
2. Selected / on = sunken bevel only (as pt23-look.css does), no accent fill.
3. Select value boxes raised (as the card shows); typed inputs sunken (pt2-clone).
4. Knobs stay round. ProTracker has no knob; a square or numeric replacement is a redesign.
5. Menu hover = sunken row + value colour.
6. Transitions are switched off only on the styled components, not app-wide.

## Checked

- Flag off (localhost:5174, 2026-12-07): `data-format-treatments` absent, Button radius 6px, no bevel background: no rule matches.
- Attribute set by hand for one probe, then restored: Button, primary Button, CustomSelect trigger, bordered token panel and inline button all get the 6-layer bevel, radius 0, transparent border, no shadow; sizes unchanged; one element left with a non-zero radius (not identified).
- `npm run type-check` exit 0.

## Open

- Eye check with the real flag on done for the tracker view only (pt23-visual-diff.md). Not seen at all: Modal, tabs, tooltip, toast, BottomSheet, menus, Knob, Fader, Toggle, Switch3Way, inputs, scrollbars (none were in the DOM under the start dialog).
- The two generic rules (bordered token elements, inline buttons) are heuristics. Expect wrong hits: a bordered wrapper that should stay flat, or a divider-only `border-b` element that is missed. Fix per case with a `data-ui` hook.
- Knob popups: closed 2026-12-07, `data-ui="knob-popup"` on both popups, raised frame rule in pt23-components.css. Not seen open by eye.
- Components with inline `style` colours or raw hex (channel colours, hot cues, oscilloscope) keep their colours by design.
- Firefox scrollbars: `scrollbar-color: auto` gives the system scrollbar, not the bevel one.
- One owner per rule since 2026-12-07: pt23-look.css owns the toolbar (`.ft2-*`), bars, lists and the pattern frame; pt23-components.css owns design-system buttons, inputs, popups and the global font and radius rules.
- The global font rule (`body *` 8px PT2 `!important`) also hits text with inline sizes and canvas-adjacent labels in every view; only the tracker view was looked at.
