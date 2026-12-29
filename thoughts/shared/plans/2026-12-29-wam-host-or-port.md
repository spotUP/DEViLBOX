# WAM plugins: replace, port, host or drop (survey, 29 December 2026)

Read-only survey. Nothing in the repository was changed, nothing was built or heard.

## What was read, and what could not be
- The host mainline.i3s.unice.fr is refused by this machine's network rules. **No hosted file was read or compared.** All facts below come from the public source repository github.com/webaudiomodules/wam-examples, commit 2179e50 (17 Oct 2024), whose folders have the same names as our 15 addresses. The hosted build may differ.
- Licence of that repository: LICENSE = MIT, "2021 WebAudioModules 2.0 Working Group". It covers what the group wrote. It does not by itself clear third-party code, pictures, fonts, recordings. Three folders (quadrafuzz, pingpongdelay, pedalboard) say "UNLICENSED" in package.json, which contradicts the MIT file.
- DEViLBOX is GPL-3.0-or-later (LICENSE, package.json). MIT, Apache-2.0, BSL-1.0, CC0, LGPL-2.1, GPL-2-or-later and GPL-3 fit into it; AGPL-3 combines under section 13, already so for the Lemus parts (THIRD_PARTY_NOTICES.md).
- Things in nearly every bundle that nobody should copy: a 7 MB guitar recording (CleanGuitarRiff.mp3, or "BasketCaseGreendayriffDI.mp3"), knob strips and photo backgrounds without a source, BouWeste.ttf and secrcode.ttf without a licence, product names. webaudio-controls.js itself is Apache-2.0 (header and upstream LICENSE read).

## Three findings that matter before any port
1. **The app contacts the foreign server at every start, without asking.** src/main.tsx calls prefetchWAMPlugins() in production (after the service worker registers); src/engine/wam/WAMPrefetch.ts and public/sw.js fetch all 15 addresses. No code runs, but the visitor's address goes there before any question. Fix first, on its own; it needs no decision.
2. **The Pedalboard goes round the question.** Its addPlugin() calls import(pluginURL) itself (PedalboardAudioNode.js). One Yes for it loads further plugins that our gate never sees.
3. **Four built-in effect presets need the foreign server**: Tube Screamer Glow, Big Muff Wall, Stone Phaser, Vox Amp Crunch (src/constants/fxPresets.ts).

Also: our defaults for WAMBigMuff (Sustain, Tone, Volume) match no parameter in the source, which are /BigMuff/Drive, Input, Output, Tone. So they most likely never did anything.

## What old songs really hold
- Synths: `pluginState` is only ever written as null in the app, and turning knobs on a plugin's own panel is not saved for synths (only our fallback sliders write `parameterValues`). So a saved OB-Xd, Synth-101 or Flute normally reopens at the plugin's **default sound**. There is almost nothing to convert, only a default to match.
- Effects: the panel's knob moves are saved in `parameters` under the plugin's own ids, together with `wet`. These can be converted by name.
- A generic `WAM` instrument can hold any address, also one of the 15, also an effect played with the built-in tone generator.

## Table

Verdict: a = use our own, b = port from source as a normal DEViLBOX part, c = host the bundle, d = drop. Size S/M/L is relative work, not time.

| # | Plugin (type) | Author, source | Licence as read | What we have | Verdict, size |
|---|---|---|---|---|---|
| 1 | OB-Xd (WAMOBXd) | Jari Kleimola's port of 2DaT Obxd | 2DaT/Obxd license.txt: GPL-3. The WAM port has no licence file of its own (webOBXD: none found). Skin pictures unknown | OBXf: same family, all controls of the plugin and more (second LFO, slop, 4-pole modes) | a, S |
| 2 | Synth-101 (WAMSynth101) | Tom Burns | package.json: MIT, inside the MIT repository | Lemus SH-101 on worktree-lemus-sh101: circuit model, 43 parameters. The plugin is plain browser oscillators and 3 biquads, 26 parameters | a, S, after that branch lands |
| 3 | TinySynth (WAMTinySynth) | g200kg | upstream LICENSE read: Apache-2.0; npm webaudio-tinysynth 1.1.3 | FluidSynth needs a sound font; nothing small with the same tone | b, S-M: 61 KB script, no build |
| 4 | Faust Flute (WAMFaustFlute) | Romain Michon, CCRMA/GRAME | fluteMIDI.dsp: MIT; Faust physmodels.lib: LGPL with an exception that frees the result | no blown-flute model found among our synths | b, M: 8-line source, 9 controls plus gate; 13 KB wasm today |
| 5 | Big Muff (WAMBigMuff) | Faust source; id "bmpf"; names Guitarix modules in its helper code | **No licence in the file.** Repository MIT; helper code looks like Guitarix (GPL-2 or later). Both fit us; find the original first and credit it | Neural "Big Muff V6" and "Little Big Muff": captures, different sound and controls | b, S: about 15 lines of sound code |
| 6 | TS-9 (WAMTS9) | Guitarix, adapted by GRAME | header: GPL-2 or later; a later line says LGPL. Both fit | Neural "Ibanez TS9": a capture, not the same sound | b, S: 3 controls, one 100-value table |
| 7 | Disto Machine (WAMDistoMachine) | port of a WASABI amp, author not named | repository MIT; **recordings of cabinets and rooms (Kalthallen, PCM 90, Scala Milano and others), font and pictures without any licence** | TubeAmp: drive, bass, mid, treble, presence, master; CabinetSim: 4 cabinets | a, M (with 8) |
| 8 | Vox Amp 30 (WAMVoxAmp) | "Michel Buffa"; Faust id "vintageamp" | **source file missing**: only a 33 KB wasm; its text names licences for the libraries, none for the amp | TubeAmp + CabinetSim: Bass, Middle, Treble, Volume, Master; no Bright | a, M (with 7) |
| 9 | QuadraFuzz (WAMQuadraFuzz) | WebAudioModules | MIT repository against "UNLICENSED" in package.json | no 4-band fuzz (MultibandClipper is 3 bands and a clipper) | b, S: write it fresh, 4 filters and 4 curves |
| 10 | Stone Phaser (WAMStonePhaser) | Jean Pierre Cimalando | .dsp: CC0-1.0; upstream LICENSE: Boost 1.0 | CalfPhaser: no Color, no feedback low cut, other sweep | b, S-M: 6 knobs/switches, full source |
| 11 | Ping Pong Delay (WAMPingPongDelay) | WebAudioModules | as 9 | PingPongDelay: time, feedback, mix | a, S (with 12) |
| 12 | Faust Delay (WAMFaustDelay) | Shihong Ren | no licence line in the .dsp; repository MIT | the same delay as 11 in structure | a, S (with 11) |
| 13 | Csound Pitch Shifter (WAMPitchShifter) | Steven Yi | package.json "LGPL"; @kunstmusik/csound: LGPL-2.1-only; 16.8 MB unpacked package | PitchShift has no formant. The Signalsmith stretcher we already ship (MIT, public/signalsmith-stretch) has pitch and formant | a, M: a new effect around code we ship |
| 14 | Graphic Equalizer (WAMGraphicEQ) | "Wasabi" | repository MIT; font and pictures unknown | EQ8Band: high pass, low shelf, 4 peaks, high shelf, low pass. The plugin has the same with 3 peaks | a, S |
| 15 | Pedalboard (WAMPedalboard) | 53JS | "UNLICENSED" in package.json | our effect chain does this job; the plugin's only extra is loading more foreign code | d, S |

Counts: **a 8, b 6, c 0, d 1.** Hosting is not proposed for any: where the licence is clear, the source is small enough to port, and a hosted bundle keeps full rights over the page (see below).

Each port follows the house rules: control inventory, editor, MIDI route, endWorklet, notices entry. TinySynth and the flute are synths, so the drawn-panel rule needs a word from the owner or a written reason (neither has hardware). Faust compiler: not on this machine; npm offers @grame/faustwasm 0.25.2 (LGPL-2.1, 35 MB unpacked). The four Faust effects are small enough to write in C++ by hand from the source, then prove against the original .wasm in wam-examples, sample by sample. That proof works in Node without the blocked host.

## Old songs: mapping

One table (old type or old address, new type, settings function), applied where a song or preset is loaded, so the engine never sees an old address. It must match the parsed address, not its text, and cover the generic `WAM` instrument too. The slot id, `wet`, on/off, channel target and the wet automation lane stay. Presets of the user go through the same table. A song is only rewritten when the user saves it.

| Old | New | Settings | Sound |
|---|---|---|---|
| OB-Xd | OBXf | one preset "OB-Xd Default" made from the panel's start values | close, not equal; not proven that the panel's start values equal the engine's. Compare in Node with obxd.wasm |
| Synth-101 | Lemus SH-101 | one preset from its defaults; Range at 16' (the plugin plays an octave low) | clearly different filter and envelope, better |
| TinySynth | port | always plays program 1, Acoustic Grand Piano; the port adds the other 127 | same |
| Faust Flute | port | defaults, 16 voices | same if the 2020 library version is pinned |
| Big Muff, TS-9, Stone Phaser | port | /Name/Drive and so on to our keys, 1:1; our old Sustain/Volume defaults ignored | same; keep today's level correction |
| QuadraFuzz | port | lowGain, midLowGain, midHighGain, highGain 1:1 | same |
| Disto Machine | TubeAmp with a cabinet choice | drive, bass, middle, treble, presence, master scaled from 0-10; volume into level; reverb and the 11 presets have no target | **changes most** |
| Vox Amp 30 | TubeAmp with a cabinet choice | Volume to Drive, Master, Bass, Middle, Treble; Bright to Presence | **changes** |
| Ping Pong, Faust Delay | PingPongDelay | time and feedback by name; the plugin's own mix (0.5 = dry and wet both full) folded into wet and level | echo spacing same; the plugins lose level once per left-right round and also scale the first echo, ours per side. Needs one switch in our delay, else the tail is shorter |
| Csound Pitch Shifter | new Pitch and Formant effect | pitch_shift, formant_shift 1:1 | cleaner; formant direction must be measured |
| Graphic EQ | EQ8Band | all 7 bands by name, 8th flat; start values 40 Hz and 18 kHz, not EQ8Band's own | same within the pass filters' Q, which EQ8Band lacks |
| Pedalboard | removed, dry passes | none; its content was never saved, so an old song has an empty board, which passes the sound through | same |

A generic `WAM` instrument that holds one of the effect addresses: becomes a plain sawtooth instrument at the same level with the mapped effect in its chain. That is what is played today.

TubeAmp has no cabinet. Adding a Cabinet choice to it (curves are in cabinet-sim-wasm) keeps one old slot one new slot, so slot order and automation hold.

## What stays of the question
- The list disappears; the generic WAM instrument with a typed address stays and **still asks**, exactly as now. An unlisted address on mainline.i3s.unice.fr also asks. Permissions people already gave for the 15 addresses become unused and can be removed.
- Remove the prefetch, the WAM_HOSTS rule in public/sw.js and the cache wam-plugins-v1. That cache is cache-first for whole hosts, so an allowed plugin is frozen at whatever version came first, without telling anyone.
- What can really be enforced:
  - A plugin runs with all rights of the page. A sandboxed frame has its own audio context, so sound would need a message or shared-memory bridge: a project of its own, not a setting.
  - import() takes no integrity value. Import maps can carry one in newer browsers, but not proven here for all our browsers or for worklet files. A hash of a copy on our own server gives little: whoever can change the copy can change the page that checks it. A test in the repository that pins hashes is useful against accidents only.
  - The site sends no content security policy today. A useful one (scripts only from ourselves, blob: and wasm) would block every typed address, because the header is fixed before the person says Yes. So: strict policy **or** typed addresses, not both. Once nothing is foreign by default this becomes a real option; it needs a test in real browsers.
- Test to add: no address of another server in the plugin list, in presets or in the service worker.

## Order
1. Stop the start-up contact (prefetch, service worker rule). Small, today.
2. Drop Pedalboard; add the mapping table with Graphic EQ, Ping Pong, Faust Delay, OB-Xd.
3. Ports Big Muff, TS-9, Stone Phaser, QuadraFuzz: frees 3 of the 4 built-in presets.
4. TubeAmp with cabinet: Vox and Disto Machine; the fourth preset.
5. Pitch and Formant.
6. TinySynth, Flute.
7. Synth-101 when the SH-101 branch has landed.
8. Remove the list and the old types from the menus.

Until a plugin is mapped it keeps asking as today, so each step can ship alone.

## Side note
THIRD_PARTY_NOTICES.md has no entry that names the GuitarML captures (search for "GuitarML": nothing). Not part of this task; worth a look.
