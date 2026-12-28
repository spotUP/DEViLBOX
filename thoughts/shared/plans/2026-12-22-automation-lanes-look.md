---
date: 2026-12-22
topic: Automation lanes in the pattern view - look and usefulness
tags: [automation, lanes, pattern-editor, design, drafts]
status: draft
---

# Automation lanes in the pattern view: look and usefulness

Step 1 of planning with the owner. Nothing shipped is changed. The owner picks a
direction from the draft page, then somebody builds.

- Draft page: `http://localhost:5174/?quiet&drafts&draft=lanes-look`
- Draft code: `src/components/drafts/AutomationLanesLookDraft.tsx`, `src/components/drafts/lanesLookParts.tsx`
- Owner's screenshot: `~/Pictures/claude-inbox/CleanShot 2026-12-22 at 19.10.44.png`
- Ledger row: AUTOMATION-LANES-LOOK in `thoughts/spot/todos.md`

Owner's words: "the automation lanes looks sad... can we make them nicer? should they
use the full bg area of the channels or something? and be more discreete?"

## 1. What is wrong today

What the screenshot shows: seven thin, bright, saturated vertical lines packed at the
right edge of channels 1 and 2, one on channel 3. Every line is dead straight. No name,
no value, no fill. The lines are brighter than the note text. The rest of the reserved
strip is empty.

Causes, with evidence:

1. **The lane has no room.** Every automated channel reserves one fixed 56 pixel strip
   (`src/hooks/views/automationLaneReserve.ts:10`, `AUTOMATION_LANE_WIDTH = 56`), however
   many lanes it has. The strip is divided by the lane count
   (`src/components/tracker/AutomationLanes.tsx:318` `perLane = Math.floor(autoArea / laneCount)`,
   `:322` `laneWidth = Math.max(4, perLane - 2)`). Seven lanes give 6 pixels each. A
   sweep from 0.6 to 0.4 moves about one pixel. Every curve reads as a straight line.

2. **Most lanes do not move, and are drawn as if they did.** In the 48 songs of
   `public/data/songs/devilbox/303-alt`, 12119 of 15018 curves hold one value from the
   first row to the last. They are knob positions, not movement. Each one still gets a
   full-height line at stroke 1.5, opacity 0.8 (`src/components/tracker/LaneCurvePaths.tsx:91-92`),
   which is louder than the note text. That is the "sad" picture: a bundle of straight
   bright lines that say nothing.

3. **The lane cannot be read.** There is no value readout anywhere. The name is written
   sideways in 9 pixel monospace (`AutomationLanes.tsx:65`) and seven of them overlap.
   Colour comes from the parameter's section (`src/hooks/useChannelAutomationParams.ts:53-75`),
   so cutoff and resonance get the same colour.

4. **The lanes are a page layer on top of the canvas.** The overlay is a DOM/SVG layer at
   z-index 5 (`PatternEditorCanvas.tsx:3859`), moved by writing `style.top` every frame
   (`PatternEditorCanvas.tsx:2936-2947`, `3076-3091`), while the pattern itself is drawn
   in a worker from a posted scroll offset. Two clocks: the lanes can lag the rows by a
   frame. A layout write per frame. The layer cannot go behind the note text, and it
   cannot follow channels that have their own play row.

5. **Dead and duplicated code.** `AutomationLanes.tsx` builds the previous, current and
   next pattern three times with near-identical code. Five lane components have no user
   (section 6).

## 2. Directions

All three are on the draft page next to today's look, on pattern 0 of "Daft Punk - Da
Funk (Alt)" with its seven real TB-303 lanes, in four states (at rest, pointer over a
lane, editing, playing).

Shared by all three:

- A lane held at one value is not drawn as a curve (owner question 2).
- The channel header shows the chosen lane's name in full words and its value at the
  play row, plus one small square per other lane.
- One colour per parameter, not per section (owner question 4).
- GF-4 fit: the header lane list keeps layout A (song lanes first, then pattern lanes).
  A lane created by touching a knob while recording becomes that channel's chosen lane,
  so it is visible at once.

### A. Behind the notes (the owner's idea) - recommended

The whole channel width is the value scale. Left edge is 0, right edge is the maximum.

- **At rest:** the chosen lane is a soft fill (about 13 percent) with a 1 pixel edge,
  behind the note text. Other moving lanes are hairlines. Held lanes are not drawn. No
  width is reserved; channels keep their normal width.
- **On hover:** the lane under the pointer gets full strength; a small tag at the
  pointer shows name and value ("Decay 43").
- **While editing:** an edit mode for one lane. Note text dims to about 35 percent, the
  points become handles, the header reads "Editing Cutoff 75". A mode is needed because
  a plain click in the channel moves the cursor.
- **While playing:** a dot on the curve at the play row; the header value counts live.
- **With many lanes:** seven lanes on a 150 pixel channel stay readable, because six of
  them are hairlines or not drawn. On a 64 pixel drum channel the fill is coarse but a
  sweep is still visible.
- **Cost:** about 3 to 4 days. The curve must be drawn in the worker, as rectangles
  before the text pass, in both `TrackerGLRenderer` and `TrackerCanvas2DRenderer`. A
  DOM-only tint would take a day but would tint the text and keep the two-clock lag.
- **Risk:** the fill competes with selection, cursor row and channel tint colours; needs
  a check in every theme. Rectangle count per frame is not measured yet.

### B. One lane in a rail

- **At rest:** a 40 pixel rail beside the notes shows the chosen lane as a readable
  curve. Each other moving lane is a 3 pixel stripe, stronger where the value is higher.
- **On hover:** stripe under the pointer shows name and value; click makes it the rail lane.
- **While editing:** works at once in the rail. No mode.
- **While playing:** dot on the rail curve, live value in the header.
- **With many lanes:** rail plus six stripes is about 60 pixels, so every automated
  channel is still wider, and the stripes still read as a coloured bundle.
- **Cost:** about 2 days. The DOM layer can stay; the two-clock lag stays with it.
- **Risk:** low. It is today's design with better proportions; it may not look different
  enough to stop being "sad".

### C. Stripes that open

- **At rest:** every moving lane is a 4 pixel stripe at the channel edge. Nothing else.
- **On hover / editing:** the stripe opens a full-size curve over the next channel; that
  is where it is edited.
- **While playing:** stripe brightness at the play row follows the value; header value live.
- **With many lanes:** seven lanes cost 28 pixels.
- **Cost:** about 2 days.
- **Risk:** most discreet, but no curve shape can be read without the pointer, and the
  pop-out covers the neighbour channel while it is open.

## 3. Recommendation

**A.** It is the only direction that removes cause 1 (no room) instead of shrinking it:
the value scale goes from 6 pixels to the full channel width, with no extra width. It is
the most discreet at rest, and it is what the owner asked about. It also forces the lane
into the worker, which removes cause 4. The price is an edit mode and the larger build.

## 4. Build steps for A

1. **Lane samples as data.** New pure function in `src/lib/automation/lanePath.ts`
   (reuse `makeLaneEvaluator`): one `Float32Array` per lane per pattern, 4 samples per
   row, plus a "held" flag when all points share one value. Test: sample values against
   `makeLaneEvaluator` on a held lane, a ramp and a one-point lane.
2. **Colour per parameter.** Replace `getSectionColor` use for lanes with a stable
   colour per parameter key in `src/hooks/useChannelAutomationParams.ts`. Test: cutoff
   and resonance differ; same key gives the same colour across channels.
3. **Worker message.** New `lanes` message in `src/workers/tracker-render.worker.ts`:
   per channel the chosen lane, the other moving lanes, colours, samples. Sent when
   curves, pattern or chosen lane change, never per frame.
4. **Draw in both renderers.** In `src/engine/renderer/TrackerGLRenderer.ts` after the
   row backgrounds and channel tints (near :626-650) and before text: fill rectangles
   for the chosen lane, 1 pixel rectangles for hairlines, using the renderer's own row
   positions (so channels with their own play row are right). Same in
   `TrackerCanvas2DRenderer`. Tests next to `src/engine/renderer/__tests__/channelOverlays2D`
   and `channelOverlaysOverRows`: lane rectangles come before text, inside the channel's
   x range, not drawn for a collapsed channel or a held lane.
5. **Header.** In the channel header of `PatternEditorCanvas.tsx` (`channelAutomationPickers`,
   :539): chosen lane name, live value at the play row, one square per other lane, held
   lanes listed with their value in the picker. Two groups as in GF-4 layout A.
6. **Hover tag and edit mode.** A thin DOM layer only for the pointer tag and the edit
   handles, reusing `useLaneEditing.tsx` with the channel width as the value scale. In
   edit mode the worker dims text for that channel (one flag in the `lanes` message).
   Tests: extend `src/components/tracker/__tests__/useLaneEditing` and `globalLaneEditing`.
7. **Remove the reserve.** Delete the 56 pixel strip from the layout
   (`usePatternEditor.ts:212`, `PatternEditorCanvas.tsx:650`). Update
   `collapsedChannelHidesLanes`, `activeLaneWithoutCurveGetsOwnRow`,
   `curveStaysInOwnRowWhenPrimaryLaneHasNoPoints`, `ghostCurveSkipsChannelWithoutLanes`,
   `laneStrokeZigzag`, `dubLaneVisuals`.
8. **Measure.** Frame stats on a 16-channel song with lanes on every channel, before and
   after; check all themes including one light theme.
9. Song lanes (`GlobalLaneCurves`, `GlobalLaneHeader`) keep their place on top (GF-4
   layout A) and get the same fill style in the same worker pass.

## 5. Old code that goes

No importer today (checked by import search and by JSX-usage search):

- `src/components/tracker/GlobalAutomationLane.tsx`
- `src/components/tracker/AutomationLane.tsx` (only imported by the file above)
- `src/components/tracker/AutomationColumns.tsx`
- `src/components/tracker/AutomationColumn.tsx` (only imported by the file above)
- `src/components/automation/AutomationLaneStrip.tsx` (only named in
  `src/hooks/__tests__/visualizerRafGating.ratchet.test.ts`; update that list)

Goes with direction A:

- `LaneName` and the previous/current/next triple code in `AutomationLanes.tsx`; the
  file shrinks to the hover tag and edit handles.
- `LaneCurvePaths.tsx` for pattern lanes (kept only if edit handles still use it).
- `AUTOMATION_LANE_WIDTH`, `laneReserveWidth`, `laneChannelMask`, `COLLAPSED_CHANNEL_PAD`
  in `automationLaneReserve.ts` (keep `channelLaneParamLists`).
- The per-frame `style.top` / `clipPath` writes for the lane overlay in
  `PatternEditorCanvas.tsx:2936-2947` and `3076-3091`.

Stays: `AutomationCurve.tsx` (used by `AutomationPanel`), `useLaneEditing.tsx`,
`useChannelAutomationParams.ts`.

## 6. Not checked

- No type-check, lint or test run on the draft (main session does that).
- Draft seen in the browser in "As designed" mode in all four states. The Light and
  Dark theme modes were not seen: the click on "Light" did not visibly change the page.
- Rectangle count and frame cost of direction A in the worker are estimates, not measured.
- The Hats lane in the draft is invented (the song has no lane on a drum channel); the
  draft says so on the page.
- Knob recording that creates lanes is currently dead (ledger row WOBBLEBASS,
  `ManualOverrideManager.setOverride` has no caller); the GF-4 "touch a knob" fit
  depends on that fix.

## 7. Questions for the owner

1. **Which direction?**
   - A. Behind the notes (recommended): full channel width, most discreet, needs an edit mode, largest build.
   - B. One lane in a rail: edit with no mode, but every automated channel stays wider.
   - C. Stripes that open: smallest footprint, but no shape is readable without the pointer.
2. **A lane that holds one value from start to end?**
   - Number in the header only (recommended): removes four of five lines from the pattern.
   - Still a faint line: every lane stays visible, the pattern stays busier.
3. **In A, how does editing start?**
   - Click the lane name in the header (recommended): easy to find, one extra click.
   - Hold a key and drag in the channel: fastest, but hidden until learned.
   - A rail appears only while editing: no mode over the notes, but the channel jumps wider.
4. **Colour?**
   - One colour per parameter (recommended): cutoff looks the same on every channel, more colours on screen.
   - One colour per channel, only the chosen lane coloured: calmer, but other lanes can only be told apart by pointing.

## 8. Owner's decisions (2026-12-22, all four as recommended)

1. Look: A, behind the notes, full channel width.
2. A lane held at one value is not drawn; its name and value stand in the channel header only.
   CHANGED by the owner 2026-12-23: a held lane away from its resting value is drawn as a thin straight line; at rest it stays hidden.
3. Editing starts with a click on the lane name in the channel header.
4. One colour per parameter, the same on every channel.

Build order: part 1 = steps 1 to 4 (samples, colours, worker, renderers); part 2 = steps 5 to 7 and 9 (header, hover, editing, strip removed, song lanes, section 5 deletions); part 3 = step 8 (measure, themes). Nothing is pushed before part 2 is done, because part 1 alone shows the curves twice.

## 9. Look E: stripes of bars that open (draft 2026-12-28, not decided)

Owner on the draft, 2026-12-28: "a combination of c and d?" and "d dont need the line when it has the bars".
Draft: `?drafts&draft=lanes-look`, section E, first on the page (`src/components/drafts/LaneBarsLook.tsx`, prop `fold`).

What the draft shows:
- At rest every lane is an 8 pixel stripe of one small bar per row. Seven lanes take 56 pixels, today's slot.
- Pointer over a stripe: name and value at that row (tag and channel header). Nothing opens.
- Click: that one lane opens to the 24 pixel bar lane of D (Paint, Ramp, Erase). It lies over what is to its right, so no channel changes width and no note moves. Click another stripe to change lane; Escape or a click outside closes.
- Playing: stripes stay, the bar on the play row is at full strength, the header shows the value there.
- Bars only, in D and E: no line over the bars. Set = full bar, Slide = thinner and paler bar, no command = pale bar at the held value.

What the real build takes:
1. Lane data per row. The bars need a value and a kind (Set, Slide, none) per row. Either the lanes become effect commands (the open question of this plan), or the bars are sampled from today's points with `makeLaneEvaluator` (`src/lib/automation/lanePath.ts`) and a paint writes one point per row. The draft's pure functions (`src/components/drafts/laneBarsDraftState.ts`: paint, ramp, erase, values) move to `src/lib/automation/` with their tests.
2. Width. `src/components/tracker/automationLaneReserve.ts`: the reserve becomes 8 pixels times the lane count of the channel instead of the fixed 56 (`AUTOMATION_LANE_WIDTH`). The open lane reserves nothing.
3. Drawing. The closed stripes are drawn where the lanes are drawn now (the page layer over the pattern, or the worker renderer `TrackerGLRenderer` if part 1 of section 4 has landed): one rect per row per lane, only the visible rows. The open lane is a DOM layer over the pattern, scrolled with it, so it can lie over the next channel.
4. Editing. Pointer handling of the open lane replaces the point drag of today's lane editor; Paint, Ramp and Erase as one undo step per drag; the tool choice sits in the lane's right-click menu or the channel header. Keyboard: Escape closes.
5. Header. Name and value of the lane under the pointer or the open lane, as in section 4 step 5.
6. Tests: the moved state tests, one for the reserve width, one for open and close without a width change.

What it cannot do:
- No value between two rows: a change inside a row (tick-level sweep) cannot be drawn or shown.
- No curve handles: a curved shape is painted row by row and changed by painting again. Only the straight ramp is one gesture.
- An 8 pixel stripe shows about 6 steps of value: the shape, not the number. The number comes from the pointer or the header.
- A 24 pixel open lane gives the mouse about 22 steps; exact values need typing or a wider open lane.
- While a lane is open it hides the stripes to its right (up to 16 pixels) or the first 16 pixels of the next channel.
- Lanes cannot lie over each other, so the channel is 8 pixels wider per lane, held lanes included unless they are hidden as in decision 2.

Not measured: drawing cost of 64 rects per lane in the real renderer; how the open lane behaves at tracker zoom levels other than 100 percent.
