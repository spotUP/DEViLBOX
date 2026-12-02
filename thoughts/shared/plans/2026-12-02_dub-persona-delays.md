---
date: 2026-12-02
topic: dub persona delays
status: slice 1 committed
---

# Dub personas use the delays that fit reggae dub

Owner, 2026-12-02: "the tape echos works. we have a lot of delays we need to teach the dub
personas to use the ones fit for reggae dub perfectly we are just scratching the surface here".

## 1. Delay inventory (dub-bus echo engines)

Every engine sits behind `DubEchoEngine` (src/engine/dub/DubEchoEngine.ts). The bus owns the
dry path, the external feedback tap, the feedback HPF/LPF, the spring and the tape saturator.
Each adapter returns wet only and is trimmed to unity level (ECHO_ENGINE_TRIM_DB).

| Engine | DSP | Models | Character in the loop | Bus fit |
|---|---|---|---|---|
| `spaceEcho` | SpaceEchoEffect, Tone node graph | Roland RE-201, 3 heads, 12 modes, own spring | wow, per-repeat hiss and HF loss (tapeEchoRepeatsDegrade.test.ts) | in use; reference engine |
| `re201` | RE201 WASM | RE-201 with spring, 11 delay modes | tape loss, hiss floor, spring per mode; intensity divided by head count | Tubby; strongest tape engine |
| `anotherDelay` | AnotherDelay WASM | generic tape-ish delay with wow/flutter + reverb | wow/flutter, HPF/LPF in loop, no saturation; repeats stay clean | was Perry; character is "wobbly digital" more than worn tape |
| `reTapeEcho` | RETapeEcho WASM | Roland RE-150/RE-301 style tape echo, 6 modes | 8.73 dB loop EQ peak, dirt, wow/flutter; repeats drop ~40 dB/pass at bus intensity | longest head is 94 ms: the bus's 250-600 ms rates clamp to 94 ms. Wrong for dub throws (was Jammy, labelled "BBD" in the UI: it is not a BBD) |
| `tapeEcho2` | TapeEcho2 WASM | multi-head tape echo, 12 modes, motor law | fixed head-gap loss, treble shelf outside the loop | available; no persona |
| `tapeDelay` (new, slice 1) | TapeDelay.worklet.js (loop-wear Tape Echo) | one-head tape loop, wear inside the loop | low-pass, saturation curve, softening, hiss, wow, flutter per pass; safety loop pulls feedback when hot; delay changes are smoothed, so a rate throw bends pitch like a tape-speed change | the only engine with selectable wear from clean digital to failing tape; JS worklet, so its decay is measured offline in vitest |

Not dub-bus engines (master effects only): plain Tone delays, ping-pong (the bus has its own
SDE-3000 style ping-pong for Mad Professor), Buzz delays (never built).

Adapter cost for `tapeDelay`: TapeDelayEffect needed one thing, a `dry` option, because its dry
gain was fixed at 1. Wear profile = the six TAPE_ECHO_PRESETS, chosen by `echoMode` (the same
field TapeEcho2 already reads as its own mode, so no new DubBusSettings key):
1 Clean Digital, 2 Warm Tape, 3 Old Tape, 4 Damaged Tape (default, as echoMode defaults to 4),
5 Dub Echo, 6 Lo-Fi Cassette. Bus intensity -> worklet feedback 1:1, clamped at 0.95.

## 2. Reggae dub practice per engineer (sources)

- **King Tubby.** Small studio at 18 Dromilly Avenue, 4-track, MCI desk. Delay first from a
  spare tape machine with feedback; dedicated units (Space Echo, Echoplex) later. Echo thrown on
  isolated phrases and snare hits; front-panel controls moved live.
  https://daily.redbullmusicacademy.com/2018/08/the-roots-of-dub ,
  https://www.soundonsound.com/techniques/dub-mixing ,
  https://articles.boss.info/why-the-re-201-space-echo-remains-a-classic/ .
  UNCERTAIN: which tape machine he used for delay is not documented in these sources.
- **Lee "Scratch" Perry.** Black Ark: Teac 4-track, Grampian spring, Echoplex first, Space Echo
  later, Mu-Tron phaser. Drove the Space Echo for distortion, used it with the delay section off
  for its reverb on percussion.
  https://vintageking.com/blog/lee-perry/ ,
  https://www.soundonsound.com/people/lee-scratch-perry-daniel-boyle-recording-back-controls ,
  https://www.musicradar.com/news/pioneers-lee-scratch-perry .
  UNCERTAIN: which tracks used Echoplex vs Space Echo.
- **Scientist.** Tubby's protege, then Channel One (16-track). Style: "echo explosions and blasts
  of feedback".
  https://www.grammy.com/news/10-scientist-dub-reggae-productions-yellowman-sugar-minott-roots-radics-shaggy-khruangbin-lone-ranger ,
  https://en.wikipedia.org/wiki/Scientist_(musician) .
  UNCERTAIN: no source names his delay unit. The old code comment "Scientist used clean digital
  delays" has no source and is dropped.
- **Prince/King Jammy.** Learned at Tubby's; the Tubby routing is reconstructed from footage of
  Jammy mixing. https://exclaim.ca/music/article/king_jammy ,
  https://www.taylorfrancis.com/books/9781317044444/chapters/10.4324/9781315612638-26 .
  UNCERTAIN: his own 80s delay unit is not documented here.
- **Mad Professor.** Roland SDE-3000 digital delay since 1984, owns about six: "People talk about
  the Space Echo, but this is the deal." https://tapeop.com/interviews/144/mad-professor ,
  https://www.guitarworld.com/features/roland-sde-3000-digital-delay .

General practice used for the move design (same sources): throws on single hits, feedback pushed
until the loop runs away at section ends, rate swept by hand for pitch bends (tape speed), the
repeats filtered on the way round.

## 3. Design (defaults chosen here, not asked)

Smallest set that covers the practice: keep `re201` (Tubby's tape + spring), add `tapeDelay` with
wear profiles (tape echo from clean to destroyed, and the clean digital SDE-3000 repeat).
`anotherDelay`, `reTapeEcho`, `tapeEcho2` stay selectable but no persona uses them.

| Persona | Engine | Wear | Why |
|---|---|---|---|
| Tubby | `re201` mode 9 (unchanged) | - | tape + spring, live front-panel work |
| Scientist | `tapeDelay` | 5 Dub Echo | long dark repeats that compress and hold on: the feedback blasts |
| Perry | `tapeDelay` | 4 Damaged Tape | Space Echo driven into distortion, worn Black Ark tape |
| Jammy | `tapeDelay` | 2 Warm Tape | Tubby-lineage tape echo; fixes the 94 ms clamp of `reTapeEcho` (uncertain source) |
| Mad Professor | `tapeDelay` | 1 Clean Digital | SDE-3000 (cited); the bus ping-pong stays his stereo SDE move |

Move level (deterministic, no engine swap: a swap mutes the bus for 400 ms):
- `delayTimeThrow` per persona = the tape-speed pitch bend. Tubby short sharp dip (default);
  Perry deep slow dive and slow return; Scientist a throw UP to a long delay (pitch drop then
  rise); Mad Professor short digital jump; Jammy default.
- Rate presets keep the existing per-persona weights.

## 4. Status

Slice 1 (this commit): `dry` option on TapeDelayEffect; `TapeDelayAdapter` + factory + union +
measured trim; both engine pickers + wear picker; persona engines + wear; `delayTimeThrow`
overrides; tests (adapter decay measured on the real worklet, persona engine, move params).

Measured (dubTapeDelayEngine.test.ts, real worklet offline): wet level at intensity 0.3, Dub
Echo wear, pink noise = -1.9 dB, so trim +1.9 dB. Burst repeats at 300 ms, intensity 0.6, peak dB
per repeat: Clean Digital -2.0/-6.4/-10.8/-15.3/-19.7/-24.2; Warm Tape -8.0/-13.5/-18.4/-23.1;
Damaged Tape -19.8/-25.4/-30.4/-35.1; Dub Echo -12.0/-17.0/-21.7/-26.4. One trim for all wears:
Damaged Tape sits about 18 dB under Clean Digital on the first repeat (wear profile level, not
trimmed per wear; check by ear).

Per-wear trim (slice 4, done 2026-12-02): `TAPE_DELAY_WEAR_TRIM_DB` on top of the engine trim,
Dub Echo = 0 (so the unity measure above holds), set in the constructor and on `setMode`. Matched on
first-repeat RMS (30 ms burst, 300 ms, intensity 0.6), untrimmed -> trimmed: Clean Digital -15.5
(trim -5.1), Warm Tape -18.8 (-1.8), Old Tape -20.5 (+0.1), Damaged Tape -26.8 (+6.2), Dub Echo
-20.6 (0), Lo-Fi Cassette -21.6 (+1.0); all now within 1 dB of -20.6 (asserted). Peak spread stays
wider (the dark wears lose the transient): matched on RMS as the loudness proxy. Saturating wears
are level-dependent, so the match holds for this input level only; check by ear.

Remaining slices:
1. Section-aware runaway: at a section end, raise `echoIntensity` towards the loop limit for one
   bar and pull it back (needs a bus method with its own transient, like throwEchoTime).
2. Slapback for vocals/toasts: an 80-120 ms rate preset move (delayPresetDoubler is 25 ms, a
   doubler, not slapback).
3. Scientist `paramOverrides.echoBuildUp.feedback` is read by nothing (echoBuildUp reads
   buildSec/muteSec only): wire it or drop it.
4. Live check of the new engine level against `measure_dub_bus_stages` (trims here are offline).
5. Perry spring-without-delay (Space Echo reverb on percussion) as a move.
