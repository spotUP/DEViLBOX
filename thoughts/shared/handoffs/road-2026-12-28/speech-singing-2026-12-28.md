# Which speech synths sing one syllable a note (2026-12-28)

Measured = `robotsSingSameWords.test.ts` (ten notes, same words, offline render), log speechland2/land.log of 14:15.
Source = read in the code, not rendered.

"Ends with the note": the vowel stops at key up. Closing consonants follow within 100 ms by design (`sungSyllables.ts`).
The test measures silence only after the last note, from 0.7 s. It does not measure the tail of each note.

| synth | one syllable a note | holds the vowel | ends with the note | proof |
|---|---|---|---|---|
| Sam | yes | yes, 10 of 10 | yes, silent after | measured: start 0 ms, 1 cent |
| V2 Speech (Ronan) | yes | yes, 10 of 10 | yes, -118 dB after | measured: start 20 ms, 0 cents |
| Pink Trombone | yes | yes, 10 of 10 | yes, silent after | measured: start 15 ms, 57 cents off at worst |
| Votrax | yes | yes, 10 of 10 | yes, silent after | measured: start 15 ms, 5 cents |
| MEA8000 | yes | yes, 10 of 10 | yes, silent after | measured: start 10 ms, 18 cents |
| SP0250 | yes | yes, 10 of 10 | yes, silent after | measured: start 20 ms, 12 cents |
| TMS5220 | yes | yes, 10 of 10 | yes, silent after | measured: start 35 ms, 33 cents |
| V2 Speech saved before Ronan | no, no switch in its settings | no, words run on | not measured | source: `V2SpeechSynth.ts` has no `syllableMode` |
| S14001A, HC55516, VLM5030 | no | no, words run on at speech speed | not measured | source: no `sungText` / `saySyllable` |
| FormantSynth | no words, one vowel for each instrument | yes, 10 of 10 | yes, silent after | measured earlier, robots-sing-2026-12-28.md |
| Amiga Narrator | no, whole text at each note | no | no, `triggerRelease` is empty | source: `NarratorSynth.ts` |
| DECtalk | no, whole text at each note | no | no, `triggerRelease` is empty | source: `DECtalkSynth.ts` |

## Why the robots "behave a bit differently"

Likely cause, not confirmed with the owner:

1. The words patterns of "Robots Sing" are built without One Syllable a Note (`tools/build-robots-sing.ts`, the `words` voices). The switch is off for instruments saved before it existed and on for new ones. "Robots Sing The Same Words" has it on for all seven.
2. With it on, what still differs is tuning (Pink Trombone 57 cents, TMS5220 33, MEA8000 18) and start (TMS5220 35 ms).
3. A vowel sequence turns the syllables off for that instrument.

Not changed: turning the switch on for saved songs would change how they sound.

## Can Narrator and DECtalk follow notes with their own pitch?

Today both transpose by playback speed, so tempo and voice colour move with the note.

**DECtalk: yes, exactly.** The engine accepts its singing commands inside the text, for example
`[:phoneme arpabet speak on][dey<600,25>ziy<600,22>]` (sound, milliseconds, note). Rendered from the shipped wasm:

| note number | wanted | measured |
|---|---|---|
| 25 (C4) | 261.6 Hz | 262.5 Hz |
| 22 (A3) | 220.0 Hz | 220.5 Hz |
| 18 (F3) | 174.6 Hz | 177.8 Hz and 175.0 Hz |
| 13 (C3) | 130.8 Hz | 131.3 Hz |
| 10 (A2) | 110.0 Hz | 111.4 Hz |

The meter works in whole samples at 11025 Hz, so high notes are read to about 2 %. The next note is reached with a short glide.
A number in Hz (131, 165) gives a slow slide instead of a step.

**Amiga Narrator: yes, roughly.** The pitch setting moves the voice at unchanged length (free voice, Robotic mode):

| vowel | asked | measured |
|---|---|---|
| EH | 98 / 131 / 196 / 262 Hz | 96.6 / 129.6 / 193.2 / 256.2 Hz (25 to 39 cents low) |
| IY | 98 / 131 / 196 / 262 Hz | 101.1 / 138.6 / 211.8 / 289.9 Hz (54 to 175 cents high) |

The error depends on the vowel, so it needs a correction for each vowel. Natural mode rises at the end of a phrase.
The Amiga 33.2 voice was not measured.

**Not added; it is not small.** Both need a Sing switch, a render for each syllable and pitch, a held vowel loop and a key up.
`SungLine` gives the syllables and `SamBufferSynth` shows the pattern. DECtalk is first choice: exact pitch, no correction table.
DECtalk renders in a worker, so syllables must be rendered before their notes.

## For the song lane

- Robots Sing: turn on One Syllable a Note for the words instruments (`syllable_mode: 1`, `syllableMode: true`; V2 Speech with `engine: 'ronan'`).
- DECtalk can sing a fixed line now: put the melody in the text with the commands above and play one note at C-4 with Pitch at 0.5. It follows its own clock, not the pattern tempo.
- Narrator: leave it as a speaker until it has a Sing switch.
