---
date: 2026-12-14
topic: LMan (Markus Klein) SID tunes - 303 bass and drum programs, GT Ultra-ready tables for 1:1 replication
status: complete (traced instruments listed below; see Open questions for gaps)
---

# LMan SID study: 303 bass and drums, for 1:1 replication in SID 303 / GT Ultra

Goal (owner priority change 2026-12-14): replicate LMan's instruments exactly. Every table below
comes from the golden register log, frame by frame. Nothing here is guessed unless marked
UNVERIFIED.

## Sources

HVSC, `MUSICIANS/L/LMan/` (author Markus Klein (LMan)). All five are PAL and 8580
(PSID flags $0024: clock bits 01 = PAL, model bits 10 = 8580).

| File | Type | Player rate | Role in this study |
|------|------|-------------|--------------------|
| `Age_We_Aceeed_SCC_Extended.sid` | PSID, CIA | 4914 cycles = 200.5 Hz (4x speed), 5 ms per frame | Main 303 source; all drums are SID synthesis |
| `Amazing_Discoveries.sid` | RSID | 19656 cycles = 50 Hz, 20 ms per frame | Bass and hats on V1; kick/snare are digi on V3 |
| `Deep_Kiss_SCC_Extended.sid` | RSID | 50 Hz | Bass and hats on V1; digi on V3 |
| `Hazy_Shack.sid` (the requested "Hazy Snack") | RSID | 50 Hz | PWM ring bass on V2; digi on V3 |
| `Mos_Techno_Logy.sid` | RSID | 50 Hz | Hats on V1/V2; digi kick on V3 with filter sweep |

Not downloaded (same directory, not approved): `Mos_Techno_Logy_SCC_Extended.sid`, `808_Love.sid`,
`Age_We_Aceeed.sid`, `Deep_Kiss.sid`. `808_Love.sid` is the obvious next source for 808 drums.

## Method

- JSIDPlay2 TeaVM wasm (`public/deepsid/jsidplay2-004.wasm`), headless in node, 6000 play calls per
  tune, subtune 0. Scratch copy of `tools/sid-golden.ts` (scratchpad only; nothing added to the repo).
- Log = register writes that change a value, keyed by play-call index ("frame").
- RSID tunes: V3 plays a digi ($D40F written ~100-127 times and $D412 ~468 times per frame). V3 is
  excluded from the analysis; their kick/snare/clap are samples, not SID programs.
- Per voice: every gate-on (gate bit 0 to 1) starts an event. Event signature = AD, SR, the control
  byte sequence. Tables show the state at the end of each frame. Frame 0 = the frame with the
  gate-on write.
- Cutoff below = the value of $D416 (cutoff high byte). In every tune $D415 & 7 stays 0, so the
  8-bit value is the whole cutoff and enters GT Ultra filter tables 1:1.
- Note names: PAL frequency table, C-0 = GT note 0. "Abs $xx" = GT absolute-note byte ($80 + note).
- 8580 Hz for cutoff values (from the CUTOFF_CURVE in sid303.ts, interpolated): 4 ~ 230 Hz,
  8 = 368, 10 ~ 450, 16 = 648, 18 ~ 740, 24 = 1020, 32 = 1433, 48 ~ 2420.

## Global findings (apply to all LMan instruments)

1. **Pre-gate frame.** Every instrument on every voice starts with control $01 (gate on, no
   waveform) on frame 0, and the real waveform on frame 1. AD and SR are written on frame 0, in the
   same call, before the $01 write. The envelope therefore runs one frame (5 ms at 200 Hz, 20 ms at
   50 Hz) before any audio. There is NO hard-restart ADSR ($0F00) in Age We Aceeed; the voice is
   simply gated off well before the next note (8 frames in Age).
2. **Shared filter, per-frame routing.** One filter program at a time. Hats on the bass voice bypass
   the filter by switching $D417 routing for exactly the hat frames (Amazing, Deep Kiss: $D417 = $04
   during the hat, $F5 / $55 for the bass frames). In Age the bass voice (V1) and the stab voice (V2)
   are filtered ($D417 = $F3 / $83 / $03), drums on V3 are not.
3. **Filter mode is always LP** with volume 15 ($D418 = $1F), except short BP/HP passages in
   Amazing Discoveries ($2F, $6F).
4. **Resonance:** 303 accents use resonance 15 ($F3); the kick program drops to 0 for two frames
   then 8 ($03 then $83).
5. **Filter envelopes are linear ramps in register units**, not exponential, and they end at the
   base cutoff before or at gate-off.
6. **Kick and bass share V1 in Age**; the kick is one instrument whose wave table ends on the
   bass saw.

## Per-song findings

### Age We Aceeed (SCC Extended) - the 303 reference

Timing: 24 frames per row step at 200 Hz = 120 ms per 16th = 125 BPM. Gate on frames 0-15 (16
frames incl. the pre-gate frame; waveform audible frames 1-15 = 75 ms), gate off frames 16-23
(40 ms). Gate-on share of a step: 16/24 = 67 %. No slides or portamento were seen in the 6000
traced frames (30 s).

Voice use: V1 = 303 bass + kick (filtered). V2 = saw stab, AD $3F SR $F8, triangle $11 for 1
frame then $20 (saw, gate off) - a 5 ms gate pluck at A-3, filtered with the bass. V3 = hats
(unfiltered).

V1 303 patches (all: waveform $21 saw, PW $800 constant and unused, gate pattern as above):

| Patch | AD | SR | Count | Cutoff table (frames from gate-on, 200 Hz) | Res/route |
|-------|----|----|-------|--------------------------------------------|-----------|
| N normal | $12 | $29 | 39 | flat at base (4) for the whole step in the first 90 % of the song. Late section: 37 x2, then -1 every 3 frames (36,35,...,31) | $F3 |
| A1 accent | $19 | $90 | 68 | f1-2: 10, f3-4: 9, then 8,7,6,5 for 3 frames each, base 4 from f17 | $F3 or $83 |
| A2 accent | $19 | $80 | 32 | f1-2: 18, then -1 per frame (17,16,15,14,13,13,12,11,10,9,9,8,7,6,5), base 5 from f17 | $F3 or $83 |
| A3 accent | $18 | $80 | 37 | f1-2: 32, then -2 per frame with an occasional -1 (30,28,26,24,22,21,19,17,15,13,12,10,8,6,4,3), base 3 from f17. Late section: 48 x2 then 46,44,42,41,39,37,36,34,32,31,29,27,26,24,22,21 (base 21) | $F3 or $83 |

Reading the table:
- Peak minus base = +6 (A1), +13 (A2), +29 (A3), +27 (A3 late). Decay always reaches base at
  frame 17 = 85 ms, i.e. one frame after gate-off. The decay is a straight line in cutoff units.
- The base cutoff itself is automated across the song (4, 5, 3, 10, 21, 31), a slow "cutoff knob"
  sweep. Envelope depth stays roughly constant while the base rises.
- Normal notes have NO filter envelope while the base is low; they are quieter through sustain
  ($29: sustain 2) rather than darker through filter.
- Accent loudness comes from ADSR: A1 attack 1 (8 ms), decay 9 (750 ms), sustain 9, release 0.
  Normal: attack 1, decay 2 (48 ms), sustain 2, release 9 (750 ms, cut by the next pre-gate).

GT Ultra tables for the Age 303 patches (multispeed 4, so one table row step = 5 ms):

```
Instrument      AD   SR   Gatetimer  HR ADSR      1st wave
N  (normal)     12   29   see note   none (note)  01
A1 (accent)     19   90   see note   none         01
A2 (accent)     19   80   see note   none         01
A3 (accent)     18   80   see note   none         01

Wave table (all four patches)
  21 00      saw, relative note +0, then stop (FF 00)

Pulse table: none (PW $800 never changes; saw ignores PW)

Filter table A1           Filter table A2           Filter table A3 (early)
  90 F3   LP, res F, V1+V2  90 F3                     90 F3
  00 0A   cutoff 10         00 12   cutoff 18         00 20   cutoff 32
  01 00   hold 1 more frame 01 00   hold 1            01 00   hold 1
  02 FF   -1 x2 -> 9        0F FF   -1 x15 -> 5       0F FE   -2 x15 -> about 2
  ...  see note
Filter table N: 90 F3 / 00 <base> / FF 00 (no envelope)
```

Notes on the Age tables:
- A1 decay is -1 per 3 frames: in GT use `0x0F 0xFF` with a slower table speed or write it as
  explicit `00 xx` set-cutoff rows (9,9,8,8,8,7,7,7,...). Explicit rows are exact.
- A3 decay is -1.8 per frame on average (16 steps, 29 units). Exact: explicit `00 xx` rows with the
  values in the table above.
- The base cutoff is a song-level automation; the filter table must start from the current base,
  i.e. the envelope is "base + offset". GT filter tables set an absolute cutoff, so each base value
  needs its own table, or the base must be applied by a pattern command. **GT Ultra cannot express
  "envelope relative to the current base" in one table.** SID 303 can: peak = base + depth.
- Gate length: GT gatetimer is the number of frames before the NEXT note where gate goes off. Here
  the gate goes off 8 frames (at 4x) before the next note. Set gatetimer 8 (at multispeed 4) with
  HR ADSR disabled; if GT forces HR ADSR during gatetimer, set HR ADSR = the instrument's own AD/SR
  (no $0F00). UNVERIFIED whether GT Ultra writes HR ADSR when gatetimer bit 6 is set.

V1 kick program (AD $1F SR $F0, 45 events; replaces the 303 note on that step):

| Frame | Control | Freq | Note | Cutoff | $D417 |
|-------|---------|------|------|--------|-------|
| 0 | 01 | (previous) | - | base | F3 |
| 1 | 89 (noise+test+gate) | $FD2E | A#7 | 32 | 03 (res 0) |
| 2 | 81 noise | $FD2E | A#7 | 32 | 03 |
| 3 | 41 pulse (PW $800) | $0EA3 | A-3 | 18 | 83 (res 8) |
| 4 | - | $0A57 | D#3 | 18 | 83 |
| 5 | - | $0837 | B-2 | 16 | 83 |
| 6 | - | $0685 | G-2 | 15 | 83 |
| 7 | - | $052C | D#2 | 14 | 83 |
| 8 | - | $045A | C-2 | 13 | 83 |
| 9 | - | $03A9 | A-1 | 12 | 83 |
| 10 | - | $0313 | F#1 | 11 | 83 |
| 11 | - | $02BD | E-1 | 10 | 83 |
| 12 | 21 saw | $03A9 | A-1 | 9 | 83 |
| 13-15 | - | $03A9 | A-1 | 8,7,6 | 83 |
| 16 | 00 gate off | | | 5 | 83 |
| 17-20 | | | | 4,3,2,2 | 83 |
| 21-23 | | | | 4,6,8 (next program) | |

Pitch drop A-3 to E-1 in 8 frames (220 Hz to 41 Hz in 40 ms): -6,-4,-4,-4,-3,-3,-3,-2 semitones.
Envelope: attack 1 (8 ms), decay F (24 s), sustain F, release 0 - full level while gated.

GT Ultra kick:
```
Instrument  AD 1F  SR F0  1st wave 01  gatetimer as 303
Wave table           Filter table
  89 DE  (abs A#7)     90 03   LP, res 0, V1+V2
  81 DE                00 20   cutoff 32
  41 AD  (abs A-3)     01 00   hold
  41 A7  (abs D#3)     90 83   res 8
  41 A3  (abs B-2)     00 12   cutoff 18
  41 9F  (abs G-2)     01 00   hold
  41 9B  (abs D#2)     0E FF   -1 x14 -> 4, then rows 00 03, 00 02
  41 98  (abs C-2)
  41 95  (abs A-1)
  41 92  (abs F#1)
  41 90  (abs E-1)
  21 95  (abs A-1)  UNVERIFIED: whether this is absolute A-1 or the row note
  FF 00
Pulse table: 88 00 (PW $800), FF 00
```

V3 hats (unfiltered: V3 routing bit is 0 in $F3/$83/$03):

| Hat | AD | SR | Frames (200 Hz) | Count |
|-----|----|----|-----------------|-------|
| H1 soft open hat | $D1 | $1F | f0 01; f1 81 noise at $C4E0 (F#7); gate on to f12; f13 80 | 32 |
| H2 tick | $00 | $50 | f0 01; f1 51 (pulse+test+gate) at $1F04 (A#4); f2 81 noise $FD2E (A#7); f3 80 off; f4 00 | 13 |
| H3 tick, quieter | $00 | $20 | same as H2 | 13 |
| H4 ghost | $A1 | $10 | f0 01; f1 81 noise $C4E0; f4 00 off (3 frames = 15 ms) | 13 |

H1 attack D (1 s rate) gated for 60 ms: the hat swells to about 6 % - a very soft shaker.
H2/H3: the test-bit frame resets the noise LFSR, so every hit starts identically (no random
variation). Release 0 = about 6 ms tail.

GT Ultra hats:
```
H1: AD D1 SR 1F  wave: 81 DA (abs F#7), FF 00   gate 12 frames at 4x
H2: AD 00 SR 50  wave: 51 A2 (abs A#4), 81 DE (abs A#7), 80 DE, 00 00?, FF 00
H3: AD 00 SR 20  same wave table as H2
H4: AD A1 SR 10  wave: 81 DA, FF 00   gate 3 frames at 4x
```
H2 waveform $80 (noise, gate off) is written by the wave table in the log. GT Ultra controls the
gate from the gatetimer, so "gate off at frame 3" needs gatetimer/note-off timing; a wave value
with gate bit 0 is masked by GT's gate handling. UNVERIFIED whether GT Ultra lets the wave table
clear the gate.

### Amazing Discoveries (50 Hz)

V1 multiplexes hat and bass in one instrument program; V2 mostly hats. V3 digi kick/snare.

Bass B1 (AD $25 SR $42, 57 events):

| Frame | Control | Note | Cutoff | $D417 |
|-------|---------|------|--------|-------|
| 0 | 01 | - | 2 | F5 |
| 1 | 21 saw | A#2 | 26 | F5 (res 15, V1+V3) |
| 2 | - | | 26 | F5 |
| 3 | - | | 20 | F5 |
| 4 | 00 off | | 15 | F5 |
| 5 | - | | 10 | F5 |
| 6 | 01 (next) | | 5 | F5 |

Decay 26 to 5 in 4 frames (-5/-6 per frame, 80 ms), gate 3 frames (60 ms), release 2.

Hat + bass combo (AD $20 SR $22, 181 events):
f1 81 noise A#7 with $D417 = $04 (V1 not filtered), cutoff 96 (digi kick's filter); f2 10
(triangle, gate off) at A#3; f3-6 cutoff 16; f7 21 saw at A#2, $D417 = $55 (res 5, V1+V3),
cutoff 8,8,6,5; f10 20 gate off. Bass here: cutoff 8 then -1 per frame, res 5.

V2 hat (AD $20 SR $12, 241 events): f1 81 noise A#7, f2 00 off. 20 ms noise, release 2.

### Deep Kiss (SCC Extended) (50 Hz)

Bass (V1, AD $21 SR $32, 54 events): f0 01 at F-1; f1 21 saw, note +7 (C-2: wave-table
arpeggio row); f2 00 gate off. Cutoff 11, 10, 10, 8, 7 (-1 per frame), $D417 = $F5 (res 15).
One-frame gate (20 ms), release 2 (48 ms). Then the hat on the same voice:
f4 01, f5 81 noise A#7 with $D417 = $04 (unfiltered), PW $F00, f7 60 (saw+pulse, gate off) at
D#5, f10 00. Program AD $22 SR $23 is the same hat-bass loop.

V2 (AD $E2 SR $5C): $15 triangle+ring+gate with a fast arpeggio (F#2,A-2,C-3,A-2,F#2,D-2,A-1,D-1)
at cutoff 128 falling 1 per frame, $D417 = $24 then $C5. Pad/arp, not a drum.

### Hazy Shack (50 Hz)

$D417 is mostly $24: only the V3 digi is filtered (res 2). Bass and hats are unfiltered.
- V2 PWM ring bass (AD $22 SR $22): f1 41 pulse at F-2, f2 15 (tri+ring+gate), PW from $00A
  rising +$0A per frame ($00A,$014,$01E,...,$05A). Ring partner is V1.
- V1 (AD $20 SR $02): f1 81 noise A#7 (1 frame), f2 10 triangle at D-3, gate off, release 2.
  Noise-click + triangle tail, used as a tom/perc. PW sweeps +$70 per frame from $AA0 (unused by
  triangle).

### Mos Techno Logy (50 Hz)

V1 and V2 carry hats; kick is digi on V3 with a filter sweep ($D417 = $04: only V3 filtered).
- Hat (AD $21 SR $53, 111 events): f1 81 noise A#7, f2 80 gate off. Release 3 (72 ms) gives the
  tail. Unfiltered.
- Silent reset program (AD $21 SR $10): f1 89, f2 88 (test bit held, gate off) at F-4 - LFSR reset
  only, no audible note.
- Digi kick filter sweep (cutoff on V3 digi): 65, 65, 61, 58, 55, then jump to 20, 20, 19, 18 per
  20 ms frame.

## SID 303 targets (compare with src/lib/gtultra/sid303.ts; source not edited)

1. **Filter decay time and shape.** Ours: exponential to 10 % in `decayMs = 100*10^decay`
   (default decay .3 = about 200 ms; accent 100 ms). LMan: a straight line in cutoff-register units
   that reaches the base after 80-85 ms on every accent (Age 17 frames at 200 Hz; Amazing 4 frames
   at 50 Hz). Target: linear ramp in register units; default decay = 85 ms; ramp ends at gate-off.
2. **Envelope depth in register units, added to base.** Ours: peak = base * 2^(envMod*6). LMan:
   peak = base + 6 / +13 / +29 register units (A1/A2/A3), held 2 frames (10 ms) at peak before the
   ramp. Target: envMod 0..1 maps to +0..+32 units on the cutoff high byte; 2-frame peak hold at
   200 Hz (1 frame at 50 Hz).
3. **Normal notes get no filter envelope.** Ours applies envMod to all notes. LMan: normal notes
   sit at base (Age, first 90 % of the song). Target: filter envelope only on accent, or a
   normal-note depth of 0 by default.
4. **ADSR.** Ours: AD $00 / $09, SR from accent (default $A1). LMan: accent AD $19 SR $90 (or $80,
   $18/$80), normal AD $12 SR $29. Target: attack 1 always; accent decay 9 sustain 9 release 0;
   normal decay 2 sustain 2 release 9. Accent = louder (sustain 9 versus 2), not only brighter.
5. **Gate and restart.** Ours: gatetimer $02 hard restart, gateFrames = round(1+gateLength*14)
   (default 4). LMan: no $0F00 hard restart. Frame 0 writes AD, SR, then control $01; waveform on
   frame 1; gate off at 67 % of the step (16 of 24 frames). Target: first-wave $01 pre-gate frame,
   no HR ADSR, gate length as a fraction of the step with default 0.67.
6. **Resonance and mode.** LMan uses resonance 15, LP, volume 15 on 8580 ($D417 = $F3,
   $D418 = $1F). Ours default resonance .7 = 14. Target: default resonance 15 on 8580.
7. **Base cutoff range.** LMan's base sits at 3-5 (about 200-260 Hz on 8580) for most of the
   track and is swept up to 31 late. Ours default cutoff .5 gives about 314*(7.62^.5)/2.83 = 307 Hz
   (about register 6). Target: default base register 4-5 and a cutoff knob that maps linearly to
   register units 0-64.
8. **Waveform.** Saw $21 only, PW untouched. Our pulse option ($41, PW $800) has no LMan
   equivalent here.
9. **Slides.** None traced in any of the five tunes (Age: 30 s, no frequency change inside a step;
   Deep Kiss uses a wave-table arpeggio, not a slide). No target; keep ours.

## SID 808/909 drum targets

1. **Kick (Age V1, SID synthesis):** noise+test click 1 frame ($89 at A#7), noise 1 frame ($81),
   then pulse $41 PW $800 with a stepped absolute pitch drop A-3 to E-1 in 8 frames (5 ms each:
   -6,-4,-4,-4,-3,-3,-3,-2 semitones), then saw $21 at the bass note. AD $1F SR $F0. Filter LP:
   cutoff 32 with res 0 for the click, then cutoff 18 with res 8 falling 1 per frame. The kick
   shares the bass voice and its filter. At 50 Hz this drop is 2 frames; it needs 4x speed or a
   faster table tick to sound the same.
2. **Hats (all songs):** noise $81 at A#7 or F#7, gated 1-3 frames, release 0-3, unfiltered. Use the
   test-bit frame ($51 or $89) first for a repeatable attack. Soft swell hat: AD $D1 SR $1F,
   12 frames at 200 Hz.
3. **Per-frame routing:** when a hat shares the filtered bass voice, switch $D417 to remove that
   voice for the hat frames only, then restore it.
4. **Snare, clap, toms:** in the four RSIDs these are digi samples on V3; no SID program exists to
   copy. The digi kick filter sweep (Mos: 65 to 55 over 4 frames then 20) is the only filter data.
5. **Tom/perc (Hazy V1):** noise 1 frame at A#7, then triangle $10 gate off at the note, release 2.

## What GT Ultra cannot express directly

- A filter envelope relative to a moving base cutoff (needs one filter table per base, or a
  pattern-level cutoff command).
- Non-integer ramps (A3 -1.8 per frame); use explicit set-cutoff rows.
- Gate off inside the wave table (H2 $80 at frame 3) - UNVERIFIED; may need gatetimer.
- Per-frame $D417 routing changes for a hat on the bass voice: the filter table can set routing,
  but only one filter program runs; hat and bass on the same voice need one combined filter table.
- The Age 200 Hz rate: GT multispeed 4 is required, else every table is 4x slower.

## Open questions

- Kick frame 12 freq $03A9 (A-1): absolute or the step's note? Only the first event was read.
- Whether the Age 303 has slides past frame 6000 (30 s traced).
- 808/909 snare and clap programs: not in these five tunes as SID synthesis. `808_Love.sid` in the
  same HVSC directory is the obvious next source (needs owner approval to download).
- GT Ultra handling of first-wave $01 and HR ADSR with gatetimer: check the player source.

## 808_Love and LMan digis

Added 2026-12-14 (agent adce31af). Source for the first part: HVSC `MUSICIANS/L/LMan/808_Love.sid`. This is a PSID v2 file: load address $1000, init $1003, 1 song, PAL, 8580, "2015 MultiStyle Labs". It was fetched once through the app's HVSC proxy. The golden capture uses the same JSIDPlay2 wasm method as above, with 6000 play calls.

### 808_Love: play rate and digi check

- Play rate is a CIA timer period of 4914 cycles, which gives **200.5 Hz (4x speed)**. In every table below, one row is one play call (5 ms). Four rows make one 50 Hz frame.
- **808_Love has no digis.** Every drum is SID synthesis. The evidence:
  - $D418 has 98 writes in 6000 calls.
  - There is no NMI timer, and a PSID file cannot use one.
  - V3 frequency is written once per call (5494 writes) by the play routine, not as a sample stream.
- $D418 values seen: $2F (44), $1F (34), $4F (13), $0F (7).
- Pregate: as in the other tunes, each note starts with 4 calls of $01 (gate, no waveform). That is one 50 Hz frame, which matches the global finding.
- Waveform starts on call 4.
- Frequencies are raw 16-bit values. The note name is the nearest PAL note, with C-0 as GT note 0.
- "cut" is the 11-bit cutoff, ($D416<<3)|($D415&7).

### 808_Love drum instruments (SID synthesis; role names are inferred, UNVERIFIED by ear)

**Kick: V1, AD=$34, SR=$DB (42 hits, one every 128 calls)**

Behaviour:
- Gate is held for 33 calls.
- Filter routing $D417=$01: V1 is filtered, resonance 0.
- $D418=$1F: low pass, volume 15.
- Cutoff is $300, constant during the hit.

| Call | Control | Freq | Note |
|---|---|---|---|
| 0-3 | $01 | $0342 | G-1 (pregate) |
| 4 | $11 | $0CAE | |
| 5 | $11 | $0A38 | |
| 6 | $11 | $08C8 | |
| 7 | $11 | $0758 | |
| 8 | $11 | $05E8 | |
| 9 | $11 | $0478 | |
| 10 | $11 | $0308 | |
| 11+ | $11 | $0342 | G-1, holds |

- The frequency falls linearly by $0170 per call for 7 calls, from about 190 Hz to about 45 Hz. It then settles on the note.
- This is a triangle pitch-drop kick.
- GT Ultra mapping:
  - Wave table: $01 for 1 frame, then $11.
  - Pitch: a slide-down speed of $0170 per call. At 1x that is about $05C0 per 50 Hz frame over 2 frames, which loses resolution.
  - Pulse: not used.
  - Filter: low pass, cutoff $300 (filter-table value $60), V1 routed.

**Snare: V1 tone + V2 noise on the same call (32 hits; both start at call 144)**

V1 tone part:
- AD=$33, SR=$18, gate 17 calls.
- Triangle: $01 for calls 0-3, then $11.
- Freq per call: $1739, $15EB, then $0B9C (F-3) held.
- $D417 moves $24 then $82 and $D418 moves $1F then $2F. These belong to the V2/V3 filter work. V1 is not in the filter mask during the hit.

V2 noise part:
- AD=$32, SR=$35.
- $01 for calls 0-3, then $81 (noise) at freq $FD2E for 8 or more calls.
- $D417=$24, so V2 is **not** filtered.

This is a two-voice 808 snare: a tone body plus a noise layer. GT Ultra needs two instruments on two channels triggered together, or one voice with a tone-to-noise wave table that loses the layering.

**Cowbell: V2 + V3 together, AD=$22, SR=$00 (34 and 33 hits; both start at call 240)**

Behaviour:
- Gate is held 8 calls, release 0.
- Calls 0-3: $01.
- Then the control byte alternates every call: $21, $41, $21, $41 (saw and pulse alternating), then $20 for the release.
- V2 frequency toggles every call between $24DD and $22D1, about 554 Hz and 510 Hz.
- V3 frequency toggles every call between $3744 and $3428, about 831 Hz and 783 Hz.
- These pairs match the 808 cowbell's 540/800 Hz square pair. Each voice also adds a 200 Hz alternation between two pitches.
- Pulse width $700. $D417=$01, so V2 and V3 are not filtered.
- GT Ultra mapping: a wave table that alternates $21/$41 with a +/- note step in every row. At 1x speed the alternation runs 4x slower, which changes the timbre. UNVERIFIED whether it still reads as a cowbell.

**Clap or noise-burst candidate: V1, AD=$24/$21/$22, SR=$46 (12 hits)**

- Control $89 (noise + test + gate) is held. Only short windows of $81 sound: calls 6-7 and 10-13.
- Freq steps: $FD2E, then $684C, $6E84, $7C10, $3742.
- Filter: $D418=$4F (high pass, volume 15), $D417=$F1 (resonance F, V1 filtered).
- Cutoff falls $078 to $06A, 2 steps per call.
- Several gated noise bursts through a resonant high pass fit the 808 clap. The role is UNVERIFIED because the burst pattern was read over 14 calls only.

**Click + sub (tom or zap candidate): V1, AD=$13, SR=$00 (14 hits)**

| Call | Control | Freq |
|---|---|---|
| 0-3 | $01 | $0B9C |
| 4 | $01 | $684C |
| 5 | $41 | $189C |
| 6+ | $11 | $0138 (about 18 Hz) |

- Gate is held 24 calls.
- Cutoff falls about $A0 per call from $600, wraps to $7C0, and falls again. This is the shared filter sweep.
- V1 is filtered ($D417=$01), low pass.
- The role is UNVERIFIED.

**High click (hat or rim substitute): V2, AD=$03, SR=$00 (12 hits)**

- Calls 0-3: $01. Then $11 triangle at $9C41 (about 2.3 kHz).
- Decay 3, gate 17 calls, not filtered.
- There is no separate noise hat. This short high triangle is the only hat-like voice found.

**Not drums:**
- V1 AD=$02, SR=$50: a $41 bass with a cutoff ramp of +$10 per call and resonance F.
- V1 AD=$4F, SR=$F8: lead/bass.
- V1 AD=$33, SR=$18: the snare tone (above).

### LMan digi technique (Amazing_Discoveries, Deep_Kiss_SCC_Extended, Hazy_Shack, Mos_Techno_Logy)

This part was measured from a raw dump with exact cycle times: 1000 video frames per tune, every SID write. The data are consistent across all 4 RSIDs, and all four share an identical digi routine.

- **Write method: test-bit oscillator reset on voice 3, not $D418 volume.**
  - Each sample writes $D412=$11 (triangle + gate).
  - 6 cycles later, $D412=$09 (test + gate) resets the oscillator.
  - Then `LDA $0408 / STA $D40F` writes the sample as the voice 3 frequency high byte.
  - Then $D412=$01 (gate, no waveform).
  - The triangle runs between writes, so the output level is proportional to the sample byte (frequency becomes amplitude).
  - Routine bytes at $26E0 (Amazing): `A9 11 8D 12 D4 A9 09 8D 12 D4 AD 08 04 8D 0F D4 A9 01 8D 12 D4 E6 10 A9 00 4C 0C DD`.
- V3 settings: AD=$00, SR=$F0. $D40E, $D410 and $D411 are 0.
- **Rate: 126 cycles per sample, which is 7819.4 Hz PAL, 156 samples per 50 Hz frame, with zero jitter.**
- Timer: CIA2 timer A, with `A9 7D 8D 04 DD A9 00 8D 05 DD` at $0B91 (125+1 cycles).
- **Interrupt: NMI.** The code also sets the $FFFA vector, and CIA1 drives the frame IRQ.
  - NMI rests on the code pattern plus the jitter-free period.
  - The CPU interrupt line was not traced (UNVERIFIED in that strict sense).
- **Bit depth: 8 bits.** All 256 values occur, centred on $80.
- **$D418 is constant $1F** (low pass, volume 15, 3OFF clear) during the digi. It is never changed.
- **The filter changes during the digi.**
  - $D417 always routes V3 into the filter: Amazing $F5/$55/$04; Deep Kiss $F5/$05/$25/$C5/$45; Hazy $24/$04; Mos $04.
  - $D416 (cutoff) is rewritten once per 50 Hz frame by the play routine, so the digi passes through a per-frame filter sweep.
- **The stream is a software mix, not a sample replay.**
  - The routine reads a per-frame mix buffer.
  - An 8-byte window search finds almost no matches in the .sid files: Amazing 2 of 11780, Deep Kiss 23 of 15590, Hazy 0, Mos 0.
  - So the drum samples are not stored verbatim (probably mixed or decompressed at run time, UNVERIFIED).
  - The extracts below are cut from the mixer output. They may contain other mixed channels (purity UNVERIFIED).

### Extracted digis: `thoughts/shared/research/lman-digis/`

Format: WAV, 8-bit unsigned mono, 7819 Hz. Each file is cut from the onset frame for N 50 Hz frames. Roles come from zero-crossing rate, length and decay, so **every role is UNVERIFIED by ear**.

| File | Bytes | ms | Onset frame | Notes |
|---|---|---|---|---|
| kick_amazing-discoveries.wav | 2228 | 279 | 57 | about 125 Hz falling to 25 Hz, full scale, repeats every 24 frames |
| snare-short_amazing-discoveries.wav | 980 | 120 | 843 | about 700 Hz noise burst, 1-frame peak |
| click_amazing-discoveries.wav | 980 | 120 | 459 | one 20 ms click |
| kick_deep-kiss.wav | 1916 | 239 | 57 | low, about 10 full-scale frames |
| tom-or-snare_deep-kiss.wav | 1136 | 140 | 45 | about 200 Hz, 6-frame decay |
| perc-high_deep-kiss.wav | 668 | 80 | 101 | |
| kick_hazy-shack.wav | 1448 | 180 | 33 | about 50 Hz, 7 frames |
| hat-or-shaker_hazy-shack.wav | 668 | 80 | 197 | low level (peak 18), a kick follows at frame +4 |
| kick_mos-techno-logy.wav | 1916 | 239 | 57 | |
| snare_mos-techno-logy.wav | 1760 | 219 | 429 | about 2 kHz zero-crossing rate at onset |
| tone-hit_mos-techno-logy.wav | 1760 | 219 | 21 | steady about 500 Hz, decays; a tom or clap body |
| tom_mos-techno-logy.wav | 1760 | 219 | 789 | 700 Hz falling to 75 Hz |

Total is about 17.6 KB. The extraction script is session scratch and is not kept: it took $D40F writes from the raw dump in groups of 156 per frame.

### Open after this section

- Listening check of every role above, both the 808_Love synth drums and the digi extracts.
- A clean, unmixed digi source: find the decompressor or mixer input in the RSID code.
- Whether the 808_Love cowbell alternation survives at GT Ultra's 1x speed, or needs multispeed.

## Replication result (2026-12-14)

Commit: see `git log -- src/lib/gtultra/sid303.ts` ("Replicate LMan's SID 303 and drum kit"). Measured on the 8580 (model 1)
by per-frame `$D400-$D418` trace of the GoatTracker Ultra WASM at 50 Hz: `src/lib/gtultra/__tests__/sid303Lman.test.ts`
(instruments in isolation) and a trace of `public/data/songs/goat-tracker-ultra/test/sid303-acid-test.sng` before/after.

### Per instrument (50 Hz frames from gate-on; LMan 200 Hz table converted by time)

| Instrument | LMan (study) | Before (a862205028 song) | After (traced) |
|---|---|---|---|
| 303 normal | AD $12 SR $29, cutoff flat at 4, res 15, saw, gate 16 of 24 frames, no HR | AD $00 SR $A1, cutoff 109, 99, 91, 85, 82, 77 (exponential sweep on every note), res 14, HR `$0F00` for 2 frames before each note | AD $12 SR $29, cutoff 4, 4, 4, 4, res 15 (`$F1`), saw `$21`, gate 4 of 6 frames, no HR |
| 303 accent (A2) | AD $19 SR $90, 4+13 = 17, held 10 ms, linear fall to 4 by ~85 ms | AD $09 SR $A1, cutoff 121, 98, 85, 77, 68, 63 | AD $19 SR $90, cutoff 17, 14, 11, 7, 4, 4 (isolated); gate 4 of 6 |
| Kick | noise A#7 click, pulse $41 A-3 to E-1, saw tail; cutoff 32, 18..10, 9..6, 5..2; `$03` then `$83` | old kick pointer 7, AD $09 | test-bit `$08`, `$81` A#7, `$41` x2 (A-3, D#2), `$21` A-1, gate off; cutoff 32, 16, 12, 8, 4, 2; `$03` then `$83` |
| Hat (ghost H4) | AD $A1 SR $10, F#7, 15 ms | old hat pointer 22 | AD $A1 SR $10, `$81` F#7, gate 1 frame |
| Hat Tick (H2) | AD $00 SR $50, `$51` A#4 then `$81` A#7, off at f3 | - | AD $00 SR $50, test bit then `$81` A#7, gate 1 frame |
| Hat Soft (H1) | AD $D1 SR $1F, F#7, 12 frames (60 ms) | - | AD $D1 SR $1F, `$81` F#7, gate 3 frames |

### What removes the "beepy chip instrument" sound (owner verdict on 8580 after 5dcc5d43a0)

- Base cutoff: register ~63-77 resting (old default ~300 Hz) -> 4. The old patch never closed the filter, so the saw stayed bright and buzzy.
- Filter envelope: an exponential sweep on every note -> none on normal notes, linear 17 -> 4 fall on accents only.
- Resonance: 14 -> 15.
- ADSR: AD $00/$09 SR $A1 -> LMan $12/$29 (normal) and $19/$90 (accent): decaying notes, not an organ-like sustain.
- Hard restart: `$0F00` ADSR + gate-off for 2 frames before every note (audible click and retrigger) -> gatetimer `$41`, no HR; the wave table closes the gate.
- Waveform: saw only (`$21`); no pulse mix in the default.

### What GoatTracker at 50 Hz cannot express

- LMan's 200 Hz player gives 4 updates per 50 Hz frame. Lost: the 5 ms `$01` pre-gate frame (merged into the gate-off init frame), the 10 ms peak hold (1 frame), the 9-frame pitch drop of the kick (2 pulse frames), the 5-10 ms noise click (20 ms), filter steps and gate length (20 ms each).
- 50 Hz modulation rows round the accent fall: 17, 14, 11, 7, 4 against the exact linear 17, 14, 11, 8, 4.
- One filter per chip: on rows where kick and 303 start together the kick's filter program (started later in channel order) wins, as in LMan's shared `$03` routing. Song row 0 traces cutoff 32, 16, 12, 8, 4, 2 for the accent there.
- Wave-table delay rows: a delay of N keeps the gate open N + 2 frames (measured), so gate lengths are 1, 2, 3..15 frames.

### 808_Love drums at 50 Hz (SID-808-KIT, 2026-12-14)

Traced per frame in `src/lib/gtultra/__tests__/sid303Lman.test.ts` ("808_Love drums"), 8580, kit slots after the kick and hats.
Format: control/freq/$D416/$D417/$D418, first column is the gate-off init frame.

| Drum | Channels | Traced | Match vs 808_Love |
|---|---|---|---|
| Snare Tone + Noise | two instruments, two channels, same row | tone `11`/$173C (F-4), `11`/$0B9E x2, `10`; noise `81`/$F820 x2, `80`; AD/SR $33/$18 and $32/$35; unfiltered | tone 1 frame at F-4 (LMan: 2 calls F-4/E-4), then F-3; noise A#7 vs $FD2E (0.4 semitone low, nearest note) |
| Clap | channel 1 (routing fixed to voice 1) | `81`/$6853, `89`/$6E87, `81`/$7C10, `80`/$3744; $D418 $4F, $D417 $F1, cutoff 15, 14, 13 | burst, test gap, burst at 20 ms each (LMan 10 ms burst, 10 ms gap, 20 ms burst); voice 1 leaves the filter 10 frames later |
| Cowbell Low + High | two instruments, channels 2 and 3, same row | `41`/$24E2 then `21`/$22D0 (C#5, C-5); `41`/$3744 then `21`/$3429 (G#5, G-5); PW $700; gate 2 frames | LMan alternates every 5 ms call (4 swaps per frame); here one swap per 20 ms, so the 200 Hz alternation buzz is gone. Gate 40 ms = LMan's 8 calls |
| Toms Low/Mid/High | any channel | `41`/$189E click (F#4), `11` start a fifth up, `11` x3 at G-2/C-3/F-3, `10`; AD/SR $13/$00 | click + sub envelope and click pitch from 808_Love; drop is 1 frame (808_Love kick drop is 7 calls); end pitches are a design choice (808_Love has no tom) |

Not put in `sid303-acid-test.sng`: the 808_Love snare needs two channels on the same row, so replacing slot 14 alone would
either drop the noise layer or need pattern edits.
