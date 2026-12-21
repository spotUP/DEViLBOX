# Wobble Bass presets: which were flat, and why (2026-12-21)

Owner on commit bf9a1c7d94: "some of them dont work i think the psy presets sounds flat".

## Result

- No preset was silent and none inherited a value from the preset before it. Every preset names every section and key,
  the store path delivers all of them and the volume to the engine, and a 16th line rendered after the previous preset
  has the same level (0.0 dB) as on a new synth. Inheritance is not the cause. (Only level was compared. The pan and effects of an
  instrument in the live path were not tested.)
- 16 of 51 presets were flat. The cause is the preset values; the engine was not changed.

| Fault on the old values | Presets |
|---|---|
| No movement in a held note and no snap in a 16th | FM Grind, Deep 140, Jungle Sub Roll, 2-Step Organ Bass, Dub Sub, Trap 808, Distorted 808, Boom Bap Bass, Acid Fuzz, Synthwave Octaves, Glass Movement, Breathing Vowels |
| Almost nothing above 150 Hz (small speakers) | Jungle Sub Roll, 2-Step Organ Bass, Boom Bap Bass, Glass Movement |
| Random LFO restarted on each note, so every 16th got the same step | Neuro Talk, Psy Twister |
| Psy: mids (400 Hz to 4 kHz) fall under 10 dB in 36 ms | Trance Roller 1.0 dB, Psy Gallop 5.6 dB, Psy Twister 0.3 dB (filter envelope amount was 0) |

## Causes in the values

1. The filter moved above the content of the sources: sines have nothing there to filter, or the cutoff was too high.
2. Loud sines plus drive: the sum of the oscillators runs into the flat part of the drive curve and hides the quieter
   oscillator. In Jungle Sub Roll (tuning step 2) the saw measured 15 dB more mids alone than in the mix. For a bright
   layer over a sub, keep drive low and the sines below the bright oscillator.
3. `sample_hold` with `retrigger: true` gives the same value on every note.

New psy values: mids fall 17.2 dB (Trance Roller), 14.6 dB (Psy Gallop), 15.7 dB (Psy Twister) in 36 ms, and the level
just before the next 16th is -44, -50 and -57 dB from the peak.

## Test

`src/__tests__/ci/wobbleBassPresetsMove.test.ts` renders every preset through real Tone offline. On the values of
bf9a1c7d94 it fails with 21 faults in the 16 presets above; on the new values it passes. `WOBBLE_TABLE=<file>` writes the table below.
The thresholds are chosen limits, not a hearing model: no person has listened to the new values yet. Several presets
stand close to the 0.5 octave limit (Acid Fuzz, Synthwave Octaves, Boom Bap Bass).

## Measured, old value > new value (A2; line = 16ths at 140 BPM, gate 60%)

One value means it did not change.

| Preset | Genre | held dB | line dB | move oct | onset oct | >150 Hz dB | gap dB | mids dB | mids fall in 36 ms dB |
|---|---|---|---|---|---|---|---|---|---|
| Classic Wobble | Dubstep | -12.4 | -11.7 | 2.0 | 0.1 | -21.9 | -0.5 | -26.5 | -0.1 |
| Growl Bass | Dubstep | -18.3 | -23.0 | 1.6 | 1.0 | -19.6 | -13.5 | -28.6 | 1.4 |
| Reese Wobble | Drum and Bass | -12.2 | -11.2 | 1.2 | 1.2 | -21.7 | -0.5 | -28.1 | -1.2 |
| Classic Dubstep | Dubstep | -11.2 | -11.8 | 2.0 | 0.0 | -19.0 | -7.5 | -19.9 | 0.7 |
| Reese Bass | Drum and Bass | -12.3 | -12.0 | 0.9 | -0.0 | -21.1 | -2.4 | -25.2 | 0.6 |
| Filthy Growl | Dubstep | -16.0 | -18.7 | 1.6 | 0.4 | -15.9 | -4.9 | -24.8 | -7.1 |
| Neuro Bass | Drum and Bass | -11.9 | -12.9 | 1.3 | -0.1 | -23.7 | -10.9 | -24.7 | -0.1 |
| Riddim Wobble | Dubstep | -9.8 | -11.5 | 1.5 | 0.6 | -19.3 | -24.6 | -22.0 | -0.5 |
| FM Grind | Dubstep | -12.1 > -12.5 | -12.4 > -13.5 | 0.2 > 1.5 | 0.3 > 0.0 | -21.3 > -17.0 | -1.6 > -5.7 | -24.7 > -18.3 | 0.9 > 1.5 |
| Vowel Yoi | Dubstep | -16.5 | -18.0 | 1.8 | -0.2 | -19.0 | -9.8 | -21.0 | 0.1 |
| Hybrid Monster | Dubstep | -16.9 | -17.9 | 1.8 | 0.4 | -18.8 | -6.9 | -23.1 | 1.4 |
| Tearout | Dubstep | -12.7 | -12.7 | 1.2 | 0.0 | -18.7 | -2.8 | -24.4 | -0.5 |
| Liquid DnB | Drum and Bass | -12.3 | -10.9 | 0.6 | 0.3 | -21.2 | -4.4 | -24.3 | -2.6 |
| Foghorn | Drum and Bass | -11.4 | -11.5 | 1.4 | 0.3 | -18.3 | -1.6 | -28.5 | -4.5 |
| Brostep Screech | Dubstep | -16.1 | -20.8 | 2.5 | 0.2 | -16.7 | -7.0 | -31.2 | -11.3 |
| Deep 140 | Dubstep | -8.5 > -8.6 | -9.9 > -11.4 | 0.3 > 1.2 | 0.1 > 0.4 | -23.1 > -21.5 | -7.3 > -9.7 | -50.4 > -46.5 | -1.5 > -10.7 |
| Melodic Dubstep Saws | Dubstep | -11.9 | -10.7 | 0.8 | 0.1 | -20.2 | -7.2 | -23.7 | -0.7 |
| Triplet Lurch | Dubstep | -12.3 | -13.4 | 2.2 | -1.4 | -14.8 | -25.3 | -28.3 | -11.5 |
| Jump-Up Wobble | Drum and Bass | -11.5 | -12.7 | 1.9 | -0.3 | -18.4 | -14.9 | -18.9 | 4.2 |
| Techstep Grind | Drum and Bass | -14.5 | -16.3 | 1.2 | 1.1 | -21.8 | -16.5 | -25.8 | 1.0 |
| Neuro Talk | Drum and Bass | -17.2 > -17.6 | -19.4 > -18.5 | 0.9 > 1.6 | 0.5 > 0.6 | -20.1 > -21.1 | -3.9 > -3.3 | -22.6 > -22.5 | 0.3 > 0.0 |
| Jungle Sub Roll | Jungle | -10.5 > -9.9 | -10.9 > -9.9 | 0.0 | 0.1 > 0.9 | -26.3 > -24.3 | -9.9 > -19.8 | -48.0 > -22.9 | 5.5 > 4.4 |
| Ragga Jungle Wobble | Jungle | -12.0 | -12.2 | 1.4 | -0.3 | -24.5 | -2.9 | -37.4 | -9.9 |
| 2-Step Organ Bass | UK Garage | -10.6 > -12.1 | -11.3 > -12.5 | 0.0 | 0.1 > 0.8 | -31.5 > -20.8 | -29.0 > -30.4 | -52.3 > -21.6 | 6.0 > 1.5 |
| Speed Garage Warp | UK Garage | -12.2 | -12.2 | 1.3 | -0.9 | -17.2 | -2.2 | -23.0 | 5.8 |
| Bassline Wobble | UK Garage | -16.2 | -16.3 | 1.3 | 0.0 | -22.1 | -23.7 | -29.8 | -2.7 |
| Grime Square | Grime | -15.3 | -17.4 | 0.3 | 0.3 | -19.9 | -30.3 | -28.3 | -3.2 |
| Icy Pulse | Grime | -11.5 | -12.4 | 0.9 | 0.1 | -21.6 | -23.3 | -25.5 | 1.2 |
| Dub Sub | Dub and Steppers | -10.2 > -8.7 | -10.9 > -10.1 | 0.0 | -0.0 > 0.7 | -24.5 > -16.6 | -5.8 > -3.0 | -72.9 > -33.5 | -2.0 > -0.3 |
| Steppers Pulse | Dub and Steppers | -11.3 | -11.2 | 0.7 | 0.5 | -20.1 | -3.1 | -25.1 | 0.4 |
| Future Bass Chop | Future Bass | -15.6 | -14.5 | 1.8 | -0.4 | -19.7 | -17.1 | -20.8 | 3.4 |
| Future Bass Swell | Future Bass | -12.0 | -14.3 | 1.0 | -0.7 | -20.3 | -7.2 | -36.1 | -0.4 |
| Trap 808 | Trap and Hip Hop | -11.2 > -12.6 | -9.6 > -9.7 | 0.1 | 0.3 > 1.0 | -25.2 > -23.3 | -0.7 | -35.0 > -29.3 | 2.7 > -1.1 |
| Distorted 808 | Trap and Hip Hop | -11.9 > -12.3 | -11.7 > -11.2 | 0.3 > 0.4 | 0.5 > 1.5 | -19.9 > -23.2 | -0.1 > -0.4 | -25.1 > -30.0 | 0.2 > 6.1 |
| Boom Bap Bass | Trap and Hip Hop | -13.2 > -10.5 | -13.3 > -11.1 | 0.2 > 0.0 | 0.3 > 0.6 | -31.4 > -21.4 | -20.1 > -16.0 | -38.9 > -25.5 | 6.0 > 11.0 |
| Trap Growl | Trap and Hip Hop | -16.9 | -18.6 | 1.1 | 0.4 | -18.7 | 0.2 | -23.3 | -1.1 |
| Electro Zap | Electro and House | -10.8 | -12.2 | 0.0 | 0.7 | -20.0 | -31.6 | -24.5 | 0.2 |
| Electro House Grind | Electro and House | -12.3 | -13.0 | 1.1 | 0.1 | -17.5 | -20.1 | -21.8 | 0.4 |
| Fidget Bend | Electro and House | -17.1 | -21.9 | 2.1 | 2.2 | -17.9 | -18.3 | -21.1 | 0.1 |
| Techno Rumble | Techno and Acid | -18.5 | -18.0 | 0.7 | 0.5 | -20.0 | -2.1 | -20.5 | 0.8 |
| Warehouse Stab | Techno and Acid | -14.3 | -13.7 | 3.1 | 1.4 | -20.4 | -2.7 | -22.8 | -0.6 |
| Acid Squelch | Techno and Acid | -12.2 | -14.6 | 0.0 | 1.0 | -13.7 | -38.3 | -16.2 | -3.4 |
| Acid Fuzz | Techno and Acid | -11.9 > -12.0 | -12.8 > -12.5 | 0.5 | 0.3 > 0.5 | -16.1 > -14.0 | -15.6 > -7.1 | -23.0 > -22.0 | -3.5 > -4.6 |
| Trance Roller | Trance and Psy | -11.7 > -10.9 | -10.5 > -10.0 | 0.4 | 0.6 > 0.9 | -20.3 > -19.5 | -30.4 > -44.0 | -19.1 > -17.1 | 1.0 > 17.2 |
| Psy Gallop | Trance and Psy | -10.3 > -11.7 | -12.2 > -12.9 | 0.1 > 0.0 | 0.2 > 0.5 | -19.9 > -15.8 | -100.9 > -50.3 | -23.2 > -18.5 | 5.6 > 14.6 |
| Psy Twister | Trance and Psy | -11.5 > -10.6 | -12.7 > -13.1 | 0.6 > 0.1 | 0.9 > 0.2 | -22.7 > -16.7 | -28.1 > -56.7 | -28.7 > -22.9 | 0.3 > 15.7 |
| Synthwave Octaves | Synthwave | -11.6 > -11.4 | -11.7 > -11.6 | 0.2 | 0.2 > 0.6 | -20.0 > -19.3 | -14.3 > -14.2 | -24.4 > -23.9 | 0.4 > 0.5 |
| Night Drive | Synthwave | -11.5 | -10.1 | 0.8 | 1.0 | -20.1 | -2.2 | -23.5 | 0.6 |
| Slow Tide Drone | Ambient | -11.5 | -20.3 | 0.6 | 0.1 | -24.7 | -5.6 | -39.4 | -1.4 |
| Glass Movement | Ambient | -10.7 > -10.4 | -12.1 > -11.5 | 0.3 > 0.9 | 0.2 > 0.5 | -30.0 > -24.4 | -13.7 > -10.8 | -42.7 > -37.9 | -4.2 > -4.5 |
| Breathing Vowels | Ambient | -17.1 | -27.5 | 0.4 > 0.8 | -0.3 > -0.2 | -20.1 > -20.4 | -3.4 > -3.5 | -34.9 > -37.2 | -3.0 > -2.4 |
