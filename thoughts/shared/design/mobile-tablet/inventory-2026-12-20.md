---
date: 2026-12-20
topic: Phone and tablet inventory of every DEViLBOX view, round 1
tags: [mobile, tablet, touch, inventory, mockups]
status: round 1 done (inventory + mockups + questions); no production view changed
---

# Phone and tablet inventory, 2026-12-20

Round 1 of "make all DEViLBOX views awesome on mobiles and tablets". This file is the inventory.
The mockups are in the app at `http://localhost:5174/?mobile-mock` (development builds only,
source `src/components/mobile-mock/`). Earlier work: `thoughts/shared/plans/2026-09-22-responsive-mobile.md`
(decisions D1 to D6; phases 4 and 5 still open).

## How this was checked

- **MEASURED** = real Google Chrome, headless, fresh profile, relay port blocked, touch and coarse pointer
  emulated, empty song, `/?quiet`, at 390x844, 844x390, 820x1180 and 1180x820. For each view or dialog the
  DOM was read: document overflow, every visible interactive element, its size, and whether it sits outside
  the viewport with no scroll container to reach it ("clipped").
- **READ** = code only (counts of `onContextMenu`, hover-only classes, `onDoubleClick`, `useResponsive` use
  per directory). A grep count proves a spelling, not completeness.
- **NOT CHECKED**: any real phone or tablet. So nothing here covers the on-screen keyboard covering inputs,
  safe areas (notch, home indicator), iOS Safari audio unlock, real scroll and pinch behaviour, or
  performance. Emulated touch in headless Chrome is not a finger.

## What the app mounts (from the code, not from memory)

`src/stores/uiViews.ts`: `MAIN_VIEWS = ['tracker', 'dj', 'drumpad', 'vj']`, tracker sub-views
`['tracker', 'grid', 'pianoroll', 'matrix']`. There is no mixer, studio or arrangement main view: the mixer,
effects, instrument editor, file browser, settings, export, help and the rest are dialogs or panels opened
from the tracker (lazy imports in `src/App.tsx`). `src/components/studio/` and `arrangement/` hold 2 files
each and are not reachable as views.

Phone shell (`MobileMenu` + 3-tab `MobileTabBar`) mounts only when `isPhone` (coarse pointer + short
viewport, decision D1). MEASURED: present at 390x844 and 844x390, absent at 820x1180 and 1180x820. **A
tablet gets the unchanged desktop tree.**

## Main views (MEASURED)

Columns: visible interactive elements / under 44 px / under 32 px / under 24 px / clipped and unreachable.
No view has document-level horizontal overflow at any size.

| View | 390x844 | 844x390 | 820x1180 | 1180x820 |
|------|---------|---------|----------|----------|
| Tracker | 42 / 28 / 18 / 10 / 0 | 59 / 45 / 36 / 30 / 0 | 117 / 117 / 116 / 96 / 1 | 131 / 131 / 130 / 110 / 0 |
| DJ | 38 / 23 / 22 / 8 / 0 | 38 / 23 / 22 / 8 / 0, 10 below the fold | 55 / 42 / 32 / 17 / 0 | 76 / 56 / 44 / 28 / 0 |
| Drum pads | 35 / 25 / 23 / 3 / 6 | 35 / 33 / 31 / 11 / 0 | 43 / 35 / 33 / 4 / 1 | 43 / 35 / 33 / 4 / 0 |
| VJ | 12 / 10 / 1 / 0 / 0 | 12 / 10 / 1 / 0 / 0 | 10 / 10 / 2 / 0 / 0 | 10 / 10 / 2 / 0 / 0 |

- **Tracker.** Works: phone shell, no overflow, grid uses finger metrics on phones. Breaks: on a tablet every
  one of 117 to 131 controls is under 44 px and 96 to 110 are under 24 px (desktop toolbar, transport, order
  list, instrument list). "Start live collaboration" is clipped at 820 wide. Phone landscape: 30 of 59 under
  24 px. Pattern editing depends on a hardware keyboard for most commands (READ).
- **DJ.** Works: draws at every size. Breaks: no phone or tablet handling in `DJView` (READ; decision D4 said
  tablet and up). Phone landscape leaves 10 controls below the fold; 22 of 38 targets under 32 px on a phone.
- **Drum pads.** Breaks: 6 controls clipped and unreachable at 390 wide ("Kill all effects", "Performance
  mode", "Click to rename", bank "A"); 31 of 35 under 32 px in phone landscape. No responsive code (READ).
- **VJ.** Small surface; 10 of 12 controls under 44 px but only 1 or 2 under 32 px. Lowest priority.

## Dialogs and panels (MEASURED)

| Surface | Result |
|---------|--------|
| Instrument editor (`EditInstrumentModal`) | 372 to 408 controls, nearly all under 32 px, about 300 to 314 under 24 px. At 390 wide 14 are clipped and unreachable, among them "Cancel", "Add Instrument", "Sampler", "Switch to Hardware UI"; 28 more sit behind sideways scroll. 240 to 310 are below the fold at every size. |
| Master effects | 315 controls, 312 to 313 under 24 px. At 390 wide "Save current effects as...", "Pop out to separate window" and "Close" are clipped and unreachable; 48 behind sideways scroll; 285 to 305 below the fold. |
| Settings | 358x667 box on a phone in portrait: all 28 controls under 32 px, 24 under 24 px, 5 behind sideways scroll. At 844x390 the box is 672x395 and extends outside the viewport; 9 controls below the fold. Fits on tablets. |
| Help | Full screen. Tabs clipped: "Standard effects", "Chip effects", "Tutorial" at 390; "Tutorial" at 844 and 820. Labels are uppercase (against the standard theme). |
| Export | Fits at every size. 3 of 10 targets under 32 px. |
| Drum pad dialog | 390x388 at 390 wide with 6 controls clipped; 29 of 31 targets under 32 px. |
| Song metadata | Fits. All 26 targets under 44 px; 12 below the fold at 844x390. |
| Channel / instrument effects | Did not open with an empty song. NOT MEASURED. |

## Read in code only (not measured)

Per directory under `src/components/`: files / `onContextMenu` / hover-only styling / `onDoubleClick` /
files using `useResponsive` or `isPhone` / long-press handling.

| Directory | Counts | Note |
|-----------|--------|------|
| tracker | 75 / 7 / 8 / 4 / 7 / 2 | Right-click menus on channel header, cells, order list; 2 have a long-press path. |
| instruments (incl. editors, hardware faceplates, DB303) | 327 / 8 / 17 / 6 / 47 / 1 | Faceplates are drawn at fixed size; behaviour on a narrow screen not measured. |
| effects | 39 / 1 / 1 / 2 / 0 / 0 | No responsive code at all. |
| dj | 72 / 7 / 8 / 9 / 2 / 0 | 9 double-click actions and 7 right-click menus have no touch equivalent. |
| vj | 11 / 0 / 1 / 0 / 0 / 0 | |
| drumpad | 15 / 1 / 0 / 1 / 2 / 0 | |
| jukebox | 1 / 0 / 0 / 1 / 0 / 0 | `JukeboxPanel` reads `isPhone`. Not measured. |
| studio | 2 / 0 / 0 / 1 / 0 / 0 | Not a mounted view. |
| arrangement | 2 / 2 / 1 / 1 / 1 / 0 | Not a mounted view. |
| pedalboard | 3 / 0 / 0 / 0 / 1 / 0 | Not measured. |
| dub | 8 / 0 / 0 / 0 / 1 / 0 | Decision D2: full-screen sheet from transport on phones. Not measured. |
| dialogs (file browser, Modland / HVSC search, settings, metadata) | 47 / 2 / 3 / 2 / 12 / 0 | `FileBrowser`, `FilePreviewPanel` read `isPhone`. File browser not measured. |
| help | 2 / 0 / 0 / 0 / 2 / 0 | |
| tour | 3 / 0 / 1 / 0 / 0 / 0 | Anchors to desktop controls; not measured on a phone shell. |

Touch helpers that exist and are mostly unused: `BottomSheet`, `SwipeablePanel`, `TouchTarget`,
`LongPressContextMenu`.

## The five worst problems today

1. Instrument editor: about 400 controls under 24 px, and at 390 wide "Cancel" and "Add Instrument" cannot be
   reached at all.
2. Master effects: 315 controls under 24 px, and at 390 wide "Close" cannot be reached.
3. Tablets get the desktop tree: 96 to 110 tracker controls under 24 px, no touch shell.
4. Settings in phone landscape extends outside the viewport; 9 controls below the fold of a box that is
   itself cut.
5. Drum pads clip 6 controls on a phone in portrait; DJ leaves 10 below the fold in phone landscape, and
   its double-click and right-click actions have no touch path.

## Mockups

Index: `/?mobile-mock`. One screen full size: `/?mobile-mock=<id>`.

| Id | Screen | Idea |
|----|--------|------|
| `shell-a` | Navigation A (default) | Bottom tabs on a phone in portrait, left rail otherwise; instrument side panel on tablets. |
| `shell-b` | Navigation B | View name opens a sheet of views; transport docked at the thumb (right edge in phone landscape). |
| `tracker-a` | Tracker A (default) | Grid first at finger rows; input dock with Notes / Values / Edit; order and instruments as sheets on phones, side column on tablets. |
| `tracker-b` | Tracker B | One channel in focus with all columns and a piano; other channels as an overview. |
| `dj-a` | DJ A (default) | Both decks always visible; deck, mixer, deck when wide. |
| `dj-b` | DJ B | One deck in focus, the other as a strip; crossfader always at the bottom. |
| `browse` | Song browser and jukebox | Search, source tabs, 52 px rows, preview beside the list on tablets, jukebox as a now-playing bar. |
| `instrument` | Instrument editor | One knob section per tab on phones, all sections on tablets; hardware view pans at full size. |
| `mixer` | Mixer and effects | Strips scroll sideways, master pinned, effect chain of the selected channel under or beside. |
| `drumpad` | Drum pads | Pads fill the short side; pad knobs take the rest. |
| `settings` | Settings | Full page with groups in place of a centred box. |

No mockup yet: VJ, dub deck, pedalboard, export, help, tour, song metadata, piano roll / grid / matrix
sub-views, and the real hardware faceplates (the instrument mockup only shows the pan-at-full-size idea with
stand-in knobs).

Mockup measurements are in the ledger row MOBILE-TABLET-ALL-VIEWS and the round 1 report.

## Open questions for the owner

See the round 1 report; answers get written back here.

## Owner decisions, 2026-12-20

- Navigation: bottom tabs (shell-a), side rail on tablet.
- Phone tracker: tracker-a, grid first, channels scroll sideways.
- Phone DJ: both decks stacked (dj-a). Replaces D4 "tablet and up".
- Phone knobs: one section per tab; every knob stays available.

Second set of answers, same day:

- Hardware faceplates and DB303 on a phone: owner's words "redesign to fit with phone size in mind". So a phone
  version of each panel, not a scaled or panned desktop panel. Every control stays available.
- Tablets: the touch layout with side panels, targets of at least 44 px.
- Tab bar: Tracker, DJ, Pads, Browse and menu.
- Mockups stay on the local network; no flag on the hosted site.

## Round 2 (2026-12-20)

Page: `http://localhost:5174/?mobile-mock` (index, four frames per screen) and `?mobile-mock=<id>` (one screen at window size). Development only.

### Screens

| id | Screen | State |
|----|--------|-------|
| shell | Settled shell: bottom tabs on a phone in portrait, 72 px side rail elsewhere; entries Tracker, DJ, Pads, Browse, menu | settled, variants b removed |
| dj, pads, browse, menu | The same shell opened on that entry | settled |
| db303 | DB303 phone redesign (portrait, landscape) and tablet | new |
| faceplate | Elements faceplate drawn from the Eurorack panel parts | new |
| instrument, mixer, settings | Round 1 screens with the touch fixes | kept |
| effects | Master effects (pedalboard): chain list, reorder, bypass, open effect's knobs | new |
| dub | Dub deck: 29 move pads, deck, sends and bus | new, sampled controls |
| vj | VJ view: full-bleed picture, layer tabs, preset list | new |
| export | Export dialog: 9 kinds, range, format, 12 native targets | new |

### Round 1 defects fixed

- Toggle: `TouchToggle` wraps the real Toggle in a 60 x 44 px switch target.
- dj at 844 x 390: 56 px knobs behind a three-tab strip per deck (Hot cues, Equalizer, Loop and pitch).
- Piano strip: white keys at least 52 px, black keys 44 px.
- Deck B uses the highlight accent, deck A the primary accent.
- Search field in Browse and the action button in panel headers are 44 px high.

### DB303: 75 of 75 controls placed

Source: `JC303StyledKnobPanel` and `docs/SYNTH_TB303.md`; the list is `src/components/mobile-mock/mockInventories.ts` (`DB303_CONTROLS`), with a count test.

| Section | Controls |
|---------|----------|
| Header (engine, preset) | 2 |
| Classic (cutoff, resonance, envelope modulation, decay, accent, tone, level, two wide switches) | 9 |
| Oscillator | 6 |
| Mojo (with the Korg filter group) | 17 |
| Low Frequency Oscillator | 8 |
| Devil Fish | 18 |
| Effects | 15 |

Finding: the real DB303 panel has no sequencer controls. Accent and slide are set per note in the pattern grid, so "sequencer control" has no row here.

Layout: the classic row stays in view at all times, as on the hardware. Phone portrait: classic in four columns, the other five sections behind a tab strip with each section's colour bar. Phone landscape: classic in a left column, sections in six columns on the right. Tablet: classic in one row of 72 px knobs, all five sections open as panels.

### Elements faceplate: 50 of 50 controls placed, plus 3 lights

Exciter 9 columns (knob, and where the module has them the attenuverter and its jack), resonator 7, 3 buttons, 3 settings, 8 jacks, 3 model choices. List: `ELEMENTS_*` in `mockInventories.ts`.

### General pattern for the other faceplates

1. The printed sections of the panel become pages, named as printed (Exciter, Resonator, Play and patch). One page per tab on a phone; all pages stacked on a tablet.
2. Each page is drawn with the same panel parts (`ModulePanel`, `EurorackKnob`, `Jack`, `Led`, `PushButton`), so it still reads as that module: same panel colour, same knob caps, same printed labels.
3. Signal-flow order of the panel is kept from left to right and from top to bottom.
4. An attenuverter and its jack stay directly under the knob they modulate, joined by a printed line.
5. Phone landscape reflows a page to one row of knobs; nothing is scaled below 44 px (jack scale 1.5, button scale 1.75, knob radius 22 or more).
6. Each faceplate gets its control list and a count test before it is drawn.

### Measurement (headless Chrome, 390x844, 844x390, 820x1180, 1180x820)

All 14 screens at all four sizes: no document overflow, no interactive target under 44 px, no control outside the view without a scroll container. Not measured: the hidden tabs of each tabbed screen (only the open tab was measured), real devices, safe-area insets, the on-screen keyboard.

### Open questions for the owner

1. DB303 look on a phone: token panel with section colour bars (drawn now), or the drawn silver TB-303 style panel?
2. DB303 section tabs on a phone in portrait: one scrolling row (drawn now), or two rows with all five visible?
- Update 2026-12-20: the silver look is now drawn too, with a Silver/Theme switch in the top bar (`&look=theme` opens the theme version). Phone tabs are two rows (owner choice).
3. Dub deck on a phone: moves page first (drawn now), or deck controls first?
4. VJ on a phone: preset list as a sheet over the picture (drawn now), or full-screen picture with a swipe between presets?

### Left for round 3

Done in round 3 (2026-12-23), control lists in `src/components/mobile-mock/round3Inventories.ts` and `moduleInventories.ts`:

- Dub deck: 148 of 155 rows placed; 7 rows have no place on a touch page, each with a written reason in the list.
- Hardware faceplates by the pattern above: Rings 27, Plaits 28, Braids 23, Lace 62 controls.
- Piano roll 5 of 5, arrangement 32 of 32, song information 29 of 29, help 14 of 15, save 22 of 25.

Still left:

- Return equalizer of the dub deck (one button now) and the controller-shaped deck.
- The other panels of `HardwareUIWrapper.tsx` (`DEDICATED_UI_MAP`, about 36): no control list yet.
- Measurement of every tab of the tabbed screens, and a check on a real phone and tablet.

## Real app against the owner's decisions: shell and tracker (2026-12-25)

Measured in a headless Chrome with touch emulation at 390x844, 844x390, 820x1180, 1180x820 and 1440x900, on the tracker view of the real app (`/?quiet`). "Small" = a visible control under 44 px on one side. "Covered" = a control whose centre lies under another control.

| Part | Decision | Existed before 2026-12-25 | Missing before | State after this part |
|------|----------|---------------------------|----------------|-----------------------|
| Shell, phone | Bottom tabs: Tracker, DJ, Pads, Browse, menu | Yes: `MobileTabBar`, fixed bottom bar upright, 78x52 px tabs; top bar hidden on touch (`useTopBarHidden`) | Nothing | Unchanged |
| Shell, phone sideways and tablet | Side rail | Yes: `MobileTabBar orientation="rail"`, 72 px rail, 71x52 px tabs | Nothing | Unchanged |
| Tracker tree | One tree, panels as sheets | Yes: `ResponsivePanel`, `MobilePanelBar` (Toolbar, Instrument, Order, Options, Pitch, Pattern Library, Mixer) | Buttons 36 px high; the open one was a bright outline over a see-through fill; collapse header 27 px | 44 px, solid fill for the open one |
| Tracker bar above the grid | Transport in the top bar | Yes: `MobileTransportBar` | Targets 24 to 32 px; "PAT", bold 8 px labels; instrument name cut at 12 letters; a second channel stepper beside the one in the grid header | Every target 44 px; full words; one channel stepper (grid header) |
| Input dock (tracker-a) | Dock under the grid: Notes, Values, Edit, plus Undo and Clear cell | A piano fixed over the page (`.mobile-pattern-input`, `src/index.css:1463`) with a hex grid | It covered Fullscreen editor and the Dub Deck header; black keys covered white keys; no Edit tab; no Undo | Built: dock in the page flow, three tabs, 44 px keys, nothing covered |
| Input dock, phone sideways | Dock as a column at the right | No | All of it | Built: 330 px column, the tracker keeps that width free |
| Grid header, phone | One channel, stepped in the header | Yes, upright only: 36 px steppers, 26 px name field, 22 px Mute and Solo, 20 px colour | 44 px; sideways the phone got the desktop header (20 px buttons) | 44 px, both ways; one row sideways, two rows upright |
| Instruments, phone | Sheet from the top bar | Only the select in the bar; the list panel is hidden on a phone | The sheet | Not built (next part) |
| Order list, phone | Sheet from the top bar | Yes, as the "Order" button of `MobilePanelBar` | An icon button in the top bar as drawn | Left as the "Order" button |
| Edit tab | Select, Copy, Cut, Paste, Insert, Delete, Transpose | Copy, Cut, Paste in a long-press menu | Insert row, Delete row, Transpose, Select | Built except Select (the grid selects by drag) |
| Tracker, tablet | Touch layout with side panels (Order list, Instruments) | The desktop tree beside the rail | Touch sizes: 84 of 92 controls (upright) and 95 of 100 (sideways) are under 44 px | Not built (next part); 82 and 93 now |
| DJ, phone | dj-a stacked | `DJView` with one deck per tab | To be measured | Next part |
| Faceplates, DB303, phone | Redesigned, one knob section per tab | DB303 phone panel exists (MOBILE-BUILD-C) | To be measured per panel | Next part |

Numbers, tracker view (controls / cut off / small / covered):

| Size | Before | After |
|------|--------|-------|
| 390x844 | 46 / 0 / 27 / 7 | 51 / 0 / 3 / 0 |
| 844x390 | 55 / 0 / 38 / 6 | 51 / 0 / 3 / 0 (the checker names "Mixer": it is the last button of the panel bar, reached by scrolling the bar sideways) |
| 820x1180 | 92 / 0 / 84 / 0 | 92 / 0 / 82 / 0 |
| 1180x820 | 100 / 0 / 95 / 0 | 100 / 0 / 93 / 0 |
| 1440x900 | 114 controls | 114 controls, every rectangle the same as before |

The 3 small controls left on a phone: "Show loudness meter" in the status bar (25x16) and the two buttons of a notification (18x18).

## Build part 2, tablet tracker (2026-12-25, agent mobiletablet2, not committed)

Built from the mockup (`?mobile-mock`, tracker-a, tablet forms). One rule decides the layout:
`src/components/tracker/mobile/trackerTouchLayout.ts` (phone: dock under the grid or at the side; tablet:
dock under the grid plus a side column; desktop: nothing). The tablet signal is `isTouchTablet`
(`src/hooks/useBreakpoint.ts`): a coarse pointer that is not a phone, the same signal the shell rail uses.

| Part | Tablet, after this part |
|------|-------------------------|
| Bar above the grid | `MobileTransportBar` of part 1 (44 px) |
| Toolbar, Instrument knobs, Options, Pitch | Sheets, reached from `MobilePanelBar` (`ResponsivePanel tablet="sheet"`) |
| Editor controls | Collapsed header, 44 px (`tablet="collapse"`); Scopes hidden |
| Grid | Touch grid of part 1 (tap, swipe, one 44 px channel header for the cursor's channel); every channel that fits stays in view (`phoneChannelScroll`) |
| Input dock | Part 1's dock under the grid (Notes, Values, Edit, Undo, Clear cell) |
| Side column | Order list (two fifths) over Instruments, 240 px upright and 320 px sideways, rows 44 px; the desktop order strip and instrument column are not drawn |

Not measured in a browser (no headless Chrome in this part): the control counts at 768x1024, 1024x768,
820x1180 and 1180x820, and "nothing covered or cut". No pictures. Known gaps: the grid has no name over
each channel on a tablet (only the cursor's channel is named in the header); controls inside the sheets
(toolbar, knobs, options) keep their desktop size; Pattern Library and Mixer open as desktop docks.

## Build part 3, Instruments sheet and instrument editor (2026-12-25, agent mobile3, not committed)

Rule: `src/components/instruments/mobile/instrumentTouchLayout.ts` (phone = `isPhone`, tablet = `isTouchTablet`).

| Part | Phone (390x844, 844x390) | Tablet (820x1180, 1180x820) | Desktop |
|---|---|---|---|
| Instrument list (choose, add, duplicate, delete and the rest of the row menu) | Button "Instruments" in the editor header opens the same `InstrumentList` as a bottom sheet; it closes when an instrument is chosen | Side panel at the left, as before | unchanged |
| Rename, previous / next, Browse Synths, Add Instrument, Save, Pop Out, Close, Sound / Effects | Editor header, wraps, 44 px high | the same | unchanged |
| Knob sections | One section per tab (`PhoneSectionTabs`): the cards the editor already flows into columns (`flowItems`), one shown at a time, tab strip stays at the top and scrolls sideways inside itself | All sections, two columns (`instrument-touch-columns`) | unchanged |
| Preset choice, visualizer, macros and modulators | Above the sections, in the present `EditorHeader`, always shown | the same | unchanged |
| Hardware faceplate | `FaceplateTouchFrame` in `HardwareUIWrapper`: whole panel fitted to the width, buttons Zoom out / Zoom in / Fit width, pan by dragging inside the frame | the same | unchanged |
| Create instrument | Synth list as a strip above the editor, so Cancel and Add Instrument stay on screen | two columns as before | unchanged |

Not a second editor: the tabs hide and show the present editor's own cards. An editor with no flow container
(`.synth-editor-content` / `.synth-controls-flow`, or `data-editor-sections` of the layout-driven `DOMSynthPanel`) or with one card stays one scrolling page: the TB-303 panel (DB303, next part), the sample editor, and the DX7 knob view, which has its own tabs Voice / Operators / Modulation / Library.

Known gaps of part 3 (not measured in a browser, no pictures):
- Faceplates the dispatcher mounts without `HardwareUIWrapper` (Furnace FM / PSG / Wave / PCM / instrument editor panels, PT2 and FT2 sample panels) have no fit frame yet.
- Touch size is a rule on `button`, `input`, `select`, tabs, switches and knobs inside `.instrument-touch`; no count of controls under 44 px was taken.
- Section titles are the editors' own heading text; a card with no heading is "Section N".

Next parts: DJ view (dj-a stacked), the remaining faceplates and their phone redesign, DB303, piano roll, arrangement, real device.


State at hand-back of part 3 (2026-12-25): the phone test is RED on DX7 (2 section cards in the editor body, tab strip never appears; cause not found). Proven in the test: plain synth, 5 sections, each reachable by tab. Not proven: TB-303, Surge and sampler (0 section cards without the engine, one page in the test). Nothing was rendered in a browser.
