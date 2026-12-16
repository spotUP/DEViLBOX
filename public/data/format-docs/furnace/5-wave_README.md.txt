# Wavetables (adapted for DEViLBOX)

Wavetable chips, in the Furnace sense, are sound generators that play extremely short looping sample streams, usually no more than 256 samples. That is too little for a sampled sound, but enough to define a waveform shape. Each chip has its own maximum size, in the table below. A larger wave is scaled to fit. Some chips force a phase reset when the waveform changes, which can click and makes them poor choices for wavetable synthesis; the notes column marks them.

system        | width | height | notes
--------------|------:|:-------|:------
Bubble System |    32 | 16     |
Game Boy      |    32 | 16     | phase reset on waveform change
SM8521        |    32 | 16     |
Namco WSG     |    32 | 16     | RAM only
WonderSwan    |    32 | 16     |
Namco 163     |  ≤240 | 16     | limits differ depending on channel count 
SNES          |  ≤256 | 16     |
PC Engine     |    32 | 32     | phase reset on waveform change
Virtual Boy   |    32 | 64     | phase reset on all channels on waveform change
FDS           |    64 | 64     |
Konami SCC    |    32 | 256    |
Seta X1-010   |   128 | 256    |
Amiga         |  ≤256 | 256    |

Furnace allows up to 32768 wavetables in a module. DEViLBOX caps its wave list at 64 entries (WAVE_LIST_MAX in src/components/instruments/editors/wavetable/chipTargets.ts); how a larger imported song is handled is unconfirmed.

## Wave editing in DEViLBOX

DEViLBOX has its own wavetable editor, not the Furnace wave window. Furnace instruments with wavetable chips get a wave list and editor (src/components/instruments/editors/FurnaceEditor.tsx, FurnaceWaveList.tsx and the folder src/components/instruments/editors/wavetable). Confirmed parts:

- Import of .wav and .fuw waves (file input in FurnaceEditor.tsx).
- A draw canvas, a studio toolbar with Remove DC offset, Normalize, Invert, Reverse, Mirror left half to right, Quarter-wave reflect, and Rotate peak to index 0, plus A/B compare (capture, swap, clear).
- Harmonic panel, Math panel (expressions), a preset browser, a Wave Morph panel (From, To, Steps) and a wave export panel.
- Wave size limits per chip are in chipTargets.ts.

Not available or unconfirmed: the Furnace Shapes, FM (four-operator) and WaveTools tabs as described originally; save as .dmw and raw save; Create sample from wavetable; Steps and Lines display; Dec, Hex and signed text input ("MML stream"). The Furnace tools Scale X and Y, Offset X and Y, Smooth, Amplify, Half, Double and Randomize are not confirmed under those names.

## Concepts from the original editor that apply

- Shapes: add up to 16 sine, triangle, saw or square components with amplitude and phase, a pulse duty, an exponent and an XOR point.
- FM: up to four operators with levels, frequency multipliers, connections and operator waveforms.
- Tools: scale, interpolation (none, linear, cosine, cubic), offset, smooth, amplify, normalize, invert, reverse, half, double, signed/unsigned conversion (worth trying when an imported wave sounds corrupted) and randomize.
