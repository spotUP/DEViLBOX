# Roland GP (TC6116) parameter audit - 2026-12-25

Upstream: Nuked-SC55 `src/pcm.cpp` and `pcm.h` @ 0410d614, unmodified in
`wasm/chip-players/mame-wasm/rolandgp/upstream/`; `mcu.h` and `mcu_interrupt.h` in `compat/` are ours.
Licence: GPL version 2 or (at your option) any later version, copyright (C) 2021, 2024 nukeykt. DEViLBOX is GPL
version 3 or later, so it may ship, with the notices, the licence copy and the source kept.
Sources read: `PCM_Write`, `PCM_Read`, `calc_tv`, `addclip20`, `multi`, `PCM_Update` and `unscramble`.

The chip has no front panel. A "control" is a register field that the program of the instrument writes for each voice, or
for the reverb and chorus. Registers are named as in `pcm.cpp`: `ram1` has the 20-bit words, `ram2` the 16-bit words.

Result: 45 of 45 controls exposed. Not applicable: 13, listed below with reasons.

Editor control: `ChipSynthControls` from `CHIP_SYNTH_DEFS.MAMERolandGP`. Faceplate: `hardware/RolandGPHardware.tsx`.

| # | Control | Range | Upstream register | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|---------|-------|-------------------|------------|----------------|-------------------|------------|--------|
| 1 | Volume | 0 to 1 | none, output level of RolandGPSynth.cpp | `volume` | Volume | knob | `mamerolandgp.volume` | exposed |
| 2 | Wave Bank | 0 to 3 | ram2[7] bits 8-11 | `bank` | Wave Bank | 4 buttons | `mamerolandgp.bank` | exposed |
| 3 | Start Coarse | 0 to 255 | ram1[4] high part | `startCoarse` | Start Coarse | knob | `mamerolandgp.startCoarse` | exposed |
| 4 | Start Fine | 0 to 4095 | ram1[4] low 12 bits | `startFine` | Start Fine | knob | `mamerolandgp.startFine` | exposed |
| 5 | Loop Coarse | 0 to 255 | ram1[2] high part | `loopCoarse` | Loop Coarse | knob | `mamerolandgp.loopCoarse` | exposed |
| 6 | Loop Fine | 0 to 4095 | ram1[2] low 12 bits | `loopFine` | Loop Fine | knob | `mamerolandgp.loopFine` | exposed |
| 7 | End Coarse | 0 to 255 | ram1[0] high part | `endCoarse` | End Coarse | knob | `mamerolandgp.endCoarse` | exposed |
| 8 | End Fine | 0 to 4095 | ram1[0] low 12 bits | `endFine` | End Fine | knob | `mamerolandgp.endFine` | exposed |
| 9 | Loop Mode | 0 to 1 | ram2[7] bit 0x40 | `loopMode` | Loop Mode | button + light | `mamerolandgp.loopMode` | exposed |
| 10 | Direction | 0 to 1 | ram2[7] bit 0x80 | `reverse` | Direction | button + light | `mamerolandgp.reverse` | exposed |
| 11 | Root Key | 0 to 127 | ram2[0] pitch | `rootKey` | Root Key | knob | `mamerolandgp.rootKey` | exposed |
| 12 | Transpose | -24 to 24 | ram2[0] pitch | `transpose` | Transpose | knob | `mamerolandgp.transpose` | exposed |
| 13 | Fine Tune | -100 to 100 | ram2[0] pitch | `fineTune` | Fine Tune | knob | `mamerolandgp.fineTune` | exposed |
| 14 | Attack Speed | 1 to 175 | ram2[3] speed byte | `attackSpeed` | Attack Speed | knob | `mamerolandgp.attackSpeed` | exposed |
| 15 | Attack Curve | 0 to 1 | ram2[3] speed byte, curve rows | `attackCurve` | Attack Curve | button + light | `mamerolandgp.attackCurve` | exposed |
| 16 | Decay Speed | 1 to 175 | ram2[3] speed byte | `decaySpeed` | Decay Speed | knob | `mamerolandgp.decaySpeed` | exposed |
| 17 | Decay Curve | 0 to 1 | ram2[3] speed byte, curve rows | `decayCurve` | Decay Curve | button + light | `mamerolandgp.decayCurve` | exposed |
| 18 | Sustain Level | 0 to 255 | ram2[3] target byte | `sustainLevel` | Sustain Level | knob | `mamerolandgp.sustainLevel` | exposed |
| 19 | Release Speed | 1 to 175 | ram2[3] speed byte | `releaseSpeed` | Release Speed | knob | `mamerolandgp.releaseSpeed` | exposed |
| 20 | Release Curve | 0 to 1 | ram2[3] speed byte, curve rows | `releaseCurve` | Release Curve | button + light | `mamerolandgp.releaseCurve` | exposed |
| 21 | Second Level | 0 to 255 | ram2[4] target byte | `level2` | Second Level | knob | `mamerolandgp.level2` | exposed |
| 22 | Second Level Speed | 1 to 175 | ram2[4] speed byte | `level2Speed` | Second Level Speed | knob | `mamerolandgp.level2Speed` | exposed |
| 23 | Second Level Curve | 0 to 1 | ram2[4] speed byte, curve rows | `level2Curve` | Second Level Curve | button + light | `mamerolandgp.level2Curve` | exposed |
| 24 | Filter Mode | 0 to 1 | ram2[6] bit 1 | `filterMode` | Filter Mode | button + light | `mamerolandgp.filterMode` | exposed |
| 25 | Cutoff Start | 0 to 255 | ram2[5] level at key on | `cutoffStart` | Cutoff Start | knob | `mamerolandgp.cutoffStart` | exposed |
| 26 | Cutoff | 0 to 255 | ram2[5] target byte | `cutoff` | Cutoff | knob | `mamerolandgp.cutoff` | exposed |
| 27 | Cutoff Speed | 1 to 175 | ram2[5] speed byte | `cutoffSpeed` | Cutoff Speed | knob | `mamerolandgp.cutoffSpeed` | exposed |
| 28 | Cutoff Curve | 0 to 1 | ram2[5] speed byte, curve rows | `cutoffCurve` | Cutoff Curve | button + light | `mamerolandgp.cutoffCurve` | exposed |
| 29 | Resonance | 0 to 124 | ram2[6] damping (127 - value) | `resonance` | Resonance | knob | `mamerolandgp.resonance` | exposed |
| 30 | Volume Left | -127 to 127 | ram2[1] left byte | `volumeLeft` | Volume Left | knob | `mamerolandgp.volumeLeft` | exposed |
| 31 | Volume Right | -127 to 127 | ram2[1] right byte | `volumeRight` | Volume Right | knob | `mamerolandgp.volumeRight` | exposed |
| 32 | Reverb Send | 0 to 127 | ram2[2] reverb byte | `reverbSend` | Reverb Send | knob | `mamerolandgp.reverbSend` | exposed |
| 33 | Chorus Send | 0 to 127 | ram2[2] chorus byte | `chorusSend` | Chorus Send | knob | `mamerolandgp.chorusSend` | exposed |
| 34 | Reverb Level | 0 to 127 | slots 28-30, reverb words | `reverbLevel` | Reverb Level | knob | `mamerolandgp.reverbLevel` | exposed |
| 35 | Reverb Decay | 0 to 120 | slots 28-30, reverb words | `reverbDecay` | Reverb Decay | knob | `mamerolandgp.reverbDecay` | exposed |
| 36 | Reverb Size | 20 to 100 | slots 28-30, reverb words | `reverbSize` | Reverb Size | knob | `mamerolandgp.reverbSize` | exposed |
| 37 | Reverb Damping | 0 to 60 | slots 28-30, reverb words | `reverbDamping` | Reverb Damping | knob | `mamerolandgp.reverbDamping` | exposed |
| 38 | Reverb Input Damping | 0 to 60 | slots 28-30, reverb words | `reverbInputDamping` | Reverb Input Damping | knob | `mamerolandgp.reverbInputDamping` | exposed |
| 39 | Chorus Level | 0 to 127 | slots 29 and 31, chorus words | `chorusLevel` | Chorus Level | knob | `mamerolandgp.chorusLevel` | exposed |
| 40 | Chorus Rate | 0.05 to 8 | slots 29 and 31, chorus words | `chorusRate` | Chorus Rate | knob | `mamerolandgp.chorusRate` | exposed |
| 41 | Chorus Depth | 1 to 400 | slots 29 and 31, chorus words | `chorusDepth` | Chorus Depth | knob | `mamerolandgp.chorusDepth` | exposed |
| 42 | Chorus Delay | 32 to 1200 | slots 29 and 31, chorus words | `chorusDelay` | Chorus Delay | knob | `mamerolandgp.chorusDelay` | exposed |
| 43 | Chorus Feedback | 0 to 28 | slots 29 and 31, chorus words | `chorusFeedback` | Chorus Feedback | knob | `mamerolandgp.chorusFeedback` | exposed |
| 44 | Chorus Input Damping | 0 to 60 | slots 29 and 31, chorus words | `chorusInputDamping` | Chorus Input Damping | knob | `mamerolandgp.chorusInputDamping` | exposed |
| 45 | Effect Link | -64 to 64 | slots 28-31, link between chorus and reverb | `effectLink` | Effect Link | knob | `mamerolandgp.effectLink` | exposed |

## Behaviour of the chip that a user meets

- The chip is silent without the wave ROMs of the user (`public/roms/rolandgp/rolandgp.zip`: ROM A and ROM B of the JV-880, 2 MB each).
  They are the MAME set jv880. They are not SC-88 ROMs, as the old text in the app said.
- Address = coarse x 4096 + fine, inside a bank of 1,048,576 samples.
- The output level is envelope 1 x envelope 2. Velocity scales envelope 1.
- A curved segment has a time constant that is a power of two frames, so a curved speed moves in steps.
- The filter runs away at a high cutoff with high resonance. The driver holds the cutoff below that point.
- Effect Link: positive sends the reverb into the chorus, negative the chorus into the reverb.

## Plots

- Volume Envelopes, Filter, Cutoff Sweep, Chorus Delay: laws in `curves/rolandGpCurveModels.ts`, from `calc_tv`, the voice filter and the driver.
- Reverb has no plot: a network of all-pass and delay lines with no single law to draw.
- Sample has no plot: the interface does not read the ROM of the user.

## Values that are ours, not Roland's

- The delay lengths and all-pass gains of the reverb. Roland's are in the control ROM, which the project does not have. Reverb Size scales all lengths together.
- The presets: regions found by measuring the wave ROMs, named by ROM and address. Loops were measured in tune at their root key.
- One-shot presets ("once") play at an unverified pitch: their root key is set to MIDI key 60, not measured.

## Not applicable (one line each, with the reason)

- Tone table and tone names: they are in the control ROM of the JV-880, which is not on disk.
- Output width, dither, offset and oversampling bits of register 0x3c: they belong to the converter of each instrument.
- Slot count and bank mode, register 0x3d: fixed by the instrument, 28 voices and JV-880 mode.
- Interrupt enable: there is no processor to interrupt.
- Wave ROM read address and data: a service path of the processor, not a sound setting.
- Voice mask: written by the driver at key on and key off.
- Channel select: written by the driver before each register.
- Pitch source slot: the driver gives each voice its own pitch.
- Key bit 0x20: written by the driver at key on.
- Phase, envelope level and filter state words: running state of the chip.
- Bits 12-15 of ram2[7]: set by the driver with the bank.
- Gains of the four short all-pass lines: fixed by the driver.
- Separate delay lengths: scaled together by Reverb Size.
