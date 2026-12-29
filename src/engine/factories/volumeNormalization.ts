/**
 * Volume normalization for synth types.
 * Shared across all sub-factories.
 *
 * Offsets live in two places: a registered synth carries its offset on its
 * SynthDescriptor (volumeOffsetDb); a synth type that is not in SynthRegistry
 * keeps its offset in VOLUME_NORMALIZATION_OFFSETS below. A type must never be
 * in both (src/engine/registry/__tests__/volumeOffsetSingleSource.test.ts).
 */

import { SynthRegistry } from '../registry/SynthRegistry';

export const VOLUME_NORMALIZATION_OFFSETS: Record<string, number> = {
  // Tone.js built-in synths - recalibrated 2026-03-05 via browser test runner
  'PolySynth': 8,        // Measured: -10.3dB → on target
  // Custom synths (WASM and specialized engines) - recalibrated 2026-03-05
  'JC303': 1,            // Same engine as TB303
  // Furnace FM chips - recalibrated 2026-02-13 via browser test runner
  // Furnace Dispatch chips - recalibrated 2026-02-13 via browser test runner
  'PinkTrombone': 14,     // The shared level of the speech synths (speechVoicesShareALevel.test.ts)
  'SuperSaw': 6,         // Measured: -7.3dB → target -10dB
  'WobbleBass': 12,      // Measured: -9.4dB → on target
  'FormantSynth': -3,    // The shared level of the speech synths (speechVoicesShareALevel.test.ts)
  'StringMachine': 7,    // Measured: -5.8dB → target -10dB
  'PWMSynth': 4,         // Measured: -4.9dB → target -10dB
  'ChipSynth': 4,        // Measured: -8.9dB → target -10dB
  'Organ': 3,            // Measured: -10.3dB → on target
  'DrumMachine': 18,     // Measured 2026-02-05: peak -18.4dB at offset 10 → need +8dB delta
  // TR909/TR808 synth the real circuits at full scale, unlike the Tone.js DrumMachine above (they once
  // borrowed its +18, which put a 909 kick at +19 dBFS). Measured 2026-12-16, kick at velocity 1, volume 0 dB:
  // TR909 peak +0.6 dBFS, TR808 peak -2.9 dBFS; offsets land both near DrumMachine's -10.4 dBFS at the default -12.
  'TR909': 1,
  'TR808': 4,
  // MAME/WASM synths - CAUTION: test runner can't measure these (WASM doesn't init in test)
  // These offsets are GUESSES. Only Dexed reliably inits in test environment.
  'MdaEPiano': 6,        // Initial estimate — Rhodes is naturally quiet
  'MdaJX10': 4,          // Initial estimate
  'Plaits': -3.5,       // Measured 2026-12-17 in the browser, same chain as Braids (A4, velocity 100, instrument -12 dB, trim 0, gate bypassed): default engine -16.7 dBFS RMS, median -18.1 over 24 engines (-12.5 to -31.7); Braids default model -20.2 after its -4
  'Elements': -3.3,     // Measured 2026-12-17 (elements_host_test.cc, A4, velocity 100, volume 0.8, modal): RMS -21.6 dBFS vs Braids -20.9 in its host test; string -12.9, strings -21.1
  'Rings': 6,           // Measured 2026-12-17 (rings_host_test.cc, A4, velocity 100, volume 0.8, modal): RMS -31.0 dBFS vs Braids -20.9; other models -19.6 to -43.1 (FM voice quietest)
  'Braids': -4,         // Measured 2026-12-15 (braids_host_test.cc, A4, velocity 100, volume 0.8) after the per-model trim in braids_synth.c: median peak -5.2, median RMS -12.6 dBFS over 50 models
  'VibeHost': 0,        // Estimate, not measured: firmware output level depends on the firmware
  'Lace': 0,            // Estimate, not measured: modal bank output level not yet run through a host test
  // Measured 2026-12-16 (Tulle.wasm in node, 48 kHz, A4, velocity 100, seconds 0.5-4, the 9 upstream presets with
  // their filter and sends): median RMS -14.4 dBFS (range -20.1 to -7.4), peaks -4.4 to +7.5 (Vinyl Dust crackle).
  // -2 puts the median on Braids' -12.6 - 4 = -16.6.
  'Tulle': -2,
  // Measured 2026-12-16 (Bass303.wasm in node, 48 kHz, a 16-step A2 line at 125 BPM, 60 % gate, accent every 4th step, the 8
  // upstream presets): median RMS -14.5 dBFS (range -16.3 to -13.4), peaks -6.4 to +1.6. -2 matches Tulle (-16.5).
  'Bass303': -2,
  // Measured 2026-12-16: DfdAcid.wasm in node at 48 kHz, A2 held at velocity 100, first 0.25 s: the 21 upstream
  // presets median -16.2 dBFS RMS (range -14.9 to -19.2), default sound -17.0. No trim; sits with Tulle and Bass303.
  'DfdAcid': 0,
  // Measured 2026-12-16: MiniTone303.wasm in node at 48 kHz, A2 held at velocity 100, first 0.25 s: the 8 presets
  // median -14.9 dBFS RMS (range -33.1 Dub Stab to -9.8 Zappy), default sound -14.8. -1.5 lands on DfdAcid (-16.2).
  'MiniTone303': -1.5,
  // Measured 2026-12-16: Atek303.wasm (voice + fx chain) in node at 48 kHz, A2 held at velocity 100, first 0.25 s: the 8
  // presets median -17.1 dBFS RMS (range -20.4 Acid Classic / Dub Acid to -12.0 Hyper Acid), default -16.5. +0.9 lands on DfdAcid (-16.2).
  'Atek303': 0.9,
  // Measured 2026-12-16 (fm1dub-wasm/test/fm1dub_host_test.c, 48 kHz, velocity 100, first 0.4 s): chord stab peak -11.3 / RMS -29.9 dBFS,
  // bass -16.5 / -19.6, kick and drum kit -9.5 / -20.4. +8 puts the loudest peak at -1.5 dBFS; Braids' RMS target (-16.6) would clip the kick.
  'Fm1Dub': 8,
  // Measured 2026-12-16 (dubplate-wasm shim built natively, 48 kHz, piece HEAVY / H01, one held note): RMS pad -15.0 dBFS,
  // bass -5.8, acid -6.0, arp -19.2, kick -17.3. -8 brings the bass and acid lines near Tulle's -16.5 RMS.
  'Dubplate': -8,
  // Measured 2026-12-16 (KWasub.wasm in node, 48 kHz, unity master, all 121 factory presets, one held C-2 for 1 s):
  // RMS median -10.9 dBFS, peaks up to -2.1 dBFS. -6 brings the median near Tulle's -16.5 RMS.
  'KWasub': -6,
  // Measured 2026-12-16 (loafbreaker-wasm shim built natively, 44.1 kHz, default Volume 80, loop held 2 s): RMS -14.2 to
  // -16.3 dBFS over the four breaks; -1 brings them near Tulle's -16.5 RMS.
  'LoafBreaker': -1,
  // Measured 2026-12-16 (fm1amb-wasm/test/fm1amb_host_test.c, 48 kHz, velocity 100, seconds 2-20 of each piece): loudest peak -1.9 dBFS
  // (Voices), others -7.6 to -10.8; RMS -12.9 to -27.6 dBFS. 0 keeps the loudest piece's peak near DUB-1's -1.5 dBFS.
  'Fm1Amb': 0,
  // Measured 2026-12-27: the core keeps one pad 6 dB under full scale, so at 0 a loop left at -26 LUFS / -18 dBFS peak,
  // 15 dB under the same loop in the Sampler. +10 is the Sampler's own offset; the core's soft limit keeps the peak at -2 dBFS.
  'UpRoughTing': 10,
  // Measured 2026-12-28 (proone.wasm in node, 48 kHz, C3 held 2 s): Default -18.3 dBFS RMS, peak -10.9. +1.7 puts it on Braids' -16.6.
  'LemusProOne': 1.7,
  // Measured 2026-12-28 (sh101.wasm and tb303.wasm in node, 48 kHz, one note held, first 0.25 s, as the 303s above): SH-101 -15.4 dBFS
  // RMS, TB-303 -32.8 (upstream leaves the level of the unit's jack). Both land near -16.3.
  'LemusSH101': -1,
  'LemusTB303': 16.5,
  // Measured 2026-12-29 (ms20.wasm in node, 48 kHz, C3 held 2 s): Default -23.4 dBFS RMS, peak -15.5. +6.8 puts it on Braids' -16.6.
  'LemusMs20': 6.8,
  'Chordism': 4,         // Estimate, not measured: phase 1a smoke run gave Init -19.4 dBFS RMS (other presets -28 to -39) against Braids' -12.6 - 4
  'Monk': 8,             // Measured (monk host test, Jerry at A3): -20.4 dBFS RMS against Braids' -12.6
  'MdaDX10': 4,          // Initial estimate
  'RaffoSynth': 4,       // Minimoog clone
  'CalfMono': 4,         // Calf Monosynth — initial estimate
  'SetBfree': 6,         // setBfree Hammond B3 — organ can be loud
  'SynthV1': 4,          // SynthV1 4-osc poly — initial estimate
  'Amsynth': 3,          // AMSynth analog modelling — moderate output
  'VL1': 3,              // Casio VL-Tone — low output wavetable synth
  'TalNoizeMaker': 4,   // TAL-NoiseMaker VA — initial estimate
  'Aeolus': -22,         // Pipe organ: +13.8 dB at the old +6 (dead-controls sweep)
  'FluidSynth': 4,       // SF2 player — depends on soundfont
  'Sfizz': 4,            // SFZ player — depends on samples
  'ZynAddSubFX': -8,     // default instrument at the common median (zynStartsAtTheCommonLevel.test.ts)
  // MAME chip synths - calibrated 2026-02-07 via browser test runner
  'HivelySynth': 1,     // Measured: -11.0dB → target -10dB
  'JamCrackerSynth': 0, // JamCracker WASM replayer — volume managed internally
  'MaxTraxSynth': 0,    // MaxTrax WASM replayer — volume managed internally
  'OctaMEDSynth': 0,   // OctaMED synth instrument — volume managed internally
  'UADESynth': 0,       // UADE exotic Amiga player — volume managed internally
  'SunVoxSynth': 0,     // SunVox WASM patch player — volume managed internally
  'SunVoxModular': 0,   // SunVox modular — volume managed internally
  'KlysSynth': 0,       // Klystrack — volume managed internally
  'Sc68Synth': 0,       // SC68/SNDH — volume managed internally
  'ZxtuneSynth': 0,     // ZXTune — volume managed internally
  'AyletSynth': 0,      // aylet — volume managed internally
  'PiyoPiyoSynth': 0,   // PiyoPiyo — volume managed internally
  'PsgplaySynth': 0,    // Atari ST SNDH — volume managed internally
  'GmeSynth': 0,        // game-music-emu — volume managed internally
  'S98Synth': 0,        // S98 on ymfm — volume managed internally
  'TFMSynth': 0,        // TFM Music Maker — volume managed internally
  'StoneTrackerSynth': 0, // StoneTracker — volume managed internally
  'AmigaHybridSynth': 0, // Amiga Hybrid — volume managed internally
  'RobHubbardSTSynth': 0, // Rob Hubbard ST — volume managed internally
  'NuadeSynth': 0,       // nuade — volume managed internally
  'EaglePlayerSynth': 0, // eagleplayers on the Musashi host — volume managed internally
  'MusicMakerSynth': 0,  // MusicMaker V8 — volume managed internally
  'MusicLineSynth': 0,  // MusicLine — volume managed internally
  'SymphonieSynth': 0,  // Symphonie — volume managed internally
  'FuturePlayerSynth': 0, // Future Player — volume managed internally
};

/**
 * Get the normalized volume for a synth type
 * Applies synth-specific offset to achieve consistent output levels
 */
/**
 * Config volume a new instrument starts at. Every offset above was measured
 * against this value, so every path that makes a default instrument config
 * must use it (getInitialConfig, createDefaultInstrument).
 */
export const DEFAULT_INSTRUMENT_VOLUME_DB = -12;

/**
 * Raw normalization offset for a synth type: the registry descriptor first,
 * the legacy table for unregistered types, else 0. Furnace types get their
 * offset through setVolumeOffset, so callers that set an output level use
 * getNormalizedVolume, which treats Furnace as 0.
 */
export function instrumentOffsetDb(synthType: string): number {
  return SynthRegistry.get(synthType)?.volumeOffsetDb ?? VOLUME_NORMALIZATION_OFFSETS[synthType] ?? 0;
}

/**
 * The output level, in dB, an instrument of this type runs at for a config
 * volume. Creation and live volume updates both go through here, so the two
 * can never disagree.
 */
export function getNormalizedVolume(synthType: string, configVolume: number | undefined): number {
  const baseVolume = configVolume ?? DEFAULT_INSTRUMENT_VOLUME_DB;
  const offset = synthType.startsWith('Furnace') ? 0 : instrumentOffsetDb(synthType);
  return baseVolume + offset;
}
