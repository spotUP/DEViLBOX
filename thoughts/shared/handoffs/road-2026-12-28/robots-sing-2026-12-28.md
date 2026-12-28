# Robots Sing: proof that the speech synths sing (2026-12-28)

Ledger row: SING-ONE-SYLLABLE-A-NOTE. Owner: "i still see no robots singing only talking, we added extended
vowels and note follow ages ago but it was never properly tested".

## What was made

- Song: `public/data/songs/devilbox/Robots Sing.dbx`, built by `tools/build-robots-sing.ts` (reuses the cast, the
  effect helpers and the empty cell of `tools/build-electro-song.ts`). 3:12 at 90 BPM, 14 patterns, one synth at a time.
- Melody: first line of "Daisy Bell" (Harry Dacre, 1892, public domain), in C, G-2 to G-3, ten notes. Votrax, MEA8000
  and SP0250 sing it a fourth up (C-3 to C-4, the range their sing test covers). No octave jumps.
- Per synth a "vowels" pattern (96 rows; vowel sequence AE IY AA IH AO EH IY AA AO UH, one new vowel a note, four
  notes of 2.0 s, the last 2.67 s) and a "words" pattern (64 rows, sing mode with the text
  "DAISY DAISY GIVE ME YOUR ANSWER DO", half the note lengths). Under it only a square pad at -34 dB behind a 900 Hz low pass.
- Synths: Sam, V2Speech, Votrax, MEA8000, SP0250, TMS5220, then Pink Trombone and FormantSynth (vowels only: they have
  no vowel sequence and no sung words, so every vowel is its own instrument: "Pink Trombone AE", "FormantSynth A").
- Left out: S14001A, HC55516, VLM5030 (speech ROMs not in the repo), DECtalk and Narrator (do not follow notes).
- Proof: `src/lib/song/__tests__/robotsSing.test.ts` reads the .dbx and renders every pattern: the four chips through
  their real worklet and wasm, Pink Trombone through its real worklet, Sam and V2 Speech through their own class on an
  offline Web Audio context (node-web-audio-api, stopped at every key), FormantSynth through Tone.Offline. Keys are sent
  as on one tracker row: key up of the last note, then key down. The pitch reader is a copy of the one in
  `speechChipsSing.test.ts` (it is not exported there; the copy is 22 lines).

## Result of the first full run (all volumes still -12 dB, Votrax with the factory clock)

Vowel patterns: every synth sings every note in tune and holds it to its end.

| pattern | level, dB RMS with the volume | worst cents | notes held (lowest 50 ms within 6 dB of the middle) | 0.7 to 1.3 s after the key up |
|---|---|---|---|---|
| Sam vowels | -26.7 | 3 | 10 of 10 | silent |
| V2Speech vowels | -26.6 | 1 | 10 of 10 | silent |
| Votrax vowels | -9.1 | 14 | 10 of 10 | silent |
| MEA8000 vowels | -19.7 | 17 | 10 of 10 | silent |
| SP0250 vowels | -7.9 | 17 | 10 of 10 | silent |
| TMS5220 vowels | -30.5 | 33 | 10 of 10 | silent |
| Pink Trombone vowels | -28.9 | -53 | 10 of 10 | silent |
| FormantSynth vowels | -18.4 (second run, renders with its own volume) | 1 | 10 of 10 | silent |

Words patterns (no "held" demand: words have consonants and gaps):

| pattern | level | notes within 40 cents | the others |
|---|---|---|---|
| Sam words | -29.6 | 6 of 10 (notes 3 to 8, at most 10 cents) | notes 1 and 2 read 500 cents high, note 9 330 low, note 10 is the end of the words |
| V2Speech words | -29.6 | 6 of 10 (notes 3 to 8, at most 15 cents) | as Sam: 500, 497, -88, end of words |
| Votrax words | -12.0 | 9 of 10 (at most 14 cents) | note 2 is the S of DAISY: no pitch |
| MEA8000 words | -20.9 | 10 of 10 (at most 24 cents) | |
| SP0250 words | -11.2 | 9 of 10 (at most 17 cents) | note 6 is a consonant: no pitch |
| TMS5220 words | -25.2 | 9 of 10 (at most 33 cents) | note 5 (a sixteenth) -76 cents: the chip glides for about 0.2 s |

Per note, vowels (cell Hz / measured Hz / cents): Sam 196.0/195.9/-1, 164.8/164.9/1, 130.8/130.8/0, 98.0/98.0/-1,
110.0/110.1/1, 123.5/123.4/-1, 130.8/130.8/0, 110.0/110.1/1, 130.8/130.8/0, 98.0/98.2/3. V2Speech the same within
1 cent. Votrax 14, 1, -7, 0, 5, 7, -7, 5, -7, 0. MEA8000 -14, 17, -7, -14, -11, -16, -7, -11, -7, -10. SP0250 14, 17, 6,
9, 10, 13, 12, 10, 12, 9. TMS5220 -8, -16, 33, -29, -6, -32, 33, -6, 33, -29 (the chip has 64 pitch steps). Pink
Trombone -15, -51, -51, 42, -14, -14, -47, 42, -51, -53. Every vowel note: sound in 100 % of the note, lowest 50 ms
at most 1.5 dB under the middle one. The full table is printed by the test.

Second run, with the volumes of the builder (dB RMS with the volume / instrument volume): Sam -24.0 / -9.3, Sam words
-24.0 / -6.4, V2Speech -24.0 / -9.4 and -24.0 / -6.4, MEA8000 -24.0 / -16.3 and -24.0 / -15.1, SP0250 -24.0 / -28.1 and
-24.0 / -24.8, TMS5220 -24.0 / -5.5 and -24.0 / -10.8, Pink Trombone -24.0 / -7.1. Votrax now sings with the owner's
voice of Vera (850 kHz clock, pitch +13; the song takes the cast of Duty Cycle): in tune (worst 6 cents), 2.1 dB louder
than with the factory clock, so its volumes went to -29 and -23.1; FormantSynth to -17.6. FormantSynth, cents per note:
-1, 1, 0, -1, 1, -1, 0, 1, 0, -1; held 10 of 10. 16 of 17 tests passed, the level test was red by 5.7 dB before
these two volumes; third run: see the ledger row.

## Findings

1. The vowel sequence works on all six speech synths: in tune, a new vowel a note, held for 2 s and more, silent after
   the key up. What the owner heard as "only talking" is the default: a chip instrument with words and no vowel
   sequence, where the words run at their own speed and only their pitch follows the notes.
2. Sung words are not tied to the notes on any synth. The words run at speech speed; a note only sets the pitch of
   whatever sound is running. A long note does not hold a vowel, a short note can fall on a consonant. This is the
   gap the proposal below closes.
3. Sam and V2 Speech (old engine) are the same thing: a buffer rendered by SamJs, played faster or slower. The formants
   move with the note (a fifth up sounds like a smaller head) and the words get shorter when the notes go up. With
   speed 200 (V2: 100) the words last as long as the ten notes; a longer melody starts the words again from the top.
   Open: the first two notes of the words pattern read 500 cents high on both. Not established whether that is
   SamJs raising the pitch of the stressed DAI or the reader locking on a formant; to hear in the app.
4. Pink Trombone is up to 53 cents off the cell. Cause: the synth's own pitch drift (its worklet lets the pitch wander
   by design). The test allows it 60 cents and says so. Not repaired: it is the model, not a fault.
5. Pink Trombone and FormantSynth cannot change vowel by note inside one instrument. The song changes instrument on
   every note. Not checked in the app: that a note with another instrument on the same channel ends the last one.
6. Levels at one volume differ by 22 dB (SP0250 -7.9, TMS5220 -30.5). The builder now sets a volume per synth and a
   second one for its words pattern, aiming at -24 dB RMS; the test demands the vowel patterns within 2 dB.
   The level is the rendered RMS plus `getNormalizedVolume` (FormantSynth applies it itself). Not measured in the app.

## Duty Cycle (second job)

- "Sam Two sings: WHERE IS MY HEART": the word ended too late, not too early. With the repaired HEART (the H is
  spoken now) the T ended 0.073 s before the note off, so the 50 ms fade cut it. Measured with SamJs and the test's own
  formula (notes use 2.112 s of the words), V2 speed / T ends before the off / words longer than the notes:
  58: 0.231/0.110, 59: 0.198/0.149, 60: 0.166/0.187, 61: 0.136/0.222, 62: 0.104/0.261, 63: 0.073/0.297, 64: 0.025/0.354.
  Set to 60 (was 63) in `tools/build-electro-song.ts`; the hook test is green (12 of 13; the 13th was the file
  compare, red only because Vera was changed after the build; rebuilt since).
- Vera: owner's choice, MAMEVotrax `master_clock: 850`, `voice_pitch: 13`, in `CAST.vera.voice`. "Duty Cycle.dbx" rebuilt.
- Vera and Mia volume: not measured again yet, see the ledger row (measuring rig queued, machine had no room).

## Proposal, not built: lyrics with one syllable a note

What the user types, in the text field every speech synth already has:

    DAI-SY DAI-SY GIVE ME YOUR AN-SWER DO

- A space or a `-` starts the next syllable; `!` does the same, so a text written for farbrausch Ronan (V2 Speech, where
  `!` waits for the next note) works unchanged. `_` alone ("DO _ _") keeps the running syllable for one more note.
- One new switch beside Sing: "One syllable a note" (chip parameter `sing_mode: 2`; Sam `syllableMode: true`). Off: today's behaviour.
- At a key down the synth speaks the next syllable: its consonants at once, then its vowel, held as long as the key.
  At the key up the closing consonants (the T of HEART) are spoken inside the 80 ms carry-on window that exists today.
  A key while a vowel is held and no new syllable is due (`_`) only changes the pitch. After the last syllable the text
  starts again. Stop goes back to the first syllable.

Where it goes:

| file | change | lines, about |
|---|---|---|
| `src/engine/speech/sungSyllables.ts` (new) | text to syllables: split at space, `-`, `!`; `_` marks a hold; per syllable which sound is the vowel to hold (the last vowel sound before the closing consonants). Pure function, own test | 40 + 40 test |
| `src/engine/speech/SpeechSequencer.ts` | `speak(frames, { holdAt })`: stop on frame `holdAt` until `release()`, then play the rest | 20 |
| `src/engine/speech/SpeechChipSynth.ts` | `_syllableIndex`; `speechKeyDown` returns "next syllable" in mode 2; `speechKeyUp` calls `release()` and lets the closing consonants end before `stopSpeaking`; `endSpeech` resets the index | 40 |
| Votrax, MEA8000, SP0250, TMS5220 synth files | `speakSyllable(n)`: the frames of syllable n through the chip's own text-to-frames, handed to the sequencer with the hold frame. TMS5220: the held frame is repeated as its 30 s vowel is today | 20 each |
| `src/engine/sam/SAMSynth.ts` | render one buffer a syllable with SamJs at load; key down plays buffer n at the note's rate with `loopStart`/`loopEnd` on the vowel (rendered alone to find its place); key up sets `loop = false` so the closing consonants play out | 70 |
| shared speech controls in the editor | the switch | 15 |
| `speechChipsSing.test.ts`, `robotsSing.test.ts` | syllable n starts within 30 ms of key n; vowel held to the key up; closing consonant after it; a third pattern a synth in Robots Sing | 80 |

Size: about 400 lines in 11 files, one agent, one day; the four chip files and `SpeechChipSynth.ts` are being edited by
the speech voices lane now, so it goes after that lane lands. V2 Speech gets it from the Ronan engine itself (other
agent, `src/engine/v2/`), nothing to add there. Pink Trombone and FormantSynth: not in this proposal (no text path that follows notes).
Risk: finding the vowel to hold in a syllable needs the phoneme list of each chip's text-to-frames, not the letters;
"YOUR" and "GIVE" have their vowel in different places. All four chips go through SAM-style phoneme codes first
(`samToVotrax`, `samToMEA8000`, `samToSP0250`, `samToTMS5220`), so one rule on those codes serves all.
