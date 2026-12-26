---
date: 2026-12-25
topic: Fairlight CMI hardware panel - how others show the machine, the real pages, the monitor, layouts
status: research + proposal, nothing built; owner picks a layout
agent: fairlightpanel
ledger: FAIRLIGHT-HARDWARE-PANEL (thoughts/spot/todos.md)
inventory: thoughts/shared/research/fairlight-cmi-parameter-audit-2026-12-25.md
pictures: /Users/spot/Desktop/DEViLBOX Fairlight/panel A.png, panel B.png, panel sizes - 720 high and tablet.png
---

# Fairlight CMI panel: research and proposal

Everything marked UNVERIFIED was not confirmed in a source I could read.

## 1. How existing instruments show the Fairlight

| Product | What is drawn | What can be used | The monitor | From picture to editing |
|---|---|---|---|---|
| Arturia CMI V | Whole machine: computer unit, monitor, alphanumeric terminal, music keyboard. Their own hybrid, not a copy: 6 faders and 6 switches beside the keys (the real one has 3 and 2), an extra macro unit of 8 sliders above the keys, no numeric keypad | Keyboard (61 keys), faders, switches, macro sliders. Computer unit and terminal do nothing | Small, inside the picture, shows values, cannot be edited there | Click the monitor or the SCR key in the toolbar: a full-window editor replaces the machine. Tabs Sound, Sequencer, Mixer, Tune/Map; inside Sound: Control, Edit, Assign, Functions, Browse. The editor does not look like the real pages at all. Harmonics are edited as point envelopes with the mouse |
| QasarBeach | No machine. The window is the monitor | Everything on the screen | Full window, real page system (0, 2, 3, 4, 6, 7, 8, 9, A, L, R, S, T), screen colour selectable, optional television shader, side bars for wide windows | No step: the screen is the instrument. Mouse draws and selects; wheel changes voice |
| Peter Vogel CMI (iPad) | The screen pages | A sound player with the original library; Page D as voice display, Page R songs play back; the Pro version adds sampling, wave editing and a sequencer | Full screen | No step. Store reviews call the handling clumsy |
| UVI Darklight IIx | No machine and no monitor; three instruments ("pages": synth, drum machine, phraser) with ordinary knobs in a dark style that only hints at the original | Ordinary knob panels | None | Not applicable. A reviewer notes it does not look like a Fairlight and does not work like one |

What this says for us:
- The only product that draws the machine (Arturia) leaves the drawn monitor unusable and sends the user to a second, modern screen; its reviewer says that is where one spends most of the time. The machine picture is a lobby.
- The products that feel like the instrument (QasarBeach, Vogel) make the monitor the whole surface and keep the page system.
- Nobody combines the two: a readable, usable monitor with real page layouts, plus real controls beside it. That is the open place for a first-class panel.

Sources: Arturia CMI V manual 1.0, sections 3.1, 3.2, 3.3.8.2, 4.1, 4.2, 5 (https://manualsnet.com/arturia/cmi-v); review https://www.failedmuso.com/?p=5305 ; QasarBeach https://adamstrange.itch.io/qasarbeach and https://www.synthtopia.com/content/2020/06/30/fairlight-cmi-iix-recreated-for-linux-mac-windows/ ; Vogel app https://apps.apple.com/us/app/peter-vogel-cmi/id420212505 ; Darklight https://www.musicradar.com/reviews/tech/uvi-darklight-iix-558690 and https://www.uvi.net/darklight-iix (the UVI page text could not be read; the Darklight row rests on the search summaries of the reviews, UNVERIFIED in detail).
Not read: the Arturia sections 5.2 to 5.4 in full (only headings), the Sound on Sound reviews of CMI V and Darklight (HTTP 410).

## 2. The real machine: pages (Series II / IIx)

The brief's list from memory was right for 1 to 8 and D. Corrections: Page 9 is the simple keyboard sequencer, Page R (Series II on) is the pattern sequencer, Page C is MCL.

| Page | Name | What it shows and does |
|---|---|---|
| 1 | Index | List of all pages; pick with the pen or type P2 and RETURN |
| 2 | Disk Control | Files on the disk: load and save voices, instruments, sequences |
| 3 | Keyboard Control | Registers A to H (groups of the 8 channels) with a note count each, tuning per voice in hundredths of a semitone, scale root, master pitch, keyboard maps per octave; saved as an instrument file |
| 4 | Harmonic Envelopes | Level of each of 32 harmonics over the segments of the sound, drawn with the pen; segment number runs left to right; the loop is marked as a row of highlighted boxes under the graph; the wave is computed off line |
| 5 | Waveform Generation | 32 sliders, one per harmonic, for one segment; computed off line |
| 6 | Waveform Drawing | One segment of 128 bytes as an oscilloscope picture in a large reverse-video field, which is where the pen draws. Fields POINT and LEVEL, a segment slider and a step slider, icons triangle, sawtooth, square (pulse width 1 to 99 percent). The drawing reaches the wave memory only on FILL. Typed commands: GAIN, INVERT, ZERO, REVERSE, REFLECT, ROTATE, NOISE, BLEND, MIX, MERGE, ADD, JOIN, PLOT |
| 7 | Control Parameters | Per voice: Level, Vibrato Speed, Vibrato Depth, Mode, Filter (tracking low pass per channel card), Portamento, Glissando, Speed, Constant Time, Attack (0 to 16384 ms), Damping, Slur, Sustain, Control 1 and 2 (loop start and length), Switch 1, Start Segment (1 to 128), key velocity; each can be patched to the faders and switches by pointing at the parameter and then at the control list. V,n shows another voice |
| 8 | Sound Sampling | Record a sound; sample rate and input filter |
| 9 | Keyboard Sequencer | Simple real-time recorder |
| A | Analog Interface | Option |
| C | MCL Composer | Text music language |
| D | Waveform Display | The whole wave memory as a pseudo 3D picture, one line per segment, the front line is the start of the sound; FROM, TO, STEP; format A (stepped) and B (stacked oscilloscope). Display only |
| F, I, L, M, R, S | User functions, SMPTE, Disk Library (up to 80 disks), MIDI (IIx), Real Time Composer (up to 255 patterns of 8 parts), Screen Print | |
| G, T | hidden | voice value table; system status |

Use: the software highlights areas in reverse video; pointing the pen and touching the tip selects. About 95 percent can also be done from the alphanumeric keyboard (tab between fields, type a value). H on any page opens help. The command line takes page changes and the typed commands above.

Voice hardware: 8 channel cards, each a one-voice sampler with 16384 bytes of 8-bit wave memory = 128 segments of 128 bytes, its own tracking filter; sample rate up to 32 kHz on the II. Keyboard: six octaves, three faders, two switches, numeric keypad.

Sources: https://www.soundonsound.com/reviews/fairlight-cmi-retrozone (all pages, pen, hardware); "The Fairlight Explained" series: Page 6 https://www.muzines.co.uk/articles/the-fairlight-explained/1892 , Page 7 and the Page 4 loop display https://www.muzines.co.uk/articles/the-fairlight-explained/8020 , Page D and Page 3 https://www.muzines.co.uk/articles/the-fairlight-explained/7992 ; https://en.wikipedia.org/wiki/Fairlight_CMI .
Not read: the IIx command summary (https://www.virtual-music.at/de/client/documents/cmi_iix_Command_Summary.pdf is scanned pictures) and the user manual 3.09 (https://www.outofphase.fr/wp-content/uploads/2023/04/cmi_users_manual_v3_09.pdf). Exact field positions on each page are therefore from the article descriptions, not from the manual. The builder should read the manual before fixing the layouts.

## 3. The monitor, technically

Real display, from the MAME driver source (https://github.com/mamedev/mame/blob/master/src/mame/fairlight/cmi.cpp):
- A pure bitmap: 512 x 256 visible pixels, 1 bit per pixel, 16 KB video memory (64 bytes a line, 256 lines), raster 672 x 304 at a 10.38 MHz pixel clock, about 50.8 frames a second, vertical hardware scroll only.
- Monochrome green. One bit inverts the whole screen.
- No character generator in the hardware: text is drawn into the bitmap by software. A character grid is therefore not a hardware fact. 64 columns would follow from 8-pixel cells: UNVERIFIED, read it off the manual's screen pictures.
- Light pen: the card latches the beam position when the pen sees it (X 0 to 511, Y 0 to 255) plus a touch bit for the tip; the pixel under the pen is shown inverted.
- On a 4:3 tube, 512 x 256 gives pixels about 1.5 times as tall as wide: the tall, narrow letters of the machine.

How software gets the look: QasarBeach draws with OpenGL and an optional television shader and lets the user choose the screen colour; Arturia does not imitate the tube. None of the sources documents scan lines, glow or curvature in detail (UNVERIFIED beyond that).

Proposed for us (searched: `scanline|phosphor|crt|useFirmwareScreen` in src/components, src/hooks, src/lib, src/utils; and `useHiDpiCanvas`):
- Reuse `src/hooks/useHiDpiCanvas.ts` (`useHiDpiCanvas`, `prepareHiDpiCanvas`), already used by `CMIControls.tsx`, and `usePanelRoomWidth` (`hardware/usePanelRoom.ts`) for fitting. `useFirmwareScreen` does not fit: it blits a firmware's own RGBA screen from a wasm module, and we have no CMI screen firmware. `CurveCanvas` does not fit a screen of text plus graphics.
- One 2D canvas with a logical 512 x 256 coordinate grid stretched to 4:3, so letters come out tall as on the tube. Each page is one pure draw function `(context, state)`; pointer position is mapped back to the 512 x 256 grid, and reverse-video words are hit boxes in that grid. This is how the draft pictures were made.
- Glow: canvas `shadowBlur` at draw time. Scan lines and edge darkening: one static CSS layer over the canvas. No curvature: it is the only effect that would need WebGL, and it bends pen positions; rounded tube corners and edge darkening carry the look.
- Cost at rest: the canvas is drawn only when its state changes (page, value, pen stroke). No animation frame loop, no persistence effect, no blinking cursor (a blinking cursor would be the only reason for a timer; leave it steady). The voice lamps follow the engine's voice status only while a note sounds. CHECK AT BUILD: `CMISynth.onVoiceStatus` asks the worklet on a timer; that timer must stop when no voice is active.
- Letters: the draft uses the system mono font stretched. The build needs its own 8-pixel cell letters (our own glyph table or the UI mono font); the Fairlight character shapes are not copied.

## 4. Our side today

- Engine (`wasm/chip-players/mame-wasm/cmi/CMISynth.cpp`): 8 parameters (volume, filter cutoff, filter key track, attack, release, envelope rate, envelope mode, wave select 0 to 71), wave memory load for one voice or all, a loop start, 16 voice status. No vibrato, portamento, glissando, tuning, registers, sampling input or sequencer.
- Editor (`CMIControls.tsx` + `useCMIPanel.ts`): five tabs. Three carry wrong page numbers: "7 HARMONIC" is the real Page 5 (one level per harmonic), "5 WAVE" and "6 CONTROL" are not the real pages 5 and 6; "F FILTER" and "E ENVELOPE" are not Fairlight pages at all. The wave knob in the editor stops at 8 although the engine has 72 waves (`max={8}`, CMIControls.tsx lines 313, 363, 457).
- No drawn panel: MAMECMI is not in `DEDICATED_UI_MAP` of `HardwareUIWrapper.tsx`.
- Seen, not traced further: harmonic edits live in React state (`useState` in useCMIPanel.ts line 246) and `updateInstrument` writes only `parameters`; a drawn or harmonic-built wave and a loaded sample are then probably not saved with the song. Pages 4, 5 and 6 need this solved first (see inventory).

## 5. Layouts (pictures on the Desktop)

Both layouts use the same monitor and the same seven pages: 1 Index, 2 Disk Control, 4 Harmonic Envelopes, 5 Waveform Generation, 6 Waveform Drawing, 7 Control Parameters, D Waveform Display. The pictures draw 4, 6, 7 and D; the wave on them is our computed wave 9, Breathy Choir, from `computedCmiWave(9)`: Page D shows its 16384 bytes, Page 6 its segment 33, Page 4 the first 8 harmonics of each segment analysed from those bytes.

- Layout A, the monitor is the panel (`panel A.png`), 1100 x 600: monitor 720 wide at the left, one strip at the right with page keys, six faders (Level, Filter, Key Track, Attack, Release, Envelope Rate), Envelope Mode keys, wave readout with Previous and Next, 16 voice lamps, Enlarge.
- Layout B, the whole machine (`panel B.png`), 1100 x 640: computer unit with disk drives (click opens Page 2) and voice lamps, monitor, light pen, alphanumeric keyboard, music keyboard with the six faders, mode and wave keys. The monitor is 344 wide there, too small for page text (letters would be 5 pixels wide), so it shows a poster of the page: title and graph. A click on it gives the large state, which is layout A with a "Back to machine" key.
- No third layout: nothing I could draw was clearly better than both. The third picture shows sizes instead.

Sizes (`panel sizes - 720 high and tablet.png`):
- Enlarged in a 1100 x 720 panel: screen 880 x 660, strip 146 wide with all settings; page keys move to the bottom line of the screen.
- Tablet 768 x 1024 upright: monitor 640 wide on top, controls below, keys 44 high, finger = pen.
- Rule: under 512 wide the monitor shows the poster form, never small text. Layout A at 1100 fits a 720 high panel without change (600 high).

### Recommendation: layout A

Reason: in B about two thirds of the area is parts that do nothing (computer unit, alphanumeric keys) and the one part the owner asked about, the monitor, is unreadable until clicked; every edit starts with a click, exactly the weakness of the Arturia version. A keeps the monitor usable at all times, fits 720 high and the tablet, and is one view to build and test instead of two. The hardware character comes from the tube, the real page layouts, the pen and the fader strip.
If the owner wants the machine picture anyway: build A first; B is then only a front scene that opens A, and can be added later without changing A.

## 6. Decisions for the owner

1. Layout A or B (recommended A).
2. Screen colour: fixed phosphor green as on the machine (recommended, a hardware faceplate colour like the D-50 panel), or follow the theme accent. Memory rule "editor palette is not decorative" speaks against fixed colours in editors; a drawn monitor is a hardware picture, so I count it under the faceplate exception. Owner's call.
3. Screen text in capitals as on the machine (recommended inside the monitor only; all labels outside it follow the normal rules).
4. Typed commands: the bottom line takes P1..PD and the Page 6 commands only while the pointer is over the monitor, so the computer keyboard keeps playing notes elsewhere (recommended), or no typing at all.
5. Faders in the strip (drawn, as on the real keyboard; recommended) or the standard Knob. Either way they carry the same MIDI and modulation route as today's knobs.
6. Save drawn waves with the song: 16 KB per instrument (needed for Pages 4, 5, 6 to be honest; recommended yes).

## 7. Later tasks (pages the engine cannot serve today; left out as decided)

- Page 3 Keyboard Control: needs per-voice wave assignment by register in the engine (`loadSample(voice)` exists, the note allocation by register does not) and a tuning parameter.
- Page 7, the rest: vibrato speed and depth, portamento, glissando, constant time, slur, sustain, start segment, loop length, key velocity routing, fader and switch patching: each needs an engine parameter in CMISynth.cpp.
- Page 8 Sound Sampling: needs an audio input path into the wave memory. Loading a file is served by Page 2.
- Page 9, Page R, Page C: sequencers; the tracker is our sequencer.
- Pages A, F, I, M, S, G, T, and L as its own page (the library list is folded into Page 2).
- Page 6 commands not drawn: REFLECT, ROTATE, BLEND, MIX, ADD, JOIN, PLOT.

## 8. Not checked

- The real page layouts against the user manual (not readable here); the character grid.
- Arturia's edit views in detail; UVI's interface from a primary source.
- Whether drawn or harmonic waves survive a save and reload today (seen in source only).
- No app code was changed or run; no test was run; no type-check.
