# Amiga Hybrid pattern commands (.hyb)

Up to four commands per cell. In set_cell and set_cells: effTyp = command, eff = first parameter byte, eff2 = second parameter
byte. Extra commands: effTyp3 with eff3 and eff4, effTyp5 with eff5 and eff6, effTyp7 with eff7 and eff8. effTyp2, effTyp4, effTyp6
and effTyp8 stay 0. Commands 0x03, 0x09, 0x15 and 0x18 work only as the first one. "eff:eff2" is one 16-bit number, eff x 256 + eff2.

Note 1 to 96, 97 is note off. Volume column 0x10 to 0x50 is volume 0 to 64; 0 is no volume.

## Commands

- effTyp 1 (0x01): slide up. eff:eff2 = step in 1/64 semitone, added on every tick; the note stays there.
- effTyp 2 (0x02): slide down. eff:eff2 = step in 1/64 semitone, taken off on every tick; the note stays there.
- effTyp 3 (0x03): slide to note. eff:eff2 = step in 1/64 semitone per tick towards the note of the cell; without a sounding note the note starts normally.
- effTyp 4 (0x04): vibrato. eff = rate, added to the phase on every tick (256 is one cycle); eff2 = depth; sine.
- effTyp 5 (0x05): arpeggio. the ticks go round note, note + eff, note + eff2, in semitones.
- effTyp 6 (0x06): volume slide. on every tick eff is added and eff2 taken off; held from 0 to 64.
- effTyp 7 (0x07): set pan. eff = 0; eff2 = pan, 0 left, 128 centre, 255 right; does nothing in a song with four channels.
- effTyp 8 (0x08): note cut. eff = 0; eff2 = tick on which the note is cut.
- effTyp 9 (0x09): note delay. eff = 0; eff2 = tick on which the whole cell is played.
- effTyp 10 (0x0A): sample offset. eff:eff2 x 256 bytes into the sample; sample instruments only; behind the end it goes to the end.
- effTyp 11 (0x0B): jump to order. eff:eff2 = order position, below the number of orders.
- effTyp 12 (0x0C): pattern break. eff = 0; eff2 = row of the next pattern.
- effTyp 13 (0x0D): ticks per row. eff = 0; eff2 = 1 to 255.
- effTyp 14 (0x0E): samples per tick. eff:eff2 = 1 or more; the tempo at the mix rate of the song.
- effTyp 16 (0x10): set parameter. eff = parameter number (list below), eff2 = value, held inside the range of the parameter.
- effTyp 17 (0x11): slide parameter. eff = parameter number, eff2 = signed step (0x80 to 0xFF go down) on every tick; held from 0 to the limit.
- effTyp 18 (0x12): acid note. eff = 0; eff2 = 1 accent, 2 slide, 3 both; read when the note of the cell starts.
- effTyp 19 (0x13): ProTracker slide up. eff = 0; eff2 = ProTracker periods taken off on every tick but the first, down to 113.
- effTyp 20 (0x14): ProTracker slide down. eff = 0; eff2 = ProTracker periods added on every tick but the first, up to 856.
- effTyp 21 (0x15): ProTracker slide to note. eff = 0; eff2 = ProTracker periods per tick towards the note of the cell, on every tick but the first; 0 takes the last speed, no note goes on to the last one.
- effTyp 22 (0x16): ProTracker vibrato. eff = 0; eff2 = speed in the high digit, depth in the low digit; a digit 0 takes the last one; not on the first tick.
- effTyp 23 (0x17): ProTracker volume slide. eff = 0; eff2 = up in the high digit, down in the low digit; up wins; on every tick but the first.
- effTyp 24 (0x18): ProTracker slide to note and volume slide. eff = 0; eff2 = the volume slide as in 0x17; the slide to note goes on as with 0x15 and 0.
- effTyp 25 (0x19): ProTracker vibrato and volume slide. eff = 0; eff2 = the volume slide as in 0x17; the vibrato goes on as with 0x16 and 0.
- effTyp 26 (0x1A): pattern loop. eff = 0; eff2 = 0 marks the row where the loop of this track begins, 1 to 15 goes back to it that many times.
- effTyp 27 (0x1B): step sample start. eff:eff2 = signed step x 256 bytes from the last sample start of the track, which 0x0A sets; past the end it starts at 0, before the beginning at the last whole step; sample instruments only.

There is no command 0x0F. Commands 0x01 to 0x12 have no memory: a parameter of 0 is 0, not the last value. 0x15, 0x16, 0x18 and
0x19 have the memory of ProTracker. Command 0 with a parameter, a number not listed, or a parameter out of the range above is
refused by the player: the cell is not saved and the export names it.

Commands 0x13 to 0x1A do on every tick what effects 1, 2, 3, 4, A, 5, 6 and E6 of ProTracker do. The pitch commands count in
ProTracker periods and know notes 37 to 72 (C-1 to B-3 of ProTracker). Do not mix them with 0x01 to 0x04 on one note. Bit 2 of the
song flags gives every note the exact pitch of the ProTracker period table, with Fine Tune in steps of 8 for its finetune.

## Codes in the grid and in cell text

The grid and the cell text of the MCP (`effStr`) write a cell as ProTracker writes an effect: one character for the command, then
eff2 as two hex digits, or eff and eff2 as four where the command uses both. `effHelp` is the same cell in words. effTyp, eff and
eff2 in set_cell stay the numbers above; the code is only how the cell is shown and typed. The table is `HYBRID_CODE_ROWS` in
`src/engine/amigahybrid/amigaHybridCommands.ts`. A command that does what a ProTracker effect does has that effect's digit.
Pattern loop is written E6x. A command number the format does not have is written `?`.

- `U` Slide Up (0x01): four digits
- `L` Slide Down (0x02): four digits
- `G` Slide to Note (0x03): four digits
- `H` Vibrato (0x04): four digits
- `0` Arpeggio (0x05): four digits
- `V` Volume Slide (0x06): four digits
- `8` Pan (0x07): two digits
- `K` Note Cut (0x08): two digits
- `W` Note Delay (0x09): two digits
- `9` Sample Offset (0x0A): four digits
- `B` Jump to Order (0x0B): four digits
- `D` Pattern Break (0x0C): two digits
- `F` Ticks per Row (0x0D): two digits
- `T` Samples per Tick (0x0E): four digits
- `S` Set a Knob (0x10): four digits
- `Z` Slide a Knob (0x11): four digits
- `Q` Acid Note (0x12): two digits
- `1` ProTracker Slide Up (0x13): two digits
- `2` ProTracker Slide Down (0x14): two digits
- `3` ProTracker Slide to Note (0x15): two digits
- `4` ProTracker Vibrato (0x16): two digits
- `A` ProTracker Volume Slide (0x17): two digits
- `5` ProTracker Glide and Volume (0x18): two digits
- `6` ProTracker Vibrato and Volume (0x19): two digits
- `E` Pattern Loop (0x1A): two digits
- `O` Step Sample Start (0x1B): four digits

`C` is not a command of the file. Typed in an effect column with two digits (00 to 40), it empties that effect column and sets the
volume of the row, as ProTracker's Cxx. The volume column shows it: C00 as 10, C40 as 50.

The grid shows the knob codes S and Z of a track in a knob column of their own, left of the effect columns; the hover help
gives the knob name and the value. That is the look only: in the file and in set_cell a knob command stays in the command place
it has. A code typed in an effect column of a row with a knob code goes to the next free command place of the row. The codes 3, 5,
G and W work only from the first command place: beside a knob code they take that place and the knob code moves to the second.
Another command in the first place keeps them out.

Accent and slide of an acid note are not written in the effect cell: they are the marks A and S of the flag columns (set_cell
flag1 = 1 accent, flag2 = 2 slide), as on a DB303 track, and are saved as command 0x12. The marks take one of the four
commands of the cell, the first free one; a row with more is not saved in full, and the export says so. `Q` shows only an acid note without a mark.

## From a ProTracker module

`amiga-hybrid-wasm/src/mod_to_hyb.c` turns a module of 4 channels and 31 samples into a song file. Notes, instrument numbers, orders and
sample bytes stay; the commands become: 0xy 0x05, 1xx 0x13, 2xx 0x14, 3xx 0x15, 4xy 0x16, 5xy 0x18, 6xy 0x19, 9xx 0x0A, Axy 0x17, Bxx 0x0B,
Cxx the volume column, Dxx 0x0C, E6x 0x1A, ECx 0x08, EDx 0x09, Fxx 0x0D or from 0x20 up 0x0E. 7xy, 8xx, and every other Exy that does
something are left out. Every cell that will not sound as in ProTracker is in the report of the converter (`MOD_REPORT_TEXTS` in
`src/lib/import/formats/amigaHybridWasm.ts`), and the export dialog shows it.

## Parameter numbers of commands 0x10 and 0x11

00 to 2F change the instrument parameters of the track, until the next instrument number in that track loads them again. They
do nothing before the track has an instrument. 80 and up change the effects of the whole song. Other numbers do nothing.
A byte with bits holds several switches: write all of them at once.

### Sample instrument

- 00: Volume (voice)
- 01: Pan (voice)
- 02: Transpose (voice)
- 03: Fine Tune (voice)
- 04: Delay 1 (sends)
- 05: Delay 2 (sends)
- 06: Reverb (sends)
- 07: Chorus (sends)
- 08: Attack (amplitude)
- 09: Decay (amplitude)
- 0A: Sustain (amplitude)
- 0B: Release (amplitude)
- 0C bit 0: Linear Interpolation (sample)
- 0C bit 1: Filter (filter)
- 0C bit 2: Drive (drive)
- 0D: Base Note (sample)
- 0E: Filter Type (filter): 0 Low Pass, 1 Band Pass, 2 High Pass
- 0F: Cutoff (filter)
- 10: Resonance (filter)
- 11: Amount (filter envelope)
- 12: Attack (filter envelope)
- 13: Decay (filter envelope)
- 14: Sustain (filter envelope)
- 15: Release (filter envelope)
- 16: Key Follow (filter)
- 17: Amount (drive)
- 18: Rate (lfo)
- 19: Shape (lfo): 0 Sine, 1 Triangle, 2 Saw, 3 Square
- 1A: To Pitch (lfo)
- 1B: To Cutoff (lfo)

### Synth instrument

- 00: Volume (voice)
- 01: Pan (voice)
- 02: Transpose (voice)
- 03: Fine Tune (voice)
- 04: Delay 1 (sends)
- 05: Delay 2 (sends)
- 06: Reverb (sends)
- 07: Chorus (sends)
- 08: Attack (amplitude)
- 09: Decay (amplitude)
- 0A: Sustain (amplitude)
- 0B: Release (amplitude)
- 0C bit 0: Oscillator 2 (oscillator 2)
- 0C bit 1: Filter (filter)
- 0C bit 2: Drive (drive)
- 0D: Wave (oscillator 1): 0 Saw, 1 Pulse, 2 Triangle, 3 Sine, 4 Noise, 5 Wavetable 1, 6 Wavetable 2, 7 Wavetable 3, 8 Wavetable 4, 9 Wavetable 5, 10 Wavetable 6, 11 Wavetable 7, 12 Wavetable 8
- 0E: Pulse Width (oscillator 1)
- 0F: Wave (oscillator 2): 0 Saw, 1 Square, 2 Triangle, 3 Sine, 4 Noise
- 10: Pitch (oscillator 2)
- 11: Detune (oscillator 2)
- 12: Level (oscillator 2)
- 13: Glide Time (pitch)
- 14: Filter Type (filter): 0 Low Pass, 1 Band Pass, 2 High Pass
- 15: Cutoff (filter)
- 16: Resonance (filter)
- 17: Amount (filter envelope)
- 18: Attack (filter envelope)
- 19: Decay (filter envelope)
- 1A: Sustain (filter envelope)
- 1B: Release (filter envelope)
- 1C: Key Follow (filter)
- 1D: Amount (drive)
- 1E: Rate (lfo)
- 1F: Shape (lfo): 0 Sine, 1 Triangle, 2 Saw, 3 Square
- 20: To Pitch (lfo)
- 21: To Cutoff (lfo)
- 22: To Pulse Width (lfo)
- 23: Envelope Amount (pitch)
- 24: Envelope Decay (pitch)
- 25: Unison Voices (unison)
- 26: Unison Detune (unison)
- 27: Unison Spread (unison)
- 28: Phase Modulation Amount (phase modulation)
- 29: Position (wavetable)
- 2A: Position Envelope Amount (wavetable)
- 2B: Position Low Frequency Oscillator Amount (wavetable)
- 2C: Vowel (vowel)
- 2D: Vowel Amount (vowel)
- 2E: Vowel Envelope Amount (vowel)
- 2F: Vowel Low Frequency Oscillator Amount (vowel)

### Acid instrument

- 00: Volume (voice)
- 01: Pan (voice)
- 02: Transpose (voice)
- 03: Fine Tune (voice)
- 04: Delay 1 (sends)
- 05: Delay 2 (sends)
- 06: Reverb (sends)
- 07: Chorus (sends)
- 08: Attack (amplitude)
- 09: Decay (amplitude)
- 0A: Sustain (amplitude)
- 0B: Release (amplitude)
- 0C: Wave (oscillator 1): 0 Saw, 1 Square
- 0D: Cutoff (acid)
- 0E: Resonance (acid)
- 0F: Envelope Modulation (acid)
- 10: Decay (acid)
- 11: Accent (acid)
- 12: Slide Time (pitch)
- 13: Drive (drive)
- 15 bit 0: Oversampling (acid)
- 16: Grit (drive): a gain of 64^(value/255) into the saturation after the ladder. What the gain adds in loudness is taken back, so the line stays about as loud as without Grit; at the top the accents sit 4 to 5 dB over the body.

### Song effects

- 80: Time Left (delay 1)
- 81: Time Right (delay 1)
- 82: Feedback (delay 1)
- 84: Time Left (delay 2)
- 85: Time Right (delay 2)
- 86: Feedback (delay 2)
- 88: Size (reverb)
- 89: Decay (reverb)
- 8A: Damping (reverb)
- 8B: Reverb Motion (reverb)
- 8C: Rate (chorus)
- 8D: Depth (chorus)
- 8E: Base Delay (chorus)
- 90: Master Level (output)
- 91: Soft Limit Knee (output)
- 92: Duck Source (ducking)
- 93: Duck Release (ducking)
- 94: Compressor Threshold (compressor)
- 95: Compressor Ratio (compressor)
- 96: Compressor Attack (compressor)
- 97: Compressor Release (compressor)
- 98: Compressor Makeup (compressor)
- 99: Stereo Width (output)
- 9A: Reverb Pre-Delay (reverb)
- 9B: Duck Amount (ducking)
- 9C bit 0: Track 9 (not ducked)
- 9C bit 1: Track 10 (not ducked)
- 9C bit 2: Track 11 (not ducked)
- 9C bit 3: Track 12 (not ducked)
- 9C bit 4: Track 13 (not ducked)
- 9C bit 5: Track 14 (not ducked)
- 9C bit 6: Track 15 (not ducked)
- 9C bit 7: Track 16 (not ducked)
- 9D bit 0: Track 1 (not ducked)
- 9D bit 1: Track 2 (not ducked)
- 9D bit 2: Track 3 (not ducked)
- 9D bit 3: Track 4 (not ducked)
- 9D bit 4: Track 5 (not ducked)
- 9D bit 5: Track 6 (not ducked)
- 9D bit 6: Track 7 (not ducked)
- 9D bit 7: Track 8 (not ducked)
