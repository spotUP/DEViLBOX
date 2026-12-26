# TB-303 Devil Fish hardware panel: parameter audit, 2026-12-26

Ledger row: TB303-HW-PANEL (`thoughts/spot/todos.md`). Component: `src/components/instruments/hardware/TB303DevilFishPanel.tsx`.

Layout sources (reference only, nothing copied into the app, no maker name or logo on the panel):
1. Main: the owner's picture of a silver Devil Fish style 303 clone (URL in the ledger row). Case, control placement and proportions come from it.
2. Second: the Devil Fish photo in the Synthtopia article named in the ledger row, for anything the first does not show. Not needed in the end: the first picture shows every control.

Source of the control list: `db303PhoneControls()` in `src/components/instruments/controls/DB303PhonePanel.tsx` (the table both the phone panel and the new panel draw from) and the present desktop panel `JC303StyledKnobPanel.tsx`. Handlers: `useDB303Panel.ts`. The earlier inventory of the same 75 controls: `thoughts/shared/research/db303-phone-inventory-2026-12-24.md`.

Result: 75 of 75 controls exposed. Not applicable: the picture's parts listed at the end, each with its reason.

MIDI route column: `pk(key)` is the hook's parameter key (the present panel passes the same `paramKey`, so MIDI CC, automation and the knob fast path are the same); "as today: none" means the present panel has no MIDI route for that control either.

"Main" = always on the panel. "Page X" = on the lower section's page X (pages hold only controls no real unit has, plus Devil Fish settings the picture has no part for).

| # | Control | Kind | Place on the picture | Place on the new panel | Config key | MIDI route | Status |
|---|---------|------|----------------------|------------------------|------------|-----------|--------|
| 1 | Engine | select | none | Main, top strip (where the picture has its first jack group) | `engineType` | as today: none | exposed |
| 2 | Preset | select | none | Main, top strip | preset load | as today: none | exposed |
| 3 | Cutoff | knob | knob row, 2nd | Main, knob row, 2nd | `filter.cutoff` | `pk('cutoff')` | exposed |
| 4 | Resonance | knob | knob row, 3rd | Main, knob row, 3rd | `filter.resonance` | `pk('resonance')` | exposed |
| 5 | Envelope Modulation | knob | knob row, 4th ("Envelope") | Main, knob row, 4th | `filterEnvelope.envMod` | `pk('envMod')` | exposed |
| 6 | Decay | knob | knob row, 5th | Main, knob row, 5th | `filterEnvelope.decay` | `pk('decay')` | exposed |
| 7 | Accent | knob | knob row, 6th | Main, knob row, 6th | `accent.amount` | `pk('accent')` | exposed |
| 8 | Tone (tuning) | knob | knob row, 1st ("Tune") | Main, knob row, 1st | `tuning` | `pk('tuning')` | exposed |
| 9 | Level | knob | second row, large "Volume" knob | Main, second row, large knob | `volume` | `pk('volume')` | exposed |
| 10 | Wide Cutoff | toggle | none | Main, knob row centre (where the picture has its face drawing) | `devilFish.extendedCutoff` | as today: none | exposed |
| 11 | Wide Envelope Modulation | toggle | none | Main, knob row centre | `devilFish.extendedEnvMod` | as today: none | exposed |
| 12 | Waveform (knob; Saw / Pulse switch on hosts with `waveformSwitch`) | knob / toggle | second row, "Wave" slide switch | Main, second row, Wave place | `oscillator.waveformBlend` | `pk('waveform')` | exposed |
| 13 | Pulse Width | knob | none | Page Oscillator | `oscillator.pulseWidth` | `pk('pulseWidth')` | exposed |
| 14 | Pitch to Pulse Width | knob | none | Page Oscillator | `oscillator.pitchToPw` | `pk('pitchToPw')` | exposed |
| 15 | Sub Oscillator | knob | far left: "Level" switch and "Sub Osc" button | Main, second row, far left | `oscillator.subOscGain` | `pk('subOscGain')` | exposed |
| 16 | Sub Wave | knob | none | Page Oscillator | `oscillator.subOscBlend` | `pk('subOscBlend')` | exposed |
| 17 | Bass | knob | none | Page Mojo | `devilFish.passbandCompensation` | `pk('passbandCompensation')` | exposed |
| 18 | Rez | knob | none | Page Mojo | `devilFish.resTracking` | `pk('resTracking')` | exposed |
| 19 | Saturation | knob | none | Page Mojo | `devilFish.filterInputDrive` | `pk('filterInputDrive')` | exposed |
| 20 | Bite | knob | none | Page Mojo | `devilFish.diodeCharacter` | `pk('diodeCharacter')` | exposed |
| 21 | Tension | knob | none | Page Mojo | `devilFish.duffingAmount` | `pk('duffingAmount')` | exposed |
| 22 | Low Pass / Band Pass | knob | none | Page Mojo | `devilFish.lpBpMix` | `pk('lpBpMix')` | exposed |
| 23 | Stage Nonlinearity | knob | none | Page Mojo | `devilFish.stageNLAmount` | `pk('stageNLAmount')` | exposed |
| 24 | Filter | select | none | Page Mojo | `devilFish.filterSelect` | as today: none | exposed |
| 25 | Korg Filter On | toggle | none | Page Mojo | `devilFish.korgEnabled` | as today: none | exposed |
| 26 | Korg Bite | knob | none | Page Mojo, always drawn | `devilFish.korgBite` | `pk('korgBite')` | exposed |
| 27 | Korg Clip | knob | none | Page Mojo, always drawn | `devilFish.korgClip` | `pk('korgClip')` | exposed |
| 28 | Korg Cross Modulation | knob | none | Page Mojo, always drawn | `devilFish.korgCrossmod` | `pk('korgCrossmod')` | exposed |
| 29 | Korg Q-Sag | knob | none | Page Mojo, always drawn | `devilFish.korgQSag` | `pk('korgQSag')` | exposed |
| 30 | Korg Sharp | knob | none | Page Mojo, always drawn | `devilFish.korgSharpness` | `pk('korgSharpness')` | exposed |
| 31 | Korg Stiff | knob | none | Page Mojo, always drawn | `devilFish.korgStiffness` | as today: none | exposed |
| 32 | Korg Warm | knob | none | Page Mojo, always drawn | `devilFish.korgWarmth` | as today: none | exposed |
| 33 | Korg Filter FM | knob | none | Page Mojo, always drawn | `devilFish.korgFilterFm` | as today: none | exposed |
| 34 | LFO On | toggle | none | Page LFO | `lfo.enabled` | as today: none | exposed |
| 35 | LFO Wave (6 buttons) | buttons | none | Page LFO | `lfo.waveform` | as today: none | exposed |
| 36 | LFO Rate | knob | none | Page LFO | `lfo.rate` | `pk('lfoRate')` | exposed |
| 37 | LFO Contour | knob | none | Page LFO | `lfo.contour` | `pk('lfoContour')` | exposed |
| 38 | LFO Pulse Width Modulation | knob | none | Page LFO | `lfo.pwmDepth` | `pk('lfoPwmDepth')` | exposed |
| 39 | LFO Pitch | knob | none | Page LFO | `lfo.pitchDepth` | `pk('lfoPitchDepth')` | exposed |
| 40 | LFO Filter | knob | none | Page LFO | `lfo.filterDepth` | `pk('lfoFilterDepth')` | exposed |
| 41 | LFO Tension | knob | none | Page LFO | `lfo.stiffDepth` | `pk('lfoStiffDepth')` | exposed |
| 42 | Devil Fish On | toggle | none | Page Devil Fish | `devilFish.enabled` | as today: none | exposed |
| 43 | Filter FM | knob | second row, "Filter FM" knob | Main, second row | `devilFish.filterFmDepth` | `pk('filterFmDepth')` | exposed |
| 44 | Filter Tracking | knob | knob row, 11th | Main, knob row, 11th | `devilFish.filterTracking` | `pk('filterTracking')` | exposed |
| 45 | Slide | knob | second row, "Slide Time" knob | Main, second row | `slide.time` | `pk('slideTime')` | exposed |
| 46 | Slide Curve (Linear / Exponential) | buttons | none | Page Devil Fish | `slide.mode` | as today: none | exposed |
| 47 | Soft Attack | knob | knob row, 8th | Main, knob row, 8th | `devilFish.softAttack` | `pk('softAttack')` | exposed |
| 48 | Accent Attack | knob | none | Page Devil Fish | `devilFish.accentAttack` | as today: none | exposed |
| 49 | Normal Decay | knob | knob row, 9th | Main, knob row, 9th | `devilFish.normalDecay` | `pk('normalDecay')` | exposed |
| 50 | Accent Decay | knob | knob row, 10th | Main, knob row, 10th | `devilFish.accentDecay` | `pk('accentDecay')` | exposed |
| 51 | Accent Soft Attack | knob | none | Page Devil Fish | `devilFish.accentSoftAttack` | `pk('accentSoftAttack')` | exposed |
| 52 | Volume Envelope Decay | knob | none | Page Devil Fish | `devilFish.vegDecay` | `pk('vegDecay')` | exposed |
| 53 | Volume Envelope Sustain | knob | none | Page Devil Fish | `devilFish.vegSustain` | `pk('vegSustain')` | exposed |
| 54 | Ensemble | knob | none | Page Devil Fish | `devilFish.ensembleAmount` | `pk('ensembleAmount')` | exposed |
| 55 | Accent Sweep | toggle | second row, "Accent Sweep" 3-way switch | Main, second row | `devilFish.accentSweepEnabled` | as today: none | exposed |
| 56 | High Resonance | toggle | second row, "Hi Res" print at the Accent Sweep switch | Main, second row, beside Accent Sweep | `devilFish.highResonance` | as today: none | exposed |
| 57 | Tempo Relative | toggle | none | Page Devil Fish | `tempoRelative` | as today: none | exposed |
| 58 | Speed (Fast / Normal / Slow) | select | second row, "Sweep Speed" 3-way switch | Main, second row | `devilFish.sweepSpeed` | as today: none | exposed |
| 59 | Muffler | select | far right, "Muffler" 3-way switch | Main, second row, far right | `devilFish.muffler` | as today: none | exposed |
| 60 | Oversampling | select | none | Page Devil Fish | `devilFish.oversamplingOrder` | as today: none | exposed |
| 61 | Dimension Mode (Off, 1 to 4) | buttons | none | Page Effects | `chorus.mode` | as today: none | exposed |
| 62 | Dimension Mix | knob | none | Page Effects | `chorus.mix` | `pk('chorusMix')` | exposed |
| 63 | Phaser On | toggle | none | Page Effects | `phaser.enabled` | as today: none | exposed |
| 64 | Phaser Rate | knob | none | Page Effects | `phaser.rate` | `phaserRate` | exposed |
| 65 | Phaser Depth | knob | none | Page Effects | `phaser.depth` | `phaserWidth` | exposed |
| 66 | Phaser Feedback | knob | none | Page Effects | `phaser.feedback` | `phaserFeedback` | exposed |
| 67 | Phaser Mix | knob | none | Page Effects | `phaser.mix` | `phaserMix` | exposed |
| 68 | Delay Time | knob | none | Page Effects | `delay.time` | `delayTime` | exposed |
| 69 | Delay Feedback | knob | none | Page Effects | `delay.feedback` | `delayFeedback` | exposed |
| 70 | Delay Tone | knob | none | Page Effects | `delay.tone` | `delayTone` | exposed |
| 71 | Delay Mix | knob | none | Page Effects | `delay.mix` | `delayMix` | exposed |
| 72 | Delay Spread | knob | none | Page Effects | `delay.stereo` | `delaySpread` | exposed |
| 73 | Overdrive Amount | knob | knob row, 12th ("Overdrive") | Main, knob row, 12th (not on Buzz3o3, which has no effects, as today) | `overdrive.amount` | as today: none | exposed |
| 74 | Overdrive Dry / Wet | knob | none | Page Effects | `overdrive.dryWet` | as today: none | exposed |
| 75 | Overdrive Model | knob | none | Page Effects | `overdrive.modelIndex` | as today: none | exposed |

Also kept from the present panel (not controls): the scope with the filter curve (in a display window where the picture has its two rotary selectors), the diagnostics read-out over it (`window.DB303_TRACE`), the quick tips with previous and next, the version print, the on-lamps of the LFO and Effects pages, the page number for a MIDI controller, the title and the host's header actions.

## Not applicable (parts of the picture with no engine parameter)

- 13 jacks (Filter In, Filter FM In, Filter CV In, Accent In, Slide In, Gate In, CV In, Sync In, Accent Out, Gate Out, CV Out, Filter Out, Phones): the engine has no patch points; audio and notes come from the tracker.
- Tempo knob: the song owns the tempo (transport), not the instrument.
- Track / Pattern Group selector and Mode selector: the tracker is the sequencer; there are no pattern banks in the instrument.
- Gate lamp and the two decay lamps under the knob row: no parameter; the scope shows the signal.
- Red Accent button (far right): accent is set per step, in the step row and the pattern.
- "Level" High / Mid / Low switch and red "Sub Osc" button (far left): one continuous parameter in our engine, the Sub Oscillator knob (row 15), which stands in their place.
- Accent Sweep and Muffler as 3-way switches: our engine has an on/off Accent Sweep plus a separate High Resonance switch, and a Muffler with up to six settings, so they are drawn as two switches and a selector.
- The whole keyboard area (Clear, Start / Stop, Pitch Mode, Function, 13 note keys with lamps, Time Mode, Transpose, Accent / Slide, Back, Write / Next / Tap, selector numbers): the step row under the panel (`WithAcidSteps` in `AcidStepRow.tsx`) is the sequencer, and no second one is drawn.
- The face drawing between the knob groups and the model name on the lip: maker artwork, not copied.

Suggestion for the step row: yes, it should take the look of the 303 keys (black print block, lamp, chrome key per step) inside this panel's lower lip, so panel and steps read as one unit; that is a separate row (the step row is shared with the other acid synths).

## Case colours and model fronts (ledger row TB303-MODELS-AND-CASES)

The panel takes every case, legend and knob colour from one table (`TB303CaseColours` in the component file; one entry, Silver, in commit ed7c1b0de3). The colour choice, the model switch and the four fronts are not built yet: ledger row TB303-MODELS-AND-CASES.

### Case colours sold, with a source each (web search 2026-12-26; pages read as data)

Names in the app are the colour words only. No source gives a paint value: the shade of each entry has to be taken from a product picture when the table is filled, and is then an estimate.

| Model | Colour | Source |
|-------|--------|--------|
| first clone (2019) | Silver | https://www.gearnews.com/behringer-td-3-synthesizer-officially-released-in-3-colours |
| first clone | Blue | same page (launch colours: silver, blue, red) |
| first clone | Red | same page |
| first clone | Black | https://www.musicradar.com/news/behringer-adds-yellow-and-black-td-3-colour-options |
| first clone | Yellow (limited, with a face print) | same page; https://www.thomann.de/be/behringer_td_3_am_yellow.htm |
| first clone | Baby Blue, Lime, Strawberry, Purple, Tangerine | retailer colour list on https://www.thomannmusic.com/behringer_td_3_tg.htm (lists Black, Red, Silver, Baby Blue, Yellow, Lime, Strawberry, Purple, Tangerine); one retailer only, check against a second page before drawing |
| modded-out clone (2022) | Silver | https://www.musicradar.com/news/behringer-td-3-mo |
| modded-out clone | Yellow | same page; https://www.andertons.co.uk/behringer-TD-3-MO-AM-modded-out-analog-bass-line-synthesizer-in-yellow |
| modded-out clone | Black | product listing https://www.adorama.com/BETD3MOAM.html (variants Silver, Black, Yellow); one listing only |
| third model | none listed | the search found no third 303 clone model and no colours for one: left out until the owner names the model |

### The four fronts (design, not built)

| Front | Controls drawn |
|-------|----------------|
| Original 303 | Tone, Cutoff, Resonance, Envelope Modulation, Decay, Accent, Waveform, Level, header (Engine, Preset) |
| Devil Fish | Original plus Soft Attack, Normal Decay, Accent Decay, Filter Tracking, Overdrive Amount, Slide, Speed, Muffler, Accent Sweep, High Resonance, Filter FM |
| Modded out | Devil Fish plus Sub Oscillator |
| Everything (default, also for a song with no stored front) | all 75: Modded out plus Wide Cutoff, Wide Envelope Modulation and the five pages |

Sound: the engine ignores `devilFish.enabled` (`DB303Synth.ts` `enableDevilFish` is empty; the WASM always applies the Devil Fish values). A smaller front can therefore not bypass a hidden mod today without overwriting its value. Either the engine gets a bypass layer (neutral values sent in place of the hidden ones, in the config path and in each live parameter path, stored values untouched), or the smaller fronts say on the panel that hidden controls stay active.

## Round 2 (2026-12-26): the panel is built from the silver theme's 303

Owner on round 1: "does not use the silver theme components we already have the 303 knobs etc cloned" and "it does not look like a 303 at all".
Round 2 starts from the silver theme's unit (`src/components/mobile-mock/Db303SilverLook.tsx`, casing of `Db303Mock` in `HardwareMocks.tsx`). The panel file holds placement only.

### Part list: round 1 part and the silver part that draws it now

| Visible part (round 1) | Round 1 drew it with | Round 2 draws it with |
|------------------------|----------------------|-----------------------|
| Case, flake paint, edge | own gradient in the panel file | `.db303-case` of the silver style sheet (`Db303SilverDefs`) |
| Top band, middle band, key section | own boxes | `.db303-top`, `.db303-mid`, `.db303-kb` (the three bands of `Db303Mock`) |
| Name plate | own text | `.db303-plate` (plate with the double underline) |
| Large main knobs (Tone, Cutoff, Resonance, Envelope Modulation, Decay, Accent, Level) | own svg knob face | `Db303KnobFaceLarge`: the silver knob with the printed scale, same drawing as `Db303KnobFace`, body 64 px (new option of the original, one function draws both) |
| Small knobs (Waveform, Devil Fish row, page knobs) | own svg knob face | `Db303KnobFace` |
| On / off switches (Wide Cutoff, Wide Envelope Modulation, Accent Sweep, High Resonance, Korg Filter On, Phaser On and the rest) | design system `Toggle` | `Db303Switch` (lamp over chrome key) |
| Speed, Muffler, Filter and other short option lists | button rows | `Db303Selector` (rotary dial with printed options; got `value` and `onChange`, its own demo state stays when both are left out) |
| Page keys (Oscillator, Mojo, LFO, Devil Fish, FX) | own tab buttons | `[role=tab]` paint of the silver style sheet: print block, lamp, chrome key |
| Engine and Preset menus, long option lists | `CustomSelect` | `CustomSelect` in the silver display window paint (`label button`) |
| Scope window | own dark glass bar, full width | `.db303-scope` (silver display window), in the head column beside the knobs, 320 px wide |
| Dimension Mode keys | `Button` row | `Button` in the chrome key paint with the silver lamp colours (`SILVER_LAMP_ON`, `SILVER_LAMP_OFF`) |
| Step keys and note keys | `AcidStepRow` under the panel, app look | the same `AcidStepRow`, moved into the key section through `AcidStepSlot`; a step is drawn as print block, note print and chrome key from `SILVER_BLOCK`, `SILVER_KEY`, `SILVER_KEY_DOWN` |
| Case colour | fixed | variables `--db303-case`, `--db303-top`, `--db303-mid`, `--db303-kb` read by the silver style sheet, old value as fallback; one table `TB303_SILVER_CASE` in the panel file |

Parts drawn new, with the reason:

- `AcidStepSlot` (in `AcidStepRow.tsx`): a place holder, draws nothing. The silver unit has no place for the app's step row; the row itself is reused unchanged.
- Placement rules under `.db303s.tb303hw` in the panel file: sizes and positions only. The silver unit is 775 px wide with 8 knobs; this panel is 1440 px wide with 75 controls.
- Step key paint (about ten rules): the silver sheet paints its own demo keys by class `.db303-key`; `AcidStepRow` buttons carry other markup, so the same paint values are applied by selector.

### Silver themes unchanged: proof

Editor in `?silver-look` rendered before the first edit and after the last, 1440x900 and 1280x720, compared pixel by pixel.
The only differing pixels are the live scope trace and the random tip line (3390 and 1038 pixels). Case, knobs, keys and tabs are identical.

### What still differs from a real 303

- The real unit has one row of six knobs and nothing else in the top band; here Level, Waveform (a knob, the unit has a switch) and two switches share it.
- The key section of the real unit holds a one octave keyboard of 13 keys with function keys left and right. Here it holds the chosen page and the 16 step keys.
- The real unit has no display window; scope, Engine and Preset stand where the unit has Tempo, Track / Pattern Group and Mode.
- The Oscillator page has 3 knobs: the key section is half empty on that page.
- The name plate says DB-303 with an empty logo box.
- Proportion: the real unit is about 2:1 (300 x 148 mm); the panel is 1440 x 560 (2.6:1) to fit the editor room.

Controls exposed: 75 of 75 (test `tb303DevilFishPanelLosesNothing`).

## Round 3 (2026-12-26): the unit, not a rack plug-in

Brief: `thoughts/spot/briefs/tb303-panel-round3-2026-12-26.md`. Reference: the owner's Devil Fish and TD-3-MO photos and the Wikimedia "TB303 Front View" photo (300 x 148 mm, about 2:1).

### What changed, per point of the brief

1. Key section: a 13-key keyboard C to C in piano order (light keys full height, dark keys on a black field in the upper row), each key a print, a red lamp and a chrome key. Left of it Pitch Mode and Run / Stop, right of it Page Back / Page Forward, Rest, Back, Octave Down / Up, Accent, Slide, Next, then the 16 step keys with a number block, the note print and a red lamp that is lit while the step holds a note. The keys play through `usePanelKeys` (held key lights its lamp) and, with a chosen step in Pitch Mode, write the note as before.
2. Middle band: Tempo (large knob, writes the song tempo through `useTransportStore.setBPM`), Waveform as a slide switch (`Db303SlideFace`, a face for the shared Knob, so the value and MIDI route are the same control), a Mode group of slim keys in the place of the unit's two selectors.
3. Proportion: drawn at 1200 x 600 (2:1), capped at that width, zoomed by PanelFill.
4. The six knobs of the 303 stand alone as the large knob row. Every added control stands on one framed "Devil Fish" plate in the middle band, where the unit has its name plate, as on the Devil Fish photos.
5. Dead areas: the scope is a small window right of the knob row; the key section always holds the keyboard until a mode key asks for a page; no gap between Accent and Level (Level is in the middle band as on the unit); no hole right of the keyboard.
6. Look: lighter neutral silver in the one case table, no dark frame, slim mode keys with the paint of the Silver themes' tab row, red step lamps, the red logo square with the lightning icon, all prints dark at one size.
7. Print: one size (11 px) for every legend, value and the tip line; knob legends sit in one box two lines high so neighbours stand level; the tip line has its own full-width row under the keys.

### Where the other controls went

First view: 6 classic knobs, 2 wide range switches, Tempo, Waveform, Level, 12 Devil Fish plate controls, Engine and Preset windows, the keyboard. The remaining controls are on the five pages (Mode keys OSC, MOJO, LFO, DEVILFISH, FX); a page replaces the keyboard in the key section, the KEYBOARD key brings it back. 75 of 75 controls exposed (test `tb303DevilFishPanelLosesNothing`).

### 303 functions left out (no counterpart in the app, so not drawn)

Track / Pattern Group selector, Mode selector (track or pattern, write or play), Pattern Clear, D.C., Bar Reset, Function / Normal Mode, Time Mode entry, Tap, pattern section A / B, the back panel jacks. Pitch Mode is kept with a real job: on, a key writes its note to the chosen step; off, a key only plays. Back and Next choose the previous and the next step.

### What still differs from a real 303

- The unit prints TB-303 and Roland lettering; the plate says DB-303 with the app's logo square.
- The unit has no scope window, no display windows and no Wide Cutoff / Wide Envelope Modulation switches in the top band.
- The mode keys are six slim keys, not two rotary selectors; the Devil Fish plate holds 12 controls in two rows where the real modification spreads them over the case.
- The step keys are a second row under the keyboard; the unit uses the 13 keys plus three more for the 16 steps.
- The Oscillator page has 3 knobs: the key section is mostly empty on that page.
- Run / Stop, Accent, Slide and Octave keys sit in a regular grid, not in the unit's Time Mode block with its printed arrows.

Silver themes: `JC303StyledKnobPanel` and the silver style sheet are untouched; `Db303SilverLook.tsx` only gained `Db303SlideFace`.
