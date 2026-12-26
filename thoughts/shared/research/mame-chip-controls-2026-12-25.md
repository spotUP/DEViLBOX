# MAME game chips: controls against registers (2026-12-25)

List only, nothing here is repaired. "Exposed" compares the panel (`src/constants/chipParameters.ts`) with the
parameters the wrapper accepts (`wasm/chip-players/mame-wasm/<chip>/`). A wrapper can itself hide registers, as the
MSM5232 one did; where the chip's own register map was not read against the wrapper, the row says "register map not checked".

## Something is missing

| Chip | Wrapper parameters or registers | Exposed | Missing |
|------|------|------|------|
| MSM5232 | 14 chip registers plus solo outputs | all but one bit (since today) | Control bit 5, envelope level from an external voltage: the board supplies it, not applicable |
| TMS5220 | volume, chirp, K1-K10, energy, pitch, noise, stereo, brightness, speech pitch offset | 11 | K4 to K10 index, speech pitch offset |
| SP0250 | vowel, voiced, brightness, stereo, volume, filter mix | 5 of 6 | Filter mix; an earlier check found it has no function, so it was taken off the panel |
| FZ PCM | wave, attack, release, loop mode, volume, filter cutoff | 5 of 6 | Filter cutoff |
| TMS36XX | stop enable mask, decay, speed and others | 6 of 6 | One mask for all six stops, and the decay time per stop is lumped |
| SNKWave | volume, waveform, stereo width, detune | 4 of 4 | The wave memory is not editable |
| K054539 | 3 parameters | volume, reverb on | One wrapper parameter; per-voice pan, reverb send and pitch: register map not checked |
| AICA | volume | 1 of 1 | Wrapper has volume only; envelope, filter, LFO registers have no parameter |
| SCSP | volume | 1 | As AICA: envelope, LFO, FM registers have no parameter |
| C352 | volume | 1 | Wrapper has volume only; register map not checked |
| RF5C400 | volume | 1 | Register map not checked |
| ICS2115 | volume, active oscillators | 2 | Register map not checked |
| SWP30 | volume | 1 | Register map not checked |
| ZSG-2 | volume, attack, release | 3 | Register map not checked |
| KS0164 | volume, attack, release | 3 | Register map not checked |
| SWP00 | volume, filter cutoff, attack, release | 4 | Register map not checked |
| MultiPCM, SWP20 | volume, voice | 2 | No engine behind the entry |

## Every wrapper parameter is on the panel (register map not checked)

Astrocade 8, SN76477 13, ASC 9, ES5503 8, MEA8000 9, Votrax 7, YMOPQ (8 and 11 per operator), TIA 6, uPD931 8, uPD933 11,
S14001A 6, VLM5030 6, HC55516 6, YMF271 16, TR707 13, VASynth 8, CEM3394 8, CMI 8, PS1SPU 26, RolandGP about 45,
Roland SA (volume, preset, chorus, tremolo, phaser).

First candidates for the same treatment as the MSM5232: TMS5220 K4 to K10, FZ filter cutoff, then AICA and SCSP.
