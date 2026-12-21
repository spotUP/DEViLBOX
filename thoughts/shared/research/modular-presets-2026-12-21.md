---
date: 2026-12-21
topic: Modular synth factory presets, measured offline
tags: [modular, presets, sound-design, measurement]
status: measured, owner listening test open
---

# Modular presets: measurement table

Presets: `src/constants/modularPresets.ts`, 65 plus the init patch (5 old ones repaired, 60 new). Nobody has listened to them yet. Every number comes from an offline Web Audio render.

## How to repeat

`MODULAR_RESULTS=<file.json> nice -n 19 npx vitest run --config tools/modular-presets/vitest.config.ts`

- The tool renders a single note and a chord, then renders again with each cable removed and each module removed.
- A preset whose patch has not changed is skipped. `MODULAR_ONLY=key,key` limits the run. All presets take about 15 minutes.
- Quick committed test, about 40 s: `src/engine/modular/__tests__/modularPresetsPlay.test.ts`.

## Result

- All 66 sound. Highest peak 0.93 (stringEnsemble), so nothing clips.
- The loudness target is the mean of single note and chord at -11.5 LUFS. Presets with a high peak stay below it, because more level would clip: kalimba -17.2, pingPluck -16.3, filterPluck -16.1, hiHat -16.0. The init patch is -8.7; it is unchanged on purpose.
- Two renders of the same preset are identical (difference 0).
- Removing any cable or module changes the render. Weakest part: the click in kick, 0.12.
- Pitch offsets of 10 to 16 cents in filterPluck, trancePluck, acidLiquid, acidSequence and berlinSequence are read from a sound whose filter moves. The oscillators have no detune that explains them; the filter phase shift is the likely cause.
- tubularBell (-30), gong (-68) and metalDrone (-108) are inharmonic, so the pitch reading follows the partial mix. The tuning of these three needs an ear.
- Drums, siren, laserZap, echoBubbles and oceanWave have no fixed pitch. Ignore their pitch column.

## Engine facts found

- A cable loop with no delay in it is muted by Web Audio, and the whole preset goes silent. The dry path of the Delay module makes echo, filter, echo such a loop.
- VCA gain is `bias` plus control voltage times `gain`. `gain` does not scale `bias`, so a VCA with no control cable never lifts above its bias. For a fixed lift, feed a constant voltage into `cv`.

## Table

"Weakest part" is the smallest change after the removal of one cable or module: 0 is no change, 1 is a completely different render. It is the larger of the whole-render value and the strongest 50 ms window. Pitch is cents / octave offset / match.

| Category | Preset | Single LUFS | Chord LUFS | Single peak | Chord peak | Pitch | Weakest part |
|---|---|---|---|---|---|---|---|
| Start | init | -9.0 | -8.4 | 0.82 | 0.81 | 0 / 0 / 1.00 | 0.46 adsr2 |
| Bass | bass | -11.5 | -11.5 | 0.88 | 0.88 | 0 / -1 / 1.00 | 0.35 sub |
| Bass | subBass | -11.5 | -11.5 | 0.33 | 0.33 | 0 / 0 / 1.00 | 1.00 amp |
| Bass | reeseBass | -11.5 | -11.5 | 0.79 | 0.79 | 0 / -1 / 0.97 | 0.33 drift |
| Bass | fmBass | -11.6 | -11.6 | 0.47 | 0.47 | 0 / 0 / 1.00 | 0.95 mod2 |
| Bass | rubberBass | -11.5 | -11.5 | 0.67 | 0.67 | 0 / 0 / 1.00 | 0.28 stretchEnv.output-filter.cutoff |
| Bass | pickedBass | -11.5 | -11.5 | 0.57 | 0.57 | 0 / 0 / 1.00 | 0.12 pick |
| Bass | wobbleBass | -11.5 | -11.5 | 0.49 | 0.49 | -6 / -1 / 0.85 | 0.46 sub |
| Acid | acidSaw | -11.5 | -11.5 | 0.65 | 0.65 | 0 / 0 / 1.00 | 0.83 filterEnv.output-filter2.cutoff |
| Acid | acidSquare | -11.5 | -11.5 | 0.66 | 0.66 | 0 / 0 / 1.00 | 1.00 amp |
| Acid | acidScream | -11.6 | -11.6 | 0.73 | 0.73 | 0 / 0 / 1.00 | 1.00 amp |
| Acid | acidSequence | -12.7 | -12.7 | 0.92 | 0.92 | -16 / 1 / 0.75 | 1.00 amp |
| Acid | acidLiquid | -11.5 | -11.5 | 0.55 | 0.55 | 14 / 0 / 0.99 | 0.45 square.output-squelch.input |
| Leads | lead | -11.6 | -11.4 | 0.78 | 0.70 | 6 / 0 / 0.92 | 0.17 vibratoAmp.output-square.pitch |
| Leads | vowelLead | -14.5 | -8.5 | 0.46 | 0.76 | 4 / 0 / 0.99 | 0.33 formant3 |
| Leads | whistleLead | -12.6 | -11.2 | 0.41 | 0.50 | 8 / 1 / 0.99 | 0.17 breath |
| Leads | superSawLead | -18.4 | -12.2 | 0.52 | 0.92 | 0 / 0 / 0.98 | 0.62 saw2 |
| Leads | foldLead | -12.3 | -10.6 | 0.29 | 0.30 | 0 / 0 / 1.00 | 0.49 foldLfo |
| Leads | hollowLead | -11.3 | -11.7 | 0.44 | 0.45 | 4 / 0 / 1.00 | 0.56 pulse |
| Pads | pad | -16.3 | -9.7 | 0.34 | 0.93 | 0 / -1 / 0.99 | 0.55 drift |
| Pads | stringEnsemble | -17.2 | -11.6 | 0.47 | 0.93 | 2 / 0 / 0.99 | 0.54 chorus2.output-outRight.input |
| Pads | glassPad | -15.5 | -8.5 | 0.28 | 0.93 | 4 / 0 / 1.00 | 0.23 tremoloLfo |
| Pads | choirPad | -16.6 | -9.2 | 0.36 | 0.92 | -8 / 0 / 0.97 | 0.27 breath |
| Pads | pulsePad | -17.1 | -10.9 | 0.27 | 0.92 | -2 / 0 / 1.00 | 0.88 ampEnv.output-ampRight.cv |
| Pads | sweepPad | -14.8 | -8.2 | 0.37 | 0.91 | -4 / -1 / 1.00 | 0.37 square |
| Pads | airPad | -15.2 | -10.1 | 0.34 | 0.92 | 2 / 0 / 0.97 | 0.33 band3 |
| Keys | electricPiano | -18.7 | -11.6 | 0.28 | 0.92 | 0 / 0 / 1.00 | 0.37 tine |
| Keys | drawbarOrgan | -19.0 | -10.7 | 0.29 | 0.91 | -2 / -1 / 0.99 | 0.36 bar513 |
| Keys | clavinet | -15.4 | -8.2 | 0.41 | 0.92 | 2 / 0 / 1.00 | 0.80 string |
| Keys | reedPiano | -16.1 | -9.9 | 0.24 | 0.92 | 0 / 0 / 1.00 | 0.36 tremoloLfo |
| Keys | houseOrgan | -15.6 | -9.2 | 0.29 | 0.92 | -2 / -1 / 1.00 | 0.38 low |
| Bells | fmBell | -15.1 | -8.1 | 0.29 | 0.86 | 0 / -1 / 1.00 | 0.75 hum |
| Bells | tubularBell | -15.4 | -8.1 | 0.34 | 0.93 | -30 / -2 / 0.92 | 0.15 hammer |
| Bells | glockenspiel | -18.9 | -12.3 | 0.31 | 0.91 | 0 / 1 / 1.00 | 0.70 overtone |
| Bells | gong | -16.1 | -10.1 | 0.35 | 0.92 | -68 / -1 / 0.66 | 0.48 mod2 |
| Bells | musicBox | -15.1 | -9.8 | 0.35 | 0.92 | 2 / 1 / 1.00 | 0.36 twin |
| Bells | kalimba | -21.4 | -12.9 | 0.31 | 0.91 | 0 / 0 / 1.00 | 0.39 overtone |
| Plucks | filterPluck | -18.9 | -13.3 | 0.30 | 0.92 | -16 / 0 / 1.00 | 0.90 square |
| Plucks | nylonPluck | -14.3 | -9.4 | 0.39 | 0.92 | 0 / 0 / 1.00 | 0.17 edge |
| Plucks | koto | -18.0 | -10.1 | 0.37 | 0.91 | 2 / 0 / 1.00 | 0.43 dampEnv |
| Plucks | pingPluck | -19.8 | -12.9 | 0.32 | 0.89 | 0 / 0 / 1.00 | 0.28 clickAmp.output-ping1.input |
| Plucks | trancePluck | -17.4 | -11.8 | 0.36 | 0.93 | -10 / 0 / 0.99 | 0.38 top.output-filterRight.input |
| Drums | percussion | -12.0 | -12.0 | 0.86 | 0.86 | 0 / -1 / 1.00 | 0.17 slap |
| Drums | kick | -11.5 | -11.5 | 0.60 | 0.60 | 0 / -2 / 1.00 | 0.12 click |
| Drums | snare | -15.1 | -15.1 | 0.92 | 0.92 | -2 / -1 / 0.65 | 0.54 shell2 |
| Drums | clap | -13.1 | -13.1 | 0.87 | 0.87 | 24 / -1 / 0.42 | 0.35 burstAmp |
| Drums | hiHat | -16.0 | -16.0 | 0.86 | 0.86 | 16 / 0 / 0.11 | 0.29 metal1 |
| Drums | cowbell | -13.5 | -13.5 | 0.92 | 0.92 | -2 / 0 / 1.00 | 0.35 cut.output-strikeAmp.input |
| Drums | cymbal | -11.5 | -11.5 | 0.54 | 0.54 | 20 / -1 / 0.06 | 0.22 metal2.output-ping.input |
| Arpeggios and Sequences | pulseArpeggio | -11.9 | -11.2 | 0.68 | 0.69 | -4 / 0 / 0.95 | 1.00 amp |
| Arpeggios and Sequences | bellArpeggio | -13.3 | -9.6 | 0.44 | 0.62 | -2 / 0 / 0.99 | 0.81 arp.gate-ampEnv.gate |
| Arpeggios and Sequences | sampleHoldSequence | -17.9 | -12.7 | 0.40 | 0.92 | -6 / -1 / 0.94 | 0.42 square |
| Arpeggios and Sequences | tranceGate | -17.6 | -12.6 | 0.45 | 0.93 | 0 / 0 / 0.94 | 0.58 accent |
| Arpeggios and Sequences | berlinSequence | -12.5 | -10.7 | 0.92 | 0.92 | -12 / 1 / 0.93 | 0.52 pulse |
| Arpeggios and Sequences | chordPulse | -15.8 | -11.3 | 0.53 | 0.92 | 4 / -1 / 0.99 | 0.66 arp.gate-filterEnv.gate |
| Dub and Effects | dubChord | -12.2 | -12.2 | 0.92 | 0.92 | -12 / -2 / 0.60 | 0.48 echo.output-reverb.input |
| Dub and Effects | siren | -11.5 | -11.5 | 0.56 | 0.56 | 120 / 0 / 0.62 | 0.38 wail.output-filter.cutoff |
| Dub and Effects | laserZap | -11.5 | -11.5 | 0.51 | 0.51 | -120 / 1 / 0.36 | 0.51 beam |
| Dub and Effects | echoBubbles | -11.5 | -11.5 | 0.56 | 0.56 | 62 / 2 / 0.79 | 1.00 amp |
| Dub and Effects | noiseRiser | -11.5 | -11.5 | 0.52 | 0.52 | 4 / 1 / 0.96 | 0.31 sweep |
| Dub and Effects | oceanWave | -11.5 | -11.5 | 0.63 | 0.63 | -98 / 2 / 0.39 | 0.32 sprayAmp.output-ampLeft.input |
| Drones | darkDrone | -11.5 | -11.5 | 0.65 | 0.65 | 0 / -1 / 1.00 | 0.51 drift2 |
| Drones | metalDrone | -11.5 | -11.5 | 0.41 | 0.41 | -108 / 0 / 0.99 | 0.97 root |
| Drones | fifthDrone | -11.6 | -11.6 | 0.69 | 0.69 | 0 / -1 / 1.00 | 0.13 octave |
| Drones | machineRoom | -11.8 | -11.8 | 0.92 | 0.92 | -2 / -1 / 0.67 | 0.76 steam |
| Drones | breathingDrone | -11.4 | -11.4 | 0.56 | 0.56 | 4 / 0 / 1.00 | 0.23 flutter |
