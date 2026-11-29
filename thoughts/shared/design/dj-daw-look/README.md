---
date: 2026-11-29
topic: DJ view "DAW look" prototype
status: prototype, owner review pending
ledger: thoughts/spot/todos.md row UNIQUE-DJ-MOCKUP
---

# DJ view DAW look (prototype)

Owner 2026-11-29: "look modern and nice like modern DAWs", "use the devilbox
components and tokens". Replaces the rejected standalone skins in
`thoughts/shared/design/dj-unique-mockup/` (none reused).

Open: `http://localhost:5174/?quiet&djLook=daw`, then switch to the DJ view.
Without `djLook=daw` nothing changes: every rule is scoped to
`[data-dj-look="daw"]` on the DJView root.

## How it is wired

- `src/components/dj/DJView.tsx`: reads `djLook` from the URL once per page
  load (same per-load idea as `?quiet` in `src/lib/startup/startupPolicy.ts`)
  and sets `data-dj-look` on the `data-dj-view` root. 5 lines.
- `src/components/dj/djDawLook.css`: the token values plus the few non-token
  rules. Deleting the file and those lines removes the prototype.
- Token values are CSS variables, so they override the theme store's inline
  `:root` values for everything inside the DJ root; the Tailwind token classes
  (`bg-dark-bg`, `text-text-primary`, ...) pick them up with no class changes.

## Token values

| Token | Value | Role |
|---|---|---|
| `--color-bg` | `#141518` | floor (near-black) |
| `--color-bg-secondary` | `#242528` | panels (top bar, decks, mixer) |
| `--color-bg-tertiary` | `#2e2f33` | controls, inputs, knob body |
| `--color-bg-hover` / `-active` | `#383a3e` / `#43454a` | hover / pressed |
| `--color-border` | `#121314` | dividers, darker than the floor (Bitwig / Live) |
| `--color-border-light` | `#3a3c40` | control edges |
| `--color-accent` | `#4f9dff` | the one accent (cool blue; the first orange pass read the same as the amber default theme) |
| `--color-accent-secondary` | `#a8612a` | same hue, darker |
| `--color-accent-highlight` | `#c9cacf` | neutral light grey, so cyan no longer acts as a second accent |
| `--color-accent-glow` | `transparent` | no glow |
| `--color-text` / `-secondary` / `-muted` | `#e4e5e8` / `#a2a4a9` / `#6b6d73` | text hierarchy |
| `--color-error` / `-success` / `-warning` | `#d9534f` / `#4fa36a` / `#d1a13a` | desaturated status |
| `--theme-font-mono` | Inter stack | `font-mono` classes render as sans, with `tabular-nums` on the root |

Deck identity colours (`--color-deck-a/b/c`) are kept: index.css says they are
never themed, and they carry meaning.

## What changed per area (non-token rules, all flag-gated CSS)

- Whole view: radius 2-3 px for `rounded*`; `button.rounded-full` (pill
  buttons in FX presets, quick EQ, stem controls) squared to 3 px; dots and
  meter bars keep `rounded-full`. Tailwind `shadow-*` and inline
  `box-shadow` / `text-shadow` / `drop-shadow` removed. `font-black` /
  `font-extrabold` down to 600.
- Regions (deck A, mixer, deck B, from `data-dj-region`): 1 px dark divider via
  inset `outline`, which takes no layout space, so the DJ-VIEW-RESOLUTIONS sizes
  (D1-D4) are untouched. No spacing or size was changed.
- Knobs (`@components/controls/Knob`): flat body in `bg-tertiary` (the SVG
  gradient fill is overridden by CSS), track in `bg-active`, no active glow.

## What tokens could not reach (gaps)

- Canvas / WebGL drawing (waveforms, turntable, scopes, visualizers, VU meters
  drawn in canvas) uses its own colours (`deckIdentity()` and hex values); not
  restyled.
- Hardcoded hex in Knob (`#2a2a2a` track, `#444` stroke, gradient stops) is
  only reached through the CSS override above; a real rollout should make Knob
  read tokens instead.
- Portals render outside the DJ root (DJ playlist modal, CustomSelect menus,
  Knob value tooltip and context menu, toasts), so they keep the app look.
- `src/components/dj/DJDeck.tsx` and `src/components/dub/DubDeckStrip.tsx`
  hold foreign staged hunks and were not edited; any class-level cleanup inside
  them (raw colours, gradients) waits.
- Tailwind `bg-gradient-*` was left alone: some meters rely on it for meaning.
- Type scale and spacing are unchanged (only font family and weight), to keep
  the D1-D4 fit. A denser scale would need the layout plan's measurements.
- Not checked visually by the agent; owner review is the check.
