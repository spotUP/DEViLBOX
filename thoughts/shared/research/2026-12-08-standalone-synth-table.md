---
date: 2026-12-08
topic: Format synth types and their standalone path (no song loaded)
status: partial
---

# Standalone path per format SynthType

Goal: every format-specific synth can be created in an empty song, its editor opens, a key plays,
and an edit is heard (measured rms change).

Source of truth for routing: `InstrumentFactory.createInstrument` checks `SynthRegistry.get` first
(eager registrations plus loaded lazy ones from `src/engine/registry/sdk/index.ts`), then the switch
(lines ~184-1073), then the `default` branch (VSTBridge `SYNTH_REGISTRY`, else "Unknown synth type"
and a plain Tone.js synth). Cross-checked against the switch labels and the registry ids, not grep alone.
The SynthType union also holds waveform and filter names (sine, square, lowpass, ...); those are left out.

Path values:
- own voice: the synth makes sound from its config alone, with no module.
- template: with no song loaded, it loads a shipped module silent and plays the key from it.
- none: no standalone sound (whole-song player, a stub, or the default Tone.js fallback).

## Switch format synths

| type | path | test proof |
|------|------|------------|
| FuturePlayerSynth | template (hybris.fp) | fpTemplatePreview.test.ts: rms 0.0374 -> 0.0033 (volume edit) |
| SteveTurnerSynth | template | rms 0.0155 -> 0.0330 (sampleIdx edit); env-delta edit unverified |
| SawteethSynth | template (okolaNUKE.st), new 2026-12-08 | sawteethTemplatePreview.test.ts: rms 0.0631 -> 0.3929 (clip hard + boost 8) |
| StartrekkerAMSynth | template | rms 0.107 (7539d4ebe6) |
| FCSynth | own voice | rms 0.052 (31aa9bc85b) |
| TFMXSynth | template | rms 0.090 (bfb3a3a188) |
| HippelCoSoSynth | template | rms 0.083 (bfb3a3a188) |
| SonicArrangerSynth | own voice (WASM) | 0.161 -> 0.043 after edit (c80a3e43e3) |
| InStereo2Synth | own voice (WASM) | 0.234 -> 0.099 after edit (c80a3e43e3) |
| DeltaMusic1Synth / DeltaMusic2Synth | own voice (WASM) | rms 0.103 / 0.277 (key only) |
| JamCrackerSynth | template | rms 0.3527 (805d164c1a); edit not heard (FIX-10A-3 owns) |
| DavidWhittakerSynth | template (apb.dw) | dwTemplatePreview.test.ts key plays; edit not heard: env setter missing |
| JxsSynth, MedleySynth, HippelStSynth | template (03c8e37da8) | key plays; HippelSt editor missing |
| KlysSynth, HivelySynth, InStereo1Synth | own voice / seeded | owner and browser pass |
| FredSynth, SidMon1Synth | template | first note silent (Fred: FIX-10A-3 owns) |
| RobHubbardSynth, GTUltraSynth, SoundMonSynth, OctaMEDSynth | - | failing; FIX-10A-3 owns |
| SidMonIISynth | - | failing |
| SymphonieSynth | none (stub; libopenmpt plays the song) | not done |
| SunTronicSynth | own voice from config.sunTronic only; empty config silent | not done |
| UADEEditableSynth / UADESynth | none unless config.uade is set | not done |
| DigMugSynth | own voice (WASM) | not measured |
| MaxTraxSynth | none | not done (needs C note entry + rebuild) |
| PreTrackerSynth | none | not done |

## Types that fall to the default branch (plain Tone.js synth) or are whole-song only

ActionamicsWasmSynth, ActivisionProWasmSynth, ArtOfNoiseSynth, AsapSynth, AxsWasmSynth, AyletSynth,
BenDaglishSynth, BeRoTrackerWasmSynth, BuzWasmSynth, CpsycleSynth, DavidWhittakerWasmSynth, DssWasmSynth,
EaglePlayerSynth, EupminiSynth, FaceTheMusicWasmSynth, FmplayerSynth, FredReplayerWasmSynth2,
FutureComposerWasmSynth, GmcWasmSynth, GmeSynth, HippelSynth, InStereo1WasmSynth, IxalanceSynth,
JxsWasmSynth, KdmWasmSynth, MdxminiSynth, MonotoneWasmSynth, MusicAssemblerSynth, MusicLineSynth
(ToneEngine special case), MusicMakerSynth, NuadeSynth, OktalyzerWasmSynth, OrganyaSynth, PieceWasmSynth,
PiyoPiyoSynth, PmdminiSynth, PsgplaySynth, PumaTrackerSynth, PxtoneSynth, QsfSynth,
QuadraComposerWasmSynth, RonKlarenSynth, RonKlarenWasmSynth, S98Synth, Sc68Synth, SidMon2Synth,
SoundControlWasmSynth, SoundFactory2WasmSynth, SoundFxWasmSynth, SoundMonWasmSynth, StoneTrackerSynth,
SynthesisWasmSynth, T0astWasmSynth, TFMSynth, TFMXModuleSynth, V2MSynth, Voices8WasmSynth, VoodooWasmSynth,
ZxtuneSynth, Kontakt, AUPlugin.

Path for all of these: none. Of these, the instrument picker shows EupminiSynth, Kontakt, MusicLineSynth,
Sc68Synth and SidMon2Synth (amigaSynths.ts, pluginSynths.ts); those five are the first to fix or hide.
SidMon2Synth routing is unverified.

Lazy-registered (not default): MAME*, Helm, OBXf, Odin2, Surge, Vital, Sorcer, Melodica, TonewheelOrgan,
OscBass, CrushBass, SonarPing, RadioRiser, SubSwell, Wavetable. ReRebirth808/909 are builtin.
