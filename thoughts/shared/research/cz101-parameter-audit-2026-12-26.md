# Casio CZ-101 front panel audit — 2026-12-26

Subject: the drawn front panel `src/components/instruments/hardware/CZ101Hardware.tsx` (row CZ101-REAL-PANEL).
Engine: `CHIP_SYNTH_DEFS.CZ101` in `src/constants/chipParameters.ts` (10 parameters), patches through `useCz101Patches`
(`src/components/instruments/controls/CZ101PatchBrowser.tsx`).

Sources for the front:
- Owner's photo (2026-12-26, straight-on, grainy): layout, proportions, colours, key shapes and grouping.
- Wikimedia Commons `Casio_CZ-101.jpg` (3953 x 1309): the wording of every printed legend, where the owner's photo is too
  grainy to read. No legend is guessed; a legend neither picture shows readably is left out and listed below.

Result: 10 of 10 engine parameters and 5 of 5 patch actions are on the panel. Of the 49 controls and lamps of the real
front counted below, 21 work, 28 are dead front art (pale, flat, not focusable, no pointer events) because the engine has
no parameter for them.

MIDI: `src/midi/performance/parameterRouter.ts` has no route for any CZ101 parameter (grep `cz101|CZ101`: nothing). This
was so before the panel and is not changed here; notes from MIDI play the instrument. It is an open gap, not a claim.

Plain view = the editor's parameter list for chip synths plus `CZ101PatchBrowser` (SynthTypeDispatcher.tsx).

## Working controls

| # | Real front control | Kind | Engine key / action | Panel control (aria-label) | Plain view | MIDI route | Status |
|---|--------------------|------|---------------------|----------------------------|------------|------------|--------|
| 1 | VOLUME | slider | `volume` | slider "Volume" | Volume knob | none (gap) | exposed |
| 2 | DCO 1 WAVE FORM | key | `waveform1`, `waveform2`, `window` | key "DCO 1 Wave Form", then CURSOR, VALUE | Waveform 1, Waveform 2, Window selects | none (gap) | exposed |
| 3 | DCO 1 ENV | key | `dco_depth`, `dco_rate` | key "DCO 1 Envelope", then CURSOR, VALUE | two knobs | none (gap) | exposed |
| 4 | DCW 1 ENV | key | `dcw_depth`, `dcw_rate` | key "DCW 1 Envelope", then CURSOR, VALUE | two knobs | none (gap) | exposed |
| 5 | DCA 1 ENV | key | `dca_rate` | key "DCA 1 Envelope", then VALUE | knob | none (gap) | exposed |
| 6 | RING (MODULATION) | key + lamp | `ring_mod` | key "Ring Modulation", lamp lit when on | toggle | none (gap) | exposed |
| 7 | VALUE down | key | selected value - 1 step | "Value Down" (hold repeats) | the control itself | n/a | exposed |
| 8 | VALUE up | key | selected value + 1 step | "Value Up" (hold repeats) | the control itself | n/a | exposed |
| 9 | CURSOR left | key | previous value | "Cursor Left: the previous value" | n/a (all controls shown) | n/a | exposed |
| 10 | CURSOR right | key | next value | "Cursor Right: the next value" | n/a | n/a | exposed |
| 11 | INITIALIZE | key (red) | selected value to its default | "Initialize: put the value shown back to its start" | double-click a knob | n/a | exposed |
| 12 | LCD | display | patch name (line 1), value in hand (line 2) | "Display: data entry" (also dragged / arrow keys) | patch browser heading | n/a | exposed |
| 13 | PRESET + lamp | key + lamp | factory bank | "Preset: the factory patches" | Factory section | n/a | exposed |
| 14 | INTERNAL + lamp | key + lamp | User patches | "Internal: the User patches" | User section | n/a | exposed |
| 15 | CARTRIDGE + lamp | key + lamp | load SysEx files into the User patches | "Cartridge: load SysEx files into the User patches" | Load SysEx button | n/a | exposed |
| 16 | Tone keys 1-8 + lamps | 8 keys + 8 lamps | choose patch (`_program`, or the User tone) | "Tone N: <patch name>" | patch buttons | n/a (no program change route) | exposed |
| 17 | SELECT + lamp | key + lamp | next eight patches (9-16, 17-24, ...) | "Select: the next eight patches" | n/a (all listed) | n/a | exposed |
| 18 | Keyboard, 49 keys C to C | keys | note on / off | "Key C2" .. "Key C6" | n/a | MIDI notes | exposed |
| 19 | POWER lamp | lamp | none | drawn lit | n/a | n/a | art |
| 20 | WAVE FORM pictures 1-8 | print | the eight values of `waveform1/2` | art above VALUE | n/a | n/a | art |
| 21 | Whole front | drop target | drop SysEx files | panel takes dropped files, LCD says so | drop zone | n/a | exposed |

Not on the real front, added and said so:
- ERASE key (in the empty place between KEY TRANSPOSE and WRITE): removes the chosen User patch. The real instrument
  overwrites memories and has no erase; the plain view's "Remove Selected" needed a place.
- `window` (Window function) is no key of the real front (the real instrument sets it inside the wave number). It is
  the third value under DCO 1 WAVE FORM.
- `waveform2` is the second wave of line 1 on the real instrument (WAVE FORM first/second), so it sits under DCO 1,
  not under DCO 2.
- SELECT pages through more than 16 patches (18 factory patches; any number of User patches).

## Dead front art (drawn pale, not a control): the engine has no parameter

- Pitch bend wheel, BEND RANGE: no pitch bend parameter in `CHIP_SYNTH_DEFS.CZ101`.
- VIBRATO ON/OFF + lamp, VIBRATO (parameter key): vibrato lives inside a patch; no engine parameter.
- PORTAMENTO TIME, PORTAMENTO ON/OFF + lamp: no portamento parameter.
- COMPARE/RECALL + lamp: no edit buffer to compare with.
- SOLO + lamp, TONE MIX + lamp, KEY TRANSPOSE: no mono mode, tone mix or transpose parameter.
- WRITE: patches are stored by loading SysEx; there is no patch write from the panel values.
- MIDI: no channel setting in the engine.
- SAVE / LOAD (second legends of VALUE): tape interface.
- ENV STEP down / up, ENV POINT SUSTAIN / END: the engine has one rate (and depth) per envelope, no steps.
- OCTAVE: no octave parameter.
- DCW 1 KEY FOLLOW, DCA 1 KEY FOLLOW: no key follow parameter.
- DCO 2 WAVE FORM / ENV, DCW 2 KEY FOLLOW / ENV, DCA 2 KEY FOLLOW / ENV (6 keys + lamps): no line 2 parameters.
- DETUNE, LINE SELECT + 4 lamps: no line parameters.
- NOISE + lamp: no noise modulation parameter.
- MASTER TUNE down / up: no tuning parameter.
- POWER switch: drawn on.

## Print left out

- MEMORY (bracket under PRESET / INTERNAL / CARTRIDGE), MONO (bracket by SOLO), the line numbers 1 / 1' / 2' / 2, the
  texts inside the PITCH / WAVE / AMP table and the ENVELOPE chart (KEY ON, KEY OFF, SUSTAIN), UP / DOWN at the wheel,
  ON / OFF at the power switch: on the real front these are smaller than the smallest print a panel may carry (11 units).
  The table and chart are drawn as lines only.
