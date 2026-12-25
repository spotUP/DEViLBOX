/**
 * DrumPad XY Map — Per-synth joystick axis mappings for live performance.
 *
 * When holding a drumpad and moving the MPK Mini joystick:
 *   X axis (pitch bend) → param1
 *   Y axis (mod wheel / CC 1) → param2
 *
 * Two routing modes:
 *   'pad'   → modulates the DrumPad's built-in filter (cutoff/resonance)
 *   'synth' → modulates the synth engine via routeParameterToEngine
 */

import type { SynthType } from '../types/instrument/base';

export interface DrumPadXYMapping {
  x: {
    /** 'pad' = pad.cutoff/resonance, 'synth' = synth engine param */
    target: 'pad' | 'synth';
    /** For 'pad': 'cutoff' | 'resonance' | 'tune'. For 'synth': MappableParameter id */
    param: string;
    label: string;
    min: number;
    max: number;
    curve: 'linear' | 'log';
    /** The synth's set() takes min..max, not 0-1. */
    raw?: true;
  };
  y: {
    target: 'pad' | 'synth';
    param: string;
    label: string;
    min: number;
    max: number;
    curve: 'linear' | 'log';
    /** The synth's set() takes min..max, not 0-1. */
    raw?: true;
  };
}

// ── Shorthand factories ──

function padFilter(): DrumPadXYMapping {
  return {
    x: { target: 'pad', param: 'cutoff', label: 'Cutoff', min: 20, max: 20000, curve: 'log' },
    y: { target: 'pad', param: 'resonance', label: 'Reso', min: 0, max: 100, curve: 'linear' },
  };
}

function synthXY(
  xParam: string, xLabel: string, xMin: number, xMax: number,
  yParam: string, yLabel: string, yMin: number, yMax: number,
  xCurve: 'linear' | 'log' = 'linear', yCurve: 'linear' | 'log' = 'linear',
): DrumPadXYMapping {
  return {
    x: { target: 'synth', param: xParam, label: xLabel, min: xMin, max: xMax, curve: xCurve },
    y: { target: 'synth', param: yParam, label: yLabel, min: yMin, max: yMax, curve: yCurve },
  };
}

/** synthXY for synths whose set() takes min..max in the parameter's own unit, not 0-1. */
function rawXY(...args: Parameters<typeof synthXY>): DrumPadXYMapping {
  const { x, y } = synthXY(...args);
  return { x: { ...x, raw: true }, y: { ...y, raw: true } };
}

/** rawXY for two controls that share the range 0..max. */
function panelXY(
  xParam: string, xLabel: string, yParam: string, yLabel: string, max: number,
): DrumPadXYMapping {
  return rawXY(xParam, xLabel, 0, max, yParam, yLabel, 0, max);
}

// ── Explicit mappings for synths with unique performance params ──

// 'synth' names must be the ones the synth's own set() takes; it ignores any other name in silence.
const EXPLICIT_MAP: Partial<Record<SynthType, DrumPadXYMapping>> = {
  // ─── Acid / Bass ───
  TB303:       synthXY('cutoff', 'Cutoff', 0, 1, 'resonance', 'Reso', 0, 1),
  Buzz3o3:     synthXY('cutoff', 'Cutoff', 0, 1, 'resonance', 'Reso', 0, 1),
  Buzz3o3DF:   synthXY('cutoff', 'Cutoff', 0, 1, 'resonance', 'Reso', 0, 1),
  WobbleBass:  synthXY('wobbleBass.filter.cutoff', 'Cutoff', 20, 5000, 'wobbleBass.lfo.depth', 'Wobble', 0, 1, 'log'),

  // ─── Classic Subtractive ───
  Synth:       synthXY('filter.frequency', 'Cutoff', 20, 20000, 'filter.Q', 'Reso', 0, 20, 'log'),
  MonoSynth:   synthXY('filter.frequency', 'Cutoff', 20, 20000, 'filter.Q', 'Reso', 0, 20, 'log'),
  DuoSynth:    synthXY('filter.frequency', 'Cutoff', 20, 20000, 'filter.Q', 'Reso', 0, 20, 'log'),
  PolySynth:   synthXY('filter.frequency', 'Cutoff', 20, 20000, 'filter.Q', 'Reso', 0, 20, 'log'),
  SuperSaw:    synthXY('superSaw.filter.cutoff', 'Cutoff', 20, 20000, 'superSaw.filter.resonance', 'Reso', 0, 1, 'log'),
  PWMSynth:    synthXY('pwmSynth.filter.cutoff', 'Cutoff', 20, 20000, 'pwmSynth.filter.resonance', 'Reso', 0, 1, 'log'),
  StringMachine: synthXY('stringMachine.filter.cutoff', 'Cutoff', 2000, 10000, 'stringMachine.ensemble', 'Ensemble', 0, 1, 'log'),
  FormantSynth: synthXY('formantSynth.vowel', 'Vowel', 0, 4, 'formantSynth.envelope.release', 'Release', 0.05, 3),

  // ─── FM / Modulation ───
  FMSynth:     synthXY('modulationIndex', 'FM Index', 0, 40, 'harmonicity', 'Harm', 0.5, 10),
  ToneAM:      synthXY('filter.frequency', 'Cutoff', 20, 20000, 'harmonicity', 'Harm', 0.5, 10, 'log'),
  DX7:         rawXY('algorithm', 'Algorithm', 0, 31, 'feedback', 'Feedback', 0, 7),
  OPL3:        rawXY('feedback', 'Feedback', 0, 7, 'op1Level', 'Mod Level', 0, 63),

  // ─── Percussion ───
  MetalSynth:    synthXY('harmonicity', 'Harm', 0.1, 20, 'modulationIndex', 'FM Index', 0, 40),
  MembraneSynth: synthXY('pitchDecay', 'Pitch Dcy', 0, 1, 'octaves', 'Octaves', 0, 8),
  TR808:       panelXY('kick_tone', 'Kick Tone', 'kick_decay', 'Kick Decay', 100),
  TR909:         padFilter(),
  Synare:        synthXY('cutoff', 'Cutoff', 0, 1, 'resonance', 'Reso', 0, 1),
  Geonkick:      rawXY('filterCutoff', 'Cutoff', 20, 20000, 'distDrive', 'Dist', 0, 10, 'log'),

  // ─── Effects / Weird ───
  DubSiren:    synthXY('frequency', 'Freq', 0, 1, 'lfoRate', 'LFO Rate', 0, 1),
  SpaceLaser:  synthXY('fmAmount', 'FM Amt', 0, 1, 'cutoff', 'Cutoff', 0, 1),
  NoiseSynth:  synthXY('envelope.decay', 'Decay', 0.01, 2, 'envelope.sustain', 'Sustain', 0, 1),
  PluckSynth:  synthXY('dampening', 'Bright', 1000, 10000, 'resonance', 'Ring', 0, 0.99, 'log'),

  // ─── Chip / Retro ───
  ChipSynth:   synthXY('chipSynth.envelope.decay', 'Decay', 0.01, 1, 'chipSynth.envelope.sustain', 'Sustain', 0, 1),
  VL1:         synthXY('vibrato', 'Vibrato', 0, 1, 'tempo', 'Tempo', 0, 1),
  C64SID:      padFilter(),

  // ─── Speech ───
  Sam:           padFilter(),
  PinkTrombone:  synthXY('tongueIndex', 'Tongue X', 0, 1, 'tongueDiameter', 'Tongue Y', 0, 1),
  DECtalk:       rawXY('pitch', 'Pitch', 0, 1, 'rate', 'Speed', 75, 600),
  V2Speech:      padFilter(),

  // ─── Demoscene ───
  V2:            padFilter(),
  Oidos:         synthXY('filterLow', 'Filter Low', 0, 1, 'filterHigh', 'Filter High', 0, 1),
  OidosSynth:    synthXY('filterLow', 'Filter Low', 0, 1, 'filterHigh', 'Filter High', 0, 1),
  WaveSabreSynth: padFilter(),
  TunefishSynth: synthXY('lpFilterCutoff', 'Cutoff', 0, 1, 'lpFilterResonance', 'Reso', 0, 1),

  // ─── Wavetable / Granular / Additive ───
  Wavetable:     synthXY('cutoff', 'Cutoff', 0, 1, 'morphPosition', 'WavePos', 0, 1),
  GranularSynth: padFilter(),
  HarmonicSynth: rawXY('filterCutoff', 'Cutoff', 20, 20000, 'filterResonance', 'Reso', 0, 30, 'log'),

  // ─── Keyboards / Organs ───
  Organ:           synthXY('organ.vibrato', 'Vibrato', 0, 1, 'organ.keyClick', 'Click', 0, 1),
  TonewheelOrgan:  synthXY('Vibrato:Depth', 'Vibrato', 0, 1, 'Tone:Overdrive', 'Drive', 0, 1),
  SetBfree:        rawXY('upper16', 'Drawbar 1', 0, 8, 'upper8', 'Drawbar 3', 0, 8),
  Aeolus:          synthXY('swellExpression', 'Swell', 0, 1, 'tremulantDepth', 'Tremulant', 0, 1),
  OpenWurli:       synthXY('speakerCharacter', 'Speaker', 0, 1, 'tremoloDepth', 'Tremolo', 0, 1),
  Melodica:        rawXY('Vibrato:Rate', 'Vibrato', 0, 10, 'Tone:Brightness', 'Bright', 0, 1),

  // ─── Ported Synths (WASM) ───
  RaffoSynth:    rawXY('filterCutoff', 'Cutoff', 500, 10000, 'filterResonance', 'Reso', 0, 10, 'log'),
  CalfMono:      padFilter(),
  SynthV1:       synthXY('synthv1.dcf1Cutoff', 'Cutoff', 0, 1, 'synthv1.dcf1Reso', 'Reso', 0, 1),
  TalNoizeMaker: synthXY('talNoizeMaker.cutoff', 'Cutoff', 0, 1, 'talNoizeMaker.resonance', 'Reso', 0, 1),
  Amsynth:       rawXY('filterCutoff', 'Cutoff', -0.5, 1.5, 'filterResonance', 'Reso', 0, 0.97),

  // ─── VSTBridge / WAM ───
  Vital:       synthXY('macro_control_1', 'Macro 1', 0, 1, 'macro_control_2', 'Macro 2', 0, 1),
  Odin2:       rawXY('fil1_freq', 'Cutoff', 20, 20000, 'fil1_res', 'Reso', 0, 1, 'log'),
  Surge:       padFilter(),
  Helm:        rawXY('Filter:Cutoff', 'Cutoff', 28, 127, 'Filter:Resonance', 'Reso', 0, 1),
  Sorcer:      synthXY('Filter:Cutoff', 'Cutoff', 0, 1, 'LFO:Amp', 'LFO', 0, 1),
  OBXf:        synthXY('Filter:Cutoff', 'Cutoff', 0, 1, 'Filter:Resonance', 'Reso', 0, 1),
  Monique:     synthXY('filter1Cutoff', 'Cutoff', 0, 1, 'filter1Resonance', 'Reso', 0, 1),
  WAMOBXd:     padFilter(),
  WAMSynth101: padFilter(),

  // ─── SF2 / SFZ ───
  FluidSynth:  padFilter(),
  Sfizz:       padFilter(),
  ZynAddSubFX: synthXY('zynaddsubfx.filterCutoff', 'Cutoff', 0, 1, 'zynaddsubfx.filterResonance', 'Reso', 0, 1),

  // ─── Phase Distortion ───
  CZ101:       panelXY('dcw_depth', 'Wave Depth', 'dcw_rate', 'Wave Rate', 127),
  MAMEUPD933:  rawXY('dcw_depth', 'Wave Depth', 0, 127, 'dcw_rate', 'Wave Rate', 0, 127),

  // ─── MAME Specials ───
  MAMESN76477:  padFilter(),
  CEM3394:      rawXY('cutoff', 'Cutoff', 20, 20000, 'resonance', 'Reso', 0, 1, 'log'),
  SCSP:         padFilter(),
  MAMECMI:      rawXY('filter_cutoff', 'Cutoff', 0, 255, 'envelope_rate', 'Env Rate', 0, 255),
  MAMEVFX:      synthXY('cutoff', 'Cutoff', 0, 1, 'resonance', 'Reso', 0, 1),
  MAMEDOC:      padFilter(),

  // ─── Speech synths ───
  MAMEMEA8000:  rawXY('f1_index', 'Formant 1', 0, 31, 'f2_index', 'Formant 2', 0, 31),
  MAMESP0250:   rawXY('vowel', 'Vowel', 0, 7, 'brightness', 'Bright', 0, 1),
  MAMEVotrax:   rawXY('phoneme', 'Phoneme', 0, 63, 'inflection', 'Inflection', 0, 3),
  MAMETMS5220:  rawXY('pitch_index', 'Pitch', 0, 63, 'brightness', 'Bright', 0, 1),
  MAMEUPD931:   rawXY('wave_a', 'Wave A', 0, 7, 'wave_b', 'Wave B', 0, 7),

  // ─── MAME Organ ───
  MAMETMS36XX:  synthXY('detune', 'Detune', 0, 1, 'volume', 'Volume', 0, 1),

  // ─── Klystrack ───
  KlysSynth:    synthXY('klystrack.cutoff', 'Cutoff', 0, 1, 'klystrack.resonance', 'Reso', 0, 1),

  // ─── Sawteeth ───
  SawteethSynth: padFilter(),

  // ─── Modular ───
  ModularSynth:  padFilter(),
  SunVoxModular: padFilter(),
  SunVoxSynth:   padFilter(),
  SuperCollider: padFilter(),

  // ─── Sample-based (always use pad filter) ───
  Sampler:       padFilter(),
  Player:        padFilter(),
  DrumMachine:   padFilter(),
  DrumKit:       padFilter(),
  ChiptuneModule: padFilter(),
};

/**
 * Get the XY joystick mapping for a given synth type.
 * Falls back to pad filter (cutoff/resonance) for unmapped types.
 */
export function getDrumPadXYMapping(synthType: SynthType | undefined): DrumPadXYMapping {
  // Explicit mapping takes priority
  if (synthType && EXPLICIT_MAP[synthType]) {
    return EXPLICIT_MAP[synthType]!;
  }

  // Category fallbacks — all use pad filter since we can't know
  // what synth-level params are available for generic categories
  return padFilter();
}
