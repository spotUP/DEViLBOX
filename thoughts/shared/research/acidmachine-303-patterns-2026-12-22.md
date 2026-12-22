---
date: 2026-12-22
topic: TD-3 songs, knob settings, BPM and info from the acidmachine.de pattern sheets
tags: [td-3, tb-303, behringer, dbi, import, acidmachine]
status: files written; two tunes open (step mark o without a note), page check open
---
# acidmachine.de pattern sheets

Input: 15 pages under https://acidmachine.de/patterns/, compact copy in `tools/acidmachine-303-patterns.json` (without the name of the person who entered them).
Generator: `npx tsx --tsconfig tsconfig.app.json tools/build-acidmachine-303.ts`. Test: `src/lib/song/__tests__/acidmachine303Songs.test.ts`.

## Field meanings

| Field | Meaning | Evidence | State |
|---|---|---|---|
| tm 1 | note | drawn as a filled circle; Turkish Bazar equals our .seq on all 16 steps | proven |
| tm 2 with a note | tie (holds the note before) | drawn as an open circle; Confusion steps 2, 3, 12 are ties in our .seq at exactly those steps; everywhere except Claustrophobic step 1 the pitch repeats the note before. The site's own player shortens the note instead | proven by one tune; Access disagrees (our file rests there), read as another transcription. No written file depends on it |
| tm 3 | rest | drawn as a dash; Confusion steps 8, 10, 15 are rests in our .seq | proven |
| tm 0 | rest? | blank picture; one data point (Confusion step 5) | open |
| note "-" with tm 2 | tie by the picture, rest by the site's player ("old data format") | no file of ours has the case | open: Amphetamine melody and Funalogue are not written |
| no octave mark | TD-3 octave normal | Turkish Bazar | proven |
| U | up, +12 | Turkish Bazar steps 8, 16; I Feel Love | proven |
| D | down, -12 | the site's help text says down; Confusion step 6 equals ours; the Amphetamine bassline is the same two-octave leap in all four parts only this way. The site's player ignores D | proven |
| C2 | 13th key, C + 12 | I Feel Love steps 2 and 4 equal our C with the switch up | proven |
| waveform 1 / 2 | 1 = square, 2 = sawtooth | the drawn pictures (pixels decoded): wv-1 is a pulse, wv-2 a ramp; the help text lists "Pulse or Saw" in that order; the owner's Turkish Bazar sound is sawtooth and the sheet has 2 | follows the drawing. The site's player uses the opposite order |

Waveform 1 with every knob in the middle may also be the untouched form.

## Knobs

Eleven drawn positions. Pointer angle measured in the eleven pictures: -156, -125, -95, -63, -29, 0, 34, 65, 94, 125, 154 degrees, so even steps from end stop to end stop. Value = (position - 1) / 10 on the DB-303 knob. Decay goes to `filterEnvelope.decay` and `devilFish.normalDecay`, as the Decay knob does. Everything the sheet does not give stays the default instrument's.

TUNING +3 semitones (text of the Amphetamine melody) has no exact control: the 303 tuning knob covers 50 cents each way. The tune is not written.

## Uses

`song` = new .seq + .dbi, `sound` = .dbi beside the .seq we had, `info` = default sound with BPM and info (owner decision), `keep` = owner's .dbi untouched, `open` = not written.

Tunes of several parts are one .seq with several records, the layout the app's native export writes. A .sqs is not possible: its layout is unpublished and the loader refuses it. The loader names the patterns "Pattern 1" and up; the part names of the sheet are in the description.

| Page | Use | Waveform | Cutoff | Resonance | Env Mod | Decay | Accent | BPM | Steps |
|---|---|---|---|---|---|---|---|---|---|
| [DJ Tim & Misjah - Access](https://acidmachine.de/patterns/access-20) | sound | square (1) | 7 | 11 | 8 | 3 | 2 | 134 | 16 |
| [Donna Summer - I feel love](https://acidmachine.de/patterns/i-feel-love-11) | sound | sawtooth (2) | 8 | 1 | 9 | 6 | 8 | 120 | 8 |
| [New Order - Confusion](https://acidmachine.de/patterns/confusion-19) | sound | square (1) | 8 | 7 | 7 | 7 | 1 | 120 | 16 |
| [The Prodigy - Claustrophobic Sting](https://acidmachine.de/patterns/claustrophobic-sting-43) | info | square (1) | 6 | 6 | 6 | 6 | 6 | 120 | 8 |
| [Fatboy Slim - Eveybody needs a 303](https://acidmachine.de/patterns/eveybody-needs-a-303-17) | info | square (1) | 6 | 6 | 6 | 6 | 6 | 127 | 16 |
| [Josh Wink - Higher State of Consciousness](https://acidmachine.de/patterns/higher-state-of-consciousness-1) | info | sawtooth (2) | 6 | 6 | 6 | 6 | 6 | 120 | 16 |
| [Public Energy - Three o Three](https://acidmachine.de/patterns/three-o-three-47) | info | sawtooth (2) | 6 | 6 | 6 | 6 | 6 | 133 | 16 + 16 |
| [Emmanuel Top - Turkish Bazar](https://acidmachine.de/patterns/turkish-bazar-16) | keep | sawtooth (2) | 6 | 11 | 1 | 11 | 11 | 135 | 16 |
| [Boston 168 - Acid Morning](https://acidmachine.de/patterns/acid-morning-10) | song | square (1) | 1 | 7 | 5 | 7 | 11 | 120 | 6 |
| [Drax Ltd II - Amphetamine (Silent Breed Remix) (Bassline)](https://acidmachine.de/patterns/amphetamine-silent-breed-remix-bassline-2) | song | square (1) | 11 | 1 | 11 | 11 | 11 | 142 | 16 + 16 + 16 + 16 |
| [Josh Wink - Are you there](https://acidmachine.de/patterns/are-you-there-44) | song | square (1) | 6 | 6 | 6 | 6 | 6 | 120 | 10 |
| [Cut & Paste - Forget it](https://acidmachine.de/patterns/forget-it-45) | song | square (1) | 6 | 6 | 6 | 6 | 6 | 120 | 16 + 16 |
| [Emmanuel Top - Tone](https://acidmachine.de/patterns/tone-15) | song | square (1) | 1 | 11 | 1 | 11 | 6 | 120 | 16 |
| [Drax Ltd II - Amphetamine (Silent Breed Remix) (Melody)](https://acidmachine.de/patterns/amphetamine-silent-breed-remix-melody-6) | open | sawtooth (2) | 11 | 1 | 11 | 11 | 1 | 120 | 16 + 16 + 16 + 16 |
| [Hardfloor - Funalogue](https://acidmachine.de/patterns/funalogue-35) | open | square (1) | 6 | 6 | 6 | 6 | 6 | 140 | 12 + 12 + 12 + 12 |

### Steps: our file against the sheet

`note@octave` with 0 = down, 1 = normal, 2 = up; A accent, S slide, T tie, - rest. Three O Three: first sheet part only, our file has one pattern.

- **DJ Misjah & DJ Timm - Acces** (.seq unchanged). Different steps: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16
  - ours: `C@1/A - C@1 C@2 - C@1 C@1 - C@1/A C@1 C@2 C@1 - C@1 C@1 -`
  - sheet: `A@1 T A@1 A@2 A@1/A A@1 A@1 T A@1 A@1 A@2 A@1 T A@1 A@1 T`
- **Donna Summer - I Fel Love** (.seq unchanged). Different steps: 5, 7
  - ours: `C@1/A C@2/A C@1/A C@2/A G@1/A G@1/A A#@1/A A#@1/A`
  - sheet: `C@1/A C@2/A C@1/A C@2/A G@0/A G@1/A A#@0/A A#@1/A`
- **The Pump Panel - Confusion (Blade)** (.seq unchanged). Different steps: 1, 7, 9, 11, 13, 16
  - ours: `G@1/A T T G@1 - G@0 G@1 - A#@1 - A#@0 T A#@0 A#@1 - A#@0`
  - sheet: `G@1 T T G@1 - G@0 G@0 - A#@0 - A#@1 T A#@1 A#@1 - A#@1`
- **The Prodigy - Claustrophobic String** (.seq unchanged). Different steps: 1, 2, 3, 4, 5, 6, 7, 8
  - ours: `A@1 A@0/S A@2/A A@0 A@2/S A@0 A@1/A G#@1/A/S`
  - sheet: `T F#@1/S F#@1 F#@1 F#@2/S C#@1 F#@2/A F@2/A`
- **Fatboy Slim - Everybody Needs A 303** (.seq unchanged). Different steps: 1, 2, 4, 5, 6, 7, 8, 10, 11, 12, 13, 15, 16
  - ours: `D#@0/A T C#@1/A D#@0/A G#@0/A D#@0/A D#@1/A D#@0/A C#@2/A D#@0/A F#@1/A D#@0/A A#@0/A C#@2/A D#@1/A G@2/A`
  - sheet: `D@1/A/S D@1/A C#@1/A D@1/A G@1/A D@1/A D@2/A D@1/A C#@2/A D@1/A F@2/A D@1/A A@1/A C#@2/A D@2/A C#@2/A`
- **Josh Wink - Higher State Of Consciousness** (.seq unchanged). Different steps: 2, 3, 4, 5, 10, 11, 13, 14, 15
  - ours: `G@1/S G@2 G@1 T T G@1 B@1 G@1 B@1 G@1 T B@1 G@1 T T B@1`
  - sheet: `G@1/S G@0 G@1/S G@1/S G@1 G@1 B@1 G@1 B@1 G@1/S G@1 B@1 G@1/S G@1/S G@1 B@1`
- **Publlic Energy - Three O Three** (.seq unchanged). Different steps: 2, 3, 4, 7, 9, 11, 13, 14, 15, 16
  - ours: `- C@1 T T - - C@0/A/S - C@1 - C@1 - C@1 E@1 G@1/A A#@2`
  - sheet: `- A@1/S A@1/S A@1 - - C@1 - A@1 - A@1 - A@1 D@2 E@2/A G@2`
- **Emmanuel Top - Turkish Bazar** (.seq unchanged). Different steps: none
  - ours: `C@1 C@1 C@1 C#@1 C@1 C@1 C@1 C#@2/S C@1 C@1 C@1 C#@1 C@1 C@1 C@1 C#@2/A/S`
  - sheet: `C@1 C@1 C@1 C#@1 C@1 C@1 C@1 C#@2/S C@1 C@1 C@1 C#@1 C@1 C@1 C@1 C#@2/A/S`

### Turkish Bazar: the owner's sound against the sheet

Sheet: sawtooth as drawn, cutoff 0.5, resonance 1, env mod 0, decay 1, accent 1, 135 BPM. Owner: sawtooth, cutoff 0.14, resonance 1, env mod 0, decay 0, accent 1. Only cutoff and decay differ. File untouched.

## Info in the .dbi

Optional top-level block `song: { title, author, description, bpm }`. Opening X.seq with X.dbi puts it into the song name, artist, description and tempo (menu, Song Metadata). The native export writes it back; a .dbx save holds the same fields itself. The description holds pattern group and slot, entry date, the notes of the page and its address. A .dbi without the block loads as before. A .dbi dropped alone on an open TD-3 song still changes only the sound.

## Song index

The browser finds X.dbi through `public/data/songs/index.json`. After adding files there, git add them and run `npx tsx --tsconfig tsconfig.app.json scripts/build-song-index.ts`, or the sound file is never read.
