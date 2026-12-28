/**
 * Effect-related types and interfaces
 */

export type AudioEffectType =
  | 'Distortion'
  | 'Reverb'
  | 'Delay'
  | 'Chorus'
  | 'Phaser'
  | 'Tremolo'
  | 'Vibrato'
  | 'Compressor'
  | 'EQ3'
  | 'Filter'
  | 'BitCrusher'
  | 'Chebyshev'
  | 'FrequencyShifter'
  | 'PingPongDelay'
  | 'PitchShift'
  | 'AutoFilter'
  | 'AutoPanner'
  | 'AutoWah'
  | 'FeedbackDelay'
  | 'JCReverb'
  | 'StereoWidener'
  | 'TapeSaturation'
  | 'SidechainCompressor'
  | 'SpaceEcho'
  | 'BiPhase'
  | 'DubFilter'
  | 'Neural' // Neural effects category
  | 'SpaceyDelayer'    // WASM SpaceyDelayer multitap tape delay
  | 'RETapeEcho'       // WASM RE-150/201 tape echo
  | 'TapeEcho2'        // WASM Dusk Audio Tape Echo 2 (schwung-tape-echo2 port)
  // WASM effects (native C++ DSP via AudioWorklet)
  | 'MoogFilter'       // 6 analog-modeled Moog ladder filters (WASM)
  | 'MVerb'            // MVerb plate reverb (WASM, GPL v3)
  | 'MadProfessorPlate' // MVerb tuned to Mad Professor PCM-70 dub voicing (WASM)
  | 'DattorroPlate'    // Jon Dattorro 1997 plate reverb (MIT, el-visio/dattorro-verb port)
  | 'Leslie'           // Leslie rotary speaker (WASM)
  | 'SpringReverb'     // Spring reverb with drip (WASM)
  | 'VinylNoise'       // Vinyl crackle & hiss synthesizer
  | 'Tumult'           // Tumult noise/ambience generator (AudioWorklet, 1:1 port)
  | 'TapeSimulator'   // Kiss of Shame tape deck emulator (WASM port)
  | 'ToneArm'         // Physics-based vinyl playback simulation (AudioWorklet, 1:1 port)
  | 'Aelapse'         // Ælapse tape delay + spring reverb (WASM, smiarx/aelapse port)
  | 'SwedishChainsaw' // Boss HM-2 + JCM800 tonestack (WASM, Barabas5532 port)
  | 'TapeDelay'       // RE-201/Echoplex tape delay (AudioWorklet, cyrusasfa port)
  | 'RE201'           // Roland RE-201 Space Echo full model (WASM, je3928 port)
  | 'AnotherDelay'    // Tape delay with wow/flutter/saturation/reverb (WASM, dllim port)
  // *Wave / ambient effects
  | 'ShimmerReverb'   // Shimmer reverb with pitch-shifted feedback (WASM)
  | 'GranularFreeze'  // Live-capture granular freeze effect (WASM)
  | 'Clouds'          // Mutable Instruments Clouds, original C++ (WASM)
  | 'Warps'           // Mutable Instruments Warps, original C++ (WASM)
  | 'LemusBbe362'     // BBE 362 Sonic Maximizer circuit, original C++ of the lemus project (WASM)
  | 'LemusRat'        // ProCo RAT of 1984, original C++ of the lemus project (WASM)
  | 'LemusA3630'      // Alesis 3630 dual compressor with gate, original C++ of the lemus project (WASM)
  | 'TapeDegradation' // Tape wow/flutter/hiss degradation
  | 'AmbientDelay'    // Modulated multi-tap delay with feedback filter
  | 'Vocoder'         // Channel vocoder (WASM voclib) — chain or mic modulator
  | 'AutoTune'        // Real-time pitch correction (YIN detection + PitchShift)
  // Dynamics & processing (WASM)
  | 'BassEnhancer'    // Sub-harmonic bass enhancement (WASM)
  | 'Exciter'         // Harmonic exciter (WASM)
  | 'TransientDesigner' // Transient attack/sustain shaper (WASM)
  | 'MultibandComp'   // 3-band multiband compressor (WASM)
  | 'Limiter'         // Brick-wall limiter (WASM)
  // WAM 2.0 effects (external Web Audio Module plugins)
  | 'WAMBigMuff'        // Big Muff Pi fuzz
  | 'WAMTS9'            // TS-9 Overdrive
  | 'WAMDistoMachine'   // Disto Machine distortion
  | 'WAMQuadraFuzz'     // QuadraFuzz multiband
  | 'WAMVoxAmp'         // Vox Amp 30
  | 'WAMStonePhaser'    // Stone Phaser stereo
  | 'WAMPingPongDelay'  // Ping Pong Delay
  | 'WAMFaustDelay'     // Faust Delay
  | 'WAMPitchShifter'   // Csound Pitch Shifter
  | 'WAMGraphicEQ'      // Graphic Equalizer
  | 'WAMPedalboard'    // Pedalboard multi-FX
  | 'Fil4EQ'          // fil4 8-band parametric EQ (HP+LoShelf+4xPara+HiShelf+LP)
  // Buzzmachine effects (WASM, reuse BuzzmachineSynth) — ids match BuzzmachineType values
  | 'ArguruDistortion'
  | 'ElakSVF'
  | 'ElakDist2'
  | 'JeskolaDistortion'
  | 'GeonikOverdrive'
  | 'GraueSoftSat'
  | 'WhiteNoiseStereoDist'
  | 'CyanPhaseNotch'
  | 'QZfilter'
  | 'FSMPhilta'
  | 'JeskolaDelay'
  | 'JeskolaCrossDelay'
  | 'JeskolaFreeverb'
  | 'FSMPanzerDelay'
  | 'FSMChorus'
  | 'FSMChorus2'
  | 'WhiteNoiseWhiteChorus'
  | 'BigyoFrequencyShifter'
  | 'GeonikCompressor'
  | 'LdSLimit'
  | 'OomekExciter'
  | 'DedaCodeStereoGain'
  // Registered in src/engine/registry/effects (wasm / tonejs) but missing from
  // this union until 2026-09-29, so presets could not name them without a cast.
  | 'AGC'
  | 'ArtisticDelay'
  | 'AutoSat'
  | 'BeatBreather'
  | 'BinauralPanner'
  | 'Bitta'
  | 'CabinetSim'
  | 'CalfPhaser'
  | 'Clipper'
  | 'ReRebirthDistortion'
  | 'ReRebirthDelay'
  | 'ReRebirthCompressor'
  | 'ReRebirthPatternFilter'
  | 'DeEsser'
  | 'Della'
  | 'DistortionShaper'
  | 'DragonflyHall'
  | 'DragonflyPlate'
  | 'DragonflyRoom'
  | 'Driva'
  | 'Ducka'
  | 'DynamicEQ'
  | 'DynamicsProc'
  | 'EarlyReflections'
  | 'EQ12Band'
  | 'EQ5Band'
  | 'EQ8Band'
  | 'Expander'
  | 'Flanger'
  | 'GEQ31'
  | 'GOTTComp'
  | 'HaasEnhancer'
  | 'JunoChorus'
  | 'Kuiza'
  | 'Masha'
  | 'Maximizer'
  | 'MonoComp'
  | 'MultibandClipper'
  | 'MultibandDynamics'
  | 'MultibandEnhancer'
  | 'MultibandExpander'
  | 'MultibandGate'
  | 'MultibandLimiter'
  | 'MultiChorus'
  | 'MultiSpread'
  | 'NoiseGate'
  | 'Overdrive'
  | 'Panda'
  | 'ParametricEQ'
  | 'PhonoFilter'
  | 'AmigaSoundEnhancer'
  | 'Pulsator'
  | 'ResonanceTamer'
  | 'ReverseDelay'
  | 'RingMod'
  | 'Roomy'
  | 'Satma'
  | 'Saturator'
  | 'SidechainGate'
  | 'SidechainLimiter'
  | 'SlapbackDelay'
  | 'TubeAmp'
  | 'Vihda'
  | 'VintageDelay'
  | 'Vinyl'
  | 'X42Comp'
  | 'ZamDelay'
  | 'ZamEQ2';

export type EffectCategory = 'tonejs' | 'neural' | 'wasm' | 'wam';

export interface EffectConfig {
  id: string;
  category: EffectCategory;  // Discriminator for effect type
  type: AudioEffectType;          // For tonejs: existing types; for neural: "Neural"
  enabled: boolean;
  wet: number; // 0-100%
  parameters: Record<string, number | string>;  // Parameters (numbers are 0-100 normalized, strings for types/modes)

  // Neural-specific (only when category === 'neural')
  neuralModelIndex?: number;   // Index into GUITARML_MODEL_REGISTRY
  neuralModelName?: string;    // Display name cache

  // Sidechain routing (only for SidechainCompressor)
  sidechainSource?: number;  // Channel index to use as sidechain input (-1 or undefined = none)

  // Per-channel routing: which channels this effect applies to.
  // undefined or empty = all channels (default master bus behavior).
  // When set, the effect is applied via a dedicated send bus to only
  // the selected channels instead of the full master chain.
  selectedChannels?: number[];
  // Display name set by Auto FX, e.g. "Bass" for a role effect; shown with the channel list.
  label?: string;

  // Role-based targeting, for presets - they cannot know a song's channel
  // numbers. 'nonDrums' = every channel the classifier does not call
  // percussion, resolved when the effect is routed and again when a song
  // loads (see channelRoleTargets in engine/tone/sidechainKey.ts). Takes the
  // place of selectedChannels while set.
  channelRole?: 'nonDrums';

  // DJ master-chain bass-lock: when true, the effect is inserted on a
  // high-pass split at ~150 Hz and the low end bypasses the effect
  // entirely (keeps the bassline clean while phaser/reverb/delay
  // processes the mids/highs only). When false, effect processes full
  // spectrum. When undefined, falls back to a per-type default (see
  // `getDefaultBassLock` in bassLockDefaults.ts — true for reverbs /
  // delays / phasers, false for distortion/compression/EQ).
  bassLock?: boolean;
}

/** Per-effect parameter preset (factory or user-saved) */
export interface EffectPreset {
  name: string;
  params: Record<string, number | string>;
}
