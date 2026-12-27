# Ensoniq VFX effects (ES5510) parameter audit — 2026-12-27

Upstream: the user's own VFX operating system OS 2.10B (`vfx210b-high.bin`, `vfx210b-low.bin` in `public/roms/vfx/vfx.zip`;
never in the repo). Chip model: MAME ES5510 and ES5506 in `src/engine/chips/mame/` (part 1, commit 763ec75d44).
Sources read: the firmware tables at 0x129d0 (names), 0x17ea (panel number to effect), 0x11e5c (effect records with
the 10 default bytes), 0x17b84 (edit screens), the 10-byte field records they point to, the choice lists at 0x173da to
0x173ee and 0x14bb2, and the first instructions of the field handlers at 0xc09822, 0xc0a10e, 0xc097c6, 0xc099b8,
0xc0a136 and 0xc0a164 (which bits of a setting byte each field kind owns). Parser: `src/engine/vfx/vfxEffectTable.ts`;
this table is its output on that firmware (`src/engine/vfx/__tests__/vfxEffectsThroughSynth.test.ts` checks 22 effects,
215 fields, every default inside its range).

Result: 217 of 217 controls exposed (effect select, voice output, 215 effect settings). Of these, 10 are
Modulation Source choices with 12 sources each: 4 work (Key Gate, Keyboard, Velocity, Off); the 8 others (Pressure,
Pitch Wheel, Modulation Wheel, Modulation Pedal, Xcontrol, Sustain Pedal, Timbre, Patch Select) can be chosen and are
sent, but this instrument has no such source, so the firmware reads 0 for them (same sound as Off). The panel always
shows them, with "(not connected)" in the knob's value, and says so in the note beside the effect select.

All values are stored 0..1 in `instrument.parameters`. Effect: 0 = off, else (panel number + 1) / 22. Setting `fxN`:
0..1 over the field's own range; not stored = the firmware default. One editor only: the drawn front
(`src/components/instruments/hardware/VFXFrontPanel.tsx`), where the 12 setting knobs are always present and take the
names of the chosen effect's fields. Labels are the firmware's text in readable case (`readable()` in the parser).

| # | Control | Kind | Upstream | Config key | Editor and faceplate control | MIDI route | Status |
|---|---------|------|----------|------------|------------------------------|------------|--------|
| 1 | Effect (22 names, panel order) | menu page | names 0x129d0, map 0x17ea | `effect` | CustomSelect "Effect" on the drawn front | `mamevfx.effect` | exposed |
| 2 | Voice Output (Dry / FX1 / FX2) | switch | ES5506 CONTROL bits 10-12 | `output` | three lamp buttons "Voice Output" | `mamevfx.output` | exposed (Aux: see below) |

## Effect settings (knob `fxN` on the drawn front, route `mamevfx.fxN`)

| Effect (panel number, firmware name) | Key | Firmware label | Panel label | Page | Bits | Range or choices | Default | Status |
|---|---|---|---|---|---|---|---|---|
| 0 LARGE.HALL.REVRB | fx1 | DECAY-TIME | Decay Time | Effect | setting 0, mask 0x7f | 0..99 | 80 | exposed |
| 0 LARGE.HALL.REVRB | fx2 | REVERB MIX - FX1 | Reverb Mix - FX1 | Effect | setting 8, mask 0x7f | 0..127 | 64 | exposed |
| 0 LARGE.HALL.REVRB | fx3 | FX2 | FX2 | Effect | setting 9, mask 0x7f | 0..127 | 32 | exposed |
| 0 LARGE.HALL.REVRB | fx4 | PRE-DELAY | Pre Delay | Reverb | setting 2, mask 0xff | 0..250 | 100 | exposed |
| 0 LARGE.HALL.REVRB | fx5 | EARLY-REFL.LEVEL | Early Reflection Level | Reverb | setting 3, mask 0x7f | 0..127 | 13 | exposed |
| 0 LARGE.HALL.REVRB | fx6 | FX2-MODE | FX2 Mode | Reverb | setting 4, mask 0xf0 | Normal Stereo Send / Left Wet/Right Dry | Normal Stereo Send | exposed |
| 0 LARGE.HALL.REVRB | fx7 | REVERB HF-DAMPING | Reverb High Frequency Damping | Reverb | setting 1, mask 0x7f | 0..99 | 40 | exposed |
| 1 SMALL.HALL.REVRB | fx1 | DECAY-TIME | Decay Time | Effect | setting 0, mask 0x7f | 0..99 | 60 | exposed |
| 1 SMALL.HALL.REVRB | fx2 | REVERB MIX - FX1 | Reverb Mix - FX1 | Effect | setting 8, mask 0x7f | 0..127 | 64 | exposed |
| 1 SMALL.HALL.REVRB | fx3 | FX2 | FX2 | Effect | setting 9, mask 0x7f | 0..127 | 32 | exposed |
| 1 SMALL.HALL.REVRB | fx4 | PRE-DELAY | Pre Delay | Reverb | setting 2, mask 0xff | 0..250 | 70 | exposed |
| 1 SMALL.HALL.REVRB | fx5 | EARLY-REFL.LEVEL | Early Reflection Level | Reverb | setting 3, mask 0x7f | 0..127 | 35 | exposed |
| 1 SMALL.HALL.REVRB | fx6 | FX2-MODE | FX2 Mode | Reverb | setting 4, mask 0xf0 | Normal Stereo Send / Left Wet/Right Dry | Normal Stereo Send | exposed |
| 1 SMALL.HALL.REVRB | fx7 | REVERB HF-DAMPING | Reverb High Frequency Damping | Reverb | setting 1, mask 0x7f | 0..99 | 35 | exposed |
| 2 CONCERT REVERB | fx1 | DECAY-TIME | Decay Time | Effect | setting 0, mask 0x7f | 0..99 | 55 | exposed |
| 2 CONCERT REVERB | fx2 | REVERB MIX - FX1 | Reverb Mix - FX1 | Effect | setting 8, mask 0x7f | 0..127 | 64 | exposed |
| 2 CONCERT REVERB | fx3 | FX2 | FX2 | Effect | setting 9, mask 0x7f | 0..127 | 32 | exposed |
| 2 CONCERT REVERB | fx4 | DIFFUSION | Diffusion | Reverb | setting 7, mask 0x7f | 0..127 | 75 | exposed |
| 2 CONCERT REVERB | fx5 | PRE-DELAY | Pre Delay | Reverb | setting 2, mask 0xff | 0..250 | 50 | exposed |
| 2 CONCERT REVERB | fx6 | EARLY-REFL. LEVEL | Early Reflection Level | Reverb | setting 3, mask 0x7f | 0..127 | 13 | exposed |
| 2 CONCERT REVERB | fx7 | TIME | Time | Reverb | setting 6, mask 0xff | 0..200 | 30 | exposed |
| 2 CONCERT REVERB | fx8 | FX2-MODE | FX2 Mode | Reverb | setting 4, mask 0xf0 | Normal Stereo Send / Left Wet/Right Dry | Normal Stereo Send | exposed |
| 2 CONCERT REVERB | fx9 | LF-DECAY | Low Frequency Decay | Reverb | setting 5, mask 0xff | -128..127 | 0 | exposed |
| 2 CONCERT REVERB | fx10 | REVERB HF-DAMPING | Reverb High Frequency Damping | Reverb | setting 1, mask 0x7f | 0..99 | 40 | exposed |
| 3 ROOM.REVERB.1 | fx1 | DECAY-TIME | Decay Time | Effect | setting 0, mask 0x7f | 0..99 | 40 | exposed |
| 3 ROOM.REVERB.1 | fx2 | REVERB MIX - FX1 | Reverb Mix - FX1 | Effect | setting 8, mask 0x7f | 0..127 | 64 | exposed |
| 3 ROOM.REVERB.1 | fx3 | FX2 | FX2 | Effect | setting 9, mask 0x7f | 0..127 | 32 | exposed |
| 3 ROOM.REVERB.1 | fx4 | PRE-DELAY | Pre Delay | Reverb | setting 2, mask 0xff | 0..250 | 75 | exposed |
| 3 ROOM.REVERB.1 | fx5 | EARLY-REFL.LEVEL | Early Reflection Level | Reverb | setting 3, mask 0x7f | 0..127 | 77 | exposed |
| 3 ROOM.REVERB.1 | fx6 | FX2-MODE | FX2 Mode | Reverb | setting 4, mask 0xf0 | Normal Stereo Send / Left Wet/Right Dry | Normal Stereo Send | exposed |
| 3 ROOM.REVERB.1 | fx7 | REVERB HF-DAMPING | Reverb High Frequency Damping | Reverb | setting 1, mask 0x7f | 0..99 | 50 | exposed |
| 4 ROOM.REVERB.2 | fx1 | DECAY-TIME | Decay Time | Effect | setting 0, mask 0x7f | 0..99 | 30 | exposed |
| 4 ROOM.REVERB.2 | fx2 | REVERB MIX - FX1 | Reverb Mix - FX1 | Effect | setting 8, mask 0x7f | 0..127 | 64 | exposed |
| 4 ROOM.REVERB.2 | fx3 | FX2 | FX2 | Effect | setting 9, mask 0x7f | 0..127 | 32 | exposed |
| 4 ROOM.REVERB.2 | fx4 | PRE-DELAY | Pre Delay | Reverb | setting 2, mask 0xff | 0..250 | 140 | exposed |
| 4 ROOM.REVERB.2 | fx5 | EARLY-REFL.LEVEL | Early Reflection Level | Reverb | setting 3, mask 0x7f | 0..127 | 103 | exposed |
| 4 ROOM.REVERB.2 | fx6 | FX2-MODE | FX2 Mode | Reverb | setting 4, mask 0xf0 | Normal Stereo Send / Left Wet/Right Dry | Normal Stereo Send | exposed |
| 4 ROOM.REVERB.2 | fx7 | REVERB HF-DAMPING | Reverb High Frequency Damping | Reverb | setting 1, mask 0x7f | 0..99 | 20 | exposed |
| 5 WARM CHAMBER | fx1 | DECAY-TIME | Decay Time | Effect | setting 0, mask 0x7f | 0..99 | 20 | exposed |
| 5 WARM CHAMBER | fx2 | REVERB MIX - FX1 | Reverb Mix - FX1 | Effect | setting 8, mask 0x7f | 0..127 | 64 | exposed |
| 5 WARM CHAMBER | fx3 | FX2 | FX2 | Effect | setting 9, mask 0x7f | 0..127 | 32 | exposed |
| 5 WARM CHAMBER | fx4 | DIFFUSION | Diffusion | Reverb | setting 7, mask 0x7f | 0..127 | 90 | exposed |
| 5 WARM CHAMBER | fx5 | PRE-DELAY | Pre Delay | Reverb | setting 2, mask 0xff | 0..250 | 0 | exposed |
| 5 WARM CHAMBER | fx6 | EARLY-REFL. LEVEL | Early Reflection Level | Reverb | setting 3, mask 0x7f | 0..127 | 25 | exposed |
| 5 WARM CHAMBER | fx7 | TIME | Time | Reverb | setting 6, mask 0xff | 0..200 | 30 | exposed |
| 5 WARM CHAMBER | fx8 | FX2-MODE | FX2 Mode | Reverb | setting 4, mask 0xf0 | Normal Stereo Send / Left Wet/Right Dry | Normal Stereo Send | exposed |
| 5 WARM CHAMBER | fx9 | LF-DECAY | Low Frequency Decay | Reverb | setting 5, mask 0xff | -128..127 | 15 | exposed |
| 5 WARM CHAMBER | fx10 | REVERB HF-DAMPING | Reverb High Frequency Damping | Reverb | setting 1, mask 0x7f | 0..99 | 40 | exposed |
| 6 DYNAMIC.REVERB | fx1 | DECAY-TIME | Decay Time | Effect | setting 0, mask 0x7f | 0..99 | 55 | exposed |
| 6 DYNAMIC.REVERB | fx2 | REVERB MIX - FX1 | Reverb Mix - FX1 | Effect | setting 8, mask 0x7f | 0..127 | 64 | exposed |
| 6 DYNAMIC.REVERB | fx3 | FX2 | FX2 | Effect | setting 9, mask 0x7f | 0..127 | 32 | exposed |
| 6 DYNAMIC.REVERB | fx4 | DECAY-MOD | Decay Modulation | Reverb | setting 5, mask 0xff | -128..127 | 127 | exposed |
| 6 DYNAMIC.REVERB | fx5 | PRE-DELAY | Pre Delay | Reverb | setting 2, mask 0xff | 0..250 | 50 | exposed |
| 6 DYNAMIC.REVERB | fx6 | MODSRC | Modulation Source | Reverb | setting 4, mask 0xf | Key Gate / Keyboard / Velocity / Pressure / Pitch Wheel / Modulation Wheel / Modulation Pedal / Xcontrol / Sustain Pedal / Timbre / Patch Select / Off | Velocity | exposed; Key Gate, Keyboard, Velocity and Off work, the 8 other sources are not connected |
| 6 DYNAMIC.REVERB | fx7 | EARLY-REFL.LEVEL | Early Reflection Level | Reverb | setting 3, mask 0x7f | 0..127 | 64 | exposed |
| 6 DYNAMIC.REVERB | fx8 | FX2-MODE | FX2 Mode | Reverb | setting 4, mask 0xf0 | Normal Stereo Send / Left Wet/Right Dry | Normal Stereo Send | exposed |
| 6 DYNAMIC.REVERB | fx9 | REVERB HF-DAMPING | Reverb High Frequency Damping | Reverb | setting 1, mask 0x7f | 0..99 | 15 | exposed |
| 7 DYNAMIC.HALL | fx1 | DECAY-TIME | Decay Time | Effect | setting 0, mask 0x7f | 0..99 | 10 | exposed |
| 7 DYNAMIC.HALL | fx2 | REVERB MIX - FX1 | Reverb Mix - FX1 | Effect | setting 8, mask 0x7f | 0..127 | 64 | exposed |
| 7 DYNAMIC.HALL | fx3 | FX2 | FX2 | Effect | setting 9, mask 0x7f | 0..127 | 32 | exposed |
| 7 DYNAMIC.HALL | fx4 | DECAY-MOD | Decay Modulation | Reverb | setting 5, mask 0xff | -128..127 | 58 | exposed |
| 7 DYNAMIC.HALL | fx5 | PRE-DELAY | Pre Delay | Reverb | setting 2, mask 0xff | 0..250 | 50 | exposed |
| 7 DYNAMIC.HALL | fx6 | MODSRC | Modulation Source | Reverb | setting 4, mask 0xf | Key Gate / Keyboard / Velocity / Pressure / Pitch Wheel / Modulation Wheel / Modulation Pedal / Xcontrol / Sustain Pedal / Timbre / Patch Select / Off | Velocity | exposed; Key Gate, Keyboard, Velocity and Off work, the 8 other sources are not connected |
| 7 DYNAMIC.HALL | fx7 | EARLY-REFL.LEVEL | Early Reflection Level | Reverb | setting 3, mask 0x7f | 0..127 | 64 | exposed |
| 7 DYNAMIC.HALL | fx8 | FX2-MODE | FX2 Mode | Reverb | setting 4, mask 0xf0 | Normal Stereo Send / Left Wet/Right Dry | Normal Stereo Send | exposed |
| 7 DYNAMIC.HALL | fx9 | REVERB HF-DAMPING | Reverb High Frequency Damping | Reverb | setting 1, mask 0x7f | 0..99 | 15 | exposed |
| 8 GATED+ROOM.VERBS | fx1 | DECAY-TIME | Decay Time | Effect | setting 0, mask 0x7f | 0..99 | 50 | exposed |
| 8 GATED+ROOM.VERBS | fx2 | REVERB MIX - FX1 | Reverb Mix - FX1 | Effect | setting 8, mask 0x7f | 0..127 | 64 | exposed |
| 8 GATED+ROOM.VERBS | fx3 | FX2 | FX2 | Effect | setting 9, mask 0x7f | 0..127 | 32 | exposed |
| 8 GATED+ROOM.VERBS | fx4 | TIME | Time | Gate | setting 3, mask 0xff | 0..200 | 25 | exposed |
| 8 GATED+ROOM.VERBS | fx5 | SLOPE | Slope | Gate | setting 4, mask 0x7f | 0..100 | 90 | exposed |
| 8 GATED+ROOM.VERBS | fx6 | THRESHOLD | Threshold | Gate | setting 6, mask 0x7f | 0..127 | 4 | exposed |
| 8 GATED+ROOM.VERBS | fx7 | PRE-DELAY | Pre Delay | Gate | setting 7, mask 0xff | 0..200 | 0 | exposed |
| 8 GATED+ROOM.VERBS | fx8 | RELEASE-TIME | Release Time | Gate | setting 5, mask 0xff | 0..200 | 25 | exposed |
| 8 GATED+ROOM.VERBS | fx9 | PRE-DELAY | Pre Delay | Reverb | setting 2, mask 0xff | 0..250 | 0 | exposed |
| 8 GATED+ROOM.VERBS | fx10 | REVERB HF-DAMPING | Reverb High Frequency Damping | Reverb | setting 1, mask 0x7f | 0..99 | 40 | exposed |
| 9 8-VOICE.CHORUS.1 | fx1 | EFFECT MIX - FX1 | Effect Mix - FX1 | Effect | setting 8, mask 0x7f | 0..127 | 96 | exposed |
| 9 8-VOICE.CHORUS.1 | fx2 | FX2 | FX2 | Effect | setting 9, mask 0x7f | 0..127 | 64 | exposed |
| 9 8-VOICE.CHORUS.1 | fx3 | RATE | Rate | Chorus | setting 2, mask 0x7f | 0..99 | 20 | exposed |
| 9 8-VOICE.CHORUS.1 | fx4 | DEPTH | Depth | Chorus | setting 3, mask 0x7f | 0..127 | 26 | exposed |
| 9 8-VOICE.CHORUS.1 | fx5 | DELAY | Delay | Chorus | setting 7, mask 0x7f | 0..100 | 20 | exposed |
| 9 8-VOICE.CHORUS.1 | fx6 | FEEDBACK | Feedback | Chorus | setting 1, mask 0xff | -128..127 | 26 | exposed |
| 9 8-VOICE.CHORUS.1 | fx7 | FX2-MODE | FX2 Mode | Chorus | setting 4, mask 0xf0 | Normal Stereo Send / Left Wet/Right Dry | Normal Stereo Send | exposed |
| 10 8-VOICE.CHORUS.2 | fx1 | EFFECT MIX - FX1 | Effect Mix - FX1 | Effect | setting 8, mask 0x7f | 0..127 | 64 | exposed |
| 10 8-VOICE.CHORUS.2 | fx2 | FX2 | FX2 | Effect | setting 9, mask 0x7f | 0..127 | 64 | exposed |
| 10 8-VOICE.CHORUS.2 | fx3 | RATE | Rate | Chorus | setting 2, mask 0x7f | 0..99 | 10 | exposed |
| 10 8-VOICE.CHORUS.2 | fx4 | DEPTH | Depth | Chorus | setting 3, mask 0x7f | 0..127 | 32 | exposed |
| 10 8-VOICE.CHORUS.2 | fx5 | DELAY | Delay | Chorus | setting 7, mask 0x7f | 0..100 | 100 | exposed |
| 10 8-VOICE.CHORUS.2 | fx6 | FEEDBACK | Feedback | Chorus | setting 1, mask 0xff | -128..127 | -96 | exposed |
| 10 8-VOICE.CHORUS.2 | fx7 | FX2-MODE | FX2 Mode | Chorus | setting 4, mask 0xf0 | Normal Stereo Send / Left Wet/Right Dry | Normal Stereo Send | exposed |
| 11 CHORUS+REVERB.1 | fx1 | DECAY-TIME | Decay Time | Effect | setting 0, mask 0x7f | 0..99 | 60 | exposed |
| 11 CHORUS+REVERB.1 | fx2 | REVERB MIX - FX1 | Reverb Mix - FX1 | Effect | setting 8, mask 0x7f | 0..127 | 32 | exposed |
| 11 CHORUS+REVERB.1 | fx3 | FX2 | FX2 | Effect | setting 9, mask 0x7f | 0..127 | 32 | exposed |
| 11 CHORUS+REVERB.1 | fx4 | RATE | Rate | Chorus | setting 2, mask 0x7f | 0..99 | 18 | exposed |
| 11 CHORUS+REVERB.1 | fx5 | DEPTH | Depth | Chorus | setting 3, mask 0x7f | 0..127 | 26 | exposed |
| 11 CHORUS+REVERB.1 | fx6 | DELAY | Delay | Chorus | setting 7, mask 0xff | 0..250 | 20 | exposed |
| 11 CHORUS+REVERB.1 | fx7 | MOD | Modulation | Chorus | setting 5, mask 0xff | -128..127 | 0 | exposed |
| 11 CHORUS+REVERB.1 | fx8 | MOD | Modulation | Chorus | setting 6, mask 0xff | -128..127 | 0 | exposed |
| 11 CHORUS+REVERB.1 | fx9 | MIX | Mix | Chorus | setting 1, mask 0x7f | 0..127 | 64 | exposed |
| 11 CHORUS+REVERB.1 | fx10 | WAVESHAPE | Waveshape | Chorus | setting 4, mask 0xf0 | Sine / Triangle | Sine | exposed |
| 11 CHORUS+REVERB.1 | fx11 | MODSRC | Modulation Source | Chorus | setting 4, mask 0xf | Key Gate / Keyboard / Velocity / Pressure / Pitch Wheel / Modulation Wheel / Modulation Pedal / Xcontrol / Sustain Pedal / Timbre / Patch Select / Off | Modulation Wheel | exposed; Key Gate, Keyboard, Velocity and Off work, the 8 other sources are not connected |
| 11 CHORUS+REVERB.1 | fx12 | REVERB HF-CUT | Reverb High Frequency Cut | Chorus | setting 2, mask 0x80 | Off / On | Off | exposed |
| 12 CHORUS+REVERB.2 | fx1 | DECAY-TIME | Decay Time | Effect | setting 0, mask 0x7f | 0..99 | 60 | exposed |
| 12 CHORUS+REVERB.2 | fx2 | REVERB MIX - FX1 | Reverb Mix - FX1 | Effect | setting 8, mask 0x7f | 0..127 | 32 | exposed |
| 12 CHORUS+REVERB.2 | fx3 | FX2 | FX2 | Effect | setting 9, mask 0x7f | 0..127 | 32 | exposed |
| 12 CHORUS+REVERB.2 | fx4 | RATE | Rate | Chorus | setting 2, mask 0x7f | 0..99 | 30 | exposed |
| 12 CHORUS+REVERB.2 | fx5 | DEPTH | Depth | Chorus | setting 3, mask 0x7f | 0..127 | 5 | exposed |
| 12 CHORUS+REVERB.2 | fx6 | DELAY | Delay | Chorus | setting 7, mask 0xff | 0..250 | 20 | exposed |
| 12 CHORUS+REVERB.2 | fx7 | MOD | Modulation | Chorus | setting 5, mask 0xff | -128..127 | 0 | exposed |
| 12 CHORUS+REVERB.2 | fx8 | MOD | Modulation | Chorus | setting 6, mask 0xff | -128..127 | 0 | exposed |
| 12 CHORUS+REVERB.2 | fx9 | MIX | Mix | Chorus | setting 1, mask 0x7f | 0..127 | 64 | exposed |
| 12 CHORUS+REVERB.2 | fx10 | WAVESHAPE | Waveshape | Chorus | setting 4, mask 0xf0 | Sine / Triangle | Sine | exposed |
| 12 CHORUS+REVERB.2 | fx11 | MODSRC | Modulation Source | Chorus | setting 4, mask 0xf | Key Gate / Keyboard / Velocity / Pressure / Pitch Wheel / Modulation Wheel / Modulation Pedal / Xcontrol / Sustain Pedal / Timbre / Patch Select / Off | Modulation Wheel | exposed; Key Gate, Keyboard, Velocity and Off work, the 8 other sources are not connected |
| 12 CHORUS+REVERB.2 | fx12 | REVERB HF-CUT | Reverb High Frequency Cut | Chorus | setting 2, mask 0x80 | Off / On | Off | exposed |
| 13 FLANGER+REVERB.1 | fx1 | DECAY-TIME | Decay Time | Effect | setting 0, mask 0x7f | 0..99 | 50 | exposed |
| 13 FLANGER+REVERB.1 | fx2 | REVERB MIX - FX1 | Reverb Mix - FX1 | Effect | setting 8, mask 0x7f | 0..127 | 32 | exposed |
| 13 FLANGER+REVERB.1 | fx3 | FX2 | FX2 | Effect | setting 9, mask 0x7f | 0..127 | 32 | exposed |
| 13 FLANGER+REVERB.1 | fx4 | RATE | Rate | Flanger | setting 2, mask 0x7f | 0..99 | 20 | exposed |
| 13 FLANGER+REVERB.1 | fx5 | MIN | Minimum | Flanger | setting 3, mask 0x7f | 0..127 | 30 | exposed |
| 13 FLANGER+REVERB.1 | fx6 | MAX | Maximum | Flanger | setting 7, mask 0x7f | 0..127 | 40 | exposed |
| 13 FLANGER+REVERB.1 | fx7 | MODSRC | Modulation Source | Flanger | setting 4, mask 0xf | Key Gate / Keyboard / Velocity / Pressure / Pitch Wheel / Modulation Wheel / Modulation Pedal / Xcontrol / Sustain Pedal / Timbre / Patch Select / Off | Modulation Wheel | exposed; Key Gate, Keyboard, Velocity and Off work, the 8 other sources are not connected |
| 13 FLANGER+REVERB.1 | fx8 | MOD | Modulation | Flanger | setting 6, mask 0xff | -128..127 | 0 | exposed |
| 13 FLANGER+REVERB.1 | fx9 | MOD | Modulation | Flanger | setting 5, mask 0xff | -128..127 | 0 | exposed |
| 13 FLANGER+REVERB.1 | fx10 | MIX-LEVEL | Mix Level | Flanger | setting 4, mask 0xf0 | 00 / 07 / 13 / 20 / 27 / 33 / 40 / 47 / 53 / 60 / 67 / 73 / 80 / 87 / 93 / 99 | 53 | exposed |
| 13 FLANGER+REVERB.1 | fx11 | FEEDBACK | Feedback | Flanger | setting 1, mask 0xff | -128..127 | -96 | exposed |
| 13 FLANGER+REVERB.1 | fx12 | REVERB HF-CUT | Reverb High Frequency Cut | Flanger | setting 2, mask 0x80 | Off / On | Off | exposed |
| 14 FLANGER+REVERB.2 | fx1 | DECAY-TIME | Decay Time | Effect | setting 0, mask 0x7f | 0..99 | 50 | exposed |
| 14 FLANGER+REVERB.2 | fx2 | REVERB MIX - FX1 | Reverb Mix - FX1 | Effect | setting 8, mask 0x7f | 0..127 | 64 | exposed |
| 14 FLANGER+REVERB.2 | fx3 | FX2 | FX2 | Effect | setting 9, mask 0x7f | 0..127 | 32 | exposed |
| 14 FLANGER+REVERB.2 | fx4 | RATE | Rate | Flanger | setting 2, mask 0x7f | 0..99 | 35 | exposed |
| 14 FLANGER+REVERB.2 | fx5 | MIN | Minimum | Flanger | setting 3, mask 0x7f | 0..127 | 80 | exposed |
| 14 FLANGER+REVERB.2 | fx6 | MAX | Maximum | Flanger | setting 7, mask 0x7f | 0..127 | 80 | exposed |
| 14 FLANGER+REVERB.2 | fx7 | MODSRC | Modulation Source | Flanger | setting 4, mask 0xf | Key Gate / Keyboard / Velocity / Pressure / Pitch Wheel / Modulation Wheel / Modulation Pedal / Xcontrol / Sustain Pedal / Timbre / Patch Select / Off | Key Gate | exposed; Key Gate, Keyboard, Velocity and Off work, the 8 other sources are not connected |
| 14 FLANGER+REVERB.2 | fx8 | MOD | Modulation | Flanger | setting 6, mask 0xff | -128..127 | -38 | exposed |
| 14 FLANGER+REVERB.2 | fx9 | MOD | Modulation | Flanger | setting 5, mask 0xff | -128..127 | 0 | exposed |
| 14 FLANGER+REVERB.2 | fx10 | MIX-LEVEL | Mix Level | Flanger | setting 4, mask 0xf0 | 00 / 07 / 13 / 20 / 27 / 33 / 40 / 47 / 53 / 60 / 67 / 73 / 80 / 87 / 93 / 99 | 53 | exposed |
| 14 FLANGER+REVERB.2 | fx11 | FEEDBACK | Feedback | Flanger | setting 1, mask 0xff | -128..127 | -96 | exposed |
| 14 FLANGER+REVERB.2 | fx12 | REVERB HF-CUT | Reverb High Frequency Cut | Flanger | setting 2, mask 0x80 | Off / On | Off | exposed |
| 15 DELAY+REVERB.1 | fx1 | DECAY-TIME | Decay Time | Effect | setting 0, mask 0x7f | 0..99 | 50 | exposed |
| 15 DELAY+REVERB.1 | fx2 | REVERB MIX - FX1 | Reverb Mix - FX1 | Effect | setting 8, mask 0x7f | 0..127 | 32 | exposed |
| 15 DELAY+REVERB.1 | fx3 | FX2 | FX2 | Effect | setting 9, mask 0x7f | 0..127 | 32 | exposed |
| 15 DELAY+REVERB.1 | fx4 | TIME | Time | Delay | setting 5, mask 0xff | 0..250 | 100 | exposed |
| 15 DELAY+REVERB.1 | fx5 | REGEN | Regeneration | Delay | setting 6, mask 0xff | -128..127 | 0 | exposed |
| 15 DELAY+REVERB.1 | fx6 | MOD | Modulation | Delay | setting 3, mask 0xff | -128..127 | 0 | exposed |
| 15 DELAY+REVERB.1 | fx7 | MOD | Modulation | Delay | setting 7, mask 0xff | -128..127 | 127 | exposed |
| 15 DELAY+REVERB.1 | fx8 | MIX | Mix | Delay | setting 2, mask 0x7f | 0..127 | 32 | exposed |
| 15 DELAY+REVERB.1 | fx9 | MODSRC | Modulation Source | Delay | setting 4, mask 0xf | Key Gate / Keyboard / Velocity / Pressure / Pitch Wheel / Modulation Wheel / Modulation Pedal / Xcontrol / Sustain Pedal / Timbre / Patch Select / Off | Velocity | exposed; Key Gate, Keyboard, Velocity and Off work, the 8 other sources are not connected |
| 15 DELAY+REVERB.1 | fx10 | REVERB HF-CUT | Reverb High Frequency Cut | Delay | setting 2, mask 0x80 | Off / On | Off | exposed |
| 16 DELAY+REVERB.2 | fx1 | DECAY-TIME | Decay Time | Effect | setting 0, mask 0x7f | 0..99 | 50 | exposed |
| 16 DELAY+REVERB.2 | fx2 | REVERB MIX - FX1 | Reverb Mix - FX1 | Effect | setting 8, mask 0x7f | 0..127 | 32 | exposed |
| 16 DELAY+REVERB.2 | fx3 | FX2 | FX2 | Effect | setting 9, mask 0x7f | 0..127 | 32 | exposed |
| 16 DELAY+REVERB.2 | fx4 | TIME | Time | Delay | setting 5, mask 0xff | 0..250 | 250 | exposed |
| 16 DELAY+REVERB.2 | fx5 | REGEN | Regeneration | Delay | setting 6, mask 0xff | -128..127 | 26 | exposed |
| 16 DELAY+REVERB.2 | fx6 | MOD | Modulation | Delay | setting 3, mask 0xff | -128..127 | 0 | exposed |
| 16 DELAY+REVERB.2 | fx7 | MOD | Modulation | Delay | setting 7, mask 0xff | -128..127 | 0 | exposed |
| 16 DELAY+REVERB.2 | fx8 | MIX | Mix | Delay | setting 2, mask 0x7f | 0..127 | 32 | exposed |
| 16 DELAY+REVERB.2 | fx9 | MODSRC | Modulation Source | Delay | setting 4, mask 0xf | Key Gate / Keyboard / Velocity / Pressure / Pitch Wheel / Modulation Wheel / Modulation Pedal / Xcontrol / Sustain Pedal / Timbre / Patch Select / Off | Modulation Wheel | exposed; Key Gate, Keyboard, Velocity and Off work, the 8 other sources are not connected |
| 16 DELAY+REVERB.2 | fx10 | REVERB HF-CUT | Reverb High Frequency Cut | Delay | setting 2, mask 0x80 | Off / On | Off | exposed |
| 17 FLANGE+DLY+REV.1 | fx1 | DECAY-TIME | Decay Time | Effect | setting 0, mask 0x7f | 0..99 | 50 | exposed |
| 17 FLANGE+DLY+REV.1 | fx2 | REVERB MIX - FX1 | Reverb Mix - FX1 | Effect | setting 8, mask 0x7f | 0..127 | 32 | exposed |
| 17 FLANGE+DLY+REV.1 | fx3 | FX2 | FX2 | Effect | setting 9, mask 0x7f | 0..127 | 32 | exposed |
| 17 FLANGE+DLY+REV.1 | fx4 | RATE | Rate | Flanger | setting 2, mask 0x7f | 0..99 | 30 | exposed |
| 17 FLANGE+DLY+REV.1 | fx5 | MIN | Minimum | Flanger | setting 3, mask 0x7f | 0..127 | 40 | exposed |
| 17 FLANGE+DLY+REV.1 | fx6 | MAX | Maximum | Flanger | setting 7, mask 0x7f | 0..127 | 60 | exposed |
| 17 FLANGE+DLY+REV.1 | fx7 | FEEDBACK | Feedback | Flanger | setting 1, mask 0xff | -128..127 | -64 | exposed |
| 17 FLANGE+DLY+REV.1 | fx8 | TIME | Time | Delay | setting 5, mask 0xff | 0..200 | 100 | exposed |
| 17 FLANGE+DLY+REV.1 | fx9 | REGEN | Regeneration | Delay | setting 6, mask 0xff | -128..127 | 0 | exposed |
| 17 FLANGE+DLY+REV.1 | fx10 | MIX | Mix | Delay | setting 4, mask 0x7f | 0..127 | 64 | exposed |
| 17 FLANGE+DLY+REV.1 | fx11 | REVERB HF-CUT | Reverb High Frequency Cut | Delay | setting 2, mask 0x80 | Off / On | Off | exposed |
| 18 FLANGE+DLY+REV.2 | fx1 | DECAY-TIME | Decay Time | Effect | setting 0, mask 0x7f | 0..99 | 50 | exposed |
| 18 FLANGE+DLY+REV.2 | fx2 | REVERB MIX - FX1 | Reverb Mix - FX1 | Effect | setting 8, mask 0x7f | 0..127 | 32 | exposed |
| 18 FLANGE+DLY+REV.2 | fx3 | FX2 | FX2 | Effect | setting 9, mask 0x7f | 0..127 | 32 | exposed |
| 18 FLANGE+DLY+REV.2 | fx4 | RATE | Rate | Flanger | setting 2, mask 0x7f | 0..99 | 50 | exposed |
| 18 FLANGE+DLY+REV.2 | fx5 | MIN | Minimum | Flanger | setting 3, mask 0x7f | 0..127 | 50 | exposed |
| 18 FLANGE+DLY+REV.2 | fx6 | MAX | Maximum | Flanger | setting 7, mask 0x7f | 0..127 | 100 | exposed |
| 18 FLANGE+DLY+REV.2 | fx7 | FEEDBACK | Feedback | Flanger | setting 1, mask 0xff | -128..127 | -96 | exposed |
| 18 FLANGE+DLY+REV.2 | fx8 | TIME | Time | Delay | setting 5, mask 0xff | 0..200 | 200 | exposed |
| 18 FLANGE+DLY+REV.2 | fx9 | REGEN | Regeneration | Delay | setting 6, mask 0xff | -128..127 | 64 | exposed |
| 18 FLANGE+DLY+REV.2 | fx10 | MIX | Mix | Delay | setting 4, mask 0x7f | 0..127 | 13 | exposed |
| 18 FLANGE+DLY+REV.2 | fx11 | REVERB HF-CUT | Reverb High Frequency Cut | Delay | setting 2, mask 0x80 | Off / On | Off | exposed |
| 19 DLY+FLANGE+REV.3 | fx1 | DECAY-TIME | Decay Time | Effect | setting 0, mask 0x7f | 0..99 | 50 | exposed |
| 19 DLY+FLANGE+REV.3 | fx2 | REVERB MIX - FX1 | Reverb Mix - FX1 | Effect | setting 8, mask 0x7f | 0..127 | 32 | exposed |
| 19 DLY+FLANGE+REV.3 | fx3 | FX2 | FX2 | Effect | setting 9, mask 0x7f | 0..127 | 32 | exposed |
| 19 DLY+FLANGE+REV.3 | fx4 | RATE | Rate | Flanger | setting 2, mask 0x7f | 0..99 | 50 | exposed |
| 19 DLY+FLANGE+REV.3 | fx5 | MIN | Minimum | Flanger | setting 3, mask 0x7f | 0..127 | 60 | exposed |
| 19 DLY+FLANGE+REV.3 | fx6 | MAX | Maximum | Flanger | setting 7, mask 0x7f | 0..127 | 80 | exposed |
| 19 DLY+FLANGE+REV.3 | fx7 | FEEDBACK | Feedback | Flanger | setting 1, mask 0xff | -128..127 | -102 | exposed |
| 19 DLY+FLANGE+REV.3 | fx8 | TIME | Time | Delay | setting 5, mask 0xff | 0..200 | 100 | exposed |
| 19 DLY+FLANGE+REV.3 | fx9 | REGEN | Regeneration | Delay | setting 6, mask 0xff | -128..127 | 64 | exposed |
| 19 DLY+FLANGE+REV.3 | fx10 | MIX | Mix | Delay | setting 4, mask 0x7f | 0..127 | 32 | exposed |
| 19 DLY+FLANGE+REV.3 | fx11 | REVERB HF-CUT | Reverb High Frequency Cut | Delay | setting 2, mask 0x80 | Off / On | On | exposed |
| 20 ROTO-SPKR+DELAY | fx1 | DELAY | Delay | Effect | setting 7, mask 0xff | 0..250 | 120 | exposed |
| 20 ROTO-SPKR+DELAY | fx2 | EFFECT MIX - FX1 | Effect Mix - FX1 | Effect | setting 8, mask 0x7f | 0..127 | 7 | exposed |
| 20 ROTO-SPKR+DELAY | fx3 | FX2 | FX2 | Effect | setting 9, mask 0x7f | 0..127 | 39 | exposed |
| 20 ROTO-SPKR+DELAY | fx4 | SLOW | Slow | High Rotor | setting 5, mask 0x7f | 0..99 | 15 | exposed |
| 20 ROTO-SPKR+DELAY | fx5 | FAST | Fast | High Rotor | setting 6, mask 0x7f | 0..99 | 90 | exposed |
| 20 ROTO-SPKR+DELAY | fx6 | LO-ROTOR | Low Rotor | High Rotor | setting 2, mask 0x80 | Off / On | On | exposed |
| 20 ROTO-SPKR+DELAY | fx7 | MODSRC | Modulation Source | High Rotor | setting 4, mask 0xf | Key Gate / Keyboard / Velocity / Pressure / Pitch Wheel / Modulation Wheel / Modulation Pedal / Xcontrol / Sustain Pedal / Timbre / Patch Select / Off | Modulation Wheel | exposed; Key Gate, Keyboard, Velocity and Off work, the 8 other sources are not connected |
| 20 ROTO-SPKR+DELAY | fx8 | MODE | Mode | High Rotor | setting 4, mask 0xf0 | Continuous / Switch / Toggle | Continuous | exposed |
| 20 ROTO-SPKR+DELAY | fx9 | LAG | Lag | Feedback | setting 0, mask 0x7f | 0..100 | 20 | exposed |
| 20 ROTO-SPKR+DELAY | fx10 | REPEATS | Repeats | Feedback | setting 3, mask 0xff | -128..127 | 19 | exposed |
| 20 ROTO-SPKR+DELAY | fx11 | AMOUNT | Amount | Feedback | setting 1, mask 0xff | -128..127 | 0 | exposed |
| 20 ROTO-SPKR+DELAY | fx12 | STEREO-WIDTH | Stereo Width | Feedback | setting 2, mask 0x7f | 0..127 | 127 | exposed |
| 21 DIRTY-ROTO+DELAY | fx1 | DELAY | Delay | Effect | setting 7, mask 0xff | 0..250 | 120 | exposed |
| 21 DIRTY-ROTO+DELAY | fx2 | EFFECT MIX - FX1 | Effect Mix - FX1 | Effect | setting 8, mask 0x7f | 0..127 | 5 | exposed |
| 21 DIRTY-ROTO+DELAY | fx3 | FX2 | FX2 | Effect | setting 9, mask 0x7f | 0..127 | 39 | exposed |
| 21 DIRTY-ROTO+DELAY | fx4 | SLOW | Slow | High Rotor | setting 5, mask 0x7f | 0..99 | 10 | exposed |
| 21 DIRTY-ROTO+DELAY | fx5 | FAST | Fast | High Rotor | setting 6, mask 0x7f | 0..99 | 90 | exposed |
| 21 DIRTY-ROTO+DELAY | fx6 | OVERDRIVE | Overdrive | High Rotor | setting 2, mask 0xf0 | 00 / 07 / 13 / 20 / 27 / 33 / 40 / 47 / 53 / 60 / 67 / 73 / 80 / 87 / 93 / 99 | 40 | exposed |
| 21 DIRTY-ROTO+DELAY | fx7 | MODSRC | Modulation Source | High Rotor | setting 4, mask 0xf | Key Gate / Keyboard / Velocity / Pressure / Pitch Wheel / Modulation Wheel / Modulation Pedal / Xcontrol / Sustain Pedal / Timbre / Patch Select / Off | Patch Select | exposed; Key Gate, Keyboard, Velocity and Off work, the 8 other sources are not connected |
| 21 DIRTY-ROTO+DELAY | fx8 | MODE | Mode | High Rotor | setting 4, mask 0xf0 | Continuous / Switch / Toggle | Toggle | exposed |
| 21 DIRTY-ROTO+DELAY | fx9 | LAG | Lag | Feedback | setting 0, mask 0x7f | 0..100 | 20 | exposed |
| 21 DIRTY-ROTO+DELAY | fx10 | REPEATS | Repeats | Feedback | setting 3, mask 0xff | -128..127 | 25 | exposed |
| 21 DIRTY-ROTO+DELAY | fx11 | AMOUNT | Amount | Feedback | setting 1, mask 0xff | -128..127 | -16 | exposed |
| 21 DIRTY-ROTO+DELAY | fx12 | LO-ROTOR VOL | Low Rotor Volume | Feedback | setting 2, mask 0xf | 00 / 07 / 13 / 20 / 27 / 33 / 40 / 47 / 53 / 60 / 67 / 73 / 80 / 87 / 93 / 99 | 40 | exposed |

## Not applicable (one line each, with the reason)

- Voice output Aux: the real unit has a separate aux output jack pair; DEViLBOX has one stereo output, and Aux sounds as Dry.
- Units of the settings (milliseconds, Hz): the firmware prints plain numbers on these pages; none is read, none is invented.
- Print form of field kind 0x11: not read from the handler; the panel shows the plain number the chip gets.
- Effect stored per VFX program: the engine stores no factory programs; the effect is stored per DEViLBOX instrument.

## Open points

- CLOSED 2026-12-27, modulation: the firmware's 12 ms effect routine (0xc09634) asks routine 0xc096d8 for the chosen
  source. Source 0 (Key Gate) is the latch 0xff874a, set to 127 by a key-on (0xc07912) and cleared when read. Sources
  1..10 are bytes at 0xffa386 + the word of table 0xc14b7c: 1 Keyboard 0xffa3a8, 2 Velocity 0xffa3a9 (both written at
  key-on, 0xc0a51e), 3 Pressure 0xffa3a2, 4 Pitch Wheel 0xffa38e, 5 Modulation Wheel 0xffa390, 6 Modulation Pedal
  0xffa396, 7 Xcontrol 0xffa394, 8 Sustain Pedal 0xffa39a, 9 Timbre 0xffa39e, 10 Patch Select 0xffa392 (controllers
  written at 0xc02602); 11..15 give 0 (Off). The value is a byte used as 0..127 (amount * value >> 7).
  Export `mame_vfx_fx_set_controller` (`VfxEffects::set_controller` in `src/engine/chips/mame/vfx_effects.h`, addresses
  read from the ROM table); `VFXSynth.keyOn` feeds 0 = 127, 1 = MIDI key number, 2 = velocity 0..127. Test: "a
  modulation source the instrument has moves the effect; one it does not have is the same as Off" in
  `src/engine/vfx/__tests__/vfxEffectsThroughSynth.test.ts` (prints the output difference against Off per effect and source).
  Not read: the scale of the firmware's own key number at 0xff8497 (the MIDI key number is sent as it is), and what
  the real VFX writes for the 8 sources this instrument lacks.
- CLOSED 2026-12-27: an effect chosen by a MIDI controller (`mamevfx.effect`) loads the defaults of the new effect, by the
  same `vfxEffectDefaults` the panel select uses (route field `alongside` in `src/midi/performance/parameterRouter.ts`;
  test in `hardware/__tests__/vl1MidiRoutes.test.tsx`). A turn inside the same effect keeps the knobs.
- CLOSED 2026-12-27: knob-page rows for effect, output and fx1..fx12 in `src/midi/performance/standalonePages.ts` VFX_ROWS
  (named Effect Setting 1..12: the names belong to the chosen effect).
- CLOSED 2026-12-27: `src/constants/synthHelp.ts` MAMEVFX text (clock 15.238 MHz, the effects, the firmware files).
- CLOSED 2026-12-27, not yet run against the rebuilt wasm (ledger row VFX-PLOTS): the effect section has its plot,
  and it is measured, not drawn from a model. Export `mame_vfx_fx_impulse` (`VfxEffects::impulse` in
  `src/engine/chips/mame/vfx_effects.h`) loads the chosen effect with the 10 stored setting bytes into a chip of its
  own, puts one full scale sample on the input pair the voices go to (Voice Output: Dry, FX1 or FX2) and returns the
  highest output level of each of 240 stretches of 248 chip samples (2.0 s). `MAMEEngine.vfxEffectImpulse`,
  `src/components/instruments/curves/vfxCurves.ts` (level in dB over seconds, 0 to -96 dB) and a `CurveCanvas` under
  the 12 setting knobs of `VFXFrontPanel.tsx`; taken again 80 ms after a setting byte, the effect or the input changes.
  No modulation source is fed during the measurement (no key is down), so a setting that only acts through a
  modulation source does not move the line. Tests: `curves/__tests__/vfxCurves.test.tsx` (real panel, knob moves the
  stroke) and "answers one click" in `src/engine/__tests__/vfxEffectsChip.test.ts` (all 22 effects on the real chip).
  Sections with no plot: the 14 voice knobs (the voice is the ES5506 playing the user's wave ROM through values this
  panel sets directly; no envelope or filter law of the firmware is read, so no curve can be drawn without inventing it).
