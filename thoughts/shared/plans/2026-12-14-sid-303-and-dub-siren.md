---
date: 2026-12-14
topic: SID 303 instrument and SID dub siren
status: part A built and measured; part B open (see section 8)
---

# SID 303 and SID dub siren

## 1. Decision: a patch compiler, not a new player

The SID 303 is a pure TypeScript *patch compiler* (`src/lib/gtultra/sid303.ts`). It turns eight 303 knob
values into ordinary GoatTracker Ultra data: four instruments plus wave, pulse, filter and speed table
rows. The vendored GoatTracker playroutine (`gtultra-wasm/src`, unchanged, no rebuild) plays them, so:

- playback is the vendored C code in WASM, nothing new in TypeScript touches audio;
- the sound is real SID register writes through the reSID emulation;
- a song using it saves as .sng and exports to .sid/.prg like any other GoatTracker song, with no
  special case in any exporter.

Entry points: `compileSid303(cfg, model, voiceMask)` (pure, tested), `installSid303(firstSlot, cfg, voice)`
(writes through the existing `createGoatTrackerAdapter`, which gained an optional slot argument),
`sid303Step(firstSlot, speedPtr, {accent, slide, nextSlides})` (which instrument/command a sequencer
step needs). UI: `src/components/gtultra/Sid303Panel.tsx`, tab "SID 303" in the GoatTracker instrument
editor (`GTUltraControls.tsx`).

## 2. Register mapping per 303 parameter

| 303 parameter | SID register(s) | How |
|---|---|---|
| Waveform saw / square | $D404 control (0x21 / 0x41), $D402-3 pulse width | `firstwave`; square adds a pulse program holding 50 percent width |
| Cutoff | $D416 (cutoff high byte) | base = 314 Hz x (2394/314)^cutoff, shifted by the chip calibration, through `hzToCutoffRegister(hz, model)` |
| Resonance | $D417 high nibble | round(resonance x 15); low nibble routes the chosen voice into the filter |
| Filter mode | $D418 bits 4-6 | low pass (filter table row 0x90) |
| Envelope modulation | $D416 per frame | peak = base x 2^(envMod x envOctaves); filter program sets the peak on the note frame, then steps down |
| Decay | $D416 per frame | exponential fall, time to 10 percent of the octave offset = 100 ms x 10^decay; run-length coded modulation rows, at most 40 rows |
| Accent | $D405 AD, $D406 SR, $D416 | see section 4 |
| Slide time | $D400-1 frequency per frame | tone portamento command 3 with a speed table entry, see section 4 |
| Gate length | $D404 gate bit | wave program: hold 1..15 frames, then waveform without gate. Slid-from notes use a "held" instrument with no wave program |

Four instruments from slot N: N normal, N+1 accent, N+2 normal held, N+3 accent held. All use gate
timer 0x40 (no hard restart, no automatic gate-off) so a slide stays legato and the wave program owns
the gate.

## 3. Update rate

One register update per player frame: 50 Hz PAL at GoatTracker speed multiplier 1. The filter envelope
is therefore a 20 ms staircase on an 8-bit cutoff. `compileSid303` takes `fps`, so a multispeed song
(multiplier 2-4, 100-200 Hz) gets a finer staircase; `installSid303` does not pass the song multiplier
yet (open gap).

## 4. Accent and slide

Accent (instrument N+1 / N+3):
- louder: the SID envelope always attacks to level 15. Sustain is lowered to 15 - round(accent x 7) for
  all four instruments; normal notes use decay 0 (6 ms, drop to sustain at once), accented notes decay 9
  (750 ms), so they start up to 5.5 dB hotter and settle to the same level;
- filter boost: peak raised by `accent` octaves on top of envelope modulation;
- shorter decay: accent filter decay is fixed at 100 ms, independent of the Decay knob (as on the 303).

Slide: the note that is slid *to* carries command 3 (tone portamento) with a speed table pointer; the
note before it uses a held instrument so its gate stays open. Speed = one octave at C-2..C-3 in
(2 + 160 x slideTime) ms, rounded to whole frames. GoatTracker portamento is constant frequency units
per frame, so the time scales with interval and register.

## 5. 6581 / 8580 calibration

`hzToCutoffRegister` maps Hz to the 8-bit cutoff per chip model, from measured resonance-peak
frequencies of the emulation: 8580 near linear (register 8 = 368 Hz, 240 = 11020 Hz); 6581 flat at about
330 Hz below register 56, then steep. `SID303_CALIBRATION` (per model): baseOctaves -1.5, envOctaves 6
for both, fitted on the 8580 against DB303 brightness and re-checked on the 6581. Real 6581 chips vary
a lot from chip to chip; the table matches the emulation, not a particular chip.

## 6. Measured match against DB303

Same sequence on both (C-2 held 1.4 s; C-2 accented; C-2 then slide to C-3), DB303 worklet rendered
offline at 48 kHz, GoatTracker WASM at 44.1 kHz, 40 Hz high-pass, amplitude-weighted spectral centroid of
a 2048 window. Knobs at 0.5 unless noted, slide time 0.16.

Centroid Hz at 0 / 40 / 80 / 160 / 320 / 640 / 1000 ms, normal note:

| Case | DB303 | 8580 | 6581 |
|---|---|---|---|
| default | 845/692/580/439/308/224/198 | 938/746/618/479/359/362/356 | 1862/824/656/475/359/333/333 |
| envMod 1, decay 0.2 | 923/390/242/164/137/134/135 | 2368/1123/599/406/359/362/356 | 2304/1507/807/408/331/333/333 |
| cutoff 0.2, envMod 0.8, accent 1 | 739/565/444/308/193/126/111 | 1399/867/619/417/379/379/373 | 1937/1079/737/443/356/357/355 |

Accent level, accented minus normal RMS, first 120 ms (and 300-600 ms):

| Case | DB303 | 8580 | 6581 |
|---|---|---|---|
| accent 0.5 | +1.3 dB (-1.4) | +1.0 (0.0) | +1.0 (0.0) |
| accent 0.5, envMod 1 | +2.4 (0.0) | +1.0 (0.0) | +1.0 (0.0) |
| accent 1 | +3.5 (-3.0) | +3.5 (0.0) | +2.8 (0.0) |

Slide, 10 to 90 percent of the octave: slide time 0.16: DB303 25 ms, SID one frame (20 ms step);
slide time 0.5: DB303 64 ms, SID 58 ms (both chips).

Reading: with default knobs the first 160 ms of the sweep is within 10 percent of DB303 on the 8580.
The 6581 reads far brighter in the first 20 ms (1862 Hz at 0 ms, attack transient), then tracks the 8580.

## 7. What cannot be matched, and why

- **Rest brightness floor.** The SID low pass is 12 dB/octave with a weak resonance peak (5-6 dB at
  resonance 15, measured). Its darkest centroid on a C-2 saw is 330-380 Hz; DB303 goes down to 110-200 Hz.
  The bottom of the Cutoff knob and the tail of long decays are therefore flat on the SID.
- **Resonance.** No self-oscillation, no 303 squelch at high resonance; the high envelope-modulation
  case overshoots in brightness (2368 against 923 Hz at 0 ms) because DB303's own resonance pulls its
  centroid down. Not corrected.
- **Accent tail.** DB303 accented notes end 1.4-3 dB *below* normal notes; the SID version ends level.
- **Accent accumulation** (consecutive accents building up) is not modelled: tables have no memory
  between notes.
- **Slide shape.** Constant-rate, 20 ms resolution, against the 303 RC curve. In the test song the SID
  slide began about 440 ms where the row was expected at 360 ms; GoatTracker starts portamento one tick
  after the note, the remaining difference is unexplained (possibly row length in the test song). Unverified.
- **One filter per chip.** One SID 303 voice per chip at a time; other voices routed into the filter
  would share its sweep. The panel picks the channel.
- **Knob values are session memory.** The song stores the compiled tables, not the knob positions; after
  a reload the instruments play the same but the panel opens on defaults.
- **Table space.** Each normal/accent pair uses up to 2 x 42 filter rows of 255; the filter program is
  capped at 40 sweep rows, so very long decays are coarser.

## 8. SID dub siren (part B): state and voice rule

Already in the tree before this work: `src/engine/dub/SIDDubSynths.ts`, selected by `DubBus` whenever
SID mode is on (`enableSIDMode`, switched on when a SID file loads); contract tests in
`src/engine/dub/__tests__/SIDDubSynths.contract.test.ts` (run 2026-12-14, pass).

**Voice rule:** the siren never takes a voice from the song. It runs on its own second SID chip
instance (a separate GTUltra engine, 6581): channel 1 siren, channel 2 bass, channel 3 one-shots, mixed
into the dub bus. The song keeps all three of its voices. Consequence: the result is not a single-chip
SID tune and the siren is not part of a .sid export.

Open for part B (not built in this pass):
- the existing SID siren has eight fixed presets and sweeps pitch from a JavaScript `setInterval`
  timer; it does not mirror the Tone DubSiren parameters (sweep shapes, LFO rate/depth/shape);
- move the sweep into GoatTracker tables (same compiler approach as the SID 303) so timing is
  frame-exact and not a timer in TypeScript;
- no listening or level comparison against the Tone DubSiren was made.

## 9. Follow-ups

- Swap `Sid303Panel` for the DB303 panel through its adapter once that refactor lands.
- Pass the song speed multiplier to `compileSid303` (finer filter steps on multispeed songs).
- Persist knob values with the song.
- A sequencer helper that writes an acid line with `sid303Step` (today the user picks the four
  instruments and command 3 by hand in the pattern).
