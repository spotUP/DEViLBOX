# Speak & Spell new words, second trial (2027-01-01)

Row SPEAK-SPELL-NEW-WORDS. The same 20 words as the first trial, from the same clear voice
(Kokoro `am_michael`), with pitch and mouth shape held the way the chip's own words hold
them. Nothing is in the app and no library is built: the owner listens first.

## What changed against the first trial

The first trial wrote every 25 ms frame as it was measured. The second trial
(`tools/tms5220-audit/lpcSteady.ts`) works on the whole word, with the same constants for
every word:

- Voicing: a frame is voiced when it is clearly periodic and not hissy, or joins such a frame
  with a fitting pitch. The first trial wrote hiss (s, sh, t) as voice whenever it measured as
  a little periodic, with a random pitch. Half-filled frames at the start and end of a voiced
  stretch join it.
- Pitch: a period counted at twice or three times its neighbours' is put back (the first
  trial had many of these: 158 beside 79). Then the pitch index only moves when the period
  has clearly left the held table value.
- Mouth shape: K1 to K10 are written once for a stretch of frames and then repeated, as the
  ROM's repeat frame does. A stretch is split only where a new set of values saves more
  error than a fixed cost. That cost is the one number scanned (over all 20 words at once),
  and it is set where half of the voiced frames are repeats, the share recorded for the ROM.
- Level: frames that make the chip's output stage cut samples are turned down one energy
  step at a time until no sample is cut.

## Numbers

Same measures as the first trial. "ROM, recorded" is from the row in open-todos (10 ROM
words); the ROM files are not in this clone and were not fetched. "TI recordings" are the 14
recordings in `src/generated/tms5220Recordings.ts`, measured here; four are two-word phrases,
so their noise runs per word are not comparable.

| Measure | ROM, recorded | TI recordings | Built today | First trial | Second trial |
|---|---|---|---|---|---|
| Noise runs per word | 1.00 | 2.14 | 0.90 | 1.70 | 1.00 |
| K1+K2 movement per voiced frame | 3.07 | 3.73 | 2.53 | 5.86 | 3.39 |
| K1+K2 jumps of 8 or more | not recorded | 15 % | 4 % | 27 % | 18 % |
| Voiced frames that repeat the shape | 50 % | 30 % | 31 % | 0 % | 50 % |
| Pitch step between voiced frames | 1.1 | 1.15 | 0.31 | 3.40 | 0.97 |
| Pitch held from frame to frame | 40 % | 44 % | 70 % | 18 % | 51 % |
| Pitch turns per word | 1.9 | 2.6 | 2.9 | 5.4 | 2.1 |
| Energy step per frame | 0.83 | 1.64 | 1.26 | 1.52 | 1.16 |
| Energy jumps of 3 or more | 8 % | 23 % | 13 % | 21 % | 14 % |
| Words with samples cut by the chip | not recorded | 9 of 14 | 18 of 20 | 19 of 20 | 0 of 20 |
| Samples cut | not recorded | 0.6 % | 2.6 % | 1.9 % | 0 % |
| Distance to the clear voice (dB, lower is nearer) | - | - | 6.46 | 3.86 | 3.80 |
| Bytes per word in the ROM's format | - | - | 133 | 150 | 93 |

The first trial as recorded on 27 Dec had 1.45 noise runs and 5.71 K1+K2 movement; rebuilt
here it has 1.70 and 5.86 (pitch step 3.40 and held 18 % agree with the recorded 3.4 and
18 %). The difference: the encoder settings are fitted here on the TI recordings instead of
ROM words (result: inverse pulse of order 8, window 300, offset 275), and "built today" uses
the bundled phoneme library, which is what the app uses with no ROM loaded (recorded 0.70
noise runs, here 0.90).

## Not verified

- How it sounds. Nobody has listened.
- Distance to the real ROM word (first trial: new 5.24 dB, built 5.50 dB): the ROM is not on
  disk here, so the second trial has no such number. The tool measures it when the ROM files
  are present.
- The first trial files here are a rebuild, not the files the owner heard on 27 Dec.
- Which of the changes the ear reacts to: all are in one version.
- The level step turns loud vowel frames down by up to four energy steps (the measured K
  values are strongly resonant). The TI recordings are cut a little by the chip too (0.6 % of samples).
- Licence of the Kokoro model weights, as before. The model was fetched from Hugging Face
  (`onnx-community/Kokoro-82M-v1.0-ONNX`, fp32) into the git-ignored `tools/.cache/kokoro/`.

## Run

    nice -n 19 npx tsx tools/tms5220-audit/newWordsTrial2.ts <outDir> [numbers.json]
    nice -n 19 npx tsx tools/tms5220-audit/newWordsTrial2.ts --measure
    nice -n 19 npx tsx tools/tms5220-audit/newWordsTrial2.ts --dump OCEAN

`SPEAK_TRIAL_CACHE=<dir>` keeps the fitted settings and the clear voice between runs.
Listening files: one per version, one with each word as built today, first trial, second
trial, and `word-list.txt` with the times. Every clip has the same sounding level; the
loudest peak of all is at -1.9 dB. Test:
`src/engine/speech/__tests__/steadySpeechFrames.test.ts`.
