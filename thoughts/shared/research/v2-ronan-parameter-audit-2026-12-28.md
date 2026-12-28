# V2 Speech (Ronan) parameter audit — 2026-12-28

Upstream: farbrausch V2 synthesizer system, speech part "Ronan" (code name "Lisa"), `src/engine/v2/ronan.cpp`; the portable copy `third-party/v2redux/src/ronan.cpp` is the one compiled. Licence: public domain (header of the file); credit Tammo Hinrichs (kb).
Sources read: `ronan.cpp` (whole), `ronan.h`, the speech channel in `v2-synth-wasm/src/synth_core.cpp`, the speech section of the V2 README.

Result: 6 of 6 Ronan controls are exposed in the drum pad speech editor (`src/components/drumpad/synth-controls/V2SpeechUI.tsx`, with the text box of `SpeechSynthControls.tsx` above it), plus the voice choice SAM or V2. There is no faceplate: the original is a plugin without a panel of its own.

Both editors show one copy of the voice controls: `V2SpeechVoiceControls` in `src/components/drumpad/synth-controls/V2SpeechUI.tsx` (voice choice, tone patch, text line, speed, formant shift, sing mode, loop single vowel, the how-to-sing line and the phoneme hover text). The drum pad editor adds its preset list; the instrument editor `src/components/instruments/controls/V2SpeechControls.tsx` adds the text box (several lines for the V2 voice; one line with Convert for SAM), the vowel sequence editor and, for SAM, the SAM phoneme reference. The "uses the SAM engine" text is gone. The vowel editor's own loop switch is not drawn there: the one loop control is "Loop Single Vowel", SAM only. The layout `src/constants/synthLayouts/v2speech.ts` has a layout for each voice, chosen by `getInstrumentLayout` from `v2Speech.engine` (V2: Text Line, Speed 64 to 127, Formant Shift, Sing Mode; SAM: as before with full names). 6 of 6 in the instrument editor as well (28 December, second task).

Controller page by voice: the page system can choose by engine (`knobPageOf` in `src/midi/performance/synthParameterMaps.ts`, as for the C64SID voice page). A V2 Speech instrument on the V2 voice gets the page `V2_SPEECH_VOICE_PAGE`: Speed (`v2Speech.ronanSpeed`, 64 to 127), Formant Shift, Sing Mode, Text Line; no Pitch, no Loop Single Vowel. The SAM voice keeps the old page. Known limit: `GenericHardware` and other callers of `getSynthLayout(synthType)` that have no instrument still get the SAM layout.

| # | Control (panel name) | Kind | Upstream line | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|----------------------|------|---------------|------------|----------------|-------------------|------------|--------|
| 1 | Lyrics (up to 64 texts) | text | `ronanCBSetLyrics`, `reset()` | `text`, one text a line | text box | not applicable | none (text) | exposed |
| 2 | Text number | MIDI controller 4, value 0 to 62 | `ronanCBSetCtl` case 4 | `textNumber` | knob "Text Line", shown as line 1 to 63 | not applicable | `v2Speech.textNumber` (0 to 62), also on the controller page | exposed |
| 3 | Speech speed | MIDI controller 4, value 64 (fast) to 127 (slow) | `ronanCBSetCtl` case 4 | `speed` | knob "Speed", range 64 to 127 for the V2 voice (0 to 127 for SAM) | not applicable | `v2Speech.ronanSpeed` (64 to 127, writes `speed`); on the controller page of the V2 voice this is the Speed row (the row `v2Speech.speed`, 0 to 127, is on the SAM page only) | exposed |
| 4 | Voice colour | MIDI controller 5, centre 64, factor 2^((value-64)/128) on every formant | `ronanCBSetCtl` case 5 | `formantShift` | knob "Formant Shift" | not applicable | `v2Speech.formantShift` | exposed |
| 5 | Tone | the V2 patch on MIDI channel 16 | `synth_core.cpp` speech channel | `voice` (a V2 patch) | select "Tone Patch": Plain saw or one of the project's V2 patches (`V2_PRESETS`); a patch not in the list shows "Own patch" | not applicable | none: a choice of whole patches, not a value; the patch's own parameters have no editor here (see below) | exposed |
| 6 | Note on and note off | gate | `ronanCBNoteOn`, `ronanCBNoteOff` | the played note | keyboard, pattern | not applicable | note | exposed |

DEViLBOX controls around it: `singMode` (on: one syllable a note; off: the whole line on one note), `vowelSequence` (one vowel a note), `engine` (`'ronan'` = this synth; absent = SAM, for instruments saved before).

Editor-only rows:

| Control | Config key | Editor control | MIDI route |
|---------|------------|----------------|------------|
| Voice (SAM or V2) | `engine` | select "Voice" | none: changing it rebuilds the synth |
| Sing Mode | `singMode` | toggle | `v2Speech.singMode` (controller page) |
| Phoneme hint | none | hover text on "Phoneme names" (names in table order and the text marks) | not applicable |
| How to sing | none | one line: each note takes the next syllable, Stop starts the line again | not applicable |

Not yet there, written here and not hidden: the single parameters of the tone patch (oscillators, filters, envelopes of the V2 patch on channel 16) can only be chosen as a whole patch; editing them needs the V2 patch editor opened on `v2Speech.voice`. `vowelSequence` has its editor only in the instrument editor (VowelEditor), not in the drum pad one. The Voice and Tone Patch choices are not in the declarative layout (its select stores text; the voice is `'ronan'` or absent and the tone a whole patch): they are in both editors.

Tests: `src/components/drumpad/synth-controls/__tests__/v2SpeechVoiceControls.test.tsx` (both editors, the page and the layout of each voice), `src/midi/performance/__tests__/everySynthHasAKnobPage.test.ts`.

## Signal path

The V2 patch on channel 16 (index 15) plays the note and gives the pitch. Its sound goes through Ronan: seven formant filters, breath and friction noise, then an equaliser. Ronan is processed only while a voice on that channel sounds; its clock runs once each V2 frame (128 samples at 44.1 kHz, 2.9 ms).

Pitch: the V2's own oscillators sound one octave below the MIDI note (measured: note 60 at 130.8 Hz; `fcoscbase` 261.63 * 2^31 over a 32-bit phase, the same in `synth.asm`). `V2RonanSynth` sends the note 12 higher, so C4 sings at 261.6 Hz. Plain V2 instruments still sound an octave low.

One mouth: with a polyphony of 1 the next note must take over the voice of the note before. `synth_core.cpp` masked the channel of a voice with 15, and a free voice is -1, so channel 16 took free voices for its own and a second voice beat against the first. It now compares the whole value, as `synth.asm` does.

## Lyric syntax

- A phoneme is written by its name, upper or lower case alike. The first name in table order that fits is taken.
- `!` waits for a note on. `_` waits for a note off.
- A number before a phoneme multiplies its length.
- A space is a short silence. At its end the text starts again.
- Example from the source: `!DHAX_ !kwIH_k !br4AH_UHn !fAA_ks !jAH_mps !OW!vER_ !DHAX_ !lEY!zIY_ !dAA_g `

## Phoneme names

Table order: sil ng th sh dh zh ch ih eh ae ah oh uh ax iy er aa ao uw ey ay oy aw ow ia ea ua ll wh ix el rx h p t k b d g m n f s v z l r w q y j, and the space.
Vowels: ih eh ae ah oh uh ax iy er aa ao uw ix. Double vowels: ey ay oy aw ow ia ea ua.

## Rates

A phoneme has a length in ticks; the speed value less 63 is the number of V2 frames in a tick. At 64 (fastest) a tick is one frame, so a phoneme of 16 to 32 ticks lasts 46 to 93 ms. A stop such as "k" has three parts and lasts about 177 ms.

## English text

The original plugin had an English to phoneme translator on its Speech page. Its source is not in the project. Plain words go through the project's Reciter, and `src/engine/v2/ronanText.ts` writes its codes as Ronan names, one `!` for each syllable. A text with `_`, or with `!` before a letter, is phoneme text and is used as typed.

## One change from the original

In the original a note on is lost when the text has not yet reached the next `!`; joined tracker notes then drop syllables. `v2-synth-wasm/src/ronan_speech.cpp` keeps such notes and gives them to the text when it reaches the `!`. `ronan.cpp` itself is unchanged.

## Not applicable (one line each, with the reason)

- Faceplate: the original is a plugin page, there is no hardware panel to draw.
- `pitch` of the old SAM settings: the pitch is the played note. The knob is shown for the SAM voice only.
- `vowelLoopSingle` of the old SAM settings: a held note always holds its vowel. The toggle is shown for the SAM voice only.
- Controller 4 value 63: the source reads it as speed 0, which would stop the clock's divider; speed starts at 64.
- Section curves: a speech synth has no envelope, filter or oscillator section of its own; the tone patch has the V2 ones.
