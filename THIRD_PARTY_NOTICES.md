# Third-Party Notices

DEViLBOX is licensed under the **GNU General Public License v3.0 or later** (GPL-3.0-or-later).
See the [LICENSE](LICENSE) file for the full license text.

Copyright (C) 2025-2026 spotUP

DEViLBOX incorporates code, libraries, and assets from many open-source projects.
This document gives credit to their authors and lists applicable licenses.
All third-party components are compatible with GPL-3.0-or-later. Components under AGPL-3.0 combine with it under version 3
(section 13 of both licenses): the combined work must offer its complete source to users over a network.

---

## Synthesizers & Instruments

### Surge XT
- **Source:** https://github.com/surge-synthesizer/surge
- **License:** GPL-3.0
- **Used for:** Polyphonic synthesizer engine (compiled to WASM)

### Vital
- **Author:** Matt Tytel
- **Source:** https://github.com/mtytel/vital
- **License:** GPL-3.0
- **Used for:** Spectral wavetable synthesizer (compiled to WASM)

### Dexed
- **Author:** Pascal Gauthier (asb2m10)
- **Source:** https://github.com/asb2m10/dexed
- **License:** GPL-3.0
- **Used for:** Yamaha DX7 FM synthesizer emulation (compiled to WASM)

### Helm
- **Author:** Matt Tytel
- **Source:** https://github.com/mtytel/helm
- **License:** GPL-3.0
- **Used for:** Polyphonic synthesizer (compiled to WASM)
- **Factory patches:** 274 patches in `public/helm/patches/`, unchanged, from commit `abdedd527`. 269 under
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) by Cris Owl Alvarez, SF, Matt Tytel, Mikolis and
  Ones & Zeros; 5 by Cris Owl Alvarez under GPL-3.0-or-later. Author and licence of each: `public/helm/patches/CREDITS.txt`

### Monique Monosynth
- **Author:** Thomas Arndt
- **Source:** https://github.com/surge-synthesizer/monique-monosynth
- **License:** GPL-3.0
- **Used for:** Monophonic synthesizer (compiled to WASM)

### Odin 2
- **Author:** TheWaveWarden
- **Source:** https://github.com/TheWaveWarden/odin2
- **License:** GPL-3.0
- **Used for:** Hybrid synthesizer (compiled to WASM)

### OB-Xf
- **Author:** Surge Synth Team, continuing OB-Xd by Vadim Filatov
- **Source:** https://github.com/surge-synthesizer/OB-Xf
- **License:** GPL-3.0
- **Used for:** Oberheim OB-X emulation (compiled to WASM)
- **Factory patches:** 620 patches in `public/obxf/patches/`, unchanged, from commit `598d37298`, dedicated to the public
  domain ([CC0](https://creativecommons.org/publicdomain/zero/1.0/)) by their 13 authors. Author of each:
  `public/obxf/patches/CREDITS.txt`

### AMSynth
- **Author:** Nick Dowell
- **Source:** https://github.com/amsynth/amsynth
- **License:** GPL-2.0
- **Used for:** Analog-modelling synthesizer (compiled to WASM)

### SynthV1
- **Author:** Rui Nuno Capela (rncbc)
- **Source:** https://github.com/rncbc/synthv1
- **License:** GPL-2.0+
- **Used for:** Polytonic synthesizer (compiled to WASM)

### WaveSabre
- **Source:** https://github.com/logicomacorp/WaveSabre
- **License:** MIT
- **Used for:** Demoscene synthesizer (compiled to WASM)

### RaffoSynth
- **Author:** Julien Pommier, Philip Thrasher
- **Source:** https://github.com/pthrasher/RaffoSynth
- **License:** GPL-2.0+
- **Used for:** Minimoog-style synthesizer (compiled to WASM)

### Sorcer
- **Author:** OpenAV
- **Source:** https://github.com/openav/sorcer
- **License:** GPL-3.0
- **Used for:** FM/waveguide synthesizer (compiled to WASM)

### Tunefish
- **Author:** Brain Control
- **Source:** https://github.com/paynebc/tunefish
- **License:** GPL-3.0
- **Used for:** Wavetable synthesizer (compiled to WASM)

### Aeolus
- **Author:** Fons Adriaensen (2003-2022)
- **Source:** https://kokkinizita.linuxaudio.org/linuxaudio/aeolus/
- **License:** GPL-3.0+
- **Used for:** Pipe organ synthesizer (compiled to WASM)

### Aelapse
- **Author:** smiarx
- **Source:** https://github.com/smiarx/aelapse
- **License:** GPL-3.0
- **Used for:** Tape delay and spring reverb effects (compiled to WASM, WebGL springs shader ported)

### Geonkick
- **Author:** Iurie Nistor
- **Source:** https://github.com/Geonkick-Synthesizer/geonkick
- **License:** GPL-3.0
- **Used for:** Percussion synthesizer (compiled to WASM)

### FluidSynth
- **Source:** https://github.com/FluidSynth/fluidsynth
- **License:** LGPL-2.1
- **Used for:** SoundFont (SF2) sample playback (compiled to WASM)

### SFizz
- **Source:** https://github.com/sfztools/sfizz
- **License:** BSD-2-Clause
- **Used for:** SFZ sampler format playback (compiled to WASM)

### setBfree
- **Author:** Robin Gareus
- **Source:** https://github.com/pantherb/setBfree
- **License:** GPL-2.0
- **Used for:** Tonewheel organ / Mellotron emulation (compiled to WASM)

### ZynAddSubFX
- **Author:** Mark McCurry, Nasca Octavian Paul
- **Source:** https://github.com/zynaddsubfx/zynaddsubfx
- **License:** GPL-2.0+
- **Used for:** Additive/subtractive/pad synthesizer (compiled to WASM)

### Oidos
- **Author:** Aske Simon Christensen (Blueberry / Loonies)
- **Source:** https://github.com/askeksa/Oidos
- **License:** Public Domain / MIT
- **Used for:** Demoscene additive synthesizer (compiled to WASM)

### JC303 / DB303 / Open303
- **Author:** David Lowenfels (Lowen Labs), Robin Schmidt (rosic)
- **Source:** https://github.com/dfl/lowenlabs-audio
- **License:** MIT
- **Used for:** TB-303 acid bass synthesizer with Devil Fish modifications (compiled to WASM). DSP engine based on Robin Schmidt's rosic::Open303.

### RdPiano
- **Author:** Giulio Zausa
- **Source:** https://github.com/niclasr/rdpiano
- **License:** MIT
- **Used for:** Roland D-50 style piano engine (TypeScript port)

### OpenWurli
- **Source:** retromulator / openWurliLib
- **License:** GPL-3.0
- **Used for:** Wurlitzer electric piano emulation (TypeScript port)

### webaudio-tinysynth
- **Author:** g200kg
- **Source:** https://github.com/g200kg/webaudio-tinysynth, npm `webaudio-tinysynth` 1.1.3 (published file and licence in `third-party/webaudio-tinysynth/`)
- **License:** Apache-2.0 (`third-party/webaudio-tinysynth/LICENSE`)
- **Used for:** TinySynth (`src/packages/tiny-synth/`): the sound tables and the engine for one channel, rewritten in TypeScript. What was changed stands at the top of `engine.ts` and `timbres.ts`.

### Faust Flute (fluteMIDI.dsp)
- **Author:** Romain Michon, CCRMA (Stanford University), GRAME
- **Source:** https://github.com/grame-cncm/faust at commit 363067177b606d4b6570c81cc1e907976d781d67 (version 2.28.8), `examples/physicalModeling/fluteMIDI.dsp`, copied unchanged into `faust-flute-wasm/`. Compiled with that Faust and https://github.com/grame-cncm/faustlibraries at commit cde57d76dd8c4b124998a5490164e4b58ae9495f.
- **License:** the program: MIT (its `declare license`). In the compiled module: `filters.lib` by Julius O. Smith III (MIT-style STK-4.3 license); `maths.lib`, `basics.lib`, `signals.lib`, `delays.lib`, `noises.lib`, `oscillators.lib`, `routes.lib` by GRAME (LGPL-2.1 or later, with the exception that lets a compiled program carry any license); `physmodels.lib` by Romain Michon, Pierre-Amaury Grumiaux and Yann Orlarey (the file states no license).
- **Used for:** Faust Flute (`src/packages/faust-flute/`, `public/faust-flute/`)

### Matrix-1000
- **Author:** the retromulator project (discoDSP and contributors)
- **Source:** https://github.com/reales/retromulator, `source/matrixLib` (commit 33dc671301be0eba6e564790c64da0fd032d9ed1, copied into `matrix1000-wasm/upstream/` with one added function, see `matrix1000-wasm/upstream/COMMIT`)
- **License:** GPL-3.0 (`matrix1000-wasm/upstream/LICENSE.txt`)
- **Used for:** Matrix-1000 emulation (compiled to WASM). The controller is upstream's own code; no firmware and no factory sound of the unit is included. Not affiliated with Oberheim.
- **Contains:** in `halfband2x.h` a decimator after hiir by Laurent de Soras (WTFPL).

### DX7 without ROM
- **Author:** the retromulator project (discoDSP and contributors) for the controller; chiaccona for the sound chip models (VDX7)
- **Source:** https://github.com/reales/retromulator, `source/dx7Lib` (commit 33dc671301be0eba6e564790c64da0fd032d9ed1, copied unchanged into `retrodx7-wasm/upstream/`, see `retrodx7-wasm/upstream/COMMIT`); the chip models come from https://github.com/chiaccona/VDX7
- **License:** GPL-3.0 (`retrodx7-wasm/upstream/LICENSE.txt`)
- **Used for:** DX7 emulation that needs no ROM file (compiled to WASM). The controller is upstream's own code, written from measurements of a unit; no firmware and no factory voice of the unit is included. The voices offered with it are the library in `public/data/sysex/dx7/` (credits in `public/data/sysex/ATTRIBUTION.md`) and the presets of `src/engine/dx7/dx7presets.ts`. Not affiliated with Yamaha.

### Virus ROM check (measuring page)
- **Author:** the retromulator project (discoDSP and contributors); the DSP56300 emulator inside it by the dsp56300 project
- **Source:** https://github.com/reales/retromulator, `source/virusLib` and `source/dsp56300` (commit 33dc671301be0eba6e564790c64da0fd032d9ed1, unchanged and not copied into this repository, see `virus-check-wasm/UPSTREAM`); the bridge is `virus-check-wasm/src/bridge.cpp`
- **License:** GPL-3.0
- **Used for:** `/virus-check.html`, a page that measures how the firmware of a user's own Virus A, B or C ROM behaves (compiled to WASM, `public/virus-check/`). It plays no sound. No ROM, firmware or preset is included; the user's file stays in the browser. Not affiliated with Access Music.

### MAME (DMX drum machine)
- **Authors:** m1macrophage (`oberheim/dmx.cpp`, `va_eg.cpp`), Dirk Best (`dac76.cpp`), K.Wilkins, Couriersud, Derrick Renaud, Frank Palazzolo, Jonathan Gevaryahu (`flt_biquad.cpp`), Derrick Renaud, Couriersud (`flt_rc.cpp`), Juergen Buchmueller, Derrick Renaud, Curt Coder (`rescap.h`), Dirk Best, Vas Crabb (`dl1416.cpp`)
- **Source:** https://github.com/mamedev/mame, `src/mame/oberheim/dmx.cpp` and the devices above (commit b0e3e305f499d9ca02b3cedfd8f7c02eba966089), rewritten in `dmx-wasm/src/voice_card.h` and `dmx-wasm/src/dmx_machine.h`
- **License:** BSD-3-Clause (`dmx-wasm/LICENSE-BSD-3-Clause.txt`). The places of the controls on the drawn panel follow `src/mame/layout/oberheim_dmx.lay` (CC0-1.0, m1macrophage).
- **Used for:** the DMX drum machine (compiled to WASM together with aylet's Z80 core, GPL-2.0-or-later, see aylet). No ROM of the unit is included; the user loads their own. Not affiliated with Oberheim.

### lemus (Pro-One, Minimoog Model D, Korg MS-20, SH-101, TB-303, TR-808, TR-909, TR-606, TR-707, Drumulator, SP-12, HR-16, HR-16:B, RY30, R-100, BBE 362, ProCo RAT, Alesis 3630)
- **Author:** the lemus project
- **Source:** https://github.com/lemus-dev/lemus (commit cbbfb921ad9ddb9883ae058cafe2933d0f905153, copied into `lemus-wasm/upstream/`, unchanged but for one line of the SH-101's panel, named in `lemus-wasm/upstream/COMMIT`)
- **License:** AGPL-3.0 (`lemus-wasm/upstream/LICENSE`)
- **Used for:** Pro-One, Minimoog Model D, Korg MS-20, SH-101, TB-303, TR-808, TR-909, TR-606, TR-707, Drumulator, SP-12, HR-16, HR-16:B, RY30, R-100, BBE 362, ProCo RAT and Alesis 3630 circuit emulations (compiled to WASM). Not affiliated with Sequential, Moog Music, Korg, Roland, BBE Sound, Pro Co Sound, E-mu Systems, Yamaha, Kawai or Alesis.
- **Contains:** in the SH-101 a port of MAME's MCS-48 core (Copyright Dan Boris, Mirko Buffoni, Aaron Giles, Couriersud) and in the TB-303, the TR-808 and the TR-606 a port of MAME's uCOM-4 core (Copyright hap), and in the TR-909 a port of MAME's uPD7810 core (Copyright Juergen Buchmueller), and in the TR-707 ports of MAME's HD6303 core (Copyright Aaron Giles) and HD61602 display controller (Copyright m1macrophage), and circuit data after MAME's TR-707 driver (Copyright AJR, m1macrophage), and in the Drumulator ports of MAME's Z80 (Copyright Juergen Buchmueller) and Z80 CTC (Copyright Wilbert Pol), and in the SP-12 ports of MAME's Z80 (Copyright Juergen Buchmueller), Z80 CTC (Copyright Wilbert Pol) and Z80 SIO (Copyright Joakim Larsson Edstrom, Vas Crabb), and in the HR-16 and the HR-16:B a port of MAME's MCS-51 core (Copyright Steve Ellenoff, Manuel Abadia, Couriersud), and in the RY30 a port of MAME's HD6303 core (Copyright Aaron Giles), and in the R-100 ports of MAME's M740 core and M50734 (Copyright Olivier Galibert, AJR) and HD44780 display controller (Copyright Sandro Ronco), all BSD-3-Clause, text in `lemus-wasm/upstream/NOTICES.txt`. The CPU programs of the units are not included.
- **MS-20 panel:** the project's own JUCE panel, compiled to WASM by `juce-wasm/lemus-ui/` (same licence). It embeds IBM Plex Mono (IBM Corp., SIL Open Font License 1.1, `lemus-wasm/upstream/third_party/fonts/OFL-ibmplexmono.txt`) and Nimbus Sans Narrow (URW++ base 35 fonts, AGPL-3.0 with the PostScript and PDF embedding exception, `lemus-wasm/upstream/machines/ms20/fonts/LICENSE-urw-base35.txt`).
- **BBE 362, ProCo RAT and Alesis 3630 panels:** the project's own JUCE panels, compiled to WASM by `juce-wasm/lemus-ui/` (same licence). They embed IBM Plex Mono (as above), Nimbus Sans Regular (BBE 362), Nimbus Sans Bold (RAT) and Nimbus Sans Narrow Bold (Alesis 3630), all three of the URW++ base 35 fonts like the MS-20's, (AGPL-3.0 with the PostScript and PDF embedding exception, `LICENSE-urw-base35.txt` and `COPYING-urw-base35.txt` beside each font under `lemus-wasm/upstream/machines/<id>/fonts/`), and Michroma Regular (Alesis 3630; Copyright 2011 The Michroma Project Authors, SIL Open Font License 1.1, `lemus-wasm/upstream/machines/a3630/fonts/OFL-michroma.txt`).
- **Pro-One and SH-101 panels:** the project's own JUCE panels, compiled to WASM by `juce-wasm/lemus-ui/` (same licence). The Pro-One embeds IBM Plex Mono (as above) and Michroma Regular (Copyright 2011 The Michroma Project Authors, SIL Open Font License 1.1, `lemus-wasm/upstream/machines/proone/fonts/OFL-michroma.txt`). The SH-101 embeds IBM Plex Mono; its view asks the computer for Helvetica Neue, which a browser does not have, so the build gives it Nimbus Sans Bold of the URW++ base 35 fonts (AGPL-3.0 with the PostScript and PDF embedding exception, `lemus-wasm/upstream/machines/rat/fonts/`; see `juce-wasm/lemus-ui/fonts/README.md`). The brand marks of the units are not part of lemus and are not drawn.
- **Minimoog panel:** the project's own JUCE panel, front and rear, compiled to WASM by `juce-wasm/lemus-ui/` (same licence). It embeds IBM Plex Mono (as above), Jost Medium and Bold (the Jost project, SIL Open Font License 1.1, `lemus-wasm/upstream/machines/minimoog/fonts/OFL-jost.txt`) and, for the Helvetica its rear view asks the computer for, Nimbus Sans Bold of the URW++ base 35 fonts (as above). The brand marks are not drawn.
- **TB-303 panel:** the project's own JUCE panel with its service view, compiled to WASM by `juce-wasm/lemus-ui/` (same licence). It embeds IBM Plex Mono (as above) and, for the Helvetica Neue and Times New Roman its view asks the computer for, Nimbus Sans Regular and Bold and Nimbus Roman Bold and Bold Italic of the URW++ base 35 fonts (AGPL-3.0 with the PostScript and PDF embedding exception, `juce-wasm/lemus-ui/fonts/LICENSE-urw-base35.txt`).
- **TR-808 panel:** the project's own JUCE panel, front, rear and service view, compiled to WASM by `juce-wasm/lemus-ui/` (same licence). It embeds IBM Plex Mono (as above) and, for the Helvetica Neue its view asks the computer for, Nimbus Sans Regular and Bold (as the TB-303). The brand marks are not drawn.
- **TR-909 panel:** the project's own JUCE panel, front, rear and service view, compiled to WASM by `juce-wasm/lemus-ui/` (same licence). It embeds IBM Plex Mono (as above) and, for the Helvetica Neue and Times New Roman its view asks the computer for, Nimbus Sans Regular and Bold and Nimbus Roman Bold (as the TB-303). The brand marks are not drawn.
- **TR-606 panel:** the project's own JUCE panel, front, rear and service view, compiled to WASM by `juce-wasm/lemus-ui/` (same licence). It embeds IBM Plex Mono (as above) and, for the Helvetica Neue and Times New Roman its view asks the computer for, Nimbus Sans Regular and Bold and Nimbus Roman Bold (as the TB-303). The brand marks are not drawn.
- **TR-707 panel:** the project's own JUCE panel, front, rear and service view, compiled to WASM by `juce-wasm/lemus-ui/` (same licence). It embeds IBM Plex Mono (as above) and, for the Helvetica Neue and Times New Roman its view asks the computer for, Nimbus Sans Regular and Bold and Nimbus Roman Bold (as the TB-303). The brand marks are not drawn.
- **Drumulator panel:** the project's own JUCE panel, front, rear and service view, compiled to WASM by `juce-wasm/lemus-ui/` (same licence). It embeds IBM Plex Mono (as above) and Liberation Sans Bold (SIL Open Font License 1.1, `lemus-wasm/upstream/machines/drumulator/fonts/OFL-liberation.txt`). The brand marks are not drawn.
- **SP-12 panel:** the project's own JUCE panel, front and rear, compiled to WASM by `juce-wasm/lemus-ui/` (same licence). It embeds IBM Plex Mono (as above) and Nimbus Sans Regular and Bold and P052 Roman of the URW++ base 35 fonts (AGPL-3.0 with the PostScript and PDF embedding exception, as the TB-303). The brand marks are not drawn.
- **HR-16 and HR-16:B panel:** the project's own JUCE panel, front and rear, one for both units, compiled to WASM by `juce-wasm/lemus-ui/` (same licence). It embeds IBM Plex Mono (as above). The brand marks are not drawn.
- **RY30 panel:** the project's own JUCE panel, front and rear, compiled to WASM by `juce-wasm/lemus-ui/` (same licence). It embeds IBM Plex Mono (as above). The brand marks are not drawn.
- **R-100 panel:** the project's own JUCE panel, front, rear and the main board, compiled to WASM by `juce-wasm/lemus-ui/` (same licence). It embeds IBM Plex Mono (as above). The brand marks are not drawn.

### Pink Trombone
- **Author:** Neil Thapen
- **Source:** https://dood.al/pinktrombone/
- **License:** MIT (via pink-trombone-mod npm package)
- **Used for:** Vocal tract physical model synthesis

---

## Trackers, Sequencers & Module Players

### Furnace
- **Author:** tildearrow and contributors
- **Source:** https://github.com/tildearrow/furnace
- **License:** GPL-2.0 (GPL-3.0 for ASIO support)
- **Used for:** Multi-system chiptune tracker — sequencer, chip emulation, and .fur format playback (compiled to WASM). DEViLBOX's FurnaceSequencer.cpp is adapted from Furnace's playback.cpp.

### OpenMPT / libopenmpt
- **Source:** https://github.com/OpenMPT/openmpt
- **License:** BSD-3-Clause
- **Used for:** MOD/XM/IT/S3M and 100+ tracker module format playback (compiled to WASM)

### PT2-Clone
- **Author:** Olav Sorensen (8bitbubsy)
- **Source:** https://github.com/8bitbubsy/pt2-clone
- **License:** BSD-3-Clause
- **Copyright:** 2010-2025 Olav Sorensen
- **Used for:** ProTracker 2 accurate emulation — sample editor UI extracted to WASM, BLEP synthesis routines

### FT2-Clone
- **Author:** Olav Sorensen (8bitbubsy)
- **Source:** https://github.com/8bitbubsy/ft2-clone
- **License:** BSD-3-Clause
- **Used for:** FastTracker II accurate emulation — sample editor UI extracted to WASM

### UADE
- **Authors:** Heikki Orsila, Michael Doering, and contributors
- **Source:** https://gitlab.com/uade-music-player/uade
- **License:** GPL-2.0+
- **Used for:** Universal Amiga Delitracker Emulator — plays 200+ Amiga music formats (compiled to WASM)
- **Also used by** `eagleplayer-wasm` (`public/eagleplayer/`): UADE's sound core `score` (`amigasrc/score/score`, LGPL) runs on the Musashi host and drives eagleplayers copied from `players/` (`public/eagleplayer/players/`: Anders_0land, BenDaglish, CoreDesign, DaveLowe, DaveLoweNew, WallyBeben - Wanted Team / UADE eagleplayers, distributed with UADE)

### nuade
- **Author:** Daniel Collin (emoon)
- **Source:** https://github.com/emoon/nuade at commit `4900e597e6718d523e50bbaf6e1fc6ca41ebe683` (vendored unmodified in `third-party/nuade/`, with its `LICENSE` and its own `THIRD_PARTY_NOTICES.md`)
- **License:** MIT (full text below)
- **Used for:** native C ports of the UADE players, compiled to `public/nuade/Nuade.wasm` (`nuade-wasm/`). One engine for the Amiga formats listed here, which play through it by default:
<!-- nuade-formats:begin -->
  - AM-Composer
  - Anders 0land
  - Art and Magic
  - Ashley Hogg
  - Audio Sculpture
  - Beathoven Synthesizer
  - Ben Daglish SID
  - BP SoundMon
  - Core Design
  - Darius Zendeh
  - Dave Lowe
  - David Hanney
  - Digital Sonix & Chrome
  - Dirk Bialluch
  - EarAche
  - EMS (Editeur Musical Sequentiel)
  - Face The Music
  - Fashion Tracker
  - Forgotten Worlds
  - Howie Davies
  - Janko Mrsic-Flogel
  - Jason C. Brooke
  - Jason Page
  - Jeroen Tel
  - Jochen Hippel COSO
  - Maniacs of Noise
  - Mark II
  - Maximum Effect
  - MCMD
  - Medley
  - Mike Davies
  - OctaMED MMDC
  - Paul Shields
  - Paul Summers
  - Peter Verswyvelen
  - Pierre Adane Packer
  - Pokeynoise
  - Professional Sound Artists
  - Richard Joseph Player
  - Riff Raff
  - Rob Hubbard
  - Scott Johnston (Sound Player)
  - SCUMM
  - Sean Connolly
  - Sean Conran
  - SidMon II
  - Silmarils
  - Sound Images
  - Sound Master
  - Sound Programming Language
  - Speedy A1 System
  - Speedy System
  - Synth Dream
  - Synth Pack
  - SynTracker
  - The Musical Enlightenment
  - Tim Follin
  - Tomy Tracker
  - Tronic
  - Wally Beben
<!-- nuade-formats:end -->
- **Also in nuade:** 28 of its players are ports of NostalgicPlayer (Thomas Neumann, MIT) and three eagleplayer data files carry no licence; both are listed verbatim in `third-party/nuade/THIRD_PARTY_NOTICES.md`.

```
MIT License

Copyright (c) 2026 Daniel Collin

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### Hively Tracker
- **Author:** Pete Gordon (Dexter / Abyss)
- **Source:** https://github.com/pete-gordon/hivelytracker
- **License:** BSD-3-Clause
- **Copyright:** 2006-2018 Pete Gordon
- **Used for:** AHX/HVL chiptune format playback (compiled to WASM)

### chiptune3
- **Source:** https://github.com/niclasr/chiptune3
- **License:** LGPL
- **Used for:** Chiptune playback (npm package wrapping libopenmpt WASM)

### Klystrack
- **Author:** kometbomb
- **Source:** https://github.com/kometbomb/klystrack
- **License:** MIT
- **Used for:** Chiptune tracker format support

---

## Chip Emulation Cores (from MAME)

The following chip emulators are ported from the **MAME** project (https://github.com/mamedev/mame).
MAME is licensed under **GPL-2.0+** (with BSD-3-Clause for certain components).

| Chip | MAME Author(s) | Used For |
|------|----------------|----------|
| ES5503 | R. Belmont | Apple IIGS / Ensoniq wavetable |
| ES5506 (VFX) | R. Belmont | Ensoniq VFX/SD-1 rompler |
| CEM3394 | Aaron Giles | Curtis analog synth chip |
| ICS2115 | Alex Marshall, nimitz, austere | Wavetable synthesis |
| K054539 | Olivier Galibert | Konami ADPCM/PCM |
| HC55516 | Aaron Giles, Jonathan Gevaryahu | CVSD speech codec |
| Votrax SC-01 | Olivier Galibert | Votrax speech synthesis |
| S14001A | Ed Bernard, Jonathan Gevaryahu, hap | Speech synthesis |
| VLM5030 | Tatsuyuki Satoh | Voice synthesis |
| MEA8000 | Antoine Mine | Philips speech synthesis |
| Astrocade | Aaron Giles, Frank Palazzolo | Bally Astrocade sound |
| SP0250 | Olivier Galibert | GI speech synthesis |
| SN76477 | Zsolt Vasvari, Derrick Renaud | Complex sound generation |
| TMS36XX | Juergen Buchmueller | TI organ chip |
| TMS5220 | Frank Palazzolo, Aaron Giles | TI speech synthesis |
| YMF271 (OPX) | R. Belmont, Olivier Galibert, hap | Yamaha FM synthesis |
| UPD933 | Devin Acker | NEC speech synthesis |
| SNK Wave | Nicola Salmoria | SNK custom wavetable |
| C352 | R. Belmont, superctr | Namco wavetable |
| RF5C400 | Ville Linde | Ricoh PCM |
| SCSP | ElSemi, R. Belmont | Sega Saturn sound |
| SWP30 (MU-2000) | Olivier Galibert | Yamaha rompler/DSP |
| Roland SA (D-50) | Olivier Galibert | Roland rompler |
| TR-707 | MAME contributors | Roland drum machine |

### ymfm
- **Author:** Aaron Giles
- **Source:** https://github.com/aarongiles/ymfm
- **License:** BSD-3-Clause
- **Used for:** Yamaha FM synthesis cores (OPN, OPM, OPL, OPQ, OPLL, etc.); also the S98 register-log player (`s98-wasm/`, `public/s98/`): one ymfm chip per logged device, with the YM2608 rhythm ROM image from Furnace's `sound/rss.h` (GPL-2.0-or-later). The S98 header and command rules follow libvgm's `player/s98player.cpp` (Valley Bell, https://github.com/ValleyBell/libvgm); no libvgm code is compiled in.

### ReSID / ReSID-fp
- **Author:** Dag Lem
- **License:** GPL-2.0+
- **Used for:** MOS 6581/8580 SID chip emulation (C64 sound, compiled to WASM)

---

## Transpiled & Ported Amiga/Retro Replayers

### NostalgicPlayer Ports (C# to C)
- **Original Author:** Thomas Neumann
- **Source:** https://github.com/neumatho/NostalgicPlayer
- **License:** MIT
- **Formats ported:** Art of Noise (AON4/AON8), SidMon 2, Ben Daglish, David Whittaker, and others

### PumaTracker
- **Used for:** .puma format playback
- **Notes:** Transpiled from 68k assembly to C via custom asm68k-to-c toolchain

### StartTrekker AM
- **Original Author:** Bjorn Wesen (Exolon / Fairlight)
- **Used for:** StarTrekker AM synth-sample format playback (transpiled from 68k assembly)

### PreTracker
- **Used for:** .prt Amiga format playback (compiled to WASM)

### Music-Assembler
- **Used for:** .ma Amiga format playback (compiled to WASM)

### Hippel (Jochen Hippel)
- **Used for:** Jochen Hippel / TFMX / Future Composer format playback (compiled to WASM)

### Sonix Music Driver
- **Used for:** .snx / .smus / .tiny format playback (compiled to WASM)

### TFMX Audio Decoder
- **Source:** https://github.com/mrolappe/libtfmxaudiodecoder
- **License:** GPL-2.0
- **Used for:** TFMX (The Final Musicsystem eXtended) format playback

---

## Additional Format Engines

### Musicline Playback (C++ port)
- **Source:** `third-party/musicline_playback-main` (port of the Musicline Editor 1.16 Amiga replayer, with UADE as the reference backend)
- **License:** GPL-2.0-or-later by inheritance from UADE, which it embeds; the port carries no licence statement of its own
- **Used for:** Musicline (.ml) playback engine
- **Note:** the original `Mline116.asm` is not in the repository (see `third-party/PRIVATE_SOURCES.md`)

### SC68
- **Author:** Benjamin Gerard (wothke port)
- **Source:** https://github.com/wothke/sc68-2.2.1
- **License:** GPL-3.0
- **Used for:** Atari ST .sc68/.sndh playback — 68000 + YM2149 + Paula emulation (compiled to WASM)

### Quartet ST replay
- **Authors:** Rob Povey / Kevin Cowtan (Microdeal / Illusions), (c) 1989-90
- **Source:** the original Atari ST Quartet player program as embedded in sc68 `replay/quartet.bin` (offset 0x554), from `third-party/sc68-wothke/emscripten/htdocs/replay/quartet.bin`; bytes in `src/lib/export/atari/quartetStReplay.ts`
- **License:** redistributed in sc68's GPL package; no separate licence statement for the replay itself. Shipped with the owner's approval and this credit.
- **Used for:** the Atari ST program (.prg) export of Quartet ST songs, which runs this player unchanged. Credit: "Quartet replay (c) 1989-90 Rob Povey / Kevin Cowtan, via sc68".

### ZXTune
- **Source:** https://github.com/niclasr/niclasr.github.io (ayumi core)
- **License:** MIT (ayumi AY-3-8910 core)
- **Used for:** ZX Spectrum formats (.pt3, .pt2, .stc, .vtx, .psg, and 30+ more)

### aylet
- **Authors:** Russell Marks, Ian Collier (Z80 core from xz80)
- **Source:** `third-party/aylet-0.5` (aylet 0.5, from the Debian `aylet_0.5.orig.tar.gz`); wasm bridge in `aylet-wasm/`
- **License:** GPL-2.0-or-later (`third-party/aylet-0.5/COPYING`)
- **Used for:** ZX Spectrum .ay / .emul (ZXAY EMUL) playback — the tune's own Z80 code with AY and beeper emulation (compiled to WASM). `aylet-wasm/src/z80_frame.c` is aylet's `z80.c` made re-entrant one frame at a time; `sound.c` and the opcode tables are used unchanged.

### ZXTune TFM Music Maker player
- **Author:** Vitamin (vitamin.caig@gmail.com)
- **Source:** https://github.com/vitamin-caig/zxtune (master, 2026-10-05): `src/formats/chiptune/fm/tfmmusicmaker.cpp`, `src/module/players/tfm/tfmmusicmaker.cpp`, `src/module/players/tfm/tfm_base_track.cpp`
- **License:** GPL-3.0
- **Used for:** TFM Music Maker (.tfe, ZX Spectrum TurboFM) playback. The parser, frame player and YM2203 register builder are extracted from ZXTune's framework into `tfm-wasm/src/tfm_player.cpp` (logic kept line for line) and drive two ymfm YM2203 (compiled to WASM, `public/tfm/`).

### PSG play
- **Author:** Fredrik Noring (with Musashi by Karl Stenerud)
- **Source:** https://github.com/frno7/psgplay (main 6f1c39ffdacd, 2026-09-08) with submodules cf2149 5a801f4f9f08, cf68901 9dc1319e549e, cf300588 c1dc39861735, toslibc 162a2fb42987; vendored in `third-party/psgplay`, wasm bridge in `psgplay-wasm/`
- **License:** GPL-2.0 (SPDX `GPL-2.0`, i.e. version 2 only, `third-party/psgplay/licence/GPL-2.0`) for PSG play, cf2149, cf68901 and cf300588; MIT for the Musashi 68000 core (`lib/m68k`); LGPL-2.1 for toslibc (only its headers and `unicode-*.c` are compiled)
- **Used for:** Atari ST SNDH (.snd / .sndh, raw or ICE!-packed) playback - the tune's own 68000 code on an emulated Atari ST/STE with YM2149, MFP 68901 timers and STE DMA sound, through PSG play's library API (compiled to WASM, `public/psgplay/`). `psgplay-wasm/generated/` holds the Musashi opcode tables and TOS image header PSG play's Makefile generates (`psgplay-wasm/regen-generated.sh`).

### game-music-emu (libgme)
- **Authors:** Shay Green (blargg), with Michael Pyne and the libgme contributors; Nuked OPN2 by Alexey Khokholov (Nuke.YKT); emu2413 by Mitsutaka Okazaki
- **Source:** https://github.com/libgme/game-music-emu (f68963b1de06, 2026-09-08); `gme/` vendored in `third-party/game-music-emu` (see its `VENDORED.txt`), wasm bridge in `game-music-emu-wasm/`
- **License:** LGPL-2.1-or-later (`third-party/game-music-emu/license.txt`); the YM2612 core is Nuked OPN2 (LGPL-2.1-or-later); `ext/emu2413.c` is MIT. The MAME YM2612 core (GPL-2.0-or-later) and the GENS core are not vendored. zlib (zlib licence) comes from Emscripten's port for VGZ and packed GYM.
- **Used for:** console game music playback - NSF/NSFE (NES), GBS (Game Boy), HES (PC Engine), KSS (MSX), SPC (Super Nintendo), VGM/VGZ (SN76489, YM2413, YM2612) and GYM (Mega Drive) on the emulated CPU and sound chips (compiled to WASM, `public/gme/`).

### StonePlayer (StoneTracker player)
- **Authors:** Michael Lavaire and Emmanuel Marty (StonePlayer V1.98, 1995)
- **Source:** Aminet `mus/edit/stonefree2.lha` (`Players.LHS`, unpacked with the archive's own `StoneEx`): `third-party/stonetracker/StonePlayer_Hard.bin`, the no-OS player binary; DeltaHuffman bank depacker ported from `Libs/StonePacker.library` (Aminet `mus/edit/stonefree1.lha`) into `stonetracker-wasm/src/st_dhuf.c`
- **License:** freeware - re-released free in 2001 by Emmanuel Marty with Michael Lavaire's agreement: "Feel free to provide these archives for download on your own site, as long as you retain this document." The readme is kept as `third-party/stonetracker/stonefree.readme`.
- **Used for:** StoneTracker (.spm + .sps) playback - the player binary runs unmodified except for a reordered three-instruction tail of its SOFT-interrupt handler (a lost-request race, see `stonetracker-wasm/src/st_machine.c`), compiled to WASM (`public/stonetracker/`).

### Musashi
- **Author:** Karl Stenerud
- **Source:** https://github.com/kstenerud/Musashi (commit 313ebf1, v4.60), vendored in `third-party/musashi/` with John R. Hauser's SoftFloat 2b (`third-party/musashi/softfloat/`)
- **License:** MIT (Musashi); SoftFloat's own permissive terms (`softfloat/README.txt`)
- **Used for:** the 68020 core that runs StonePlayer in `stonetracker-wasm`.

### piyopiyo-rs
- **Author:** crumblingstatue
- **Source:** https://github.com/crumblingstatue/piyopiyo-rs (player algorithm ported to `public/piyopiyo/PiyoPiyo.worklet.js`; drum samples copied to `public/piyopiyo/drums/`)
- **License:** 0BSD (`public/piyopiyo/drums/LICENSE-0BSD.txt`)
- **Used for:** Studio Pixel PiyoPiyo .pmd playback

### PxTone
- **Author:** Studio Pixel (Daisuke "Pixel" Amaya)
- **Source:** https://studiopixel.sakura.ne.jp/pxtone/
- **License:** MIT
- **Used for:** .ptcop / .pttune playback (compiled to WASM)

### Organya
- **Author:** Studio Pixel (Daisuke "Pixel" Amaya)
- **Used for:** .org (Cave Story music format) playback (compiled to WASM)

### EUP Mini
- **Used for:** .eup (FM Towns) format playback (compiled to WASM)

### Ixalance
- **Used for:** .ixs format playback (compiled to WASM)

### Cpsycle
- **Used for:** .psy (Psycle tracker) format playback (compiled to WASM)

### ProTrekkr
- **Author:** Franck "hitchhikr" Charlet; based on NoiseTrekker by Juan Antonio Arguelles Rius (Arguru)
- **Source:** https://github.com/hitchhikr/protrekkr, as carried by https://github.com/arnaud-neny/rePlayer, with the bounds checks of https://github.com/creep-ltx/bbmp (GPL-3.0-or-later)
- **License:** BSD 2-Clause (protrekkr-wasm/protrekkr/LICENSE)
- **Used for:** .ptk and .ntk (ProTrekkr, NoiseTrekker) format playback (compiled to WASM)

### mGBA
- **Author:** Jeffrey Pfau and contributors
- **Source:** https://github.com/mgba-emu/mgba, tag 0.10.5 (unmodified files in third-party/mgba)
- **License:** MPL-2.0 (third-party/mgba/LICENSE); bundled blip_buf is LGPL-2.1, inih is BSD
- **Used for:** .gsf and .minigsf (Game Boy Advance) format playback (compiled to WASM)

### bbmp
- **Source:** https://github.com/creep-ltx/bbmp (third-party/bbmp/README.md)
- **License:** GPL-3.0-or-later (third-party/bbmp/COPYING)
- **Used for:** FM Tracker, Shadowlands and STRC format playback (compiled into the AdPlug and Aylet WASM players)

### V2 Synthesizer / V2M Player
- **Author:** Tammo "kb" Hinrichs (Farbrausch)
- **License:** Public Domain
- **Used for:** V2M (Farbrausch demoscene synth) format playback. V2 code written 2000-2008.

### SunVox
- **Author:** Alexander Zolotov (NightRadio)
- **Source:** https://warmplace.ru/soft/sunvox/
- **License:** MIT (library)
- **Used for:** SunVox modular tracker format playback (compiled to WASM)

### AdPlug
- **Source:** https://github.com/adplug/adplug
- **License:** LGPL-2.1
- **Used for:** OPL2/3 (AdLib/Sound Blaster) music format playback

---

## Drum Machine Engines

### IO-808
- **Author:** Vincent Riemer
- **Source:** https://github.com/vincentriemer/io-808
- **License:** MIT
- **Copyright:** 2016 Vincent Riemer
- **Used for:** Roland TR-808 drum machine (1:1 TypeScript port)

### TR-909
- **Author:** Andre Michelle
- **Source:** https://github.com/andremichelle/tr-909
- **License:** MIT
- **Used for:** Roland TR-909 drum machine (adapted to TypeScript)

---

## DSP & Audio Libraries

### Signalsmith Stretch
- **Author:** Geraint Luff / Signalsmith Audio Ltd.
- **Source:** https://github.com/Signalsmith-Audio/signalsmith-stretch - official JS/WASM AudioWorklet release, npm `signalsmith-stretch` 1.3.2, vendored unmodified as `public/signalsmith-stretch/SignalsmithStretch.mjs` (licence text in `public/signalsmith-stretch/LICENSE.txt`)
- **License:** MIT - Copyright (c) 2022 Geraint Luff / Signalsmith Audio Ltd.
- **Used for:** DJ deck Key Lock (pitch compensation of the playbackRate pitch shift, `src/engine/dj/DeckKeyLock.ts`) and the Pitch and Formant effect (`src/engine/effects/PitchFormantEffect.ts`)

### demucs.cpp
- **Source:** https://github.com/sevagh/demucs.cpp (vendored as `third-party/demucs.cpp-main`)
- **License:** MIT
- **Used for:** stem separation

### FFTW
- **Source:** https://www.fftw.org/ (vendored as `third-party/fftw-3.3.10`)
- **License:** GPL-2.0-or-later
- **Used for:** FFTs in the analysis and separation paths

### Shrinkler (size probe)
- **Source:** `third-party/shrinkler-wasm/shrinkler_size.cpp` - DEViLBOX's own glue around Shrinkler (https://github.com/askeksa/Shrinkler)
- **License:** GPL-3.0-or-later (DEViLBOX); Shrinkler itself under its own permissive licence
- **Used for:** Amiga executable size estimates

### rtosc
- **Source:** https://github.com/fundamental/rtosc
- **License:** MIT
- **Used for:** OSC plumbing for the ZynAddSubFX port; only build output lived in the tree and it is no longer tracked

### SunVox / SunDog engine (2002-2009 sources)
- **Source:** `third-party/sunvox_sources-master` (`sunvox_engine`, `sundog_engine`)
- **Author:** Alex Zolotov
- **License:** BSD (`sunvox_engine/docs/license.txt`, `sundog_engine/docs/license.txt`)
- **Used for:** the SunVox modular engine port

### Tone.js
- **Author:** Yotam Mann
- **Source:** https://github.com/Tonejs/Tone.js
- **License:** MIT
- **Used for:** Web Audio API framework — scheduling, synthesis, and effects

### Essentia.js
- **Source:** https://github.com/niclasr/niclasr.github.io (MTG port)
- **License:** AGPL-3.0
- **Used for:** Music information retrieval and audio analysis (WASM)

### Basic Pitch
- **Author:** Spotify
- **Source:** https://github.com/spotify/basic-pitch
- **License:** Apache-2.0
- **Used for:** Polyphonic pitch detection (ONNX model in browser)

### HiFi-GAN-BWE
- **Author:** Brent M. Spell
- **Source:** https://github.com/brentspell/hifi-gan-bwe
- **License:** MIT
- **Used for:** Sample bandwidth extension, model 05 exported to ONNX (`public/models/enhancement/hifi-gan-bwe-05.onnx`)

### FFTW
- **Author:** Matteo Frigo, Steven G. Johnson
- **Source:** https://www.fftw.org/
- **License:** GPL-2.0
- **Used for:** Fast Fourier Transform computations

### BLEP Synthesis
- **Author:** aciddose (via PT2-Clone)
- **License:** BSD-3-Clause
- **Used for:** Band-Limited step (BLEP) anti-aliasing for waveform generation

### rosic AcidSequencer
- **Author:** Robin Schmidt
- **Used for:** TB-303 style acid sequencer pattern engine (TypeScript port)

### MXML (Mini-XML)
- **Author:** Michael R Sweet
- **Source:** https://github.com/michaelrsweet/mxml
- **License:** MIT
- **Used for:** XML parsing in WASM modules

### mpg123
- **Source:** https://www.mpg123.de/
- **License:** LGPL-2.1
- **Used for:** MP3 decoding (WASM, via mpg123-decoder npm package)

### FlodJS
- **Author:** Christian Corti (Neoart)
- **Used for:** Reference implementations for Amiga music replayer synthesis models (David Whittaker player port)

---

## Audio Effects (WASM)

### Tape Echo 2
- **Author:** Dusk Audio (Tape Echo 2 DSP); Ableton Move port by athousanddetails
- **Source:** https://github.com/athousanddetails/schwung-tape-echo2 (vendored as `juce-wasm/tape-echo2/ported`)
- **License:** GPL-3.0
- **Used for:** "Tape Echo 2" insert effect and dub bus echo engine (12-mode 3-head tape echo with spring reverb, compiled to WASM)

### Clouds and Warps
- **Author:** Emilie Gillet (Mutable Instruments)
- **Source:** https://github.com/pichenettes/eurorack (vendored as `clouds-warps-wasm/upstream`, with `stmlib`)
- **License:** MIT
- **Used for:** "Clouds" and "Warps" effects (original DSP compiled to WASM). Not affiliated with or endorsed by Mutable Instruments.

### Buzz machines
- **Source:** https://github.com/Buzztrax/buzzmachines (vendored as `third-party/buzzmachines-master`)
- **License:** per machine - "There is no single license that applies to all machines. Please check individual author directories or machine sources." Each machine DEViLBOX ships is credited in its own directory's README.
- **Used for:** Buzz effect and generator machines compiled to WASM

### Calf Studio Gear
- **Source:** https://github.com/calf-studio-gear/calf
- **License:** GPL-2.0+ / LGPL-2.1
- **Used for:** Collection of audio effects — reverb, EQ, compressor, delay, and more (compiled to WASM)

### DISTRHO Ports
- **Source:** https://github.com/DISTRHO/DISTRHO-Ports
- **License:** Various (per plugin)
- **Used for:** Ported LADSPA/LV2 audio plugins (compiled to WASM)

### MDA Plugins
- **Author:** Paul Kellett
- **Source:** https://github.com/free-audio/mda-lv2
- **License:** MIT
- **Used for:** Classic effect and synthesizer plugins (compiled to WASM)

### Airwindows
- **Author:** Chris Johnson
- **Source:** https://github.com/airwindows/airwindows (via Surge XT)
- **License:** MIT
- **Used for:** High-quality audio effect algorithms

### Retromulator
- **Source:** https://github.com/mxmilkiwy/retromulator
- **License:** GPL-3.0
- **Used for:** Vintage hardware emulation effects

### Kiss of Shame
- **Source:** TheKissOfShame
- **Used for:** Tape deck saturation and degradation effects (ported to WASM)

### SpaceyDelayer
- **Author:** Will Pirkle (RackAFX)
- **Used for:** Stereo delay effect with modulation (DSP algorithm adapted to WASM)

### Voclib
- **Used for:** Vocoder effect processing (compiled to WASM)

### Pedals (Big Muff, TS-9 Overdrive, Stone Phaser, QuadraFuzz)
- **Source:** https://github.com/webaudiomodules/wam-examples, commit 2179e50cf7bbc1f038a6e423651d9915505621f8 (repository license: MIT)
- **Big Muff:** `packages/BigMuff/BigMuff.dsp` states no license. It is Guitarix's `trunk/src/LV2/faust/bmfp.dsp` with `guitarix.lib` copied in (https://github.com/brummer10/guitarix; its COPYING: GPL version 2 or later for code written for Guitarix).
- **TS-9 Overdrive:** Guitarix, (C) 2009, 2010 Hermann Meyer, James Warden, Andreas Degert, (C) 2011 Pete Shorthose, adapted by GRAME 2014. File header: GPL-2.0-or-later. The plugin read its clipping table in steps. Its source asks for interpolation, and Faust's `tubes.lib` has since mended the function that dropped it, so this port interpolates.
- **Stone Phaser:** Jean Pierre Cimalando, version 1.2.2. File: CC0-1.0; upstream https://github.com/jpcima/stone-phaser: Boost Software License 1.0.
- **QuadraFuzz:** written anew from the filter frequencies and the curve of `packages/quadrafuzz`.
- **Used for:** Four effects, ported to C++ and compiled to WASM (`pedals-wasm/`)
- Big Muff, Electro-Harmonix, Ibanez and Tube Screamer are names of their owners, who have no part in this.

### Vox Amp 30 and Disto Machine (hosted plugins, `public/wam/`)
- **Source:** https://github.com/webaudiomodules/wam-examples, commit 2179e50cf7bbc1f038a6e423651d9915505621f8, folders `packages/GuitarAmpSim60s` and `packages/disto_machine`. The repository is marked MIT, "2021 WebAudioModules 2.0 Working Group" (`public/wam/LICENSE.txt`).
- **Used for:** Two amp effects, run as copies of the original plugins. Demo pages, demo recordings, the font and the impulse responses the ten sounds never load were not copied. Each plugin is one folder and can be taken out by itself.
- **Vox Amp 30** (`public/wam/GuitarAmpSim60s/`): descriptor names Michel Buffa. The program is a compiled Faust file, `GuitarAmpSim60s.wasm`. **Its source file, GuitarAmpSim60s.dsp, is missing upstream.** The compiled file names licenses for the Faust libraries in it (MIT-style STK-4.3; LGPL with exception), and none for the amp itself.
- **Disto Machine** (`public/wam/disto_machine/`): descriptor names "WebAudioModule"; no author in the files. Changed by DEViLBOX, marked in the files: the font rule that pointed to a local test server is out, opening the panel no longer resets the stored settings to preset 5, no double slash in file addresses.
- These files state no license of their own and their origin is not known. They come from the repository above:
  - `GuitarAmpSim60s/GuitarAmpSim60s.wasm`
  - `GuitarAmpSim60s/Gui/img/background/metal3.webp`
  - `GuitarAmpSim60s/Gui/img/knobs/Jambalaya.png`
  - `GuitarAmpSim60s/Gui/img/switches/switch_2.png`, `Power_switch_01.png`
  - `disto_machine/src/Gui/assets/DistoMachine.png`, `Jambalaya.png`, `switch_2.png`
  - `disto_machine/src/assets/impulses/cabinet/Marshall1960.wav`, `FenderChampAxisStereo.wav`, `voxCustomBrightM930OnAxis1.wav`
  - `disto_machine/src/assets/impulses/reverb/cardiod-rear-levelled.wav`
- `utils/webaudio-controls.js` in both: Eiji Kitamura, Ryoya Kawai, Keisuke Ai, g200kg (Tatsuya Shinyagaito). Apache-2.0 (file header).
- `sdk/`: https://github.com/webaudiomodules/sdk, commit d425ee7ec0479b2a2ee0940374242356997b8ba6. MIT (package.json; the repository has no license file).
- `sdk-parammgr/`: https://github.com/webaudiomodules/sdk-parammgr, commit c176175a7fe38844a50c967b6a74a2b6c7c24b21. MIT (`public/wam/sdk-parammgr/LICENSE.txt`); its `src/sdk` is the sdk at commit 56d68a267237d2731bf8882c5fc6d74f9f516660.
- Vox, Marshall and Fender are names of their owners, who have no part in this.

---

## Speech Synthesis

### eSpeak NG
- **Source:** https://github.com/espeak-ng/espeak-ng
- **License:** GPL-3.0
- **Used for:** Text-to-speech synthesis (WASM, via @echogarden/espeak-ng-emscripten)

### DECtalk
- **License:** MIT (Emscripten port)
- **Used for:** Retro DECtalk speech synthesis (WASM, via @echogarden/dectalk-wasm)

---

## Visualization

### Three.js
- **Author:** Mr.doob and contributors
- **Source:** https://github.com/mrdoob/three.js
- **License:** MIT
- **Used for:** 3D WebGL rendering for visualizations

### Butterchurn
- **Source:** https://github.com/niclasr/niclasr.github.io
- **License:** MIT
- **Used for:** MilkDrop music visualization engine (WASM/WebGL port)

### projectM
- **Source:** https://github.com/projectM-visualizer/projectm
- **License:** LGPL-2.1
- **Used for:** Music visualization (MilkDrop compatible)

### p5.js
- **Source:** https://github.com/processing/p5.js
- **License:** LGPL-2.1
- **Used for:** Creative coding visualizations

### Interactive Shader Format (ISF)
- **Source:** https://github.com/niclasr/niclasr.github.io
- **License:** MIT
- **Used for:** Shader-based visual effects

### audiomotion-analyzer
- **Author:** Henrique Vianna
- **Source:** https://github.com/niclasr/niclasr.github.io
- **License:** MIT
- **Used for:** Audio frequency spectrum analyzer and visualizer

---

## UI Framework & Utilities

### React
- **Source:** https://github.com/facebook/react
- **License:** MIT
- **Used for:** UI component framework

### Zustand
- **Source:** https://github.com/pmndrs/zustand
- **License:** MIT
- **Used for:** Lightweight state management

### Immer
- **Author:** Michel Weststrate
- **Source:** https://github.com/immerjs/immer
- **License:** MIT
- **Used for:** Immutable state updates

### Tailwind CSS
- **Source:** https://github.com/tailwindlabs/tailwindcss
- **License:** MIT
- **Used for:** Utility-first CSS framework

### CodeMirror 6
- **Author:** Marijn Haverbeke
- **Source:** https://github.com/codemirror/dev
- **License:** MIT
- **Used for:** Code editor for SuperCollider SynthDef editing

### Lucide Icons
- **Source:** https://github.com/lucide-icons/lucide
- **License:** ISC
- **Used for:** Icon set for the DOM UI

### @dnd-kit
- **Source:** https://github.com/clauderic/dnd-kit
- **License:** MIT
- **Used for:** Drag-and-drop functionality

### @tanstack/react-virtual
- **Source:** https://github.com/TanStack/virtual
- **License:** MIT
- **Used for:** Virtualized scrolling for large lists

### JSZip
- **Source:** https://github.com/Stuk/jszip
- **License:** MIT
- **Used for:** ZIP file creation and extraction

### FileSaver.js
- **Source:** https://github.com/niclasr/niclasr.github.io
- **License:** MIT
- **Used for:** Browser-side file downloads

### @tonejs/midi
- **Source:** https://github.com/Tonejs/Midi
- **License:** MIT
- **Used for:** MIDI file parsing and generation

---

## Build Tools & Infrastructure

### Vite
- **Source:** https://github.com/vitejs/vite
- **License:** MIT
- **Used for:** Development server and production bundler

### TypeScript
- **Source:** https://github.com/microsoft/TypeScript
- **License:** Apache-2.0
- **Used for:** Type-safe JavaScript

### Emscripten
- **Source:** https://github.com/niclasr/niclasr.github.io
- **License:** MIT / University of Illinois
- **Used for:** Compiling C/C++/Rust to WebAssembly

### AssemblyScript
- **Source:** https://github.com/niclasr/niclasr.github.io
- **License:** Apache-2.0
- **Used for:** TypeScript-to-WASM compiler for the native DSP engine

### Electron
- **Source:** https://github.com/niclasr/niclasr.github.io
- **License:** MIT
- **Used for:** Desktop application packaging

### JUCE
- **Source:** https://github.com/juce-framework/JUCE
- **License:** GPL-3.0 / Commercial
- **Used for:** Audio plugin framework (used by many synth WASM builds)

### ONNX Runtime Web
- **Source:** https://github.com/microsoft/onnxruntime
- **License:** MIT
- **Used for:** Machine learning model inference in browser

---

## Audio Decoders (WASM)

### FLAC Decoder
- **Source:** @wasm-audio-decoders/flac
- **License:** MIT
- **Used for:** FLAC audio decoding in browser

### Ogg Vorbis Decoder
- **Source:** @wasm-audio-decoders/ogg-vorbis
- **License:** MIT
- **Used for:** Ogg Vorbis audio decoding in browser

### Opus Decoder
- **Source:** @wasm-audio-decoders/opus-ml
- **License:** MIT
- **Used for:** Opus audio decoding in browser

---

## Reference Sources

These projects are used as reference implementations for format parsers and replayer accuracy:

### libxmp
- **Author:** Claudio Matsuoka
- **Source:** https://github.com/libxmp/libxmp
- **License:** MIT
- **Used for:** Reference format documentation for Amiga tracker formats

### NostalgicPlayer
- **Author:** Thomas Neumann
- **Source:** https://github.com/neumatho/NostalgicPlayer
- **License:** MIT
- **Used for:** Reference implementations for format parsers (C# source read for accuracy)

### RetrovertApp
- **Used for:** Comparison reference for format support coverage and magic-byte detection patterns

---

## Acknowledgments

Special thanks to the demoscene, chiptune, and open-source audio communities whose decades
of work make a project like DEViLBOX possible. In particular:

- **8bitbubsy** (Olav Sorensen) for meticulous ProTracker and FastTracker II clones
- **tildearrow** for Furnace, the most comprehensive chiptune tracker
- **MAME contributors** for preserving decades of audio hardware in software
- **Farbrausch** (kb, ryg, chaos) for V2 Synthesizer and the demoscene legacy
- **Thomas Neumann** for NostalgicPlayer's clean, well-documented format implementations
- **Robin Schmidt** for the Open303 DSP engine
- **The Surge Synth Team** for maintaining Surge XT and Monique as open source
- **Matt Tytel** for both Helm and Vital
- **Fons Adriaensen** for Aeolus and decades of Linux audio work
- **Studio Pixel** (Daisuke Amaya) for PxTone and Organya
- **The UADE team** for preserving Amiga music heritage
- **Aaron Giles** for ymfm and numerous MAME sound cores

---

## Bundled Song Data

### 727 Sample Set (Roland TR-727)
- **Author:** The 727 Sample Set was recorded and produced by Kent Williams chaircrusher@gmail.com
- **License:** Free in musical compositions; `License.txt` and `README.txt` of the set are in `public/tr707/727/`
- **Used for:** TR-727 sound bank of the TR-707 (`public/tr707/bank-727.raw`), a derivative set: 14 of the 15 "Orig" sounds at the sample rate, length and 8-bit format of the TR-707 ROM

### DB.LIB (Drum Blaster v3.0)
- **Author:** Larry Tipton, 1991-92; distributed as shareware by Epic MegaGames
- **License:** Shareware (redistributable in unmodified form)
- **Used for:** Sound library for the Drum Traker `.dtl` example songs (`public/data/songs/ad-lib/Drum Traker/Larry Tipton/db.lib`); the `.dtl` importer loads its 8-bit sounds as instruments

---

## Bundled Art and 3D Models

### SoundManager2 turntable demo art
- **Author:** Scott Schiller (schillmania.com), Copyright (c) 2007
- **License:** BSD, full text in `public/turntable/LICENSE.txt`
- **Source:** https://github.com/scottschiller/SoundManager2
- **Used for:** Pictures of the DJ turntable (`public/turntable/`). Some differ from the copies in the source repository.

### Infinite, 3D Head Scan
- **Author:** Lee Perry-Smith, based on a work at www.triplegangers.com
- **License:** Creative Commons Attribution 3.0 Unported, notice in `public/models/LeePerrySmith-LICENSE.txt`
- **Used for:** Fallback head in the VJ Kraftwerk scene (`public/models/LeePerrySmith.glb`)

### Face Cap head
- **Author:** Face Cap, https://www.bannaflak.com/face-cap (from the three.js examples)
- **License:** No licence for the model found
- **Used for:** Head in the VJ Kraftwerk scene (`public/models/facecap.glb`)

---

## Sources not in the repository

Two original player sources we study but may not redistribute, and one
set of build objects, are kept on the maintainer's machine and ignored by
git. `third-party/PRIVATE_SOURCES.md` lists them.

*This file was last updated on 2026-10-04.*
