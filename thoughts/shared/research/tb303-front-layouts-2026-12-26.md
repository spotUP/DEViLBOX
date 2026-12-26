# TB-303 front layouts measured from pictures, 2026-12-26

Ledger row: TB303-REAL-LAYOUTS (`thoughts/spot/todos.md`). Data table in the app: `src/components/instruments/hardware/tb303Fronts.ts` (this file's tables are printed from it; change the table, then this file). Panel: `src/components/instruments/hardware/TB303DevilFishPanel.tsx`.

Owner 2026-12-26: "you need to use the original 303 layouts and behringers modded layouts not this mess"; "its clear that you made this up and didnt have fable look at real images of what we are trying to copy".

## Method

Each picture was opened and measured in pixels; every position is the centre of the part as a fraction of the unit's outline (x of the width, y of the height, origin top left). Pictures are references only: none is in the repository, the app or on the Desktop. The maker's name and logo are never printed; the name area carries DEViLBOX and the model print DB-303.

| Front | Picture | Outline in the picture | Quality of the numbers |
|---|---|---|---|
| Roland TB-303 | Wikimedia Commons, `File:Roland_TB-303_Panel.jpg` (straight top view) | 1628 x 772 px (real unit 300 x 148 mm) | measured, about 0.003 |
| Behringer TD-3 | the TD-3 case pictures used for the case colours (`td3-refs`, maker's product pictures, straight top view) | 1144 x 600 px | measured, about 0.004 |
| Behringer TD-3-MO | artist.mk `Behringer-TD-3-MO-SR-2.jpg` (large, straight top view) | 1.891 ratio | measured, about 0.003 |
| Devil Fish | Maker's site firstpr.com.au/rwi/dfish: `DF-panel.jpg` (the picture of the synthtopia article, 800 x 594), checked against `Devil-Fish-TB-303-front-panel-00.jpg` and `-06.jpg`. All three are angled and show the right half only. | not in view: the TB-303 outline is used | MEASURED (round 2, 2026-12-26): read at 2.4 times zoom, mapped to the TB-303 outline with a perspective fit through ten parts the plate leaves in place (six top knobs, Tempo, Volume, two case corners). Those ten land within 0.004 of their TB-303 numbers. No straight top view exists on the maker's site. |

Sizes: Roland knob cap 0.038 W (0.049 W with skirt), big knob skirt 0.077 W. TD-3 cap 0.044 W, big knob 0.075 W. TD-3-MO cap 0.045 W, black with a red line, big knob 0.078 W. Devil Fish: small black knobs with a 0 to 8 scale, labels printed below the knobs.

UNREADABLE or NOT SHOWN in any picture (not guessed, not printed): the small scale numbers around the Devil Fish knobs; the left half of the Devil Fish (out of view; the TB-303 values are used there, as the modification leaves that half as it is); the second dark dot at 0.676, 0.199 (a lamp or a hole, its print is not readable, not drawn); the position names of the Muffler switch and of the Accent Sweep switch beyond "2 / 1 / 0" (ours print the DEViLBOX option names); the fine print under the maker's logo on all four; the text of the rear panel.

## How DEViLBOX controls map to the fronts

- A control the real front has stands at the real place, with the real print. The tables below name each.
- A real part we have no function for is drawn and inert: jacks, Track and Mode selectors, Function, Time Mode, Pattern Clear, Write / Next keys, the red Accent and Sub Oscillator buttons, the TD-3 Distortion, Tone and Level knobs with their on / off slide.
- The keys of the unit (13 note keys, Run / Stop, Pitch Mode, Down, Up, Accent, Slide, Back, Next, Rest where the unit has the key) are the keys of the step row, so they play and write as before.
- Not on any real unit, kept outside the outline: the service bar above (engine, preset, model, case, tips, scope), the 16 step keys under the unit, and for Everything one strip "Modifications that are on no real unit" with one page per section.

Known departures from the pictures:
1. Waveform: the Roland switch is on the rear panel; ours stands left of the Tempo knob, where the front is empty (the maker's name area keeps its place). The Function print stands 0.02 higher than measured on all fronts, clear of the key's lamp. The TD-3 slide is horizontal on the unit, ours is the vertical slide on every front.
2. TD-3-MO: the unit has one three position toggle for Accent Sweep with High Resonance; we have two controls, so two levers stand side by side there. Sub Oscillator is a level toggle plus a red button on the unit; ours is one knob at the toggle's place, the red button is drawn inert.
3. Muffler lists every position DEViLBOX has, which can be more than the unit's three.
4. Devil Fish: the unit has ONE three position switch at 0.705, 0.382 for Accent Sweep (2 / 1 / 0) with High Resonance; DEViLBOX has two separate controls, drawn as two switches at 0.693 and 0.719 either side of that place. The maker's name (0.956, 0.396) and the "Power Off" print (0.825, 0.474, DEViLBOX has no power switch) are not printed. The Soft Attack print stands 0.018 left of its knob, as on the plate.
5. The knob drawing is the silver theme's on every front; only the Modded Out cases recolour it black with a red line.

## Roland TB-303 (Original, silver case)

Outline ratio width / height: 2.11. Knob zoom 0.98, big knob zoom 1.2 (times the drawn 56 px and 72 px knobs at 1190 px outline width).

### Controls with a function

| DEViLBOX control | Kind | Print on the case | x | y | Print |
|---|---|---|---|---|---|
| Tone | knob | Tuning | 0.297 | 0.110 | above |
| Cutoff | knob | Cutoff Frequency | 0.371 | 0.110 | above |
| Resonance | knob | Resonance | 0.446 | 0.110 | above |
| Envelope Modulation | knob | Envelope Modulation | 0.521 | 0.110 | above |
| Decay | knob | Decay | 0.596 | 0.110 | above |
| Accent | knob | Accent | 0.671 | 0.110 | above |
| Tempo | big knob | Tempo | 0.146 | 0.365 | above |
| Waveform | slide switch | Waveform | 0.045 | 0.420 | above |
| Level | big knob | Volume | 0.875 | 0.365 | above |

### Keys (played through the step row)

| Key | x | y | Print y | Form |
|---|---|---|---|---|
| 0 | 0.246 | 0.782 | 0.546 | note key, lamp, light print on block |
| 1 | 0.273 | 0.646 | 0.546 | note key, lamp, light print on block |
| 2 | 0.301 | 0.782 | 0.546 | note key, lamp, light print on block |
| 3 | 0.328 | 0.646 | 0.546 | note key, lamp, light print on block |
| 4 | 0.356 | 0.782 | 0.546 | note key, lamp, light print on block |
| 5 | 0.410 | 0.782 | 0.546 | note key, lamp, light print on block |
| 6 | 0.438 | 0.646 | 0.546 | note key, lamp, light print on block |
| 7 | 0.465 | 0.782 | 0.546 | note key, lamp, light print on block |
| 8 | 0.493 | 0.646 | 0.546 | note key, lamp, light print on block |
| 9 | 0.520 | 0.782 | 0.546 | note key, lamp, light print on block |
| 10 | 0.547 | 0.646 | 0.546 | note key, lamp, light print on block |
| 11 | 0.574 | 0.782 | 0.546 | note key, lamp, light print on block |
| 12 | 0.629 | 0.782 | 0.546 | note key, lamp, light print on block |
| rest | 0.069 | 0.640 | 0.585 | short wide |
| run | 0.069 | 0.782 | 0.862 | wide, lamp |
| pitch | 0.168 | 0.640 | 0.551 | short wide, lamp, light print on block |
| down | 0.687 | 0.782 | 0.684 | note key, lamp, light print on block |
| up | 0.742 | 0.782 | 0.684 | note key, lamp, light print on block |
| accent | 0.797 | 0.782 | 0.684 | note key, lamp, light print on block |
| slide | 0.851 | 0.782 | 0.684 | note key, lamp, light print on block |
| back | 0.930 | 0.640 | 0.585 | short wide |
| next | 0.930 | 0.782 | 0.862 | wide |

### Parts drawn without a function

| Part | Print | x | y |
|---|---|---|---|
| rotary selector | Track / Pattern Group | 0.295 | 0.365 |
| rotary selector | Mode | 0.446 | 0.365 |
| key with lamp | (see print rows) | 0.147 | 0.782 |
| key | (see print rows) | 0.848 | 0.611 |
| rear jack (print and arrow only) | CV | 0.732 | 0.062 (print) |
| rear jack (print and arrow only) | Gate | 0.776 | 0.062 (print) |
| rear jack (print and arrow only) | Headphone | 0.827 | 0.062 (print) |
| rear jack (print and arrow only) | Output | 0.885 | 0.062 (print) |
| rear jack (print and arrow only) | DC 9V | 0.943 | 0.062 (print) |
| name area (ours: DEViLBOX) | - | 0.137 | 0.160 |
| model print (ours: DB-303) | - | 0.740 | 0.375 |

### Print, header strips, areas

Header strips (dark bar, light text; x0, x1, y0, y1): Pattern (0.180, 0.659, 0.838, 0.878); Transpose (0.659, 0.769, 0.640, 0.668).

Dark blocks (x0, y0, x1, y1): (0.120, 0.531, 0.217, 0.683); (0.219, 0.531, 0.659, 0.560); (0.659, 0.668, 0.878, 0.700).

Rules (x0, y0, x1, y1): (0.000, 0.190, 1.000, 0.190); (0.252, 0.040, 0.252, 0.180); (0.715, 0.040, 0.715, 0.180); (0.117, 0.697, 0.117, 0.930); (0.020, 0.697, 0.117, 0.697); (0.880, 0.697, 0.975, 0.697); (0.880, 0.510, 0.880, 0.930).

Key area frame (0.014, 0.500, 0.980, 0.940); key bed (0.219, 0.560, 0.659, 0.838); upper (dark) keys end at y 0.725.

Loose print (text at x, y): Mix In (0.048, 0.062); Sync In (0.198, 0.062); Track / Pattern Group (0.295, 0.232); Mode (0.446, 0.232); Function (0.147, 0.703); Time Mode (0.770, 0.560); Selector (0.200, 0.925); 1 (0.246, 0.925); 2 (0.301, 0.925); 3 (0.356, 0.925); 4 (0.410, 0.925); 5 (0.465, 0.925); 6 (0.520, 0.925); 7 (0.574, 0.925); 8 (0.629, 0.925); 9 (0.687, 0.925); 0 (0.742, 0.925); 100 (0.797, 0.925); 200 (0.851, 0.925); Step (0.687, 0.878); Tap (0.930, 0.925); Bass Line (0.857, 0.165); Computer Controlled (0.693, 0.425).

## Devil Fish modified TB-303 (Devil Fish)

Outline ratio width / height: 2.11. Knob zoom 0.98, big knob zoom 1.2; the plate's own knobs are small and black with a white line: body 0.024 W, 0.04 W over the scale, zoom 0.8.

Measured on the plate, round 2 (x, y): lamp 0.606, 0.201; red Accent button 0.965, 0.241; plate 0.521 to 0.995 by 0.186 to 0.481, its upper tab 0.700 to 0.995 by 0.020 to 0.186; "Devil Fish" centre 0.801, 0.121, 0.19 W wide; model name 0.953, 0.095; "Bass Line" 0.951, 0.140; rear jack names CV 0.728, Gate 0.768, Accent 0.750 on a second line, Filter Out & FM In 0.829, Audio Out 0.892, DC 9V Power 0.949. Prints stand under their parts, except Accent Sweep (above). Sweep Speed names Fast / Norm / Slow stand left of the switch.

### Controls with a function

| DEViLBOX control | Kind | Print on the case | x | y | Print |
|---|---|---|---|---|---|
| Tone | knob | Tuning | 0.297 | 0.110 | above |
| Cutoff | knob | Cutoff Frequency | 0.371 | 0.110 | above |
| Resonance | knob | Resonance | 0.446 | 0.110 | above |
| Envelope Modulation | knob | Envelope Modulation | 0.521 | 0.110 | above |
| Decay | knob | Decay | 0.596 | 0.110 | above |
| Accent | knob | Accent | 0.671 | 0.110 | above |
| Tempo | big knob | Tempo | 0.146 | 0.365 | above |
| Waveform | slide switch | Waveform | 0.045 | 0.420 | above |
| Overdrive Amount | knob | Overdrive | 0.566 | 0.240 | below |
| Normal Decay | knob | Normal Decay | 0.637 | 0.240 | below |
| Accent Decay | knob | Accent Decay | 0.707 | 0.240 | below |
| Filter Tracking | knob | Filter Tracking | 0.777 | 0.240 | below |
| Soft Attack | knob | Soft Attack | 0.844 | 0.216 | below |
| Muffler | toggle lever | Muffler | 0.907 | 0.216 | below |
| Slide | knob | Slide Time | 0.565 | 0.385 | below |
| Speed | toggle lever | Sweep Speed | 0.635 | 0.380 | below |
| Accent Sweep | toggle lever | Accent Sweep | 0.693 | 0.382 | above |
| High Resonance | toggle lever | High Resonance | 0.719 | 0.382 | below |
| Filter FM | knob | Filter FM | 0.777 | 0.385 | below |
| Level | big knob | Volume | 0.876 | 0.364 | below |

### Keys (played through the step row)

| Key | x | y | Print y | Form |
|---|---|---|---|---|
| 0 | 0.246 | 0.782 | 0.546 | note key, lamp, light print on block |
| 1 | 0.273 | 0.646 | 0.546 | note key, lamp, light print on block |
| 2 | 0.301 | 0.782 | 0.546 | note key, lamp, light print on block |
| 3 | 0.328 | 0.646 | 0.546 | note key, lamp, light print on block |
| 4 | 0.356 | 0.782 | 0.546 | note key, lamp, light print on block |
| 5 | 0.410 | 0.782 | 0.546 | note key, lamp, light print on block |
| 6 | 0.438 | 0.646 | 0.546 | note key, lamp, light print on block |
| 7 | 0.465 | 0.782 | 0.546 | note key, lamp, light print on block |
| 8 | 0.493 | 0.646 | 0.546 | note key, lamp, light print on block |
| 9 | 0.520 | 0.782 | 0.546 | note key, lamp, light print on block |
| 10 | 0.547 | 0.646 | 0.546 | note key, lamp, light print on block |
| 11 | 0.574 | 0.782 | 0.546 | note key, lamp, light print on block |
| 12 | 0.629 | 0.782 | 0.546 | note key, lamp, light print on block |
| rest | 0.069 | 0.640 | 0.585 | short wide |
| run | 0.069 | 0.782 | 0.862 | wide, lamp |
| pitch | 0.168 | 0.640 | 0.551 | short wide, lamp, light print on block |
| down | 0.687 | 0.782 | 0.684 | note key, lamp, light print on block |
| up | 0.742 | 0.782 | 0.684 | note key, lamp, light print on block |
| accent | 0.797 | 0.782 | 0.684 | note key, lamp, light print on block |
| slide | 0.851 | 0.782 | 0.684 | note key, lamp, light print on block |
| back | 0.930 | 0.640 | 0.585 | short wide |
| next | 0.930 | 0.782 | 0.862 | wide |

### Parts drawn without a function

| Part | Print | x | y |
|---|---|---|---|
| rotary selector | Track / Pattern Group | 0.295 | 0.365 |
| rotary selector | Mode | 0.446 | 0.365 |
| key with lamp | (see print rows) | 0.147 | 0.782 |
| key | (see print rows) | 0.848 | 0.611 |
| red round button | Accent | 0.943 | 0.215 |
| rear jack (print and arrow only) | CV | 0.725 | 0.062 (print) |
| rear jack (print and arrow only) | Gate | 0.760 | 0.062 (print) |
| rear jack (print and arrow only) | Accent | 0.795 | 0.062 (print) |
| rear jack (print and arrow only) | Filter Out, FM In | 0.845 | 0.062 (print) |
| rear jack (print and arrow only) | Audio Out | 0.905 | 0.062 (print) |
| rear jack (print and arrow only) | DC 9V Power | 0.955 | 0.062 (print) |
| lamp | - | 0.614 | 0.200 |
| name area (ours: DEViLBOX) | - | 0.137 | 0.160 |
| model print (ours: DB-303) | - | 0.935 | 0.110 |

### Print, header strips, areas

Header strips (dark bar, light text; x0, x1, y0, y1): Pattern (0.180, 0.659, 0.838, 0.878); Transpose (0.659, 0.769, 0.640, 0.668).

Dark blocks (x0, y0, x1, y1): (0.120, 0.531, 0.217, 0.683); (0.219, 0.531, 0.659, 0.560); (0.659, 0.668, 0.878, 0.700).

Rules (x0, y0, x1, y1): (0.000, 0.190, 0.535, 0.190); (0.252, 0.040, 0.252, 0.180); (0.117, 0.697, 0.117, 0.930); (0.020, 0.697, 0.117, 0.697); (0.880, 0.697, 0.975, 0.697); (0.880, 0.510, 0.880, 0.930).

Key area frame (0.014, 0.500, 0.980, 0.940); key bed (0.219, 0.560, 0.659, 0.838); upper (dark) keys end at y 0.725.

Loose print (text at x, y): Mix In (0.048, 0.062); Sync In (0.198, 0.062); Track / Pattern Group (0.295, 0.232); Mode (0.446, 0.232); Function (0.147, 0.703); Time Mode (0.770, 0.560); Selector (0.200, 0.925); 1 (0.246, 0.925); 2 (0.301, 0.925); 3 (0.356, 0.925); 4 (0.410, 0.925); 5 (0.465, 0.925); 6 (0.520, 0.925); 7 (0.574, 0.925); 8 (0.629, 0.925); 9 (0.687, 0.925); 0 (0.742, 0.925); 100 (0.797, 0.925); 200 (0.851, 0.925); Step (0.687, 0.878); Tap (0.930, 0.925); Devil Fish (0.800, 0.142); Bass Line (0.935, 0.150).

## Behringer TD-3 (Original, clone case colour)

Outline ratio width / height: 1.907. Knob zoom 1.04, big knob zoom 1.16 (times the drawn 56 px and 72 px knobs at 1190 px outline width).

### Controls with a function

| DEViLBOX control | Kind | Print on the case | x | y | Print |
|---|---|---|---|---|---|
| Tone | knob | Tune | 0.060 | 0.210 | above |
| Cutoff | knob | Cutoff | 0.140 | 0.210 | above |
| Resonance | knob | Resonance | 0.219 | 0.210 | above |
| Envelope Modulation | knob | Envelope | 0.300 | 0.210 | above |
| Decay | knob | Decay | 0.379 | 0.210 | above |
| Accent | knob | Accent | 0.459 | 0.210 | above |
| Tempo | big knob | Tempo | 0.060 | 0.422 | above |
| Waveform | slide switch | Waveform | 0.179 | 0.425 | above |
| Level | big knob | Volume | 0.939 | 0.422 | above |

### Keys (played through the step row)

| Key | x | y | Print y | Form |
|---|---|---|---|---|
| 0 | 0.254 | 0.792 | 0.570 | note key, lamp, light print on block |
| 1 | 0.282 | 0.677 | 0.570 | note key, lamp, light print on block |
| 2 | 0.309 | 0.792 | 0.570 | note key, lamp, light print on block |
| 3 | 0.337 | 0.677 | 0.570 | note key, lamp, light print on block |
| 4 | 0.365 | 0.792 | 0.570 | note key, lamp, light print on block |
| 5 | 0.421 | 0.792 | 0.570 | note key, lamp, light print on block |
| 6 | 0.448 | 0.677 | 0.570 | note key, lamp, light print on block |
| 7 | 0.476 | 0.792 | 0.570 | note key, lamp, light print on block |
| 8 | 0.503 | 0.677 | 0.570 | note key, lamp, light print on block |
| 9 | 0.531 | 0.792 | 0.570 | note key, lamp, light print on block |
| 10 | 0.559 | 0.677 | 0.570 | note key, lamp, light print on block |
| 11 | 0.587 | 0.792 | 0.570 | note key, lamp, light print on block |
| 12 | 0.642 | 0.792 | 0.570 | note key, lamp, light print on block |
| rest | 0.057 | 0.667 | 0.597 | short wide |
| run | 0.057 | 0.792 | 0.897 | wide, lamp, light print on block |
| pitch | 0.168 | 0.667 | 0.570 | short wide, lamp, light print on block |
| down | 0.697 | 0.792 | 0.687 | note key, lamp |
| up | 0.753 | 0.792 | 0.687 | note key, lamp |
| accent | 0.808 | 0.792 | 0.687 | note key, lamp |
| slide | 0.863 | 0.792 | 0.687 | note key, lamp |
| back | 0.942 | 0.667 | 0.597 | short wide |
| next | 0.942 | 0.792 | 0.897 | wide, light print on block |

### Parts drawn without a function

| Part | Print | x | y |
|---|---|---|---|
| rotary selector | Track / Pattern Group | 0.300 | 0.422 |
| rotary selector | Mode | 0.459 | 0.422 |
| knob | Distortion | 0.779 | 0.210 |
| knob | Tone | 0.859 | 0.210 |
| knob | Level | 0.939 | 0.210 |
| key with lamp | (see print rows) | 0.135 | 0.792 |
| key | (see print rows) | 0.861 | 0.627 |
| horizontal slide switch | (see print rows) | 0.832 | 0.427 |
| jack | Filter In | 0.524 | 0.135 |
| jack | Sync In | 0.572 | 0.135 |
| jack | CV Out | 0.620 | 0.135 |
| jack | Gate Out | 0.668 | 0.135 |
| jack | Phones | 0.716 | 0.135 |
| lamp | - | 0.682 | 0.298 |
| name area (ours: DEViLBOX) | - | 0.682 | 0.455 |
| model print (ours: DB-303) | - | 0.085 | 0.072 |

### Print, header strips, areas

Header strips (dark bar, light text; x0, x1, y0, y1): Tempo (0.010, 0.114, 0.283, 0.318); Waveform (0.122, 0.213, 0.283, 0.318); Track / Pattern Group (0.225, 0.373, 0.283, 0.318); Mode (0.385, 0.579, 0.283, 0.318); Distortion (0.784, 0.878, 0.283, 0.318); Volume (0.886, 0.991, 0.283, 0.318); Time Mode (0.672, 0.888, 0.552, 0.588).

Dark blocks (x0, y0, x1, y1): (0.113, 0.552, 0.222, 0.588); (0.229, 0.552, 0.670, 0.588); (0.008, 0.710, 0.105, 0.930); (0.893, 0.710, 0.992, 0.930).

Rules (x0, y0, x1, y1): (0.000, 0.530, 1.000, 0.530); (0.118, 0.330, 0.118, 0.520); (0.219, 0.330, 0.219, 0.520); (0.379, 0.330, 0.379, 0.520); (0.585, 0.330, 0.585, 0.520); (0.780, 0.330, 0.780, 0.520); (0.882, 0.330, 0.882, 0.520).

Key area frame (0.008, 0.547, 0.992, 0.933); key bed (0.229, 0.588, 0.670, 0.847); upper (dark) keys end at y 0.738.

Loose print (text at x, y): Computer Controlled (0.215, 0.068); Analog Bass Line Synthesizer (0.862, 0.068); Function (0.150, 0.712); Transpose (0.725, 0.650); Selector (0.205, 0.918); Pattern (0.210, 0.873); 1 (0.254, 0.918); 2 (0.309, 0.918); 3 (0.365, 0.918); 4 (0.421, 0.918); 5 (0.476, 0.918); 6 (0.531, 0.918); 7 (0.587, 0.918); 8 (0.642, 0.918); 9 (0.697, 0.918); 0 (0.753, 0.918); 100 (0.808, 0.918); 200 (0.863, 0.918); Step (0.697, 0.873); Tap (0.942, 0.918).

## Behringer TD-3-MO (Modded Out, Everything)

Outline ratio width / height: 1.891. Knob zoom 1, big knob zoom 1.34 (times the drawn 56 px and 72 px knobs at 1190 px outline width).

### Controls with a function

| DEViLBOX control | Kind | Print on the case | x | y | Print |
|---|---|---|---|---|---|
| Tone | knob | Tune | 0.062 | 0.216 | above |
| Cutoff | knob | Cutoff | 0.141 | 0.216 | above |
| Resonance | knob | Resonance | 0.221 | 0.216 | above |
| Envelope Modulation | knob | Envelope | 0.300 | 0.216 | above |
| Decay | knob | Decay | 0.380 | 0.216 | above |
| Accent | knob | Accent | 0.460 | 0.216 | above |
| Soft Attack | knob | Soft Attack | 0.619 | 0.216 | above |
| Normal Decay | knob | Normal Decay | 0.699 | 0.216 | above |
| Accent Decay | knob | Accent Decay | 0.778 | 0.216 | above |
| Filter Tracking | knob | Filter Tracking | 0.858 | 0.216 | above |
| Overdrive Amount | knob | Overdrive | 0.938 | 0.216 | above |
| Sub Oscillator | knob | Sub Oscillator | 0.034 | 0.445 | above |
| Tempo | big knob | Tempo | 0.121 | 0.430 | above |
| Waveform | slide switch | Wave | 0.213 | 0.430 | above |
| Slide | knob | Slide Time | 0.619 | 0.435 | above |
| Speed | toggle lever | Sweep Speed | 0.663 | 0.440 | above |
| Accent Sweep | toggle lever | Accent Sweep | 0.716 | 0.440 | above |
| High Resonance | toggle lever | High Resonance | 0.745 | 0.440 | below |
| Filter FM | knob | Filter FM | 0.790 | 0.435 | above |
| Level | big knob | Volume | 0.879 | 0.430 | above |
| Muffler | toggle lever | Muffler | 0.964 | 0.385 | above |

### Keys (played through the step row)

| Key | x | y | Print y | Form |
|---|---|---|---|---|
| 0 | 0.259 | 0.792 | 0.573 | note key, lamp, light print on block |
| 1 | 0.286 | 0.669 | 0.573 | note key, lamp, light print on block |
| 2 | 0.313 | 0.792 | 0.573 | note key, lamp, light print on block |
| 3 | 0.341 | 0.669 | 0.573 | note key, lamp, light print on block |
| 4 | 0.368 | 0.792 | 0.573 | note key, lamp, light print on block |
| 5 | 0.422 | 0.792 | 0.573 | note key, lamp, light print on block |
| 6 | 0.449 | 0.669 | 0.573 | note key, lamp, light print on block |
| 7 | 0.476 | 0.792 | 0.573 | note key, lamp, light print on block |
| 8 | 0.504 | 0.669 | 0.573 | note key, lamp, light print on block |
| 9 | 0.531 | 0.792 | 0.573 | note key, lamp, light print on block |
| 10 | 0.558 | 0.669 | 0.573 | note key, lamp, light print on block |
| 11 | 0.585 | 0.792 | 0.573 | note key, lamp, light print on block |
| 12 | 0.639 | 0.792 | 0.573 | note key, lamp, light print on block |
| rest | 0.062 | 0.669 | 0.601 | short wide |
| run | 0.062 | 0.792 | 0.897 | wide, lamp, light print on block |
| pitch | 0.173 | 0.669 | 0.574 | short wide, lamp, light print on block |
| down | 0.694 | 0.792 | 0.689 | note key, lamp |
| up | 0.749 | 0.792 | 0.689 | note key, lamp |
| accent | 0.803 | 0.792 | 0.689 | note key, lamp |
| slide | 0.858 | 0.792 | 0.689 | note key, lamp |
| back | 0.938 | 0.669 | 0.601 | short wide |
| next | 0.938 | 0.792 | 0.897 | wide, light print on block |

### Parts drawn without a function

| Part | Print | x | y |
|---|---|---|---|
| rotary selector | Track / Pattern Group | 0.328 | 0.430 |
| rotary selector | Mode | 0.460 | 0.430 |
| key with lamp | (see print rows) | 0.141 | 0.792 |
| key | (see print rows) | 0.858 | 0.630 |
| red round button | Accent | 0.964 | 0.489 |
| jack | Filter In | 0.378 | 0.096 |
| jack | Filter FM In | 0.420 | 0.096 |
| jack | Filter CV In | 0.462 | 0.096 |
| jack | Accent In | 0.588 | 0.096 |
| jack | Slide In | 0.629 | 0.096 |
| jack | Gate In | 0.671 | 0.096 |
| jack | CV In | 0.713 | 0.096 |
| jack | Sync In | 0.755 | 0.096 |
| jack | Accent Out | 0.797 | 0.096 |
| jack | Gate Out | 0.839 | 0.096 |
| jack | CV Out | 0.881 | 0.096 |
| jack | Filter Out | 0.923 | 0.096 |
| jack | Phones | 0.964 | 0.096 |
| lamp | - | 0.619 | 0.305 |
| lamp | - | 0.699 | 0.305 |
| lamp | - | 0.778 | 0.305 |
| name area (ours: DEViLBOX) | - | 0.110 | 0.060 |
| model print (ours: DB-303) | - | 0.270 | 0.060 |
| small face, diameter 0.053 W | - | 0.540 | 0.216 |

### Print, header strips, areas

Header strips (dark bar, light text; x0, x1, y0, y1): Tempo (0.066, 0.175, 0.287, 0.322); Wave (0.183, 0.243, 0.287, 0.322); Track / Pattern Group (0.250, 0.408, 0.287, 0.322); Mode (0.416, 0.573, 0.287, 0.322); Volume (0.825, 0.933, 0.287, 0.322); Time Mode (0.672, 0.883, 0.556, 0.590).

Dark blocks (x0, y0, x1, y1): (0.116, 0.556, 0.228, 0.590); (0.233, 0.556, 0.664, 0.590); (0.014, 0.709, 0.111, 0.923); (0.889, 0.709, 0.986, 0.923).

Rules (x0, y0, x1, y1): (0.000, 0.532, 1.000, 0.532); (0.062, 0.330, 0.062, 0.520); (0.179, 0.330, 0.179, 0.520); (0.246, 0.330, 0.246, 0.520); (0.412, 0.330, 0.412, 0.520); (0.577, 0.330, 0.577, 0.520); (0.820, 0.330, 0.820, 0.520); (0.938, 0.330, 0.938, 0.520).

Key area frame (0.012, 0.545, 0.988, 0.925); key bed (0.233, 0.590, 0.664, 0.843); upper (dark) keys end at y 0.736.

Loose print (text at x, y): Modded Out Analog Bass Line Synthesizer (0.182, 0.100); Gate (0.640, 0.311); Function (0.158, 0.705); Transpose (0.722, 0.652); Selector (0.205, 0.912); Pattern (0.205, 0.868); 1 (0.259, 0.912); 2 (0.313, 0.912); 3 (0.368, 0.912); 4 (0.422, 0.912); 5 (0.476, 0.912); 6 (0.531, 0.912); 7 (0.585, 0.912); 8 (0.639, 0.912); 9 (0.694, 0.912); 0 (0.749, 0.912); 100 (0.803, 0.912); 200 (0.858, 0.912); Step (0.694, 0.868); Tap (0.938, 0.912).

