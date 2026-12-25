# PlayStation SPU parameter audit - 2026-12-25

Upstream: MAME `src/devices/sound/spu.cpp`, `spu_tables.cpp`, `spureverb.cpp`, unmodified in
`wasm/chip-players/mame-wasm/ps1spu/upstream/`. Licence: BSD-3-Clause; credit pSXAuthor and R. Belmont.
Sources read: the register enums and flag enums at the top of `spu.cpp`, `write()`, `update_voice_*`, `update_envelope()`,
`generate_noise()`, `process_until()`, the rate tables and the reverb presets.

The chip has no front panel. A "control" here is each register field that a game writes.

Result: 25 of 25 controls exposed. Not applicable: 14, listed below with reasons.

Editor control: `ChipSynthControls` from `CHIP_SYNTH_DEFS.MAMEPS1SPU`. Faceplate: `hardware/PS1SPUHardware.tsx`.

| # | Control | Kind | Upstream name | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|---------|------|---------------|------------|----------------|-------------------|------------|--------|
| 1 | Volume | added output level | none (driver, PS1SPUSynth.cpp process) | `volume` | Volume | knob Output | `mameps1spu.volume` | exposed |
| 2 | Wave (what the start address points at) | address register | spureg_voice addr, loader | `wave` | Wave (what the start address points at) | 8 buttons | `mameps1spu.wave` | exposed |
| 3 | Transpose | pitch register | spureg_voice pitch | `transpose` | Transpose | knob | `mameps1spu.transpose` | exposed |
| 4 | Fine Tune | pitch register | spureg_voice pitch | `fineTune` | Fine Tune | knob | `mameps1spu.fineTune` | exposed |
| 5 | Volume Left | voice register | spureg_voice voll | `volumeLeft` | Volume Left | knob Left | `mameps1spu.volumeLeft` | exposed |
| 6 | Volume Right | voice register | spureg_voice volr | `volumeRight` | Volume Right | knob Right | `mameps1spu.volumeRight` | exposed |
| 7 | Attack Mode | switch bit | adsl_am | `attackMode` | Attack Mode | button + light | `mameps1spu.attackMode` | exposed |
| 8 | Attack Rate | 7-bit field | adsl_ar_mask | `attackRate` | Attack Rate | knob | `mameps1spu.attackRate` | exposed |
| 9 | Decay Rate | 4-bit field | adsl_dr_mask | `decayRate` | Decay Rate | knob | `mameps1spu.decayRate` | exposed |
| 10 | Sustain Level | 4-bit field | adsl_sl_mask | `sustainLevel` | Sustain Level | knob | `mameps1spu.sustainLevel` | exposed |
| 11 | Sustain Mode | switch bit | srrr_sm | `sustainMode` | Sustain Mode | button + light | `mameps1spu.sustainMode` | exposed |
| 12 | Sustain Direction | switch bit | srrr_sd | `sustainDirection` | Sustain Direction | button + light | `mameps1spu.sustainDirection` | exposed |
| 13 | Sustain Rate | 7-bit field | srrr_sr_mask | `sustainRate` | Sustain Rate | knob | `mameps1spu.sustainRate` | exposed |
| 14 | Release Mode | switch bit | srrr_rm | `releaseMode` | Release Mode | button + light | `mameps1spu.releaseMode` | exposed |
| 15 | Release Rate | 5-bit field | srrr_rr_mask | `releaseRate` | Release Rate | knob | `mameps1spu.releaseRate` | exposed |
| 16 | Noise | voice mask | spureg_noise | `noise` | Noise | button + light | `mameps1spu.noise` | exposed |
| 17 | Noise Clock | 6-bit field | spuctrl_noise_mask | `noiseClock` | Noise Clock | knob | `mameps1spu.noiseClock` | exposed |
| 18 | Pitch Modulation | voice mask | spureg_fm | `pitchModulation` | Pitch Modulation | button + light | `mameps1spu.pitchModulation` | exposed |
| 19 | Modulator Wave | address of voice n-1 | spureg_voice addr | `modulatorWave` | Modulator Wave | 8 buttons | `mameps1spu.modulatorWave` | exposed |
| 20 | Modulator Pitch | pitch of voice n-1 | spureg_voice pitch | `modulatorPitch` | Modulator Pitch | knob | `mameps1spu.modulatorPitch` | exposed |
| 21 | Modulator Level | sustain level of voice n-1 | adsl_sl_mask | `modulatorLevel` | Modulator Level | knob | `mameps1spu.modulatorLevel` | exposed |
| 22 | Reverb | voice mask | spureg_reverb | `reverb` | Reverb | button + light | `mameps1spu.reverb` | exposed |
| 23 | Reverb Type | 16 configuration words | spureg_reverb_config, reverb_presets | `reverbType` | Reverb Type | buttons | `mameps1spu.reverbType` | exposed |
| 24 | Reverb Left | register | spureg_rvol_l | `reverbLeft` | Reverb Left | knob | `mameps1spu.reverbLeft` | exposed |
| 25 | Reverb Right | register | spureg_rvol_r | `reverbRight` | Reverb Right | knob | `mameps1spu.reverbRight` | exposed |

## Behaviour of the chip that a user meets

- The envelope registers are read at key on, so an envelope control changes the next note, not the sounding one.
- A voice with reverb goes to the reverb input instead of the direct output. The direct sound then comes only through the reverb.
- A voice with noise ignores its wave and pitch.
- Pitch modulation takes two of the 24 voices for each note: voice n - 1 bends voice n.

## Plots

- Envelope: segment times from the rate tables (`curves/ps1spuCurves.ts`).
- Wave: the stored cycle, the noise generator at its clock, or the wave with its modulator.
- Reverb has no plot: the type selects a fixed comb and all-pass network with no single law to draw.

## Not applicable (one line each, with the reason)

- Main volume left and right: the emulator stores the register and does not apply it; the Volume control does this job.
- Volume sweep (bit 15 of a voice volume): the emulator ignores it.
- CD volume: there is no disc.
- External volume: there is no second sound source.
- XA and CD audio streams: there is no disc.
- Interrupt address and enable: there is no processor to interrupt.
- Status register: read-only.
- Channel-on register: read-only voice state.
- Current volume: read-only envelope level.
- Transfer address and data: used by the sample loader, not a sound setting.
- Reverb work area address: set by the driver so that it does not cover the waves.
- Echo and Delay reverb types: the emulator has no configuration for them.
- Repeat address: set by the wave and by the sample offset effect (9xx).
- Loading a sample of your own: the engine takes it (message `loadSample`, encoded to ADPCM in C++), but the app has no load control for any MAME chip.
