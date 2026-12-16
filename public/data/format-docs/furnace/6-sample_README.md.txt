# Samples (adapted for DEViLBOX)

In the Furnace sense, a sample stores a sound. Furnace imports sample files in many formats and allows up to 32768 samples per module. The Furnace sample list and sample editor windows are not part of DEViLBOX. DEViLBOX edits the samples of a Furnace instrument with its shared sample editor (src/components/instruments/SampleEditor.tsx), embedded through FurnaceUserSampleEditor.tsx for ADPCM voices.

## Chips with sample support (concept, applies to Furnace songs)

Which of these DEViLBOX plays through its Furnace engine is unconfirmed; chip pages list what each plays.

the following sound chips have sample support:

- NES/Ricoh 2A03 (with DPCM support and only on channel 5)
- Sega Genesis/YM2612 (channel 6 only)
- PC Engine/TurboGrafx-16
- Amiga
- SegaPCM
- YM2608 (ADPCM channel only)
- YM2610(B) (ADPCM channels only)
- Seta/Allumer X1-010
- Atari Lynx
- MSM6258
- MSM6295
- QSound
- ZX Spectrum 48K (1-bit overlay)
- RF5C68
- SNES
- WonderSwan (channel 2 only)
- Sound Unit
- VERA (last channel only)
- Y8950 (last channel only)
- Konami K007232
- Konami K053260
- Irem GA20
- Ensoniq OTTO/ES5506
- Yamaha PCMD8/YMZ280B
- MMC5 (last channel only)
- VRC6 (software!)
- AY-3-8910 (software!)
- AY8930 (software!)
- Namco C140
- Namco C219
- Game Boy Advance
- Watara Supervision
- MultiPCM

## Using samples in DEViLBOX

- Load a .wav through the Furnace instrument editor (FurnaceEditor.tsx accepts .wav on sample voices). Errors show as a toast ("Could not load sample").
- Edits flow back to the instrument; the running chip receives the new data and a .fur export writes it (comment in FurnaceUserSampleEditor.tsx).
- The Furnace steps "Create instrument from sample" in a sample list do not apply: a sample belongs to the instrument you are editing.

## notes

due to limitations in some of those sound chips, some restrictions exist:

- Amiga: maximum frequency is 31469Hz, but anything over 28867 will sound glitchy on hardware. sample lengths and loop will be set to an even number, and your sample can't be longer than 131070.
- NES: if on DPCM mode, only a limited selection of frequencies is available.
- SegaPCM: your sample can't be longer than 65535, and the maximum frequency is 31.25KHz.
- QSound: your sample can't be longer than 65535, and the loop length shall not be greater than 32767.
- ADPCM-A: no looping supported. your samples will play at around 18.518KHz.
- ADPCM-B/YM2608: no loop position supported (only entire sample), and the maximum frequency is 55.555KHz.
- MSM6258/MSM6295: no arbitrary frequency.
- ZX Spectrum Beeper: your sample can't be longer than 2048, and it always plays at ~55KHz.
- Seta/Allumer X1-010: frequency resolution is terrible in the lower end. your sample can't be longer than 131072.
- C219: sample lengths and loop will be set to an even number, and your sample can't be longer than 131070.

Chip sample memory is limited. The original Furnace shows usage in a Memory Composition window. DEViLBOX has a Memory Composition button in the Furnace view for SNES songs only (src/components/furnace/FurnaceView.tsx); other chips: not found.

## Sample editor

DEViLBOX's SampleEditor is a general editor shared with other formats. The Furnace sample editor described originally (Type, BRR emphasis, 8-bit dither, no BRR filters, Hz, Note, Fine, Loop Mode, chip and bank assignment) is not available as such. Which of these edits the DEViLBOX editor offers is unconfirmed beyond the ones named here: loop editing (SampleLoopEditor.tsx), a beat slicer (BeatSlicerPanel.tsx) and an Amiga resampler (AmiResamplerModal.tsx). The Furnace edit operations remain a useful vocabulary: resize and resample, amplify and DC offset, normalize, fade in and out, insert and apply silence, delete and trim, noise gate, reverse, invert, signed/unsigned exchange (useful when an import sounds distorted), filtering (sweep, resonance, low-pass, band-pass, high-pass), loop crossfade, and copy of a selection into a new wavetable. Unconfirmed in DEViLBOX under those names.

Per-sample tuning concept: Hz is the base frequency played at C-4, Fine ranges from -64 to 63 mapping to about -1 to +1 semitone, and loop modes forward, backward and ping-pong are only native on some chips.
