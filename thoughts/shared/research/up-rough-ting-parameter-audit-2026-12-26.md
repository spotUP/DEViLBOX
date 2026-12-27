# Up Rough Ting parameter audit — 2026-12-26

Subject: our own instrument, planned in `thoughts/shared/design/up-rough-ting/design-2026-12-26.md` from the box audit
`thoughts/shared/research/riddim-box-parameter-audit-2026-12-26.md` ("Box row" is its row number). Nothing of the maker is
used: no samples, no firmware, no artwork. Names on our front are ours and in full words.

Result, 26 December 2026 evening: 63 of 136 step-one rows exposed (63 of 182 with the voice section). The drawn front is the editor: one place for each control, no second knob panel.
- Exposed: all 54 stored pad, group and master controls (front and MIDI), rows 1, 2, 4, 5, 6, 7 and 8 (groups, pads, the light of a sounding pad, X, Y, minus and plus, display), and rows 134 and 135 (load a sample, a pack or a `.pak`).
- Of the 54, 19 change the sound. The others are stored, and the display says "no sound yet" beside them.
- Not exposed: row 3 (pressure), 9 and 10 (vibrato and sustain by MIDI controller), 11 to 22 (punch), the synth pads with their 6 synth controls and the Hybrid patch, 136 (wavetable), and step two (137 to 182).
- MIDI: `upRoughTing.pad.*` turns the pad chosen on the front, `.group.*` the group of that pad. Trim has a route but no knob page, because its range is the length of the sound.
The editor and the front count a row as exposed when it has the control named here and its MIDI route, or the reason why not.

Config keys are `upRoughTing.<block>.<key>`. The same tables for code: `src/engine/upRoughTing/upRoughTingParams.ts` (labels
and ranges) and `up-rough-ting/core/ur_params.h` (the core); `upRoughTingParams.test.ts` compares the two.

## For the agent that draws the front

- Draw: four group buttons, twelve pads in number-pad order with a light each, one fader, knobs X and Y, volume, display,
  minus and plus, and the buttons FADER, SOUND, MAIN, TEMPO, SAMPLE, TIMING, FX, KEYS, RECORD, PLAY, ERASE.
- X and Y act on the page in use: Sound (amplitude, pitch), Sound Edit (play mode, pan), Trim, Envelope, Time, Note, Synth, FX,
  Output, Duck, Tempo. All those pages come from the "Front control" column.
- Which note plays which pad inside a group is not published. Ours: the lowest note is the dot, then 0, ENTER, 1, 2, 3, 4, 5, 6, 7, 8, 9.

## A. Played controls

These are calls of the core (`ur_note_on`, `ur_pressure`, `ur_punch`), not stored values.

| # | Control | Box row | Config key, core target | Range, start value; unit | Editor control | Front control | MIDI route | Law | Step |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Group buttons A, B, C, D | 1 | choice of the editor and the front | 4 | Select "Group" | four buttons, lit when chosen | notes 36-47, 48-59, 60-71, 72-83 = A, B, C, D | exact | 1 |
| 2 | Pads, twelve a group | 2, 21 | `ur_note_on`, `ur_note_off` | 48 pads, velocity 0 to 127 | pad grid | twelve pads: 7 8 9 / 4 5 6 / 1 2 3 / dot 0 ENTER, with their lights | notes 36 to 83 | exact; the note order inside a group: p01 is key 7, nine above the lowest (Kevin Morrill, ep-series-sysex) | 1 |
| 3 | Pad pressure | 2, 40c | `ur_pressure` | 0 to 255 | pressure bar on the pad in use | hold a pad: a ramp | aftertouch, channel or per key | own curve | 1 |
| 4 | Loop pad on or muted | 27, 84 | `ur_note_on` of a pad in Loop mode | on, muted | pad light | pad light | the pad's note | exact: a press turns it over, the loop keeps its place. A note from the song starts the loop from its beginning and the note off stops it (`ur_song_on`). The light: `ur_sounding`, a line marks the chosen pad | 1 |
| 5 | Knob X | 7 | the control that the page names | as that control | the control itself | knob X | the control's own route | exact | 1 |
| 6 | Knob Y | 8 | the control that the page names | as that control | the control itself | knob Y | the control's own route | exact | 1 |
| 7 | Minus and plus | 3 | the chosen list, one step |  | arrows of each list | two buttons | n/a: the list has its own route | exact | 1 |
| 8 | Display | 20 | shows the page and the value | text | every value has its own readout | display, our own text only | n/a: output | own | 1 |
| 9 | Vibrato | 40d, 89 | `group.modulation` of the played group | 0 to 255 | Knob "Modulation" | fader, target Modulation | controller 1 | own | 1 |
| 10 | Sustain | 89 | `ur_sustain` | off, on | n/a: a pedal | n/a: a pedal, no such control on the box | controller 64 | exact | 1 |
| 11 | Punch effect on pad 7: Stutter | 63 | `ur_punch` 0 | off, 1 to 255 pressure | hold button "Stutter" | FX held, pad 7 | `upRoughTing.punch.0` | own; what pressure does is unknown | 1 |
| 12 | Punch effect on pad 8: Octave Down | 63 | `ur_punch` 1 | off, 1 to 255 pressure | hold button "Octave Down" | FX held, pad 8 | `upRoughTing.punch.1` | own; what pressure does is unknown | 1 |
| 13 | Punch effect on pad 9: Bit Crush | 63 | `ur_punch` 2 | off, 1 to 255 pressure | hold button "Bit Crush" | FX held, pad 9 | `upRoughTing.punch.2` | own; what pressure does is unknown | 1 |
| 14 | Punch effect on pad 4: **unknown** | 63 | `ur_punch` 3 | off, 1 to 255 pressure | hold button, disabled: "No source for this effect" | FX held, pad 4 | `upRoughTing.punch.3` | open: nothing sounds until a source names it | 1 |
| 15 | Punch effect on pad 5: **unknown** | 63 | `ur_punch` 4 | off, 1 to 255 pressure | hold button, disabled: "No source for this effect" | FX held, pad 5 | `upRoughTing.punch.4` | open: nothing sounds until a source names it | 1 |
| 16 | Punch effect on pad 6: **unknown** | 63 | `ur_punch` 5 | off, 1 to 255 pressure | hold button, disabled: "No source for this effect" | FX held, pad 6 | `upRoughTing.punch.5` | open: nothing sounds until a source names it | 1 |
| 17 | Punch effect on pad 1: **unknown** | 63 | `ur_punch` 6 | off, 1 to 255 pressure | hold button, disabled: "No source for this effect" | FX held, pad 1 | `upRoughTing.punch.6` | open: nothing sounds until a source names it | 1 |
| 18 | Punch effect on pad 2: **unknown** | 63 | `ur_punch` 7 | off, 1 to 255 pressure | hold button, disabled: "No source for this effect" | FX held, pad 2 | `upRoughTing.punch.7` | open: nothing sounds until a source names it | 1 |
| 19 | Punch effect on pad 3: **unknown** | 63 | `ur_punch` 8 | off, 1 to 255 pressure | hold button, disabled: "No source for this effect" | FX held, pad 3 | `upRoughTing.punch.8` | open: nothing sounds until a source names it | 1 |
| 20 | Punch effect on pad dot: **unknown** | 63 | `ur_punch` 9 | off, 1 to 255 pressure | hold button, disabled: "No source for this effect" | FX held, pad dot | `upRoughTing.punch.9` | open: nothing sounds until a source names it | 1 |
| 21 | Punch effect on pad 0: **unknown** | 63 | `ur_punch` 10 | off, 1 to 255 pressure | hold button, disabled: "No source for this effect" | FX held, pad 0 | `upRoughTing.punch.10` | open: nothing sounds until a source names it | 1 |
| 22 | Punch effect on pad ENTER: **unknown** | 63 | `ur_punch` 11 | off, 1 to 255 pressure | hold button, disabled: "No source for this effect" | FX held, pad ENTER | `upRoughTing.punch.11` | open: nothing sounds until a source names it | 1 |

## B. Sound of a pad (48 of each)

Core block `UR_PAD`. The front and the MIDI route act on the chosen pad.

| # | Control | Box row | Config key, core target | Range, start value; unit | Editor control | Front control | MIDI route | Law | Step |
|---|---|---|---|---|---|---|---|---|---|
| 23 | Sound | 24 | `pad.sound` | 0 to 999, 0; number, 0 = empty | Knob or select "Sound" | SOUND button, then the number on the pads; display | `upRoughTing.pad.sound` | exact | 1 |
| 24 | Amplitude | 25 | `pad.amplitude` | 0 to 200, 100; fader byte | Knob or select "Amplitude" | knob X, Sound mode | `upRoughTing.pad.amplitude` | measured on the EP-133: decibel fader, 100 = the sound as it is | 1 |
| 25 | Pitch | 26 | `pad.pitch` | -1200 to 1200, 0; cents | Knob or select "Pitch" | knob Y, Sound mode | `upRoughTing.pad.pitch` | exact; box range -12 to 12 semitones | 1 |
| 26 | Play Mode | 27 | `pad.playMode` | 0 to 3, 0; Oneshot, Key, Legato, Loop | Knob or select "Play Mode" | knob X, Sound Edit | `upRoughTing.pad.playMode` | exact | 1 |
| 27 | Pan | 28 | `pad.pan` | -16 to 16, 0; left to right | Knob or select "Pan" | knob Y, Sound Edit | `upRoughTing.pad.pan` | measured on the EP-133: constant power | 1 |
| 28 | Trim Start | 29 | `pad.trimStart` | 0 to the sample length, 0; sample frames | Knob or select "Trim Start" | knob X, Trim page | `upRoughTing.pad.trimStart` | exact | 1 |
| 29 | Trim Length | 30 | `pad.trimLength` | 0 to the sample length, 0; sample frames, 0 = to the end | Knob or select "Trim Length" | knob Y, Trim page | `upRoughTing.pad.trimLength` | exact | 1 |
| 30 | Attack | 31 | `pad.attack` | 0 to 255, 0; byte | Knob or select "Attack" | knob X, Envelope page | `upRoughTing.pad.attack` | measured on the EP-133 at 0, 64, 160 | 1 |
| 31 | Release | 32 | `pad.release` | 0 to 255, 255; byte | Knob or select "Release" | knob Y, Envelope page | `upRoughTing.pad.release` | measured on the EP-133: Oneshot from the note on, Key and Legato from the note off, 255 plays through; at most 10 s | 1 |
| 32 | Time Mode | 33 | `pad.timeMode` | 0 to 3, 0; Off, Tempo, Bars, Reverse | Knob or select "Time Mode" | knob X, Time page | `upRoughTing.pad.timeMode` | by pitch or slices, never stretch | 1 |
| 33 | Sample Tempo | 34 | `pad.sampleTempo` | 6000 to 18000, 12000; hundredths of BPM | Knob or select "Sample Tempo" | knob Y, Time page (Tempo) | `upRoughTing.pad.sampleTempo` | exact | 1 |
| 34 | Bars | 34 | `pad.bars` | 1 to 16, 1; bars | Knob or select "Bars" | knob Y, Time page (Bars) | `upRoughTing.pad.bars` | range is ours, the box states none | 1 |
| 35 | Beat Slices | 87 | `pad.slices` | 0 to 64, 0; slices, 0 = fit by pitch | Knob or select "Beat Slices" | SAMPLE / CHOP button, knob X | `upRoughTing.pad.slices` | own; equal slices, each at its own pitch | 1 |
| 36 | Root Note | 36 | `pad.rootNote` | 0 to 127, 60; MIDI note | Knob or select "Root Note" | knob Y, Note page | `upRoughTing.pad.rootNote` | exact | 1 |
| 37 | Mute Group | 37 | `pad.muteGroup` | 0 to 1, 0; Off, On | Knob or select "Mute Group" | SOUND + pad page toggle | `upRoughTing.pad.muteGroup` | pads of one group with it on cut each other | 1 |
| 38 | Source | 39 | `pad.source` | 0 to 1, 0; Sample, Synth | Knob or select "Source" | SOUND + dot (Synth) | `upRoughTing.pad.source` | own | 1 |
| 39 | Synth Preset | 39 | `pad.synthPreset` | 1 to 12, 1; number | Knob or select "Synth Preset" | pads 0 to 9 and two more on the Synth page | `upRoughTing.pad.synthPreset` | nine bass and lead, three sirens | 1 |
| 40 | Voices | 38 | voice table of the core | 12 | n/a: a limit | n/a | n/a | own: 12 voices, then the oldest is taken | 1 |

## C. Group and fader (4 of each)

Core block `UR_GROUP`. One fader on the front; the box prints LEVEL PITCH TIME LPF HPF FX ATK REL PAN TUNE VEL MOD above the pads.

| # | Control | Box row | Config key, core target | Range, start value; unit | Editor control | Front control | MIDI route | Law | Step |
|---|---|---|---|---|---|---|---|---|---|
| 41 | Level | 41 | `group.level` | 0 to 255, 255; byte | Knob or select "Level" | fader, target Level | `upRoughTing.group.level` | squared, as the value of a project file | 1 |
| 42 | Pitch | 42 | `group.pitch` | -1200 to 1200, 0; cents | Knob or select "Pitch" | fader, target Pitch | `upRoughTing.group.pitch` | own: smooth; range of the box unknown | 1 |
| 43 | Time | 43 | `group.time` | 0 to 255, 255; byte, share of the sample length | Knob or select "Time" | fader, target Time | `upRoughTing.group.time` | own: shortens the sounds; what the box changes is unknown | 1 |
| 44 | Low Pass | 44 | `group.lowPass` | 0 to 255, 255; byte, cutoff | Knob or select "Low Pass" | fader, target Low Pass | `upRoughTing.group.lowPass` | own: one pole pair, no resonance | 1 |
| 45 | High Pass | 45 | `group.highPass` | 0 to 255, 0; byte, cutoff | Knob or select "High Pass" | fader, target High Pass | `upRoughTing.group.highPass` | own: one pole pair, no resonance | 1 |
| 46 | Effect Send | 46 | `group.effectSend` | 0 to 255, 0; byte | Knob or select "Effect Send" | fader, target Effect Send | `upRoughTing.group.effectSend` | own | 1 |
| 47 | Attack | 47 | `group.attack` | 0 to 255, 0; byte, added to the pad | Knob or select "Attack" | fader, target Attack | `upRoughTing.group.attack` | own | 1 |
| 48 | Release | 48 | `group.release` | 0 to 255, 255; byte, cap on the pad | Knob or select "Release" | fader, target Release | `upRoughTing.group.release` | own | 1 |
| 49 | Pan | 49 | `group.pan` | -128 to 127, 0; added to the pad | Knob or select "Pan" | fader, target Pan | `upRoughTing.group.pan` | own | 1 |
| 50 | Tune | 50 | `group.tune` | -100 to 100, 0; cents | Knob or select "Tune" | fader, target Tune | `upRoughTing.group.tune` | own: the fine part of Pitch | 1 |
| 51 | Velocity | 51 | `group.velocity` | 0 to 255, 255; byte, how much velocity counts | Knob or select "Velocity" | fader, target Velocity | `upRoughTing.group.velocity` | own: from no effect to the curve measured on the EP-133 | 1 |
| 52 | Modulation | 52 | `group.modulation` | 0 to 255, 0; byte, vibrato depth | Knob or select "Modulation" | fader, target Modulation | `upRoughTing.group.modulation` | own: vibrato, as controller 1 | 1 |
| 53 | Fader Target | 5, 6 | `group.faderTarget` | 0 to 11, 0; the twelve above, in that order | Knob or select "Fader Target" | FADER button + pad | `upRoughTing.group.faderTarget` | exact | 1 |

## D. Effects, duck and output

Core block `UR_MASTER`. Controllers 12 and 13 move X and Y of the effect in use.

| # | Control | Box row | Config key, core target | Range, start value; unit | Editor control | Front control | MIDI route | Law | Step |
|---|---|---|---|---|---|---|---|---|---|
| 54 | Volume | 9 | `master.volume` | 0 to 255, 255; byte | Knob or select "Volume" | VOLUME knob | `upRoughTing.master.volume` | own | 1 |
| 55 | Tempo | 12, 69 | `master.tempo` | 4000 to 30000, 12000; hundredths of BPM, set by the tracker | Knob or select "Tempo" | display; knob X, Tempo mode | `upRoughTing.master.tempo` | exact | 1 |
| 56 | Effect | 54 | `master.effect` | 0 to 7, 0; Off, Delay, Reverb, Distortion, Chorus, Filter, Compressor, Phaser | Knob or select "Effect" | FX button, minus and plus | `upRoughTing.master.effect` | exact | 1 |
| 57 | Delay Time | 55, 68 | `master.delayTime` | 0 to 255, 128; byte | Knob or select "Delay Time" | knob X, FX mode, that effect chosen | `upRoughTing.master.delayTime` | own | 1 |
| 58 | Delay Feedback | 55, 68 | `master.delayFeedback` | 0 to 255, 128; byte | Knob or select "Delay Feedback" | knob Y, FX mode, that effect chosen | `upRoughTing.master.delayFeedback` | own | 1 |
| 59 | Reverb Size | 56, 68 | `master.reverbSize` | 0 to 255, 128; byte | Knob or select "Reverb Size" | knob X, FX mode, that effect chosen | `upRoughTing.master.reverbSize` | own | 1 |
| 60 | Reverb Colour | 56, 68 | `master.reverbColour` | 0 to 255, 128; byte | Knob or select "Reverb Colour" | knob Y, FX mode, that effect chosen | `upRoughTing.master.reverbColour` | own | 1 |
| 61 | Distortion Drive | 57, 68 | `master.distortionDrive` | 0 to 255, 128; byte | Knob or select "Distortion Drive" | knob X, FX mode, that effect chosen | `upRoughTing.master.distortionDrive` | own | 1 |
| 62 | Distortion Colour | 57, 68 | `master.distortionColour` | 0 to 255, 128; byte | Knob or select "Distortion Colour" | knob Y, FX mode, that effect chosen | `upRoughTing.master.distortionColour` | own | 1 |
| 63 | Chorus Rate | 58, 68 | `master.chorusRate` | 0 to 255, 128; byte | Knob or select "Chorus Rate" | knob X, FX mode, that effect chosen | `upRoughTing.master.chorusRate` | own | 1 |
| 64 | Chorus Feedback | 58, 68 | `master.chorusFeedback` | 0 to 255, 128; byte | Knob or select "Chorus Feedback" | knob Y, FX mode, that effect chosen | `upRoughTing.master.chorusFeedback` | own | 1 |
| 65 | Filter Cutoff | 59, 68 | `master.filterCutoff` | 0 to 255, 128; byte | Knob or select "Filter Cutoff" | knob X, FX mode, that effect chosen | `upRoughTing.master.filterCutoff` | own | 1 |
| 66 | Filter Resonance | 59, 68 | `master.filterResonance` | 0 to 255, 128; byte | Knob or select "Filter Resonance" | knob Y, FX mode, that effect chosen | `upRoughTing.master.filterResonance` | own | 1 |
| 67 | Compressor Drive | 60, 68 | `master.compressorDrive` | 0 to 255, 128; byte | Knob or select "Compressor Drive" | knob X, FX mode, that effect chosen | `upRoughTing.master.compressorDrive` | own | 1 |
| 68 | Compressor Speed | 60, 68 | `master.compressorSpeed` | 0 to 255, 128; byte | Knob or select "Compressor Speed" | knob Y, FX mode, that effect chosen | `upRoughTing.master.compressorSpeed` | own | 1 |
| 69 | Phaser Rate | 61, 68 | `master.phaserRate` | 0 to 255, 128; byte | Knob or select "Phaser Rate" | knob X, FX mode, that effect chosen | `upRoughTing.master.phaserRate` | own | 1 |
| 70 | Phaser Feedback | 61, 68 | `master.phaserFeedback` | 0 to 255, 128; byte | Knob or select "Phaser Feedback" | knob Y, FX mode, that effect chosen | `upRoughTing.master.phaserFeedback` | own | 1 |
| 71 | Effect Solo | 62 | `master.effectSolo` | 0 to 1, 0; Off, On | Knob or select "Effect Solo" | FX button held, Solo | `upRoughTing.master.effectSolo` | exact | 1 |
| 72 | Master Compressor Drive | 66 | `master.masterDrive` | 0 to 255, 0; byte | Knob or select "Master Compressor Drive" | knob X, Output page | `upRoughTing.master.masterDrive` | own | 1 |
| 73 | Master Compressor Speed | 66 | `master.masterSpeed` | 0 to 255, 128; byte | Knob or select "Master Compressor Speed" | knob Y, Output page | `upRoughTing.master.masterSpeed` | own | 1 |
| 74 | Duck Source | 67 | `master.duckSource` | 0 to 48, 0; pad, 0 = off | Knob or select "Duck Source" | Duck page, press the pad | `upRoughTing.master.duckSource` | exact | 1 |
| 75 | Duck Targets | 67 | `master.duckTargets` | 0 to 15, 0; one bit per group | Knob or select "Duck Targets" | Duck page, group buttons | `upRoughTing.master.duckTargets` | exact | 1 |
| 76 | Duck Length | 67 | `master.duckLength` | 0 to 255, 64; byte | Knob or select "Duck Length" | knob X, Duck page | `upRoughTing.master.duckLength` | own | 1 |
| 77 | Duck Shape | 67 | `master.duckShape` | 0 to 255, 128; byte | Knob or select "Duck Shape" | knob Y, Duck page | `upRoughTing.master.duckShape` | own | 1 |

## E. Synth and siren (12 presets of each)

Core block `UR_SYNTH`: the 48 patch bytes of the Hybrid's subtractive voice, then six of our own. Labels, ranges and units come from `HYBRID_PARAMS[1]` in `src/engine/amigahybrid/amigaHybridParams.ts` and are not repeated here. The front shows two of them on X and Y (the box does the same); minus and plus walk X through all of them. The nine names of the box map to: cutoff, resonance, unison as named; tone = Pulse Width, length = Release, sweep = Envelope Amount (pitch), LFO speed = Rate, tune = Fine Tune, age = our own.

| # | Control | Box row | Config key, core target | Range, start value; unit | Editor control | Front control | MIDI route | Law | Step |
|---|---|---|---|---|---|---|---|---|---|
| 78 | Volume (voice) | 40b | `synth.volume` | as `HYBRID_PARAMS[1]` | Knob or select "Volume" | knob X or Y, Synth page | `upRoughTing.synth.volume` | the Hybrid's | 1 |
| 79 | Pan (voice) | 40b | `synth.pan` | as `HYBRID_PARAMS[1]` | Knob or select "Pan" | knob X or Y, Synth page | `upRoughTing.synth.pan` | the Hybrid's | 1 |
| 80 | Transpose (voice) | 40b | `synth.transpose` | as `HYBRID_PARAMS[1]` | Knob or select "Transpose" | knob X or Y, Synth page | `upRoughTing.synth.transpose` | the Hybrid's | 1 |
| 81 | Fine Tune (voice) | 40a (tune) | `synth.fineTune` | as `HYBRID_PARAMS[1]` | Knob or select "Fine Tune" | knob X or Y, Synth page | `upRoughTing.synth.fineTune` | the Hybrid's | 1 |
| 82 | Delay 1 (sends) | 40b | `synth.sendDelay1` | as `HYBRID_PARAMS[1]` | Knob or select "Delay 1" | knob X or Y, Synth page | `upRoughTing.synth.sendDelay1` | the Hybrid's | 1 |
| 83 | Delay 2 (sends) | 40b | `synth.sendDelay2` | as `HYBRID_PARAMS[1]` | Knob or select "Delay 2" | knob X or Y, Synth page | `upRoughTing.synth.sendDelay2` | the Hybrid's | 1 |
| 84 | Reverb (sends) | 40b | `synth.sendReverb` | as `HYBRID_PARAMS[1]` | Knob or select "Reverb" | knob X or Y, Synth page | `upRoughTing.synth.sendReverb` | the Hybrid's | 1 |
| 85 | Chorus (sends) | 40b | `synth.sendChorus` | as `HYBRID_PARAMS[1]` | Knob or select "Chorus" | knob X or Y, Synth page | `upRoughTing.synth.sendChorus` | the Hybrid's | 1 |
| 86 | Attack (amplitude) | 40b | `synth.attack` | as `HYBRID_PARAMS[1]` | Knob or select "Attack" | knob X or Y, Synth page | `upRoughTing.synth.attack` | the Hybrid's | 1 |
| 87 | Decay (amplitude) | 40b | `synth.decay` | as `HYBRID_PARAMS[1]` | Knob or select "Decay" | knob X or Y, Synth page | `upRoughTing.synth.decay` | the Hybrid's | 1 |
| 88 | Sustain (amplitude) | 40b | `synth.sustain` | as `HYBRID_PARAMS[1]` | Knob or select "Sustain" | knob X or Y, Synth page | `upRoughTing.synth.sustain` | the Hybrid's | 1 |
| 89 | Release (amplitude) | 40a (length) | `synth.release` | as `HYBRID_PARAMS[1]` | Knob or select "Release" | knob X or Y, Synth page | `upRoughTing.synth.release` | the Hybrid's | 1 |
| 90 | Wave (oscillator1) | 40b | `synth.oscillator1Wave` | as `HYBRID_PARAMS[1]` | Knob or select "Wave" | knob X or Y, Synth page | `upRoughTing.synth.oscillator1Wave` | the Hybrid's | 1 |
| 91 | Pulse Width (oscillator1) | 40a (tone) | `synth.pulseWidth` | as `HYBRID_PARAMS[1]` | Knob or select "Pulse Width" | knob X or Y, Synth page | `upRoughTing.synth.pulseWidth` | the Hybrid's | 1 |
| 92 | Position (wavetable) | 40b | `synth.wavePosition` | as `HYBRID_PARAMS[1]` | Knob or select "Position" | knob X or Y, Synth page | `upRoughTing.synth.wavePosition` | the Hybrid's | 1 |
| 93 | Position Envelope Amount (wavetable) | 40b | `synth.wavePositionEnvelope` | as `HYBRID_PARAMS[1]` | Knob or select "Position Envelope Amount" | knob X or Y, Synth page | `upRoughTing.synth.wavePositionEnvelope` | the Hybrid's | 1 |
| 94 | Position Low Frequency Oscillator Amount (wavetable) | 40b | `synth.wavePositionLfo` | as `HYBRID_PARAMS[1]` | Knob or select "Position Low Frequency Oscillator Amount" | knob X or Y, Synth page | `upRoughTing.synth.wavePositionLfo` | the Hybrid's | 1 |
| 95 | Oscillator 2 (oscillator2) | 40b | `synth.oscillator2On` | as `HYBRID_PARAMS[1]` | Knob or select "Oscillator 2" | knob X or Y, Synth page | `upRoughTing.synth.oscillator2On` | the Hybrid's | 1 |
| 96 | Wave (oscillator2) | 40b | `synth.oscillator2Wave` | as `HYBRID_PARAMS[1]` | Knob or select "Wave" | knob X or Y, Synth page | `upRoughTing.synth.oscillator2Wave` | the Hybrid's | 1 |
| 97 | Pitch (oscillator2) | 40b | `synth.oscillator2Pitch` | as `HYBRID_PARAMS[1]` | Knob or select "Pitch" | knob X or Y, Synth page | `upRoughTing.synth.oscillator2Pitch` | the Hybrid's | 1 |
| 98 | Detune (oscillator2) | 40b | `synth.oscillator2Detune` | as `HYBRID_PARAMS[1]` | Knob or select "Detune" | knob X or Y, Synth page | `upRoughTing.synth.oscillator2Detune` | the Hybrid's | 1 |
| 99 | Level (oscillator2) | 40b | `synth.oscillator2Level` | as `HYBRID_PARAMS[1]` | Knob or select "Level" | knob X or Y, Synth page | `upRoughTing.synth.oscillator2Level` | the Hybrid's | 1 |
| 100 | Phase Modulation Amount (phaseModulation) | 40b | `synth.phaseModulation` | as `HYBRID_PARAMS[1]` | Knob or select "Phase Modulation Amount" | knob X or Y, Synth page | `upRoughTing.synth.phaseModulation` | the Hybrid's | 1 |
| 101 | Unison Voices (unison) | 40a | `synth.unisonVoices` | as `HYBRID_PARAMS[1]` | Knob or select "Unison Voices" | knob X or Y, Synth page | `upRoughTing.synth.unisonVoices` | the Hybrid's | 1 |
| 102 | Unison Detune (unison) | 40a | `synth.unisonDetune` | as `HYBRID_PARAMS[1]` | Knob or select "Unison Detune" | knob X or Y, Synth page | `upRoughTing.synth.unisonDetune` | the Hybrid's | 1 |
| 103 | Unison Spread (unison) | 40b | `synth.unisonSpread` | as `HYBRID_PARAMS[1]` | Knob or select "Unison Spread" | knob X or Y, Synth page | `upRoughTing.synth.unisonSpread` | the Hybrid's | 1 |
| 104 | Glide Time (pitch) | 40b | `synth.glide` | as `HYBRID_PARAMS[1]` | Knob or select "Glide Time" | knob X or Y, Synth page | `upRoughTing.synth.glide` | the Hybrid's | 1 |
| 105 | Envelope Amount (pitch) | 40a (sweep) | `synth.pitchEnvelopeAmount` | as `HYBRID_PARAMS[1]` | Knob or select "Envelope Amount" | knob X or Y, Synth page | `upRoughTing.synth.pitchEnvelopeAmount` | the Hybrid's | 1 |
| 106 | Envelope Decay (pitch) | 40b | `synth.pitchEnvelopeDecay` | as `HYBRID_PARAMS[1]` | Knob or select "Envelope Decay" | knob X or Y, Synth page | `upRoughTing.synth.pitchEnvelopeDecay` | the Hybrid's | 1 |
| 107 | Filter (filter) | 40b | `synth.filterOn` | as `HYBRID_PARAMS[1]` | Knob or select "Filter" | knob X or Y, Synth page | `upRoughTing.synth.filterOn` | the Hybrid's | 1 |
| 108 | Filter Type (filter) | 40b | `synth.filterType` | as `HYBRID_PARAMS[1]` | Knob or select "Filter Type" | knob X or Y, Synth page | `upRoughTing.synth.filterType` | the Hybrid's | 1 |
| 109 | Cutoff (filter) | 40a | `synth.cutoff` | as `HYBRID_PARAMS[1]` | Knob or select "Cutoff" | knob X or Y, Synth page | `upRoughTing.synth.cutoff` | the Hybrid's | 1 |
| 110 | Resonance (filter) | 40a | `synth.resonance` | as `HYBRID_PARAMS[1]` | Knob or select "Resonance" | knob X or Y, Synth page | `upRoughTing.synth.resonance` | the Hybrid's | 1 |
| 111 | Key Follow (filter) | 40b | `synth.keyFollow` | as `HYBRID_PARAMS[1]` | Knob or select "Key Follow" | knob X or Y, Synth page | `upRoughTing.synth.keyFollow` | the Hybrid's | 1 |
| 112 | Amount (filterEnvelope) | 40b | `synth.filterEnvelopeAmount` | as `HYBRID_PARAMS[1]` | Knob or select "Amount" | knob X or Y, Synth page | `upRoughTing.synth.filterEnvelopeAmount` | the Hybrid's | 1 |
| 113 | Attack (filterEnvelope) | 40b | `synth.filterAttack` | as `HYBRID_PARAMS[1]` | Knob or select "Attack" | knob X or Y, Synth page | `upRoughTing.synth.filterAttack` | the Hybrid's | 1 |
| 114 | Decay (filterEnvelope) | 40b | `synth.filterDecay` | as `HYBRID_PARAMS[1]` | Knob or select "Decay" | knob X or Y, Synth page | `upRoughTing.synth.filterDecay` | the Hybrid's | 1 |
| 115 | Sustain (filterEnvelope) | 40b | `synth.filterSustain` | as `HYBRID_PARAMS[1]` | Knob or select "Sustain" | knob X or Y, Synth page | `upRoughTing.synth.filterSustain` | the Hybrid's | 1 |
| 116 | Release (filterEnvelope) | 40b | `synth.filterRelease` | as `HYBRID_PARAMS[1]` | Knob or select "Release" | knob X or Y, Synth page | `upRoughTing.synth.filterRelease` | the Hybrid's | 1 |
| 117 | Drive (drive) | 40b | `synth.driveOn` | as `HYBRID_PARAMS[1]` | Knob or select "Drive" | knob X or Y, Synth page | `upRoughTing.synth.driveOn` | the Hybrid's | 1 |
| 118 | Amount (drive) | 40b | `synth.drive` | as `HYBRID_PARAMS[1]` | Knob or select "Amount" | knob X or Y, Synth page | `upRoughTing.synth.drive` | the Hybrid's | 1 |
| 119 | Shape (lfo) | 40b | `synth.lfoShape` | as `HYBRID_PARAMS[1]` | Knob or select "Shape" | knob X or Y, Synth page | `upRoughTing.synth.lfoShape` | the Hybrid's | 1 |
| 120 | Rate (lfo) | 40a (LFO speed) | `synth.lfoRate` | as `HYBRID_PARAMS[1]` | Knob or select "Rate" | knob X or Y, Synth page | `upRoughTing.synth.lfoRate` | the Hybrid's | 1 |
| 121 | To Pitch (lfo) | 40b | `synth.lfoToPitch` | as `HYBRID_PARAMS[1]` | Knob or select "To Pitch" | knob X or Y, Synth page | `upRoughTing.synth.lfoToPitch` | the Hybrid's | 1 |
| 122 | To Cutoff (lfo) | 40b | `synth.lfoToCutoff` | as `HYBRID_PARAMS[1]` | Knob or select "To Cutoff" | knob X or Y, Synth page | `upRoughTing.synth.lfoToCutoff` | the Hybrid's | 1 |
| 123 | To Pulse Width (lfo) | 40b | `synth.lfoToPulseWidth` | as `HYBRID_PARAMS[1]` | Knob or select "To Pulse Width" | knob X or Y, Synth page | `upRoughTing.synth.lfoToPulseWidth` | the Hybrid's | 1 |
| 124 | Vowel (vowel) | 40b | `synth.vowel` | as `HYBRID_PARAMS[1]` | Knob or select "Vowel" | knob X or Y, Synth page | `upRoughTing.synth.vowel` | the Hybrid's | 1 |
| 125 | Vowel Amount (vowel) | 40b | `synth.vowelAmount` | as `HYBRID_PARAMS[1]` | Knob or select "Vowel Amount" | knob X or Y, Synth page | `upRoughTing.synth.vowelAmount` | the Hybrid's | 1 |
| 126 | Vowel Envelope Amount (vowel) | 40b | `synth.vowelEnvelope` | as `HYBRID_PARAMS[1]` | Knob or select "Vowel Envelope Amount" | knob X or Y, Synth page | `upRoughTing.synth.vowelEnvelope` | the Hybrid's | 1 |
| 127 | Vowel Low Frequency Oscillator Amount (vowel) | 40b | `synth.vowelLfo` | as `HYBRID_PARAMS[1]` | Knob or select "Vowel Low Frequency Oscillator Amount" | knob X or Y, Synth page | `upRoughTing.synth.vowelLfo` | the Hybrid's | 1 |
| 128 | Age | 40a | `synth.age` | 0 to 255, 0; byte | Knob or select "Age" | Synth page | `upRoughTing.synth.age` | own: pitch drift and dulled top | 1 |
| 129 | Pressure to Pitch | 40c | `synth.pressureToPitch` | -2400 to 2400, 0; cents | Knob or select "Pressure to Pitch" | Synth page | `upRoughTing.synth.pressureToPitch` | own | 1 |
| 130 | Pressure to Rate | 40c | `synth.pressureToRate` | 0 to 255, 0; byte, onto the LFO rate | Knob or select "Pressure to Rate" | Synth page | `upRoughTing.synth.pressureToRate` | own | 1 |
| 131 | Pressure to Cutoff | 40c | `synth.pressureToCutoff` | 0 to 255, 0; byte | Knob or select "Pressure to Cutoff" | Synth page | `upRoughTing.synth.pressureToCutoff` | own | 1 |
| 132 | Knob X Moves | 40 | `synth.knobX` | 0 to 53, 31; synth control | Knob or select "Knob X Moves" | knob X, Synth page | `upRoughTing.synth.knobX` | own: which control the preset puts on X | 1 |
| 133 | Knob Y Moves | 40 | `synth.knobY` | 0 to 53, 32; synth control | Knob or select "Knob Y Moves" | knob Y, Synth page | `upRoughTing.synth.knobY` | own: which control the preset puts on Y | 1 |

Plots of the chosen pad under the front (`curves/upRoughTingCurves.ts`): the sound with both trim points, and attack and release. The filter, pitch and time controls have no plot: they do not change the sound yet.
The sound list (Sound pressed twice) is a second way to set row "Sound" of a pad, not a row of its own: find by name or number, Hear, Use this sound, Cancel.

## F. Files

| # | Control | Box row | Config key, core target | Range, start value; unit | Editor control | Front control | MIDI route | Law | Step |
|---|---|---|---|---|---|---|---|---|---|
| 134 | Sample onto a pad | 13, 86 | `ur_load_sample` | WAV: 8, 16, 24 bit or 32 bit float, mono or stereo | Button "Load Sample", drop on a pad | SAMPLE button | n/a: a file | exact | 1 |
| 135 | Factory content file (.pak) | 24 | `ur_pack_open` | the user's own file | Button "Open Pack" | SAMPLE button, plus | n/a: a file | sounds exact; of a project only the sound of each pad is read (Sound twice, "Open project"), the rest is named in the notice and on the display | 1 |
| 136 | Wavetable for the synth | 40b | `hy_wave_build`, `hy_wave_attach` | 8 | Button "Load Wavetable" | n/a: no such control on the box | n/a: a file | the Hybrid's | 1 |

## G. Voice section, the microphone part (step two)

Core block `UR_VOICE`. Values are the numbers of the pack file times 10000. The front of the box has no such part; its place is a panel of its own beside the front.

| # | Control | Box row | Config key, core target | Range, start value; unit | Editor control | Front control | MIDI route | Law | Step |
|---|---|---|---|---|---|---|---|---|---|
| 137 | Preset choice | 98, 100 | `voice.preset` | off, 1 to 4 | Select "Voice Preset" | orange button and four lights | `upRoughTing.voice.preset` | exact | 2 |
| 138 | Sample slot choice | 98 | `voice.slot` | 1 to 4 | Select "Voice Sample" | green button | `upRoughTing.voice.slot` | exact | 2 |
| 139 | Play sample | 98 | `ur_voice_trigger` | Oneshot, Hold, Start and Stop | hold button "Play" | white button | `upRoughTing.voice.play` | exact | 2 |
| 140 | Play mode of a slot | 98 | `voice.playMode` | Oneshot, Hold, Start and Stop | Select "Play Mode" | n/a: set by the pack on the box too | `upRoughTing.voice.playMode` | exact | 2 |
| 141 | Voice level | 98 | `voice.level` | 0 to 255 | Knob "Voice Level" | volume knob | `upRoughTing.voice.level` | own | 2 |
| 142 | Input gain | 64 | `voice.inputGain` | 0 to 255 | Knob "Input Gain" | knob X, Main mode | `upRoughTing.voice.inputGain` | own; browser only | 2 |
| 143 | Input effect send | 65 | `voice.inputSend` | 0 to 255 | Knob "Input Send" | knob Y, Main mode | `upRoughTing.voice.inputSend` | own; browser only | 2 |
| 144 | Handle | 96 | `voice.handle` | 0 to 10000 | Knob "Handle" | drawn lever | `upRoughTing.voice.handle` | exact: value + depth x handle | 2 |
| 145 | Shake | 97 | `voice.shake` | 0 to 10000 | hold button "Shake" | hold on the drawn microphone | `upRoughTing.voice.shake` | own fall time | 2 |
| 146 | Handle target, parameter and depth | 96, 97 | `voice.handleRow`, `Param`, `Depth` | row 0 to 7, parameter of that row, signed depth | two selects and a knob | n/a: set by the pack on the box too | n/a: a routing | exact; the handle may aim at the LFO instead | 2 |
| 147 | Shake target, parameter and depth | 96, 97 | `voice.shakeRow`, `Param`, `Depth` | row 0 to 7, parameter of that row, signed depth | two selects and a knob | n/a: set by the pack on the box too | n/a: a routing | exact; the handle may aim at the LFO instead | 2 |
| 148 | LFO target, parameter and depth | 99 | `voice.lfoRow`, `lfoParam`, `lfoDepth` | as above | two selects and a knob | n/a: set by the pack | n/a: a routing | exact | 2 |
| 149 | LFO shape | 99 | `voice.lfoShape` | Sine, Square, Sawtooth, Random | Select "Shape" | n/a: set by the pack | `upRoughTing.voice.lfoShape` | exact | 2 |
| 150 | LFO speed | 99 | `voice.lfoSpeed` | 0 up; unit not stated | Knob "Speed" | n/a: set by the pack | `upRoughTing.voice.lfoSpeed` | own: taken as Hz | 2 |
| 151 | LFO phase | 99 | `voice.lfoPhase` | unit not stated | Knob "Phase" | n/a: set by the pack | `upRoughTing.voice.lfoPhase` | unknown | 2 |
| 152 | Chain: effect of each row, order | 99 | `voice.chain` | up to 8 rows of the ten effects | list with add, remove and move | n/a: set by the pack | n/a: a list | exact | 2 |
| 153 | Bus of a row | 99 | `voice.bus` | series, 1, 2 | Select "Bus" | n/a: set by the pack | n/a: a routing | exact; how the buses join is not stated | 2 |
| 154 | HIGHPASS `cutoff` | 99 | `voice.chain` value | 0 to 1 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.cutoff` | own | 2 |
| 155 | LOWPASS `cutoff` | 99 | `voice.chain` value | 0 to 1 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.cutoff` | own | 2 |
| 156 | DIST `amount` | 99 | `voice.chain` value | 0 to 40 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.amount` | own | 2 |
| 157 | DIST `lowpass-cutoff` | 99 | `voice.chain` value | 0 to 1 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.lowpass-cutoff` | own | 2 |
| 158 | DIST `highpass-cutoff` | 99 | `voice.chain` value | 0 to 1 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.highpass-cutoff` | own | 2 |
| 159 | DIST `mix` | 99 | `voice.chain` value | 0 to 1 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.mix` | own | 2 |
| 160 | SSB `frequency` | 99 | `voice.chain` value | -20000 to 20000 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.frequency` | own | 2 |
| 161 | RING `frequency` | 99 | `voice.chain` value | 0 to 20000 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.frequency` | own | 2 |
| 162 | RING `mix` | 99 | `voice.chain` value | 0 to 1 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.mix` | own | 2 |
| 163 | REVERB `dry-level` | 99 | `voice.chain` value | 0 to 1 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.dry-level` | own | 2 |
| 164 | REVERB `wet-level` | 99 | `voice.chain` value | 0 to 1 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.wet-level` | own | 2 |
| 165 | REVERB `time` | 99 | `voice.chain` value | 0 to 1 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.time` | own | 2 |
| 166 | REVERB `spring-mix` | 99 | `voice.chain` value | 0 to 1 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.spring-mix` | own | 2 |
| 167 | REVERB `highpass-cutoff` | 99 | `voice.chain` value | 0 to 1 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.highpass-cutoff` | own | 2 |
| 168 | HARMONY `dry-level` | 99 | `voice.chain` value | 0 to 1 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.dry-level` | own | 2 |
| 169 | HARMONY `pitch` | 99 | `voice.chain` value | 0.5 to 2 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.pitch` | own | 2 |
| 170 | DELAY `time` | 99 | `voice.chain` value | 0 to 1.1 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.time` | own | 2 |
| 171 | DELAY `lowpass-cutoff` | 99 | `voice.chain` value | 0 to 1 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.lowpass-cutoff` | own | 2 |
| 172 | DELAY `highpass-cutoff` | 99 | `voice.chain` value | 0 to 1 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.highpass-cutoff` | own | 2 |
| 173 | DELAY `wet-level` | 99 | `voice.chain` value | 0 to 1 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.wet-level` | own | 2 |
| 174 | DELAY `dry-level` | 99 | `voice.chain` value | 0 to 1 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.dry-level` | own | 2 |
| 175 | DELAY `echo` (feedback) | 99 | `voice.chain` value | 0 to 1 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.echo` | own | 2 |
| 176 | DELAY `cross-feed` | 99 | `voice.chain` value | 0 to 1 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.cross-feed` | own | 2 |
| 177 | DELAY `balance` | 99 | `voice.chain` value | 0 to 1 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.balance` | own | 2 |
| 178 | BALANCE `balance` | 99 | `voice.chain` value | 0 to 1 (range not published; the pack uses 0.5) | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.balance` | own | 2 |
| 179 | SAMPLE `speed` | 99 | `voice.chain` value | 0 to 4 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.speed` | own | 2 |
| 180 | SAMPLE `pitch` | 99 | `voice.chain` value | -24 to 24 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.pitch` | own | 2 |
| 181 | SAMPLE `level` | 99 | `voice.chain` value | 0 to 1 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.level` | own | 2 |
| 182 | SAMPLE `balance` | 99 | `voice.chain` value | 0 to 1 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.balance` | own | 2 |
| 183 | HIGHPASS `Q` | none: our own addition | `voice.chain` value | 0 to 1 | Knob "Resonance" in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.Q` | own | 2 |
| 184 | LOWPASS `Q` | none: our own addition | `voice.chain` value | 0 to 1 | Knob "Resonance" in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.Q` | own | 2 |
| 185 | EQUALIZER `cutoff` | none: our own effect | `voice.chain` value | 0 to 1 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.cutoff` | own | 2 |
| 186 | EQUALIZER `Q` | none: our own effect | `voice.chain` value | 0 to 1 | Knob "Resonance" in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.Q` | own | 2 |
| 187 | EQUALIZER `gain` | none: our own effect | `voice.chain` value | -1 to 1 | Knob in the row of the effect | n/a: moved by handle and shake | `upRoughTing.voice.<row>.gain` | own | 2 |
| 188 | Sound of a slot | 98 | `voice.values.sound<slot>` | number of a sound of the kit, 0 = empty | Select "Sound" | n/a: set by the pack on the box too | `upRoughTing.voice.sound` (the chosen slot) | own | 2 |
| 189 | Loop of a slot | 98 | `voice.values.loop<slot>` | Off, On | Select "Loop" | n/a: set by the pack on the box too | `upRoughTing.voice.loop` (the chosen slot) | exact | 2 |
| 190 | Duck of a slot | 98 | `voice.values.duck<slot>` | 0 to 1 | Knob "Duck" | n/a: set by the pack on the box too | `upRoughTing.voice.duck` (the chosen slot) | own | 2 |
| 191 | Microphone on and off | none: the box's microphone is always there | `UpRoughTingSynth.openMicrophone`, not stored | off, on | n/a: on the front only | key "Microphone" | n/a: the browser gives the microphone only at a press by hand | own; browser only | 2 |

Result of the voice section, 26 December 2026 night (agent tingvoice a5737552): 55 of 55 rows exposed (137 to 191), so 118 of 191 in all with the 63 step-one rows above.
- On the drawn microphone (`UpRoughTingVoiceFront` in `UpRoughTingFront.tsx`): preset (orange side button, upper four lights), sample slot (green side button, lower four lights: our own use of them), play (white side button), level (knob), handle (lever), shake (hold the grille), microphone key. Input gain and input send: knobs X and Y in Main mode.
- Below the front (`UpRoughTingVoiceEditor.tsx`), what a pack sets on the box: the chain (add, remove, move, bus, a knob for every value), the three targets with depth, the LFO, and sound, play mode, loop and duck of the chosen slot. Following the rule above there is no second control for what the drawing has.
- MIDI: `upRoughTing.voice.<key>`, slot controls without a number turn the chosen slot, `upRoughTing.voice.<row>.<key>` for a value of the chain (`routeUpRoughTingVoiceKnob` in `parameterRouter.ts`). The page of a controller lists the fixed ones (`standalonePages.ts`); the chain values have routes and no page place, because the rows change with the preset.
- Stored but silent: none. Row 143, input send, sends the voice to the main effect and is heard since abe608647b (2026-12-27).
- Not a control: the row the play button starts (`voice.trigger`). A preset sets it; without one it is the first Sample row.
- The stored chain holds up to 16 rows of 11 effects (the core's limits). The pack reader (`ur_pack.c`) stays at the packs' own 8 rows and 10 effects with no `Q`: those are what a pack file can hold. Our own four presets come from `ur_voice_presets[]` through `ur_wasm_voice_presets()`.
- Column "Config key" of rows 137 to 153 as built: `voice.values.<key>` for the single numbers, `voice.rows[]` (effect, bus, values) for the chain, `voice.handle`, `voice.shake`, `voice.lfo` (row, param, depth, lfo) for the targets.

## Not applicable (one line each, with the reason)

- SHIFT (box row 4): every function gets its own control or page.
- Speaker and microphone (22), POWER (23), battery and USB (94, 95): the computer has them.
- MIDI channel of a pad (35): the tracker or the MIDI input sends a note to the instrument; the note names the pad.
- MAIN, TIMING, ERASE, KEYS, RECORD, PLAY, COMMIT, CORRECT (11, 14, 16 to 19): the tracker plays the instrument in step one (owner decision). On the front they start and stop the tracker (PLAY), arm its recording (RECORD) or are drawn without a function and say so. They come back with the Amiga program.
- Sequencer rows 70 to 85, fader recording (53), system settings (88): the tracker has them.
- Recording a sample (86): the sample editor of DEViLBOX does it; the pad takes the result.
- SYNC, MIDI and audio jacks (90 to 93): the audio and MIDI settings of the host.

## Corrections to the box audit

- Row 99 left out BALANCE (`balance`), an effect of its own; the packs use it. The guide's table does not list it. In a pack file the feedback of DELAY is spelled `echo`. A row may carry `"BUS": 1` or `2`; the handle may aim at the LFO with `"target": "lfo"`; sample play modes are `oneshot`, `hold` and `startstop`; the saw shape is spelled `sawtooth` (guide of the EP-2350, read again 2026-12-26).
- Row 24: the factory file has 1-55, 100-164, 200-244, 300-375, 400-417, 500-528, 600-628 (skanks), 700-754 (voice and effect sounds) and 800-898 (loops). EP-PatchStudio names 600-699 loops, 700-899 user, 900-999 effects. We follow the factory file and give no meaning to a number.

## Unknown, so not built from a guess

- Nine of the twelve punch effects, and what pressure does in the other three.
- Defaults of parameters that a pack leaves out; units of DELAY and REVERB `time`, LFO `speed` and `phase`; `cutoff` in Hz.
- What the box's fader target TIME changes. The pad curves are in `up-rough-ting/README.md`; that the EP-40 has those of the EP-133 is an assumption.
- Layout of the binary project files in a .pak.
