Sawteeth (.st) in DEViLBOX

Sawteeth is a synthesizer tracker by Jonas Norberg (player code, ideas and design), with large parts of the original editor by Arvid Norberg, filter code mostly from Stefan Hallen, and development since version 1.3 by Adrien Destugues. This text is based on the Sawteeth 1.4.1 documentation. The original program, its sequencer window, its keyboard shortcuts and its libST replay library are not part of DEViLBOX; they are described here only so the song model makes sense.

Loading and saving in DEViLBOX

- Load a .st file (or a file with the st. prefix) like any other song. DEViLBOX detects the "SWTD" magic bytes and shows the song in the pattern grid. The text variant ("SWTT") is also recognised.
- Edit notes, instruments and effects in the pattern grid.
- Export writes the file back as Sawteeth with your edits applied. The Sawteeth "Export Release" size-reduced save of the original editor is not a DEViLBOX function.

Song model

A Sawteeth song is made of several pieces: instruments are used in parts, parts are used in channels, channels make up the song. In the original sequencer each part box shows three numbers: part number, transpose and damping. Hexadecimal and decimal are both used.

Part rows

Each row of a part has these fields:

  00|b-6 2  0
  01|--- 0  0
   |   | +- effect and argument (see below)
   |   +--- instrument number (hexadecimal)
   +------- note and octave

Effects

Only the documented effects below are meaningful; others do nothing in the original player. Unlike older trackers, a Sawteeth effect keeps running once started. For example a0 lowers the volume, and the volume keeps decreasing until the next note or the next command that sets the volume (bx, cx). The grid shows the effect letter taken from the high nibble of the effect byte.

  0   no effect
  1 x glide pitch up
  2 x glide pitch down
  3 x glide pitch to note (glides to 0 Hz if there is no note)
  4 x set PWM offset
  5 x set resonance (not multiplied by the resonance setting in the instrument)
  7 x glide filter closed
  8 x glide filter open
  9 x set filter
  a x glide amplitude down
  b x glide amplitude up
  c x set amplitude

Instrument

The sound path is: wave -> amplitude -> filter -> boost -> clipping. Boost is only used together with clipping. The instrument panel in DEViLBOX has the tabs Params, Amp Env, Filter Env, Steps and Info.

- Filter mode selector: OFF, SLP, OLP, LP, HP, BP and BS. In the original, the two low pass modes without full resonance (low-pass no res, and low-pass) are a different filter type that uses slightly less CPU than the others; use no filter when you do not need one. The mapping of each label to a mode name is unverified.
- Clip modes: Off, Hard and Sin. Sin clip gives strong distortion.
- Envelope tabs: two curve editors, one for amplitude and one for the filter cutoff frequency. Each curve is a list of points.
- Vibrato and PWM sliders control the low frequency oscillators. PWM only affects the Square wave.
- The Sequencer section of the Params tab shows Speed (the original "Speed" text gadget), Length and Loop. Speed is the number of PAL ticks (1/50 second) per step of the instrument's own step sequence. The loop value is the step the sequence jumps to at its end; to avoid looping, set it to the last position.

Steps (arpeggio and waveform sequence)

The instrument has its own small tracker, shown in the Steps tab with its step count and loop position:

  00|c-1 @ 2
  01|--- @ 0
   |   | +-- waveform (see below)
   |   +---- relative (switch; when on, the note is relative to the played note)
   +-------- note and octave

Waveforms

  0  Hold
  1  Saw
  2  Square
  3  Triangle
  4  Noise
  5  Sine
  6  Triangle without interpolation (no big CPU gain)
  7  Sine without interpolation

Noise has a frequency too, so it is useful for percussion. Combining different waveforms in one arpeggio can produce clicks; be careful with such combinations.

Tips from the original documentation

- Reuse parts and instruments as often as possible. A bass line can be reused because it can be transposed; a good bass sound can serve as a lead sound when part effects are used to make it sound different.
- With part effects you can only lower the amplitude and the filter cutoff relative to the instrument envelope, so design the envelopes with the maximum level you will need.
- Part volume (damping) can be changed per part in the original sequencer.

Not part of DEViLBOX

- The original sequencer window with part boxes, damping, loop points and its mouse and keyboard commands (cut, copy, paste, mark, transpose).
- Breakpoints (sync information inserted by the author for his own use).
- Per-channel mute checkbox of the original control window; use the DEViLBOX channel mute and solo instead.
- The libST C++ replay library and the APlayer plug-in. In DEViLBOX the song is played by the built-in Sawteeth replayer.

Contact and homepage of the original project: Sawteeth homepage http://pulkomandy.tk/projects/sawteeth/ and the historical page http://audjoo.com/old/software/sawteeth/.
