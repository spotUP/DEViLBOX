# Instrument editor (adapted for DEViLBOX)

The original page describes the Furnace instrument editor. DEViLBOX has its own Furnace instrument editor (src/components/instruments/editors/FurnaceEditor.tsx) opened from the instrument list. The Furnace window menu path (window > assets > instrument editor) does not exist.

## Main (confirmed in code)

- Loading and saving: the editor has an import for .wav and .fuw waves, and Save as .fui, Save as .dmp and Save All Instruments buttons (src/components/instruments/controls/FurnaceSaveInstrumentButtons.tsx). Save All writes one zip of .fui files. A .dmp is written only for instrument types the .dmp format can hold; otherwise an error is shown.
- Tabs: FM instruments show Operators, Macros (only if the instrument has macros the engine plays) and Chip Settings (only for chips with a DT2 parameter). Other chip types get their own panels.
- Changing the instrument type in place with all macros kept, as in Furnace: not confirmed in DEViLBOX.

## instrument types (concept, applies)

Furnace has these instrument types, each tied to a chip family. Which of them DEViLBOX offers in its instrument editor is unconfirmed; the per-chip pages are not part of these docs.

- ADPCM-A - for use with ADPCM-A sample chip.
- ADPCM-B - for use with ADPCM-B sample chip.
- Atari Lynx - for use with Atari Lynx handheld console.
- AY-3-8910/SSG - for use with AY-3-8910 PSG sound source and SSG portion in YM2610.
- AY8930 - for use with Microchip AY8930 E-PSG sound source.
- Beeper - for use with PC Speaker and ZX Spectrum Beeper (SFX-like engine).
- Bifurcator - for use with Bifurcator chip.
- C140 - for use with C140 sample chip.
- C219 - for use with C219 sample chip.
- C64 - for use with Commodore 64 SID.
- Dave - for use with Dave chip.
- ES5506 - for use with Ensoniq ES5506 sound chip.
- FDS - for use with Famicom Disk System sound source.
- FM (ESFM) - for use with ESFM.
- FM (OPL) - for use with YM3526 (OPL), YM3812 (OPL2) and YMF262 (OPL3).
- FM (OPLL) - for use with YM2413.
- FM (OPM) - for use with YM2151.
- FM (OPN) - for use with YM2612, YM2203, YM2608, YM2610 and YM2610B.
- FM (OPZ) - for use with YM2414.
- GA20 - for use with GA20 sample chip.
- Game Boy Advance DMA - for use with Game Boy Advance in direct mode.
- Game Boy Advance MinMod - for use with Game Boy Advance with the MinMod software mixing driver.
- Game Boy - for use with Game Boy APU.
- Generic Sample for controlling Amiga and other sample channels/chips like YM2612's Channel 6 PCM mode, NES channel 5, Sega PCM, X1-010 and PC Engine's sample playback mode.
- K007232 - for use with K007232 sample chip.
- K053260 - for use with K053260 sample chip.
- klattsch - for use with klattsch speech synthesizer.
- Konami SCC/Bubble System WSG - for use with Konami SCC and Wavetable portion in Bubble System's sound hardware.
- MSM5232 - for use with MSM5232 PSG sound source.
- MSM6258 - for use with MSM6258 sample chip.
- MSM6295 - for use with MSM6295 sample chip.
- MultiPCM/OPL4 PCM - for use with OPL4's sample part.
- Namco 163 - for use with Namco 163.
- Namco WSG - for use with Namco WSG wavetable chips, including C15 and C30.
- NES - for use with NES.
- PC Engine - for use with PC Engine's wavetable synthesizer.
- PET - for use with Commodore PET.
- Pokémon Mini/QuadTone - for use with these systems.
- POKEY - for use with Atari 8-bit computers and their POKEY sound source.
- PowerNoise - for use with PowerNoise chip.
- PV-1000 - for use with Casio PV-1000.
- QSound - for use with QSound sample chip.
- RF5C68 - for use with RF5C68 sample chip.
- SAA1099 - for use with Philips SAA1099 PSG sound source.
- SegaPCM - for use with SegaPCM sample chip.
- Seta/Allumer X1-010 - for use with Wavetable portion in Seta/Allumer X1-010.
- SID2 - for use with SID2 fantasy chip.
- SID3 - for use with SID3 fantasy chip.
- SM8521 - for use with SM8521 chip, used in Tiger Game.com.
- SN76489/Sega PSG - for use with TI SN76489 and derivatives like Sega Master System's PSG.
- SNES - for use with SNES.
- Sound Unit - for use with Sound Unit chip.
- T6W28 - for use with Toshiba T6W28 PSG sound source.
- TED - for use with Commodore Plus/4 and Commodore 16's TED chip.
- TIA - for use with Atari 2600 chip.
- VERA - for use with Commander X16 VERA.
- VIC - for use with VIC-20 sound chip.
- Virtual Boy - for use with Virtual Boy.
- VRC6 - for use with VRC6's PSG sound source.
- Watara Supervision - for use with Watara Supervision.
- WonderSwan - for use with WonderSwan's wavetable synthesizer.
- YMZ280B - for use with YMZ280B sample chip.

## macros

macros are incredibly versatile tools for automating instrument parameters.

in DEViLBOX, FM instruments show a Macros tab in the Furnace instrument editor (src/components/instruments/editors/FurnaceEditor.tsx), with a Global tab and one tab per operator. The Macros tab is offered only when the instrument has macros the engine plays (unconfirmed per chip). Non-FM instruments show a macro panel. Draw values on the canvas; loop and release markers sit under each macro.

each macro has the following parameters:
- macro type (explained below)
- timing options:
  - **Step Length (ticks)**: determines the number of ticks between macro steps. default is 1.
  - **Delay**: delays the macro after the first tick until this many more ticks have elapsed. default is 0.
  - the button is highlighted if either of these parameters is set to non-default values.

## macro types

there are three macro types:

-  **Sequence:** a sequence of numeric values.
-  **ADSR:** this is an attack/decay/sustain/release envelope.
-  **LFO:** Low Frequency Oscillator.

### sequence

this is the most basic macro type. when the instrument is played, every value in the macro will be output sequentially, from left to right.

the sequence is drawn on the macro canvas (src/components/instruments/editors/MacroEditor.tsx). That editor has buttons to add or remove a step, set the loop point, set the release point, apply preset patterns and reset the macro, and (where the chip allows) Step Length and Delay fields. Furnace's right mouse line drawing, Ctrl and Shift scroll-wheel zoom, the right-click menu (copy, paste, clear, offset, scale, randomize) and the text input field with `|`, `/` and `@` symbols: not confirmed in DEViLBOX.

arpeggio and pitch macros may have values above or below the visible area. indicators will be shown until they are scrolled into view.

bitmask-style macros show labels for each of their bits. these are edited as toggles.
- drawing lines is not possible in these macros.

the loop point is where the macro jumps back to; the release point is where it waits until the note is released (`===` or `REL` in the pattern). if the loop point sits before the release point, the macro loops until note release instead. How these markers are set (the original used click and shift-click) differs in DEViLBOX, where there are dedicated Set loop point and Set release point buttons.

arpeggio macros have an additional bar under the sequence view to set steps to "relative" or "fixed":
- by default, step values are offsets **relative** to the note.
- if clicked on, a step value becomes **fixed** and will be played at its corresponding note without regard to the currently playing note.
  - values are counted from `C-0`. for example, a fixed value of 48 produces a `C-4` note.
  - fixed values are especially useful for noise or percussion.

in the original, a text field accepts `|` for the loop point, `/` for the release point and `@` for a fixed arpeggio value. This text field is not confirmed in DEViLBOX.

in bitmask-style macros, the values are added up in binary and converted to decimal.

the release mode parameter determines how macro release (`===` or `REL` in the pattern) is handled:
- **Active**: jumps to release position on release.
- **Passive**: does not jump to release position. this will result in delay if release position has not been reached yet.

### ADSR

note: ADSR envelopes operate differently in Furnace versions 0.6.8.3 and prior. Whether DEViLBOX exposes ADSR and LFO macro types in the editor is unconfirmed.

- **Bottom** and **Top** determine the macro's output range. Bottom can be larger than Top to invert the envelope. all outputs will be between these two values, inclusive.
- the Attack, Decay, SusDecay, and Release portions of the envelope change value by the specified amount before each tick, including the first.
    - 0 equals no change; the value stays at Bottom.
    - 1 equals 1/256 of a step per tick, the slowest possible change.
    - the maximum value is the number of steps between Bottom and Top multiplied by 256 and minus 1. this is effectively instantaneous.
  - hovering over any of these values' sliders will show a tooltip with the estimated length of that envelope segment in ticks.
- the envelope plays out in this order:
  - the output is set to Bottom before the first tick of the note is calculated.
  - **Attack** is how much the output moves toward Top at the start of each tick. this also includes the first tick that the note plays; an Attack of 256 will start the note at one step from Bottom toward Top.
  - **Hold** sets how many ticks to stay at Top before Decay starts. ranges from 0 to 255.
  - **Decay** is how much the output moves toward the Sustain level.
  - **Sustain** is the value the output stays at until the note is released. ranges from Bottom to Top.
  - **SusTime** is how many ticks to stay at Sustain until SusDecay. ranges from 0 to 255.
  - **SusDecay** is how much the output moves toward Bottom while the note is held.
  - **Release** is how much the output moves toward Bottom after the note is released.

### LFO

note: LFO envelopes operate differently in Furnace versions 0.6.8.3 and prior.

- **Bottom** and **Top** determine the macro's output range. Bottom can be larger than Top to invert the waveform. all outputs will be between these two values.
- **Speed** determines the LFO frequency, and depends on the LFO Shape set further below.
  - for triangle and saw, this is how much the output value changes per tick measured in 1/128 of a step.
    - 0 equals no change; the value stays frozen at its initial state determined by Phase.
    - 1 equals 1/128 of a step per tick, the slowest possible change.
    - the maximum value is the number of steps between Bottom and Top multiplied by 128 and minus 1.
    - this happens before the first tick plays; an Attack of 128 will start the note at one step from Bottom toward Top.
  - for square, this is how much of a single cycle passes per tick, measured in 1/65536 of a cycle.
    - 0 equals no change.
    - 1 equals 1/65535 of a cycle per tick, the slowest possible.
    - the maximum value is 32768 which makes output alternate between Bottom and Top in a two-tick cycle, the fastest possible.
  - hovering over this value's slider will show a tooltip with the estimated length of a cycle in ticks.
- **Phase** defines the starting LFO position before the first tick is calculated, measured in 1/1024 cycle increments. a phase of 0 starts at Bottom. for triangle and square Shapes, a phase of 512 outputs Top; for the saw Shape, it outputs halfway between Bottom and Top.
- **Shape** is the waveform of the LFO. there are three waveforms:
  - Triangle: smoothly ramps from Bottom to Top to Bottom, looping.
  - Saw: ramps from Bottom to Top, then snaps back to Bottom and loops.
  - Square: alternates between Bottom and Top with nothing in between.

## wavetable

For wavetable chips (PC Engine, FDS, Namco WSG and others) the instrument uses a wave from the wavetable list; a Waveform macro with a single value selects it. The wavetable synthesizer (two waves with a speed, rate and amount) has knobs labelled WAVE 1, WAVE 2, SPEED, RATE and AMOUNT in FurnaceEditor.tsx. See the Wavetable page.

## sample

For sample-based instruments (Generic PCM DAC, Amiga, SNES) the instrument maps notes to samples. DEViLBOX has a sample editor for Furnace samples (FurnaceUserSampleEditor.tsx); the Furnace note-to-sample map tab is unconfirmed. See the Sample page.
