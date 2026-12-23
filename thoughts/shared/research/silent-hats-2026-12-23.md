---
date: 2026-12-23
topic: Silent TR-909 hats in the 303 songs
status: fixed in the engine, owner listening test open
---
# Silent TR-909 hats

## Cause
`createTR909Instrument` multiplied the note velocity into the LEVEL knob position. `TR909Synth` then ran it through the
knob's dB curve (-72 / -12 / 0 dB). A hat at volume 21 of 64 was 20.9 dB down, at 14 of 64 30 dB; linear volume is
9.7 and 13.2 dB. The songs and the chain trims (`tools/303-dirt-measure.ts`: lane level is linear) assume a linear volume.
The live build 7bddfac19b has the same TR-909 code.

## Fix
The LEVEL knob keeps its curve. The velocity is a linear gain on top (`hitGain` in `TR909Synth.ts`). A hit at velocity 1 is unchanged.
All TR-909 drums with a volume below 64 get louder, not only hats.

## Ruled out by measurement
- Chain trim: at velocity 1 the closed hat leaves the chain at -16.1 dBFS; the trim tool aims at -17.
- BitCrusher: with its worklet loaded it passes the hat even at volume 14 (about 5 dB RMS loss there on the old code).
- Octave: D and D# in octaves 1 to 6 peak at -19 to -24 dBFS.
- TR-808: equal-power velocity curve, volume 21 is about 6 dB down. No change needed.
- ReBirth drums: no song here uses them; the wrapper ignores velocity.

## Keys
C kick, C# snare, D closed hat, D# open hat, E clap, F rimshot, F# G G# toms, A crash, A# ride, B kick.
On a Hats instrument the 3 kHz high pass and the trim leave toms and rimshot 11 to 19 dB below the closed hat in peak, and
kick and B as a click only. That follows from the chain, not from a fault. D and D# are the only hat keys.

## Tidal Lathe (Dirty): peak/RMS dBFS after each stage
Columns: volume, then instrument, each effect in order, channel volume. Song output, before the group bus and master.

Old code:
```
TR-909 Hats	C4	64	4.6/-3.2	4.6/-3.2	-8.1/-38.4	-8.8/-37.9	-1.5/-30.7	-15.9/-47.2	-21.1/-52.4
TR-909 Hats	C#4	64	0.6/-14.6	0.5/-14.6	-4.7/-17.5	-3.5/-16.7	0.4/-14.4	-14.1/-27.5	-19.3/-32.7
TR-909 Hats	D4	64	-7.9/-25.1	-7.8/-25.1	-7.8/-24.7	-6.6/-24.0	-2.0/-19.4	-16.1/-32.3	-21.2/-37.5
TR-909 Hats	D#4	64	-7.5/-22.3	-7.5/-22.3	-6.7/-21.9	-7.1/-21.4	-3.4/-17.4	-14.6/-30.3	-19.8/-35.4
TR-909 Hats	E4	64	-2.2/-17.0	-2.3/-17.0	-2.0/-21.0	-1.2/-20.4	3.6/-16.4	-14.2/-33.4	-19.4/-38.6
TR-909 Hats	F4	64	-9.9/-23.1	-9.7/-23.1	-16.9/-40.2	-16.8/-39.6	-9.6/-32.4	-28.4/-53.4	-33.6/-58.6
TR-909 Hats	F#4	64	-3.9/-11.0	-3.9/-11.0	-16.8/-41.8	-17.5/-41.6	-10.1/-34.2	-27.4/-50.5	-32.6/-55.7
TR-909 Hats	G4	64	-4.0/-12.3	-4.1/-12.2	-20.0/-42.2	-20.3/-42.0	-12.8/-34.6	-29.7/-51.0	-34.9/-56.2
TR-909 Hats	G#4	64	-4.6/-13.9	-4.8/-13.9	-22.7/-42.0	-22.1/-41.9	-14.7/-34.5	-35.3/-51.4	-40.5/-56.6
TR-909 Hats	A4	64	-16.8/-28.8	-17.0/-28.7	-16.0/-28.7	-15.3/-27.9	-8.6/-21.6	-24.6/-36.5	-29.8/-41.7
TR-909 Hats	A#4	64	-16.9/-29.2	-17.0/-29.2	-17.0/-28.8	-16.4/-28.9	-9.5/-22.3	-21.7/-34.0	-26.9/-39.2
TR-909 Hats	B4	64	4.6/-3.2	4.6/-3.2	-8.1/-38.4	-8.8/-37.9	-1.5/-30.7	-15.9/-47.2	-21.1/-52.4
TR-909 Hats	D4	14	-37.9/-53.8	-36.1/-58.7	-33.4/-58.7	-35.9/-59.5	-28.4/-52.0	-40.7/-65.3	-45.9/-70.5
TR-909 Hats	D4	21	-28.8/-45.2	-30.1/-44.6	-28.5/-44.2	-27.7/-44.1	-20.2/-36.6	-33.4/-49.4	-38.6/-54.6
TR-909 Hats	D4	28	-22.6/-39.2	-22.1/-38.9	-22.2/-38.5	-21.3/-38.1	-13.9/-30.6	-28.1/-43.4	-33.3/-48.6
TR-909 Hats	D4	36	-17.6/-34.4	-18.1/-34.3	-17.9/-33.9	-16.3/-33.4	-9.3/-26.3	-23.8/-39.2	-29.0/-44.4
TR-909 Hats	D4	43	-14.3/-31.3	-14.5/-31.1	-14.6/-30.7	-13.2/-30.1	-6.8/-23.7	-20.7/-36.6	-25.9/-41.7
TR-909 Hats	D#4	50	-11.4/-26.0	-11.5/-26.0	-10.6/-25.6	-11.1/-25.1	-6.0/-19.8	-17.1/-32.7	-22.3/-37.9
TR-909 Hats	D#4	57	-9.3/-24.0	-9.3/-24.0	-8.6/-23.5	-8.9/-23.1	-4.5/-18.5	-15.9/-31.3	-21.1/-36.5
TR-909 Kick	C4	50	-4.1/-11.9	-4.1/-11.9	-4.2/-11.9	-19.0/-21.5	-12.2/-14.8	-7.1/-13.3	-7.1/-13.3
TR-909 Kick	C4	57	-2.0/-9.8	-2.0/-9.8	-2.1/-9.8	-19.0/-21.2	-12.2/-14.5	-6.8/-13.0	-6.8/-13.0
TR-909 Kick	C4	64	-0.3/-8.1	-0.3/-8.1	-0.3/-8.1	-18.8/-21.0	-12.0/-14.4	-6.4/-12.8	-6.4/-12.8
TR-909 Snare	E4	50	-8.9/-23.6	-8.9/-23.6	-7.9/-23.4	-7.2/-22.7	-0.1/-16.1	-15.5/-32.9	-18.6/-36.0
```
New code:
```
TR-909 Hats	C4	64	4.6/-3.2	4.6/-3.2	-8.1/-38.4	-8.8/-37.9	-1.5/-30.7	-15.9/-47.2	-21.1/-52.4
TR-909 Hats	C#4	64	0.6/-14.6	0.5/-14.6	-4.7/-17.5	-3.5/-16.7	0.4/-14.4	-14.1/-27.5	-19.3/-32.7
TR-909 Hats	D4	64	-7.9/-25.1	-7.8/-25.1	-7.8/-24.7	-6.6/-24.0	-2.0/-19.4	-16.1/-32.3	-21.2/-37.5
TR-909 Hats	D#4	64	-7.5/-22.3	-7.5/-22.3	-6.7/-21.9	-7.1/-21.4	-3.4/-17.4	-14.6/-30.3	-19.8/-35.4
TR-909 Hats	E4	64	-2.2/-17.0	-2.3/-17.0	-2.0/-21.0	-1.2/-20.4	3.6/-16.4	-14.2/-33.4	-19.4/-38.6
TR-909 Hats	F4	64	-9.9/-23.1	-9.7/-23.1	-16.9/-40.2	-16.8/-39.6	-9.6/-32.4	-28.4/-53.4	-33.6/-58.6
TR-909 Hats	F#4	64	-3.9/-11.0	-3.9/-11.0	-16.8/-41.8	-17.5/-41.6	-10.1/-34.2	-27.4/-50.5	-32.6/-55.7
TR-909 Hats	G4	64	-4.0/-12.3	-4.1/-12.2	-20.0/-42.2	-20.3/-42.0	-12.8/-34.6	-29.7/-51.0	-34.9/-56.2
TR-909 Hats	G#4	64	-4.6/-13.9	-4.8/-13.9	-22.7/-42.0	-22.1/-41.9	-14.7/-34.5	-35.3/-51.4	-40.5/-56.6
TR-909 Hats	A4	64	-16.8/-28.8	-17.0/-28.7	-16.0/-28.7	-15.3/-27.9	-8.6/-21.6	-24.6/-36.5	-29.8/-41.7
TR-909 Hats	A#4	64	-16.9/-29.2	-17.0/-29.2	-17.0/-28.8	-16.4/-28.9	-9.5/-22.3	-21.7/-34.0	-26.9/-39.2
TR-909 Hats	B4	64	4.6/-3.2	4.6/-3.2	-8.1/-38.4	-8.8/-37.9	-1.5/-30.7	-15.9/-47.2	-21.1/-52.4
TR-909 Hats	D4	14	-21.1/-37.8	-20.6/-37.5	-20.7/-37.1	-19.8/-36.7	-12.4/-29.3	-26.8/-42.1	-32.0/-47.3
TR-909 Hats	D4	21	-17.6/-34.4	-18.1/-34.3	-17.9/-33.9	-16.3/-33.4	-9.3/-26.3	-23.8/-39.2	-29.0/-44.4
TR-909 Hats	D4	28	-15.1/-32.0	-15.3/-31.9	-14.8/-31.5	-13.8/-30.9	-7.3/-24.3	-21.2/-37.2	-26.4/-42.4
TR-909 Hats	D4	36	-12.9/-29.9	-12.6/-29.8	-12.8/-29.4	-11.6/-28.8	-5.6/-22.7	-19.8/-35.6	-25.0/-40.8
TR-909 Hats	D4	43	-11.3/-28.4	-11.5/-28.3	-11.3/-27.9	-10.0/-27.3	-4.4/-21.6	-18.5/-34.5	-23.7/-39.7
TR-909 Hats	D#4	50	-9.7/-24.4	-9.7/-24.4	-9.0/-23.9	-9.2/-23.5	-4.7/-18.7	-16.1/-31.6	-21.3/-36.8
TR-909 Hats	D#4	57	-8.5/-23.3	-8.5/-23.3	-7.9/-22.9	-8.1/-22.4	-4.0/-18.0	-15.4/-30.9	-20.6/-36.1
TR-909 Kick	C4	50	-2.4/-10.2	-2.4/-10.2	-2.5/-10.2	-19.0/-21.2	-12.2/-14.6	-6.8/-13.0	-6.8/-13.0
TR-909 Kick	C4	57	-1.3/-9.1	-1.3/-9.1	-1.3/-9.1	-19.0/-21.1	-12.2/-14.4	-6.6/-12.9	-6.6/-12.9
TR-909 Kick	C4	64	-0.3/-8.1	-0.3/-8.1	-0.3/-8.1	-18.8/-21.0	-12.0/-14.4	-6.4/-12.8	-6.4/-12.8
TR-909 Snare	E4	50	-7.2/-22.0	-7.2/-22.0	-6.2/-21.7	-5.5/-21.0	1.5/-14.8	-13.9/-31.6	-17.0/-34.7
```

## Songs with TR-909 hats at volume 28 or lower (47)
- 303-alt/Acid Pattern 10 (Alt).dbx (lowest hat volume 14)
- 303-alt/Acid Pattern 2 (Alt).dbx (lowest hat volume 14)
- 303-alt/Acid Pattern 4 (Alt).dbx (lowest hat volume 7)
- 303-alt/Acid Pattern 6 (Alt).dbx (lowest hat volume 14)
- 303-alt/Acid Pattern 8 (Alt).dbx (lowest hat volume 14)
- 303-alt/Armando - Downfall (Alt).dbx (lowest hat volume 21)
- 303-alt/Armando - Downfall (Voices).dbx (lowest hat volume 21)
- 303-alt/Boston 168 - Acid Morning (Alt).dbx (lowest hat volume 14)
- 303-alt/Cut & Paste - Forget It (Alt).dbx (lowest hat volume 14)
- 303-alt/DJ Misjah & DJ Timm - Acces (Alt).dbx (lowest hat volume 14)
- 303-alt/DJ Misjah - Keep Your Love (Alt).dbx (lowest hat volume 14)
- 303-alt/Daft Punk - Da Funk (Alt).dbx (lowest hat volume 14)
- 303-alt/Donna Summer - I Feel Love (Alt).dbx (lowest hat volume 21)
- 303-alt/Drax Ltd II - Amphetamine (Silent Breed Remix) (Alt).dbx (lowest hat volume 7)
- 303-alt/Emmanuel Top - Rubicon (Alt).dbx (lowest hat volume 14)
- 303-alt/Emmanuel Top - Tone (Alt).dbx (lowest hat volume 14)
- 303-alt/Emmanuel Top - Turkish Bazaar (Alt).dbx (lowest hat volume 14)
- 303-alt/Fatboy Slim - Everybody Needs A 303 (Alt).dbx (lowest hat volume 14)
- 303-alt/Fatboy Slim - Everybody Needs A 303 (Voices).dbx (lowest hat volume 14)
- 303-alt/Hardfloor - Acperience (Alt).dbx (lowest hat volume 28)
- 303-alt/Josh Wink - Are You There (Alt).dbx (lowest hat volume 14)
- 303-alt/Josh Wink - Higher State Of Consciousness (Two 303s) (Alt).dbx (lowest hat volume 14)
- 303-alt/Kai Tracid - Destructions (Alt).dbx (lowest hat volume 14)
- 303-alt/Lochi - London Acid City (Alt).dbx (lowest hat volume 14)
- 303-alt/Planetary Assault Systems - In From The Night (Alt).dbx (lowest hat volume 14)
- 303-alt/Public Energy - Three O Three (Alt).dbx (lowest hat volume 14)
- 303-alt/Regal - Still Raving (Alt).dbx (lowest hat volume 14)
- 303-alt/Seven Nation Acid (Alt).dbx (lowest hat volume 14)
- 303-alt/Stamatis Stabos - Acid Trinity (Alt).dbx (lowest hat volume 14)
- 303-alt/The Prodigy - Claustrophobic Sting (Alt).dbx (lowest hat volume 14)
- 303-alt/The Prodigy - Weather Experience (Alt).dbx (lowest hat volume 14)
- 303-alt/The Pump Panel - Confusion (Blade) (Alt).dbx (lowest hat volume 21)
- 303-alt/The Subjects Vs. Jeff Mills - Beyond (1993) (Alt).dbx (lowest hat volume 7)
- 303-alt/Underground Resistance - The Seawolf (Alt).dbx (lowest hat volume 21)
- 303-alt/Union Jack - Two Full Moons and a Trout (Alt).dbx (lowest hat volume 14)
- 303-alt/Woody McBride - The Birdman (Alt).dbx (lowest hat volume 14)
- 303-dirty/Kiln Fever (Dirty).dbx (lowest hat volume 14)
- 303-dirty/Mercury Stairs (Dirty).dbx (lowest hat volume 14)
- 303-dirty/Slag Hammer (Dirty).dbx (lowest hat volume 21)
- 303-dirty/Tidal Lathe (Dirty).dbx (lowest hat volume 14)
- 303-dirty/Twin Solder (Dirty).dbx (lowest hat volume 14)
- 303-own/Kiln Fever.dbx (lowest hat volume 14)
- 303-own/Mercury Stairs.dbx (lowest hat volume 14)
- 303-own/Slag Hammer (Voices).dbx (lowest hat volume 21)
- 303-own/Slag Hammer.dbx (lowest hat volume 21)
- 303-own/Tidal Lathe.dbx (lowest hat volume 14)
- 303-own/Twin Solder.dbx (lowest hat volume 14)

Other songs where some TR-909 drum plays below volume 64, so its level also changes (0): 

## Hat peak per song, most used volume of each note, before and after (dBFS, after channel volume)
| Song | Instrument | Note | Volume | Peak before | Peak after |
|---|---|---|---|---|---|
| 303-alt/Acid Pattern 1 (Alt).dbx | TR-808 Hats | D#4 | 50 | -18.0 | -18.0 |
| 303-alt/Acid Pattern 1 (Alt).dbx | TR-808 Hats | D4 | 21 | -22.2 | -22.2 |
| 303-alt/Acid Pattern 10 (Alt).dbx | TR-909 Hats | D#4 | 50 | -22.2 | -21.7 |
| 303-alt/Acid Pattern 10 (Alt).dbx | TR-909 Hats | D4 | 14 | -43.8 | -28.5 |
| 303-alt/Acid Pattern 2 (Alt).dbx | TR-909 Hats | D#4 | 50 | -19.6 | -18.8 |
| 303-alt/Acid Pattern 2 (Alt).dbx | TR-909 Hats | D4 | 21 | -31.4 | -23.5 |
| 303-alt/Acid Pattern 3 (Alt).dbx | TR-808 Hats | D#4 | 50 | -21.2 | -21.2 |
| 303-alt/Acid Pattern 3 (Alt).dbx | TR-808 Hats | D4 | 14 | -27.5 | -27.5 |
| 303-alt/Acid Pattern 4 (Alt).dbx | TR-909 Percussion | D#4 | 57 | -17.8 | -17.5 |
| 303-alt/Acid Pattern 4 (Alt).dbx | TR-909 Percussion wet | D#4 | 36 | -21.3 | -19.6 |
| 303-alt/Acid Pattern 4 (Alt).dbx | TR-909 Hats | D4 | 28 | -26.5 | -22.2 |
| 303-alt/Acid Pattern 5 (Alt).dbx | TR-808 Hats | D#4 | 43 | -18.5 | -18.5 |
| 303-alt/Acid Pattern 5 (Alt).dbx | TR-808 Hats | D4 | 14 | -25.0 | -25.0 |
| 303-alt/Acid Pattern 6 (Alt).dbx | TR-909 Hats | D4 | 21 | -36.7 | -28.5 |
| 303-alt/Acid Pattern 7 (Alt).dbx | TR-808 Hats | D#4 | 43 | -21.8 | -21.8 |
| 303-alt/Acid Pattern 7 (Alt).dbx | TR-808 Hats | D4 | 14 | -28.7 | -28.7 |
| 303-alt/Acid Pattern 8 (Alt).dbx | TR-909 Hats | D#4 | 50 | -25.8 | -25.7 |
| 303-alt/Acid Pattern 8 (Alt).dbx | TR-909 Hats | D4 | 14 | -45.6 | -30.5 |
| 303-alt/Acid Pattern 9 (Alt).dbx | TR-808 Hats | D#4 | 50 | -16.0 | -16.0 |
| 303-alt/Acid Pattern 9 (Alt).dbx | TR-808 Hats | D4 | 14 | -21.1 | -21.1 |
| 303-alt/Aphex Twin - Orphans (Alt).dbx | TR-808 Hats | D#4 | 50 | -21.4 | -21.4 |
| 303-alt/Aphex Twin - Orphans (Alt).dbx | TR-808 Hats | D4 | 36 | -22.8 | -22.8 |
| 303-alt/Armando - Downfall (Alt).dbx | TR-909 Hats | D#4 | 50 | -25.8 | -25.7 |
| 303-alt/Armando - Downfall (Alt).dbx | TR-909 Hats | D4 | 21 | -36.7 | -28.5 |
| 303-alt/Armando - Downfall (Voices).dbx | TR-909 Hats | D#4 | 50 | -25.8 | -25.7 |
| 303-alt/Armando - Downfall (Voices).dbx | TR-909 Hats | D4 | 21 | -36.7 | -28.5 |
| 303-alt/Boston 168 - Acid Morning (Alt).dbx | TR-909 Hats | D#4 | 64 | -21.3 | -21.3 |
| 303-alt/Boston 168 - Acid Morning (Alt).dbx | TR-909 Hats | D4 | 36 | -26.3 | -23.8 |
| 303-alt/Charanjit Singh - Ten Ragas to a Disco Beat (Alt).dbx | TR-808 Hats | D#4 | 43 | -21.5 | -21.5 |
| 303-alt/Cut & Paste - Forget It (Alt).dbx | TR-909 Hats | D#4 | 50 | -22.2 | -21.7 |
| 303-alt/Cut & Paste - Forget It (Alt).dbx | TR-909 Hats | D4 | 43 | -24.5 | -23.1 |
| 303-alt/DJ Misjah & DJ Timm - Acces (Alt).dbx | TR-909 Hats | D#4 | 50 | -20.6 | -20.2 |
| 303-alt/DJ Misjah & DJ Timm - Acces (Alt).dbx | TR-909 Hats | D4 | 21 | -28.3 | -22.0 |
| 303-alt/DJ Misjah - Keep Your Love (Alt).dbx | TR-909 Hats | D#4 | 57 | -21.6 | -21.5 |
| 303-alt/DJ Misjah - Keep Your Love (Alt).dbx | TR-909 Hats | D4 | 36 | -26.3 | -23.8 |
| 303-alt/Daft Punk - Da Funk (Alt).dbx | TR-909 Hats | D#4 | 57 | -18.5 | -18.2 |
| 303-alt/Daft Punk - Da Funk (Alt).dbx | TR-909 Hats | D4 | 21 | -31.4 | -23.5 |
| 303-alt/Donna Summer - I Feel Love (Alt).dbx | TR-909 Hats | D#4 | 50 | -19.6 | -18.8 |
| 303-alt/Donna Summer - I Feel Love (Alt).dbx | TR-909 Hats | D4 | 28 | -26.5 | -22.2 |
| 303-alt/Drax Ltd II - Amphetamine (Silent Breed Remix) (Alt).dbx | TR-909 Percussion | D#4 | 43 | -22.2 | -21.2 |
| 303-alt/Drax Ltd II - Amphetamine (Silent Breed Remix) (Alt).dbx | TR-909 Percussion wet | D#4 | 57 | -21.5 | -21.5 |
| 303-alt/Drax Ltd II - Amphetamine (Silent Breed Remix) (Alt).dbx | TR-909 Hats | D4 | 36 | -28.5 | -26.5 |
| 303-alt/Emmanuel Top - Rubicon (Alt).dbx | TR-909 Hats | D#4 | 64 | -17.7 | -17.7 |
| 303-alt/Emmanuel Top - Rubicon (Alt).dbx | TR-909 Hats | D4 | 14 | -40.2 | -25.5 |
| 303-alt/Emmanuel Top - Tone (Alt).dbx | TR-909 Hats | D#4 | 50 | -22.2 | -21.7 |
| 303-alt/Emmanuel Top - Tone (Alt).dbx | TR-909 Hats | D4 | 21 | -34.8 | -26.3 |
| 303-alt/Emmanuel Top - Turkish Bazaar (Alt).dbx | TR-909 Hats | D#4 | 50 | -20.6 | -20.2 |
| 303-alt/Emmanuel Top - Turkish Bazaar (Alt).dbx | TR-909 Hats | D4 | 21 | -28.3 | -22.0 |
| 303-alt/Eurythmics - Sweet Dreams (Alt).dbx | TR-808 Hats | D#4 | 50 | -21.4 | -21.4 |
| 303-alt/Eurythmics - Sweet Dreams (Alt).dbx | TR-808 Hats | D4 | 28 | -24.1 | -24.1 |
| 303-alt/Fatboy Slim - Everybody Needs A 303 (Alt).dbx | TR-909 Hats | D#4 | 50 | -22.2 | -21.7 |
| 303-alt/Fatboy Slim - Everybody Needs A 303 (Alt).dbx | TR-909 Hats | D4 | 21 | -34.8 | -26.3 |
| 303-alt/Fatboy Slim - Everybody Needs A 303 (Voices).dbx | TR-909 Hats | D#4 | 50 | -22.2 | -21.7 |
| 303-alt/Fatboy Slim - Everybody Needs A 303 (Voices).dbx | TR-909 Hats | D4 | 21 | -34.8 | -26.3 |
| 303-alt/Hardfloor - Acperience (Alt).dbx | TR-909 Hats | D#4 | 57 | -18.5 | -18.2 |
| 303-alt/Hardfloor - Acperience (Alt).dbx | TR-909 Hats | D4 | 28 | -26.5 | -22.2 |
| 303-alt/Josh Wink - Are You There (Alt).dbx | TR-909 Hats | D#4 | 50 | -25.8 | -25.7 |
| 303-alt/Josh Wink - Are You There (Alt).dbx | TR-909 Hats | D4 | 21 | -36.7 | -28.5 |
| 303-alt/Josh Wink - Higher State Of Consciousness (Two 303s) (Alt).dbx | TR-909 Hats | D#4 | 57 | -25.6 | -25.6 |
| 303-alt/Josh Wink - Higher State Of Consciousness (Two 303s) (Alt).dbx | TR-909 Hats | D4 | 43 | -27.2 | -25.8 |
| 303-alt/Kai Tracid - Destructions (Alt).dbx | TR-909 Hats | D#4 | 43 | -21.4 | -20.5 |
| 303-alt/Kai Tracid - Destructions (Alt).dbx | TR-909 Hats | D4 | 14 | -36.7 | -23.4 |
| 303-alt/Kai Tracid - Destructions (Alt).dbx | TR-909 Percussion | D4 | 14 | -35.3 | -22.4 |
| 303-alt/Kai Tracid - Destructions (Alt).dbx | TR-909 Percussion wet | D4 | 14 | -36.8 | -23.2 |
| 303-alt/Lochi - London Acid City (Alt).dbx | TR-909 Hats | D#4 | 43 | -21.4 | -20.5 |
| 303-alt/Lochi - London Acid City (Alt).dbx | TR-909 Hats | D4 | 28 | -24.1 | -21.2 |
| 303-alt/Pepe Deluxe - Big Muff (Alt).dbx | TR-808 Hats | D#4 | 50 | -21.4 | -21.4 |
| 303-alt/Pepe Deluxe - Big Muff (Alt).dbx | TR-808 Hats | D4 | 21 | -25.9 | -25.9 |
| 303-alt/Phuture - Acid Traxx (Alt).dbx | TR-808 Hats | D#4 | 57 | -21.1 | -21.1 |
| 303-alt/Phuture - Acid Traxx (Alt).dbx | TR-808 Hats | D4 | 21 | -25.9 | -25.9 |
| 303-alt/Phuture - Acid Traxx (Voices).dbx | TR-808 Hats | D#4 | 57 | -21.1 | -21.1 |
| 303-alt/Phuture - Acid Traxx (Voices).dbx | TR-808 Hats | D4 | 21 | -25.9 | -25.9 |
| 303-alt/Pink Floyd - On the Run (Alt).dbx | TR-808 Hats | D#4 | 43 | -18.5 | -18.5 |
| 303-alt/Pink Floyd - On the Run (Alt).dbx | TR-808 Hats | D4 | 21 | -22.2 | -22.2 |
| 303-alt/Planetary Assault Systems - In From The Night (Alt).dbx | TR-909 Hats | D#4 | 57 | -25.6 | -25.6 |
| 303-alt/Planetary Assault Systems - In From The Night (Alt).dbx | TR-909 Hats | D4 | 21 | -36.7 | -28.5 |
| 303-alt/Public Energy - Three O Three (Alt).dbx | TR-909 Hats | D#4 | 50 | -20.6 | -20.2 |
| 303-alt/Public Energy - Three O Three (Alt).dbx | TR-909 Hats | D4 | 14 | -36.7 | -23.4 |
| 303-alt/Regal - Still Raving (Alt).dbx | TR-909 Hats | D#4 | 50 | -20.6 | -20.2 |
| 303-alt/Regal - Still Raving (Alt).dbx | TR-909 Hats | D4 | 36 | -22.0 | -20.6 |
| 303-alt/Rob Threezy - Chicago On Acid (Alt).dbx | TR-808 Hats | D#4 | 50 | -18.0 | -18.0 |
| 303-alt/Rob Threezy - Chicago On Acid (Alt).dbx | TR-808 Hats | D4 | 21 | -22.2 | -22.2 |
| 303-alt/Rob Threezy - Chicago On Acid (Voices).dbx | TR-808 Hats | D#4 | 50 | -18.0 | -18.0 |
| 303-alt/Rob Threezy - Chicago On Acid (Voices).dbx | TR-808 Hats | D4 | 21 | -22.2 | -22.2 |
| 303-alt/Seven Nation Acid (Alt).dbx | TR-909 Hats | D#4 | 57 | -25.7 | -25.6 |
| 303-alt/Seven Nation Acid (Alt).dbx | TR-909 Hats | D4 | 36 | -28.5 | -26.5 |
| 303-alt/Stamatis Stabos - Acid Trinity (Alt).dbx | TR-909 Hats | D#4 | 50 | -25.8 | -25.7 |
| 303-alt/Stamatis Stabos - Acid Trinity (Alt).dbx | TR-909 Hats | D4 | 28 | -31.5 | -27.5 |
| 303-alt/Tame Impala - Breathe Deeper (Alt).dbx | TR-808 Hats | D#4 | 50 | -21.2 | -21.2 |
| 303-alt/Tame Impala - Breathe Deeper (Alt).dbx | TR-808 Hats | D4 | 36 | -22.2 | -22.2 |
| 303-alt/The KLF - What Time Is Love (Alt).dbx | TR-808 Hats | D#4 | 57 | -15.8 | -15.8 |
| 303-alt/The KLF - What Time Is Love (Alt).dbx | TR-808 Hats | D4 | 50 | -16.4 | -16.4 |
| 303-alt/The Prodigy - Claustrophobic Sting (Alt).dbx | TR-909 Hats | D#4 | 43 | -21.4 | -20.5 |
| 303-alt/The Prodigy - Claustrophobic Sting (Alt).dbx | TR-909 Hats | D4 | 43 | -21.0 | -20.2 |
| 303-alt/The Prodigy - Weather Experience (Alt).dbx | TR-909 Hats | D#4 | 50 | -25.8 | -25.7 |
| 303-alt/The Prodigy - Weather Experience (Alt).dbx | TR-909 Hats | D4 | 21 | -36.7 | -28.5 |
| 303-alt/The Pump Panel - Confusion (Blade) (Alt).dbx | TR-909 Hats | D#4 | 57 | -25.6 | -25.6 |
| 303-alt/The Pump Panel - Confusion (Blade) (Alt).dbx | TR-909 Hats | D4 | 28 | -31.5 | -27.5 |
| 303-alt/The Subjects Vs. Jeff Mills - Beyond (1993) (Alt).dbx | TR-909 Hats | D#4 | 50 | -20.6 | -20.2 |
| 303-alt/The Subjects Vs. Jeff Mills - Beyond (1993) (Alt).dbx | TR-909 Hats | D4 | 14 | -36.7 | -23.4 |
| 303-alt/Underground Resistance - The Seawolf (Alt).dbx | TR-909 Hats | D#4 | 36 | -27.3 | -25.9 |
| 303-alt/Underground Resistance - The Seawolf (Alt).dbx | TR-909 Hats | D4 | 36 | -28.5 | -26.5 |
| 303-alt/Union Jack - Two Full Moons and a Trout (Alt).dbx | TR-909 Hats | D#4 | 43 | -23.2 | -22.1 |
| 303-alt/Union Jack - Two Full Moons and a Trout (Alt).dbx | TR-909 Hats | D4 | 21 | -34.8 | -26.3 |
| 303-alt/Woody McBride - The Birdman (Alt).dbx | TR-909 | D#4 | 50 | -26.3 | -24.6 |
| 303-alt/Woody McBride - The Birdman (Alt).dbx | TR-909 | D4 | 21 | -43.8 | -32.5 |
| 303-dirty/Kiln Fever (Dirty).dbx | TR-909 Hats | D#4 | 50 | -19.5 | -19.3 |
| 303-dirty/Kiln Fever (Dirty).dbx | TR-909 Hats | D4 | 28 | -22.3 | -20.9 |
| 303-dirty/Mercury Stairs (Dirty).dbx | TR-909 Hats | D#4 | 50 | -20.0 | -19.5 |
| 303-dirty/Mercury Stairs (Dirty).dbx | TR-909 Hats | D4 | 14 | -43.1 | -26.7 |
| 303-dirty/Phuture - Acid Traxx (Dirty).dbx | TR-808 Hats | D#4 | 64 | -18.6 | -18.6 |
| 303-dirty/Phuture - Acid Traxx (Dirty).dbx | TR-808 Hats | D4 | 64 | -19.5 | -19.5 |
| 303-dirty/Slag Hammer (Dirty).dbx | TR-909 Hats | D#4 | 57 | -20.6 | -20.3 |
| 303-dirty/Slag Hammer (Dirty).dbx | TR-909 Hats | D4 | 36 | -27.5 | -24.1 |
| 303-dirty/Tidal Lathe (Dirty).dbx | TR-909 Hats | D#4 | 50 | -22.3 | -21.3 |
| 303-dirty/Tidal Lathe (Dirty).dbx | TR-909 Hats | D4 | 28 | -33.3 | -26.4 |
| 303-dirty/Tidal Lathe (Dirty).dbx | TR-909 Snare | E4 | 57 | -16.6 | -16.0 |
| 303-dirty/Tidal Lathe (Dirty).dbx | TR-909 Snare | E4 | 64 | -15.1 | -15.1 |
| 303-dirty/Twin Solder (Dirty).dbx | TR-909 Hats | D#4 | 50 | -22.1 | -21.7 |
| 303-dirty/Twin Solder (Dirty).dbx | TR-909 Hats | D4 | 36 | -24.8 | -22.0 |
| 303-own/Bent Ruler.dbx | TR-808 Hats | D#4 | 50 | -21.4 | -21.4 |
| 303-own/Bent Ruler.dbx | TR-808 Hats | D4 | 36 | -22.8 | -22.8 |
| 303-own/Kiln Fever.dbx | TR-909 Hats | D#4 | 50 | -21.4 | -20.9 |
| 303-own/Kiln Fever.dbx | TR-909 Hats | D4 | 28 | -24.9 | -22.0 |
| 303-own/Mercury Stairs.dbx | TR-909 Hats | D#4 | 50 | -20.4 | -19.5 |
| 303-own/Mercury Stairs.dbx | TR-909 Hats | D4 | 14 | -40.9 | -26.3 |
| 303-own/Rust Lullaby.dbx | TR-808 Hats | D#4 | 50 | -18.0 | -18.0 |
| 303-own/Rust Lullaby.dbx | TR-808 Hats | D4 | 43 | -18.5 | -18.5 |
| 303-own/Slag Hammer (Voices).dbx | TR-909 Hats | D#4 | 57 | -27.2 | -27.2 |
| 303-own/Slag Hammer (Voices).dbx | TR-909 Hats | D4 | 36 | -30.1 | -28.1 |
| 303-own/Slag Hammer.dbx | TR-909 Hats | D#4 | 57 | -27.2 | -27.2 |
| 303-own/Slag Hammer.dbx | TR-909 Hats | D4 | 36 | -30.1 | -28.1 |
| 303-own/Tidal Lathe.dbx | TR-909 Hats | D#4 | 50 | -23.0 | -22.5 |
| 303-own/Tidal Lathe.dbx | TR-909 Hats | D4 | 28 | -30.4 | -25.6 |
| 303-own/Twin Solder.dbx | TR-909 Hats | D#4 | 50 | -19.6 | -18.8 |
| 303-own/Twin Solder.dbx | TR-909 Hats | D4 | 36 | -23.5 | -21.2 |
| 303-own/Zinc Parade.dbx | TR-808 Hats | D#4 | 50 | -16.0 | -16.0 |
| 303-own/Zinc Parade.dbx | TR-808 Hats | D4 | 36 | -17.1 | -17.1 |
| Acid Pattern 1.dbx | TR-808 Hats | D#4 | 64 | -21.1 | -21.1 |
| Acid Pattern 1.dbx | TR-808 Hats | D4 | 64 | -21.4 | -21.4 |
| Acid Pattern 10.dbx | TR-909 Hats | D4 | 64 | -24.7 | -24.7 |
| Acid Pattern 2.dbx | TR-909 Hats | D#4 | 64 | -19.3 | -19.3 |
| Acid Pattern 2.dbx | TR-909 Hats | D4 | 64 | -19.4 | -19.4 |
| Acid Pattern 3.dbx | TR-808 Hats | D#4 | 64 | -17.7 | -17.7 |
| Acid Pattern 3.dbx | TR-808 Hats | D4 | 64 | -17.8 | -17.8 |
| Acid Pattern 4.dbx | TR-909 Hats | D#4 | 64 | -25.3 | -25.3 |
| Acid Pattern 4.dbx | TR-909 Hats | D4 | 64 | -24.7 | -24.7 |
| Acid Pattern 5.dbx | TR-808 Hats | D#4 | 64 | -21.1 | -21.1 |
| Acid Pattern 6.dbx | TR-909 Hats | D4 | 64 | -21.9 | -21.9 |
| Acid Pattern 7.dbx | TR-909 Hats | D#4 | 64 | -17.7 | -17.7 |
| Acid Pattern 7.dbx | TR-909 Hats | D4 | 64 | -19.0 | -19.0 |
| Acid Pattern 8.dbx | TR-909 Hats | D#4 | 64 | -19.3 | -19.3 |
| Acid Pattern 8.dbx | TR-909 Hats | D4 | 64 | -19.4 | -19.4 |
| Acid Pattern 9.dbx | TR-808 Hats | D#4 | 64 | -21.1 | -21.1 |
| Acid Pattern 9.dbx | TR-808 Hats | D4 | 64 | -21.4 | -21.4 |
| Aphex Twin - Orphans.dbx | TR-808 Hats | D#4 | 64 | -17.7 | -17.7 |
| Aphex Twin - Orphans.dbx | TR-808 Hats | D4 | 64 | -17.8 | -17.8 |
| Armando - Downfall.dbx | TR-909 Hats | D#4 | 64 | -21.3 | -21.3 |
| Armando - Downfall.dbx | TR-909 Hats | D4 | 64 | -21.9 | -21.9 |
| Boston 168 - Acid Morning.dbx | TR-909 Percussion | D#4 | 64 | -20.9 | -20.9 |
| Boston 168 - Acid Morning.dbx | TR-909 Hats | D4 | 64 | -24.7 | -24.7 |
| Charanjit Singh - Ten Ragas to a Disco Beat.dbx | TR-808 Hats | D#4 | 64 | -21.1 | -21.1 |
| Cut & Paste - Forget It.dbx | TR-909 Hats | D#4 | 64 | -24.5 | -24.5 |
| Cut & Paste - Forget It.dbx | TR-909 Hats | D4 | 64 | -23.8 | -23.8 |
| DJ Misjah & DJ Timm - Acces.dbx | TR-909 Hats | D#4 | 64 | -17.7 | -17.7 |
| DJ Misjah & DJ Timm - Acces.dbx | TR-909 Hats | D4 | 64 | -19.0 | -19.0 |
| DJ Misjah - Keep Your Love.dbx | TR-909 Hats | D#4 | 64 | -24.5 | -24.5 |
| DJ Misjah - Keep Your Love.dbx | TR-909 Hats | D4 | 64 | -23.8 | -23.8 |
| Daft Punk - Da Funk.dbx | TR-909 Hats | D#4 | 64 | -19.3 | -19.3 |
| Daft Punk - Da Funk.dbx | TR-909 Hats | D4 | 64 | -19.4 | -19.4 |
| Donna Summer - I Feel Love.dbx | TR-909 Hats | D#4 | 64 | -25.3 | -25.3 |
| Donna Summer - I Feel Love.dbx | TR-909 Hats | D4 | 64 | -24.7 | -24.7 |
| Drax Ltd II - Amphetamine (Silent Breed Remix).dbx | TR-909 Percussion | D#4 | 64 | -18.0 | -18.0 |
| Drax Ltd II - Amphetamine (Silent Breed Remix).dbx | TR-909 Percussion wet | D#4 | 64 | -18.6 | -18.5 |
| Drax Ltd II - Amphetamine (Silent Breed Remix).dbx | TR-909 Hats | D4 | 64 | -19.4 | -19.4 |
| Duty Cycle.dbx | TR-808 Hats | D#4 | 43 | -18.5 | -18.5 |
| Duty Cycle.dbx | TR-808 Hats | D4 | 21 | -23.3 | -23.3 |
| Emmanuel Top - Rubicon.dbx | TR-909 Hats | D#4 | 64 | -19.3 | -19.3 |
| Emmanuel Top - Rubicon.dbx | TR-909 Hats | D4 | 64 | -19.4 | -19.4 |
| Emmanuel Top - Tone.dbx | TR-909 Hats | D#4 | 64 | -25.3 | -25.3 |
| Emmanuel Top - Tone.dbx | TR-909 Hats | D4 | 64 | -24.7 | -24.7 |
| Emmanuel Top - Turkish Bazaar.dbx | TR-909 Hats | D#4 | 64 | -21.3 | -21.3 |
| Emmanuel Top - Turkish Bazaar.dbx | TR-909 Hats | D4 | 64 | -21.9 | -21.9 |
| Eurythmics - Sweet Dreams.dbx | TR-808 Hats | D#4 | 64 | -17.7 | -17.7 |
| Eurythmics - Sweet Dreams.dbx | TR-808 Hats | D4 | 64 | -17.8 | -17.8 |
| Fatboy Slim - Everybody Needs A 303.dbx | TR-909 Hats | D#4 | 64 | -17.7 | -17.7 |
| Fatboy Slim - Everybody Needs A 303.dbx | TR-909 Hats | D4 | 64 | -19.0 | -19.0 |
| Hardfloor - Acperience.dbx | TR-909 Hats | D#4 | 64 | -25.3 | -25.3 |
| Hardfloor - Acperience.dbx | TR-909 Hats | D4 | 64 | -24.7 | -24.7 |
| Josh Wink - Are You There.dbx | TR-909 Hats | D#4 | 64 | -21.3 | -21.3 |
| Josh Wink - Are You There.dbx | TR-909 Hats | D4 | 64 | -21.9 | -21.9 |
| Josh Wink - Higher State Of Consciousness (Two 303s).dbx | TR-909 Hats | D#4 | 64 | -17.7 | -17.7 |
| Josh Wink - Higher State Of Consciousness (Two 303s).dbx | TR-909 Hats | D4 | 64 | -19.0 | -19.0 |
| Kai Tracid - Destructions.dbx | TR-909 Hats | D#4 | 64 | -25.3 | -25.3 |
| Kai Tracid - Destructions.dbx | TR-909 Hats | D4 | 64 | -24.7 | -24.7 |
| Lochi - London Acid City.dbx | TR-909 Hats | D#4 | 64 | -17.7 | -17.7 |
| Lochi - London Acid City.dbx | TR-909 Hats | D4 | 64 | -19.0 | -19.0 |
| Pepe Deluxe - Big Muff.dbx | TR-808 Hats | D#4 | 64 | -15.8 | -15.8 |
| Pepe Deluxe - Big Muff.dbx | TR-808 Hats | D4 | 64 | -16.2 | -16.2 |
| Phuture - Acid Traxx.dbx | TR-808 Hats | D#4 | 64 | -21.1 | -21.1 |
| Phuture - Acid Traxx.dbx | TR-808 Hats | D4 | 64 | -21.4 | -21.4 |
| Pink Floyd - On the Run.dbx | TR-808 Hats | D#4 | 64 | -20.9 | -20.9 |
| Pink Floyd - On the Run.dbx | TR-808 Hats | D4 | 64 | -21.0 | -21.0 |
| Planetary Assault Systems - In From The Night.dbx | TR-909 Hats | D#4 | 64 | -21.3 | -21.3 |
| Planetary Assault Systems - In From The Night.dbx | TR-909 Hats | D4 | 64 | -21.9 | -21.9 |
| Public Energy - Three O Three.dbx | TR-909 Hats | D#4 | 64 | -17.7 | -17.7 |
| Public Energy - Three O Three.dbx | TR-909 Percussion | D4 | 64 | -17.2 | -17.2 |
| Regal - Still Raving.dbx | TR-909 Hats | D#4 | 64 | -25.3 | -25.3 |
| Regal - Still Raving.dbx | TR-909 Percussion | D#4 | 64 | -20.9 | -20.9 |
| Regal - Still Raving.dbx | TR-909 Hats | D4 | 64 | -24.7 | -24.7 |
| Regal - Still Raving.dbx | TR-909 Percussion | D4 | 64 | -21.2 | -21.2 |
| Rob Threezy - Chicago On Acid.dbx | TR-808 Hats | D#4 | 64 | -21.1 | -21.1 |
| Rob Threezy - Chicago On Acid.dbx | TR-808 Hats | D4 | 64 | -21.4 | -21.4 |
| Seven Nation Acid.dbx | TR-909 Hats | D4 | 64 | -19.4 | -19.4 |
| Stamatis Stabos - Acid Trinity.dbx | TR-909 Hats | D#4 | 64 | -17.7 | -17.7 |
| Stamatis Stabos - Acid Trinity.dbx | TR-909 Hats | D4 | 64 | -19.0 | -19.0 |
| Tame Impala - Breathe Deeper.dbx | TR-808 Hats | D#4 | 64 | -17.7 | -17.7 |
| Tame Impala - Breathe Deeper.dbx | TR-808 Hats | D4 | 64 | -17.8 | -17.8 |
| The KLF - What Time Is Love.dbx | TR-808 Hats | D#4 | 64 | -20.9 | -20.9 |
| The KLF - What Time Is Love.dbx | TR-808 Hats | D4 | 64 | -21.0 | -21.0 |
| The Prodigy - Claustrophobic Sting.dbx | TR-909 Hats | D#4 | 64 | -25.3 | -25.3 |
| The Prodigy - Claustrophobic Sting.dbx | TR-909 Hats | D4 | 64 | -24.7 | -24.7 |
| The Prodigy - Weather Experience.dbx | TR-909 Hats | D#4 | 64 | -19.3 | -19.3 |
| The Prodigy - Weather Experience.dbx | TR-909 Hats | D4 | 64 | -19.4 | -19.4 |
| The Pump Panel - Confusion (Blade).dbx | TR-909 Hats | D#4 | 64 | -17.7 | -17.7 |
| The Pump Panel - Confusion (Blade).dbx | TR-909 Hats | D4 | 64 | -19.0 | -19.0 |
| The Subjects Vs. Jeff Mills - Beyond (1993).dbx | TR-909 Hats | D#4 | 64 | -17.7 | -17.7 |
| The Subjects Vs. Jeff Mills - Beyond (1993).dbx | TR-909 Hats | D4 | 64 | -19.0 | -19.0 |
| Underground Resistance - The Seawolf.dbx | TR-909 Hats | D4 | 64 | -21.9 | -21.9 |
| Union Jack - Two Full Moons and a Trout.dbx | TR-909 Hats | D#4 | 64 | -25.3 | -25.3 |
| Union Jack - Two Full Moons and a Trout.dbx | TR-909 Hats | D4 | 64 | -24.7 | -24.7 |
| Woody McBride - The Birdman.dbx | TR-909 | D#4 | 64 | -18.0 | -18.0 |
| Woody McBride - The Birdman.dbx | TR-909 | D4 | 64 | -18.4 | -18.4 |

