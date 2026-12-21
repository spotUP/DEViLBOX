# Silver 303 panel edges: measurements (2026-12-21)

Ledger row: SILVER-PANEL-EDGES in `thoughts/spot/todos.md`. Not committed; the coordinator commits.

## What changed

- New `src/components/mobile-mock/silverPanelLook.ts`: `silverPanelCss(night)` returns the panel edge rules, all under `html[data-silver-look]`.
- `src/components/mobile-mock/silverAppLook.tsx`: one import and one `${silverPanelCss(night)}` inside `controlCss`, before `editorCss` (the worn-finish test needs the worn sheet to start with the clean sheet).
- New test `src/components/mobile-mock/__tests__/silverPanelLook.test.ts` (7 cases: scope, painted properties only, kept controls, day and night differ).
- No component got a data attribute; existing classes and `data-ui="modal"`, `role="dialog"`, `data-dj-deck-drop` were enough.

## Rules

| Element | Selector hook | Look (values from the draft) |
|---|---|---|
| Band ending in one line (toolbar, footer, rail) | `.border-b/t/r/l` + token border class, `.ft2-toolbar` | moulded step (`.db303-mid`), inset |
| Bordered box inside a panel | `.border` + token border class | raised section (`.db303-kb`) |
| Outer panel: rounded card, `.panel`, dialog, DJ deck | `.rounded-lg/xl/2xl`, `.shadow-xl/2xl`, `[data-ui=modal]`, `[role=dialog]`, `.fixed > .border`, `[data-dj-deck-drop]` | case edge: radius, bevel, thick lower edge, cast shadow |
| Dashed slot | `.border-dashed` | groove (`.db303-groove`) |
| Thin separator | `.h-px` / `.w-px` with a token background | cut line: dark cut, shaded and lit wall |
| Heading rule | `h1`-`h6.border-b` | cut line |

Left alone: buttons, inputs, canvas, `[data-ui]` controls, tabs, switches, pattern editor, track scopes, piano roll, `.viz-frame`, knobs.
Only `box-shadow`, border colour, `background-color` (thin separators) and `border-radius` are set. No filter, no transition.

## Plain-line count

Measured in headless real Chrome (own temporary profile), 1600x1000, `http://localhost:5174/?quiet&silver-look=<day|night>`.
A plain line is a visible element, not a control, with a visible border side or a filled strip of 2px or less, and computed `box-shadow: none`.
Day and night give the same counts.

| View | Before | After |
|---|---|---|
| Tracker | 32 | 0 |
| Instrument editor dialog | 44 | 2 |
| Settings dialog | 36 | 0 |
| Help dialog | 54 | 0 |
| Master effects dialog | 35 | 0 |
| DJ (decks and mixer) | 25 | 12 |
| Drum pads | 8 | 0 |

Remaining:

- Instrument editor, 1: a `div.bg-dark-bgSecondary` with a bottom border and no token border class (the border comes from a stylesheet rule, source not traced).
- Instrument editor, 1: a thin `div.bg-accent-success` strip (a level or status indicator, not a separator).
- DJ, 12: thin strips `bg-dark-bg/30` (6), `bg-dark-bgActive` (4), no class (2). They look like meter segments and fader tracks, which belong to the later DJ fader row. Not confirmed element by element.

## Honest comparison with the draft

- The draft is separate rounded cases with gaps between them on a desk. The app is full-bleed bands: toolbars now end in a moulded step, but they are not separate rounded cases. Getting that needs layout changes (gaps, padding), which this row forbids.
- Dialogs and DJ decks now have the case edge and cast shadow in day light. At night the case edge is a thin lit lip on black; it is weaker than the draft's light spill.
- Night steps were first invisible (black on black); they now carry the lamp wash on the lip.

## Not checked

- Dub deck view: the measurement script did not open it for certain; excluded from the table.
- The `colour` light, mobile widths, and views not listed (VJ, piano roll, arrangement, sample editor).
- Whether an `overflow-hidden` parent cuts a cast shadow in each view (dialogs and decks looked whole in the pictures).
- Scroll and knob-drag frame rate was not measured; the rules add only static box-shadows.

Pictures for the owner: `~/Desktop/DEViLBOX 303 panels/` (tracker, DJ, settings in day light, settings at night; before and after).

## Step 2: separate cases, corners and depth (agent ad887a87, 2026-12-21, not committed)

Owner verdict on step 1: "some have sharp corners and the depth is still missing that is in the drafts".

Measured in the draft (`.db303-case`, day draft `?mobile-mock=db303&quiet`, night draft `?mobile-mock=room&quiet`): gap 16px, radius `5px 5px 4px 4px`, visible lower side 14px, cast shadow `7px 14px 18px`, desk `#35343a` with a radial gradient by day and `rgb(3,3,4)` at night.

What changed, all under `html[data-silver-look]` in `silverPanelLook.ts`:

- `thickCase(night)`: the draft case edge as one box-shadow stack: lit top lip, a 9px lower side built from the draft's own gradient stops, a 1px dark ring around case and lower side, the draft cast shadow, and at night a lamp wash on lip, sides and rim.
- `silverCaseLayoutCss(night)`: the desk colour on the app root, tracker case, DJ view and drum pad frame; gaps of 6px sideways and 13px downwards; the case edge on the app header, the tracker toolbar group (toolbar, scopes and bar row as one case), each docked side panel (pattern order, minimap, pitch, instrument list), the pattern case, the status bar and the DJ top bar. DJ regions get `overflow:visible` so the deck shadows are not cut.
- Every bordered box without a `rounded` class now has a 2px radius; the day raised box has a small cast shadow.
- One component edit: `data-status-bar` on the root of `src/components/layout/StatusBar.tsx`.

Checks (own headless Chrome, 1440x900 day and night, 1100x900 day; tracker, dub deck open, instrument editor, settings, DJ, drum pads):

- Visible panels (3 or more borders, or a blurred outer shadow, larger than 40x24) with corner radius 0: 0 in all 18 runs. The detector does not count bands that have only a background or one or two border sides.
- Page scroll size equals the window in all 18 runs.
- Mouse clicks under each of the 4 channel names land in that channel (day 1440, night 1100).
- `silverPanelLook.test.ts` 9 of 9. `type-check:fast` has 1 error, in the untracked `src/components/visualization/plotDisplay.ts` of another task.

Where the app still differs from the draft:

- Lower side 9px against 14px, gaps 6 and 13px against 16px, to keep pattern rows.
- At night the tracker cases are near black with a thin lit rim; the DJ decks are close to the draft, the pattern case is weaker because its surface is the dark pattern window.
- The instrument editor dialog and the drum pad view have the desk and moulded edges but their inner areas are not separate cases.
- `silverAppLook.tsx` lines 154 and 535 paint the metal on every `.bg-dark-bg` container; the desk rule overrides that with `!important`. No edit of that file is needed.

Not checked: pixel comparison of a non-silver theme (every rule is scoped by the test; a page without the flag carries no `data-silver-look` attribute), the `colour` light, mobile widths, VJ, piano roll, arrangement, sample editor.

Pictures: `~/Desktop/DEViLBOX 303 panels/cases-*.png`, with `cases-draft-vs-app-day.png` and `cases-draft-vs-app-night.png`.

## Step 3: six defects from the owner's FAIL verdict (2026-12-21, not committed, owner test open)

Measured in a headless Chrome with a fresh profile on `localhost:5174/?quiet`, worn finish on, instrument editor open on GTUltraSynth, SidMonSynth and TB303, day and night.

1. GTUltra plates flat with near-sharp corners: TRUE, fixed. Cause: the `SECTION` rule excludes every box that has a token border class (`LINE`), so the GT plates (`bg-dark-bgSecondary border border-dark-border rounded`, `GTSoundDesigner.tsx` line 332) only got the thin `raised` edge with a 3px radius and no lower side. New selector `PLATE` in `silverPanelLook.ts`: a rounded, token-bordered box inside a synth editor gets the same `section` body as the shared editor's sections; a plate inside a plate, anything in `.db303-editor` and every control in `KEEP` keep the thin edge. After: 7 GT plates with 4px radius and the `0 4px 0 1px` lower side, day and night; the one nested box (211x40) stays thin.
2. Pink-red fill: chips FALSE (computed day background `rgb(226,226,229)`, ink `rgb(35,33,38)`, also after a click). The "Voice 1/2/3" and "Hard Restart" toggles are red when on by the shared `.toggle-on` rule already in `silverAppLook.tsx` (`#c2271f` day, `#e0281c` night, glow `rgba(244,85,79,.55) 0 0 6px 1px`). That is the lit-lamp toggle of the draft (`SilverComponentMocks.tsx` line 79, `.scm-toggle.is-on`). Not changed; the pink halo is the glow. Owner decision whether the glow goes.
3. Night plates without edge or lower side: TRUE, fixed for sections and plates. Before: sections `rgb(17,17,21)` on `rgb(12,12,15)` with a weak rim and a `#15151b`/`#060608` lower side. The night `section` now has a lit lip, lamp spill from both sides, a lighter lower side (`#1d1d25` over `#0c0c10`) and a glow on the panel around it, taken from the draft's night case (`hardwareLight.tsx` 152-161). The TB303 face (`.db303-editor`) is excluded from both rules by design and was not changed: at night it has a 5px radius, a thin lit edge and a faint lower side on a near-black desk, weaker than the draft case. Open.
4. Night labels dark grey on black: FALSE. Computed `#e5ecf3` (text, secondary text) and `#bec9d4` (muted) on `#0b0b0e`.
5. SidMon waveform picker, boxes inside boxes: TRUE, fixed under silver. Cause: the keys are `<Button variant="compact" className="flex flex-col ...">` holding a 56x22 picture and a 9px label, but `.btn-compact` fixes the height at 18px (`src/index.css` line 339), so picture and label stuck out of the key face and the key edge crossed them. Rule in `silverAppLook.tsx`: `html[data-silver-look] .btn-compact.flex-col{height:auto}`. After: keys 334x51, picture and label inside, day and night. The same overflow exists under every other theme (measured under `modern`: key 18px, picture outside); it is a component bug in `SidMonControls.tsx` 167-181 and `SoundMonControls.tsx` 271, left alone because the task allowed no change outside the silver look. SoundMon was not measured.
6. Night GTUltraSynth "Loading controls...": FALSE. The editor loads in about 2.5 s; the old picture script waited 2.5 s per synth.

Non-silver check (theme `modern`, `data-silver-look` absent, silver sheet disabled): GT plates 3px radius with no box-shadow, SidMon sections no shadow, keys 18px, a click on the third waveform key moved `aria-pressed` to it.

Tests: `silverPanelLook.test.ts` gained the plate test and the lit-lip test per light, `silverWornFinish.test.ts` the key-height test; the brief's vitest command passes 73 of 73 in 11 files. `type-check:fast` is clean.

Not checked: SoundMon keys, every other format synth that the `PLATE` rule now reaches (only GT and SidMon were measured), the `colour` light, side-by-side pictures with the draft by the owner.
