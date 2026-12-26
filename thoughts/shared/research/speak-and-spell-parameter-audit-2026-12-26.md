# Speak & Spell (MAMETMS5220) parameter audit — 2026-12-26

Upstream: MAME `tms5220` speech chip core, already in DEViLBOX as the `MAMETMS5220` WASM engine; no new port. The
inventory is the chip's parameter table (`CHIP_SYNTH_DEFS.MAMETMS5220`, `src/constants/chipParameters.ts` line 568) plus
the keys of the toy's front.
Sources read: `chipParameters.ts` (the MAMETMS5220 block), `ChipSynthControls.tsx` (text, vowel, preset and ROM parts),
`ToneEngine.speakMAMEChipText`, `SynthTypeDispatcher.tsx` (chip editor branch, `handleChipSpeak`).

Result: 46 of 46 applicable controls exposed (14 chip parameters, 26 letters, Apostrophe, Erase, Repeat, Enter, display,
Speech Text). Not applicable: 13, listed below.

Panel: `src/components/instruments/hardware/SpeakAndSpellHardware.tsx`. The panel is offered beside the editor
(`HARDWARE_UI_AS_ALTERNATIVE`): the editor alone has rows N1 to N3.
Test: `src/components/instruments/hardware/__tests__/speakAndSpellPanelReachesEngine.test.tsx`.

| # | Control (panel name) | Kind | Upstream line | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|----------------------|------|---------------|------------|----------------|-------------------|------------|--------|
| 1 | Volume | knob | chipParameters.ts MAMETMS5220 | `parameters.volume` | Knob | knob, Output | `tms5220.volume` (new) | exposed |
| 2 | Cabinet | knob | same | `parameters.cabinet` | Knob | knob, Output | `tms5220.cabinet` (new) | exposed |
| 3 | Stereo Width | knob | same | `parameters.stereo_width` | Knob | knob, Output | `tms5220.stereo_width` (new) | exposed |
| 4 | Brightness | knob | same | `parameters.brightness` | Knob | knob, Formants | `tms5220.brightness` (new) | exposed |
| 5 | K1 Index (0 to 31) | knob | same | `parameters.k1_index` | Knob | stepped knob, Formants | `tms5220.k1_index` (new) | exposed |
| 6 | K2 Index (0 to 31) | knob | same | `parameters.k2_index` | Knob | stepped knob, Formants | `tms5220.k2_index` (new) | exposed |
| 7 | K3 Index (0 to 31) | knob | same | `parameters.k3_index` | Knob | stepped knob, Formants | `tms5220.k3_index` (new) | exposed |
| 8 | Energy (0 to 15) | knob | same | `parameters.energy_index` | Knob | stepped knob, Excitation | `tms5220.energy_index` (new) | exposed |
| 9 | Pitch (0 to 63) | knob | same | `parameters.pitch_index` | Knob | stepped knob, Excitation | `tms5220.pitch_index` (new) | exposed |
| 10 | Noise Mode | switch | same | `parameters.noise_mode` | Toggle | rocker "Noise" | `tms5220.noise_mode` (new) | exposed |
| 11 | Chirp Type (Speak & Spell / TMS5220) | switch | same | `parameters.chirp_type` | select | rocker "Chirp" | `tms5220.chirp_type` (new) | exposed |
| 12 | Sing Mode | switch | same | `parameters.sing_mode` | Toggle | rocker "Sing" | `tms5220.sing_mode` (new) | exposed |
| 13 | Use ROM Words | switch | same | `parameters.use_rom_words` | Toggle | rocker "Words" | `tms5220.use_rom_words` (new) | exposed |
| 14 | ROM Knobs | switch | same | `parameters.rom_knobs` | Toggle | rocker "Knobs" | `tms5220.rom_knobs` (new) | exposed |
| 15-40 | Letter keys A to Z | button | toy keyboard | none: says the letter (`speakMAMEChipText`) and types it | text field + Speak | 26 keys | n/a (see below) | exposed |
| 41 | Apostrophe | button | toy keyboard | none: types `'` | text field | key | n/a | exposed |
| 42 | Erase | button | toy keyboard | none: clears the display | text field | key | n/a | exposed |
| 43 | Repeat | button | toy keyboard | none: says the last utterance again | Speak button | key | n/a | exposed |
| 44 | Enter | button | toy keyboard | `parameters.speechText` (stores the typed word, then says it) | text field + Speak | key | n/a | exposed |
| 45 | Display (8 characters) | LED | toy display | none (shows the typed word) | text field | green display | n/a | exposed |
| 46 | Speech Text | hidden setting | chipParameters.ts | `parameters.speechText` | text field | written by Enter; said by Enter / Repeat when the display is empty | n/a (text) | exposed |

## Not applicable (one line each, with the reason)

- N1 Vowel Editor (`vowelSequence`): a list editor; it has no counterpart on the toy. Editor only.
- N2 Sung-phoneme presets (8): a preset list of the editor; the toy has none. Editor only.
- N3 Speech ROM upload: a file dialog; the toy's ROM is soldered in. Editor only.
- N4 to N12 game keys (Spell, Mystery Word, Secret Code, Say It, Letter, Clue, Go, Replay, Module Select): the engine is the speech chip, not the toy's game program (TMS1000 firmware); a key that does nothing is not drawn.
- N13 On / Off: the instrument has no power state.
- MIDI route, rows 15 to 46: actions and text, not stored numbers. MIDI notes play the chip as before.

## Not checked

- The key layout follows the 1978 toy in spirit (alphabetical rows of ten); it was not compared with a photo.
- Whether a single letter given to `speakMAMEChipText` is said as the letter's name ("bee") was not listened to.
