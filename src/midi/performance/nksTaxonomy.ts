/**
 * NKS Official Tagging Taxonomy
 *
 * Complete Type, Sub-Type, and Character tag constants from the
 * Native Instruments NKS SDK specification (Section 6.2).
 *
 * IMPORTANT: NI's approval process rejects custom tags.
 * Only use values defined here when exporting .nksf files.
 */

// ============================================================================
// Instrument Types & Sub-Types
// ============================================================================

/** All valid NKS Instrument Types */
export const NKS_INSTRUMENT_TYPES = [
  'Bass',
  'Bowed Strings',
  'Brass',
  'Drums',
  'Flute',
  'Guitar',
  'Mallet Instruments',
  'Organ',
  'Percussion',
  'Piano / Keys',
  'Plucked Strings',
  'Reed Instruments',
  'Sound Effects',
  'Soundscapes',
  'Synth Lead',
  'Synth Misc',
  'Synth Pad',
  'Vocal',
] as const;

export type NKSInstrumentType = typeof NKS_INSTRUMENT_TYPES[number];

/** Sub-Types for each Instrument Type */
export const NKS_INSTRUMENT_SUBTYPES: Record<NKSInstrumentType, readonly string[]> = {
  'Bass': ['Fingered', 'Fretless', 'Line', 'Picked', 'Slapped', 'Synth', 'Upright'],
  'Bowed Strings': ['Cello', 'Double Bass', 'Ensemble', 'Synth', 'Viola', 'Violin'],
  'Brass': ['Ensemble', 'Flugelhorn', 'French Horn', 'Synth', 'Trombone', 'Trumpet', 'Tuba'],
  'Drums': [
    'Clap', 'China Cymbal', 'Clash Cymbal', 'Crash Cymbal', 'Drum Pattern',
    'Finger Cymbal', 'Hi-Hat', 'Hi-Hat Closed', 'Hi-Hat Open', 'Hi-Hat Pedal',
    'Kick', 'Ride Bell', 'Ride Cymbal', 'Shaker', 'Sliced Drum Loop',
    'Snare', 'Snare Brush', 'Snare Rimshot', 'Snare Roll', 'Snare Side Stick',
    'Sizzle Cymbal', 'Splash Cymbal', 'Tom',
  ],
  'Flute': ['Concert', 'Didgeridoo', 'Ocarina', 'Pan Pipe', 'Piccolo', 'Recorder', 'Shakuhachi', 'Synth', 'Whistle'],
  'Guitar': ['Acoustic', 'Classical', 'Dobro', 'Electric', 'Jazz', 'Lap', 'Lute', 'Pedal Steel', 'Slide'],
  'Mallet Instruments': ['Chime', 'Glockenspiel', 'Gong', 'Marimba', 'Other', 'Vibraphone', 'Xylophone'],
  'Organ': ['Accordion', 'Electric', 'Other', 'Pipe', 'Reed', 'Synth'],
  'Percussion': [
    'Agogo', 'Bell', 'Block', 'Bongo', 'Cajon', 'Castanets', 'Clave', 'Click',
    'Conga', 'Cowbell', 'Darabuka', 'Djembe', 'Frame Drum', 'Gong', 'Guiro',
    'Hand Drum', 'Kit', 'Loop', 'Mallet Drum', 'Other', 'Shaker', 'Small Metal',
    'Snap', 'Steel Drum', 'Tabla', 'Taiko', 'Talking Drum', 'Tambourine',
    'Timbale', 'Timpani', 'Triangle', 'Udu', 'Wood',
  ],
  'Piano / Keys': [
    'Clavinet', 'Celesta', 'Digital Piano', 'Electric Piano', 'Grand Piano',
    'Harpsichord', 'Other Piano / Keys', 'Toy Piano', 'Upright Piano',
  ],
  'Plucked Strings': ['Banjo', 'Harp', 'Koto', 'Mandolin', 'Other', 'Oud', 'Sitar', 'Ukulele'],
  'Reed Instruments': ['Bagpipes', 'Bassoon', 'Clarinet', 'Harmonica', 'Melodica', 'Oboe', 'Saxophone', 'Synth', 'Wind Ensemble'],
  'Sound Effects': [
    'Big & Bad', 'Distortion', 'Field Recording', 'Foley', 'Machines',
    'Metal', 'Nature', 'Noise', 'Orchestra', 'Other FX', 'Shots', 'Synth', 'Vinyl', 'Water',
  ],
  'Soundscapes': ['Ambivalent', 'Destructive', 'Gloomy', 'Heavenly', 'Hypnotizing', 'Insanity', 'Peaceful', 'Wind & Noise'],
  'Synth Lead': ['Classic Mono', 'Classic Poly', 'Other', 'Soft', 'Sync', 'Vox'],
  'Synth Misc': ['Classic', 'FX', 'Melodic Sequences', 'Other Sequences', 'Percussive', 'Sweeps & Swells'],
  'Synth Pad': ['Basic', 'Chime', 'Other'],
  'Vocal': ['Computer', 'Creature', 'Female Choir', 'Female Solo', 'Male Choir', 'Male Solo', 'Mixed Choir', 'Phoneme', 'Solo Voice', 'Synth Choir'],
};

// ============================================================================
// Instrument Character Tags
// ============================================================================

export const NKS_INSTRUMENT_CHARACTERS = [
  'Acoustic', 'Additive', 'Airy', 'Analog', 'Arpeggiated',
  'Bright', 'Chord', 'Clean', 'Dark', 'Deep',
  'Digital', 'Dirty', 'Distorted', 'Dry', 'Electric',
  'Evolving', 'Filtered', 'FM', 'Glide / Pitch Mod', 'Granular',
  'Huge', 'Human', 'Layered', 'Lead', 'Lick',
  'Lo-Fi', 'Long Release', 'Melodic', 'Metallic', 'Mono Aftertouch',
  'Monophonic', 'Percussive', 'Physical Model', 'Poly Aftertouch', 'Processed',
  'Riser', 'Sample-based', 'Stabs & Hits', 'Sub', 'Surround',
  'Synthetic', 'Tempo-synced', 'Top', 'Vinyl', 'Vocoded', 'Wet',
] as const;

export type NKSInstrumentCharacter = typeof NKS_INSTRUMENT_CHARACTERS[number];

// ============================================================================
// Effect Types & Sub-Types
// ============================================================================

export const NKS_EFFECT_TYPES = [
  'Amps & Cabinets',
  'Audio Repair',
  'Character',
  'Delay',
  'Distortion',
  'Dynamics',
  'EQ',
  'Filter',
  'Mix Chain',
  'Modulation',
  'Multi FX',
  'Pitch',
  'Reverb',
  'Specialized',
  'Surround',
  'Utilities',
] as const;

export type NKSEffectType = typeof NKS_EFFECT_TYPES[number];

export const NKS_EFFECT_SUBTYPES: Record<NKSEffectType, readonly string[]> = {
  'Amps & Cabinets': ['Bass', 'Clean', 'Crunch', 'High Gain', 'Multi FX'],
  'Audio Repair': ['Clicks & Pops', 'Noise Reduction', 'Post-Production', 'Removal', 'Restoration'],
  'Character': ['Enhancer', 'Exciter', 'Sub-Bass', 'Tape', 'Vinyl'],
  'Delay': ['Analog', 'Creative', 'Digital', 'Modulated', 'Multi-Tap', 'Tape'],
  'Distortion': ['Bitcrusher', 'Distortion', 'Feedback', 'Fuzz', 'Multiband', 'Overdrive', 'Saturation', 'Speaker', 'Tube', 'Waveshaper'],
  'Dynamics': ['Compressor', 'De-Esser', 'Expander', 'Gate', 'Levelling', 'Limiter', 'Multiband', 'Transient Shaper'],
  'EQ': ['Classic', 'Dynamic', 'Graphic', 'Linear Phase', 'Modern', 'Tilt'],
  'Filter': ['Bandpass', 'Comb', 'Envelope', 'Filterbank', 'Formant', 'High-Pass', 'Low-Pass', 'Modulated', 'Multimode', 'Notch', 'Wah-Wah'],
  'Mix Chain': ['Channel Strip', 'Mastering', 'Mixing'],
  'Modulation': ['AM', 'Chorus', 'Doubler', 'Flanger', 'Frequency Shift', 'Panner', 'Phaser', 'Ring Mod', 'Rotator', 'Tremolo'],
  'Multi FX': [
    'Clean', 'Colored', 'Complex', 'Creative', 'Dissonant', 'Distorted', 'Evolving',
    'Mash-Up', 'Mixing', 'Modulated', 'Pitched', 'Plucks', 'Re-Sample', 'Rhythmic', 'Spacious',
  ],
  'Pitch': ['Doubler', 'Granular', 'Harmonizer', 'Micro Shift', 'Pitch Correction', 'Pitch Shift', 'Resonator', 'Vocoder'],
  'Reverb': ['Ambience', 'Chamber', 'Creative', 'Gated', 'Hall', 'Plate', 'Post-Production', 'Room', 'Spring', 'Studio'],
  'Specialized': ['Resample', 'Spectral'],
  'Surround': [],
  'Utilities': ['Analysis & Metering', 'Gain', 'Imaging', 'Modulator', 'Phase Correction', 'Signal Generator', 'Tuner'],
};

export const NKS_EFFECT_CHARACTERS = [
  'Bass', 'Drums', 'Guitar', 'Keys', 'Mastering',
  'Mixbus', 'Pads', 'Piano', 'Plucks', 'Special FX',
  'Strings', 'Synth', 'Vocal',
] as const;

export type NKSEffectCharacter = typeof NKS_EFFECT_CHARACTERS[number];

// ============================================================================
// Validation
// ============================================================================

const instrumentTypeSet = new Set<string>(NKS_INSTRUMENT_TYPES);
const instrumentCharacterSet = new Set<string>(NKS_INSTRUMENT_CHARACTERS);
const effectTypeSet = new Set<string>(NKS_EFFECT_TYPES);
const effectCharacterSet = new Set<string>(NKS_EFFECT_CHARACTERS);

export function isValidNKSInstrumentType(type: string): type is NKSInstrumentType {
  return instrumentTypeSet.has(type);
}

export function isValidNKSInstrumentSubType(type: NKSInstrumentType, subType: string): boolean {
  return NKS_INSTRUMENT_SUBTYPES[type]?.includes(subType) ?? false;
}

export function isValidNKSCharacter(character: string): boolean {
  return instrumentCharacterSet.has(character);
}

export function isValidNKSEffectType(type: string): type is NKSEffectType {
  return effectTypeSet.has(type);
}

export function isValidNKSEffectCharacter(character: string): boolean {
  return effectCharacterSet.has(character);
}

// ============================================================================
// DEViLBOX SynthType -> NKS Type/Sub-Type/Character Defaults
// ============================================================================

import { SynthRegistry } from '@/engine/registry/SynthRegistry';
import type { SynthType } from '@typedefs/instrument';
import type { PackageSynthTypes } from '@typedefs/instrument/base';

export interface NKSTypeMapping {
  type: NKSInstrumentType;
  subType?: string;
  characters?: string[];
}

/** A type whose sound is set by the patch or the song, not by the synth. */
const CHIP_OR_HOST: NKSTypeMapping = { type: 'Synth Misc', subType: 'Classic', characters: ['Digital', 'Lo-Fi'] };

/**
 * Default NKS type mapping for DEViLBOX synth types.
 * Used when exporting presets without explicit tagging.
 */
export const SYNTH_TYPE_TO_NKS: Record<SynthType, NKSTypeMapping> = {
  ...(Object.fromEntries(SynthRegistry.packages().map((p) => [p.id, p.nks])) as Record<keyof PackageSynthTypes, NKSTypeMapping>),
  // Acid / Bass synths
  TB303:          { type: 'Bass', subType: 'Synth', characters: ['Analog', 'Monophonic'] },
  Buzz3o3DF:      { type: 'Bass', subType: 'Synth', characters: ['Analog', 'Monophonic'] },

  // FM synths
  FMSynth:        { type: 'Synth Lead', subType: 'Classic Poly', characters: ['FM', 'Digital'] },

  // Classic synths
  MonoSynth:      { type: 'Synth Lead', subType: 'Classic Mono', characters: ['Analog', 'Monophonic'] },
  PolySynth:      { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Analog'] },
  ToneAM:        { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Analog'] },
  DuoSynth:       { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Analog', 'Layered'] },
  Synth:          { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Digital'] },

  // Subtractive / analog modeling
  V2:             { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Analog', 'Digital'] },
  V2Speech:       { type: 'Vocal', subType: 'Computer', characters: ['Synthetic', 'Digital'] },

  // Wavetable / digital
  Wavetable:      { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Digital'] },
  Vital:          { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Digital'] },
  Odin2:          { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Analog', 'Digital'] },
  Surge:          { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Digital'] },
  Monique:        { type: 'Synth Lead', subType: 'Classic Mono', characters: ['Analog', 'Monophonic'] },

  // Special synths
  DubSiren:       { type: 'Sound Effects', subType: 'Synth', characters: ['Analog', 'Dirty'] },
  SpaceLaser:     { type: 'Sound Effects', subType: 'Synth', characters: ['Digital', 'Percussive'] },
  Synare:         { type: 'Drums', subType: 'Tom', characters: ['Analog', 'Percussive'] },
  GranularSynth:  { type: 'Synth Misc', subType: 'Sweeps & Swells', characters: ['Granular', 'Evolving'] },
  FormantSynth:   { type: 'Vocal', subType: 'Synth Choir', characters: ['Synthetic', 'Human'] },
  Sam:            { type: 'Vocal', subType: 'Computer', characters: ['Digital', 'Synthetic'] },
  PWMSynth:       { type: 'Synth Lead', subType: 'Classic Mono', characters: ['Analog', 'Monophonic'] },
  SuperSaw:       { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Huge', 'Bright'] },
  WobbleBass:     { type: 'Bass', subType: 'Synth', characters: ['Digital', 'Filtered'] },
  StringMachine:  { type: 'Synth Pad', subType: 'Basic', characters: ['Analog', 'Layered'] },
  ChipSynth:      { type: 'Synth Misc', subType: 'Classic', characters: ['Digital', 'Lo-Fi'] },

  // Drum / percussion synths
  MembraneSynth:  { type: 'Drums', subType: 'Kick', characters: ['Analog', 'Percussive'] },
  MetalSynth:     { type: 'Drums', subType: 'Hi-Hat', characters: ['Metallic', 'Percussive'] },
  NoiseSynth:     { type: 'Sound Effects', subType: 'Noise', characters: ['Synthetic'] },
  DrumMachine:    { type: 'Drums', characters: ['Analog', 'Percussive'] },
  DrumKit:        { type: 'Drums', characters: ['Sample-based'] },

  // Tonewheel / keys
  TonewheelOrgan: { type: 'Organ', subType: 'Electric', characters: ['Electric', 'Analog'] },
  Organ:          { type: 'Organ', subType: 'Electric', characters: ['Electric'] },

  // String / acoustic
  PluckSynth:     { type: 'Plucked Strings', subType: 'Other', characters: ['Physical Model', 'Percussive'] },
  Melodica:       { type: 'Reed Instruments', subType: 'Melodica', characters: ['Acoustic', 'Airy'] },

  // WAM
  WAM:            { type: 'Synth Lead', subType: 'Other', characters: ['Digital'] },

  // Bass voices
  Buzz3o3:               { type: 'Bass', subType: 'Synth', characters: ['Analog', 'Monophonic'] },
  ReRebirth303:          { type: 'Bass', subType: 'Synth', characters: ['Analog', 'Monophonic'] },
  Bass303:               { type: 'Bass', subType: 'Synth', characters: ['Analog', 'Monophonic'] },
  DfdAcid:               { type: 'Bass', subType: 'Synth', characters: ['Analog', 'Monophonic'] },
  MiniTone303:           { type: 'Bass', subType: 'Synth', characters: ['Analog', 'Monophonic'] },
  Atek303:               { type: 'Bass', subType: 'Synth', characters: ['Analog', 'Monophonic'] },
  OscBass:               { type: 'Bass', subType: 'Synth', characters: ['Analog', 'Monophonic'] },
  CrushBass:             { type: 'Bass', subType: 'Synth', characters: ['Analog', 'Monophonic'] },
  LemusSH101:            { type: 'Bass', subType: 'Synth', characters: ['Analog', 'Monophonic'] },
  LemusTB303:            { type: 'Bass', subType: 'Synth', characters: ['Analog', 'Monophonic'] },
  LemusMs20:           { type: 'Bass', subType: 'Synth', characters: ['Analog', 'Monophonic'] },
  KWasub:                { type: 'Bass', subType: 'Synth', characters: ['Analog', 'Monophonic'] },

  // Mono leads
  RaffoSynth:            { type: 'Synth Lead', subType: 'Classic Mono', characters: ['Analog', 'Monophonic'] },
  CalfMono:              { type: 'Synth Lead', subType: 'Classic Mono', characters: ['Analog', 'Monophonic'] },
  WAMSynth101:           { type: 'Synth Lead', subType: 'Classic Mono', characters: ['Analog', 'Monophonic'] },
  BuzzM3:                { type: 'Synth Lead', subType: 'Classic Mono', characters: ['Analog', 'Monophonic'] },

  // Analog-style polysynths
  CEM3394:               { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Analog'] },
  OBXf:                  { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Analog'] },
  WAMOBXd:               { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Analog'] },
  SynthV1:               { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Analog'] },
  TalNoizeMaker:         { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Analog'] },
  ZynAddSubFX:           { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Analog'] },
  Helm:                  { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Analog'] },
  Sorcer:                { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Analog'] },
  Amsynth:               { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Analog'] },
  MdaJX10:               { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Analog'] },
  TunefishSynth:         { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Analog'] },
  MAMEVASynth:           { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Analog'] },

  // FM polysynths
  DX7:                   { type: 'Synth Lead', subType: 'Classic Poly', characters: ['FM', 'Digital'] },
  OPL3:                  { type: 'Synth Lead', subType: 'Classic Poly', characters: ['FM', 'Digital'] },
  MdaDX10:               { type: 'Synth Lead', subType: 'Classic Poly', characters: ['FM', 'Digital'] },
  Buzz4FM2F:             { type: 'Synth Lead', subType: 'Classic Poly', characters: ['FM', 'Digital'] },

  // Digital polysynths
  CZ101:                 { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Digital'] },
  D50:                   { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Digital'] },
  VFX:                   { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Digital'] },
  MAMEVFX:               { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Digital'] },
  VL1:                   { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Digital'] },
  WaveSabreSynth:        { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Digital'] },
  V2MSynth:              { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Digital'] },
  BuzzM4:                { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Digital'] },
  Braids:                { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Digital'] },
  Plaits:                { type: 'Synth Lead', subType: 'Classic Poly', characters: ['Digital'] },

  // Additive synths
  HarmonicSynth:         { type: 'Synth Lead', subType: 'Other', characters: ['Additive', 'Digital'] },
  Oidos:                 { type: 'Synth Lead', subType: 'Other', characters: ['Additive', 'Digital'] },
  OidosSynth:            { type: 'Synth Lead', subType: 'Other', characters: ['Additive', 'Digital'] },
  BuzzDynamite6:         { type: 'Synth Lead', subType: 'Other', characters: ['Additive', 'Digital'] },

  // Drum machines
  TR808:                 { type: 'Drums', characters: ['Analog', 'Percussive'] },
  TR909:                 { type: 'Drums', characters: ['Analog', 'Percussive'] },
  ReRebirth808:          { type: 'Drums', characters: ['Analog', 'Percussive'] },
  ReRebirth909:          { type: 'Drums', characters: ['Analog', 'Percussive'] },
  BuzzTrilok:            { type: 'Drums', characters: ['Analog', 'Percussive'] },

  // Sampled drum machines
  MAMETR707:             { type: 'Drums', characters: ['Sample-based', 'Percussive'] },

  // Kick drums
  BuzzKick:              { type: 'Drums', subType: 'Kick', characters: ['Synthetic', 'Percussive'] },
  BuzzKickXP:            { type: 'Drums', subType: 'Kick', characters: ['Synthetic', 'Percussive'] },
  BuzzFreqBomb:          { type: 'Drums', subType: 'Kick', characters: ['Synthetic', 'Percussive'] },
  Geonkick:              { type: 'Drums', subType: 'Kick', characters: ['Synthetic', 'Percussive'] },

  // Break choppers
  LoafBreaker:           { type: 'Drums', subType: 'Sliced Drum Loop', characters: ['Sample-based'] },
  UpRoughTing:           { type: 'Drums', characters: ['Sample-based'] },

  // Speech and singing
  Narrator:              { type: 'Vocal', subType: 'Computer', characters: ['Synthetic', 'Digital'] },
  DECtalk:               { type: 'Vocal', subType: 'Computer', characters: ['Synthetic', 'Digital'] },
  PinkTrombone:          { type: 'Vocal', subType: 'Computer', characters: ['Synthetic', 'Digital'] },
  MAMEVotrax:            { type: 'Vocal', subType: 'Computer', characters: ['Synthetic', 'Digital'] },
  MAMESP0250:            { type: 'Vocal', subType: 'Computer', characters: ['Synthetic', 'Digital'] },
  MAMETMS5220:           { type: 'Vocal', subType: 'Computer', characters: ['Synthetic', 'Digital'] },
  MAMEMEA8000:           { type: 'Vocal', subType: 'Computer', characters: ['Synthetic', 'Digital'] },
  MAMES14001A:           { type: 'Vocal', subType: 'Computer', characters: ['Synthetic', 'Digital'] },
  MAMEVLM5030:           { type: 'Vocal', subType: 'Computer', characters: ['Synthetic', 'Digital'] },
  MAMEHC55516:           { type: 'Vocal', subType: 'Computer', characters: ['Synthetic', 'Digital'] },
  Monk:                  { type: 'Vocal', subType: 'Computer', characters: ['Synthetic', 'Digital'] },

  // Electric pianos
  OpenWurli:             { type: 'Piano / Keys', subType: 'Electric Piano', characters: ['Electric'] },
  MdaEPiano:             { type: 'Piano / Keys', subType: 'Electric Piano', characters: ['Electric'] },

  // Digital pianos
  MAMERSA:               { type: 'Piano / Keys', subType: 'Digital Piano', characters: ['Digital'] },

  // Electric organs
  SetBfree:              { type: 'Organ', subType: 'Electric', characters: ['Electric'] },

  // Pipe organs
  Aeolus:                { type: 'Organ', subType: 'Pipe', characters: ['Additive'] },

  // Organ chips
  MAMETMS36XX:           { type: 'Organ', subType: 'Synth', characters: ['Digital'] },

  // Flutes
  WAMFaustFlute:         { type: 'Flute', subType: 'Synth', characters: ['Physical Model'] },

  // Modal resonators
  Rings:                 { type: 'Mallet Instruments', subType: 'Other', characters: ['Physical Model'] },
  Elements:              { type: 'Mallet Instruments', subType: 'Other', characters: ['Physical Model'] },
  Lace:                  { type: 'Mallet Instruments', subType: 'Other', characters: ['Physical Model'] },

  // Pads and chords
  Fm1Amb:                { type: 'Synth Pad', subType: 'Basic', characters: ['Evolving'] },
  Chordism:              { type: 'Synth Pad', subType: 'Basic', characters: ['Chord'] },
  Dubplate:              { type: 'Synth Pad', subType: 'Basic', characters: ['Chord'] },
  Fm1Dub:                { type: 'Synth Pad', subType: 'Basic', characters: ['Chord'] },

  // Effects and noises
  SonarPing:             { type: 'Sound Effects', subType: 'Synth', characters: ['Synthetic'] },
  MAMESN76477:           { type: 'Sound Effects', subType: 'Synth', characters: ['Synthetic'] },
  RadioRiser:            { type: 'Sound Effects', subType: 'Synth', characters: ['Synthetic', 'Riser'] },
  SubSwell:              { type: 'Sound Effects', subType: 'Synth', characters: ['Synthetic', 'Sub'] },
  BuzzNoise:             { type: 'Sound Effects', subType: 'Noise', characters: ['Synthetic'] },
  BuzzDTMF:              { type: 'Sound Effects', subType: 'Machines', characters: ['Synthetic'] },

  // Granular
  Tulle:                 { type: 'Synth Misc', subType: 'Sweeps & Swells', characters: ['Granular', 'Sample-based'] },

  // Sound chips, sample players, plugin hosts and format replayers: the sound depends on the
  // patch, so the type itself says nothing more. A preset's own category wins over these rows.
  Sampler: CHIP_OR_HOST,
  Player: CHIP_OR_HOST,
  Furnace: CHIP_OR_HOST,
  FurnaceOPN: CHIP_OR_HOST,
  FurnaceOPM: CHIP_OR_HOST,
  FurnaceOPL: CHIP_OR_HOST,
  FurnaceOPLL: CHIP_OR_HOST,
  FurnaceESFM: CHIP_OR_HOST,
  FurnaceOPZ: CHIP_OR_HOST,
  FurnaceOPNA: CHIP_OR_HOST,
  FurnaceOPNB: CHIP_OR_HOST,
  FurnaceOPL4: CHIP_OR_HOST,
  FurnaceY8950: CHIP_OR_HOST,
  FurnaceNES: CHIP_OR_HOST,
  FurnaceGB: CHIP_OR_HOST,
  FurnacePSG: CHIP_OR_HOST,
  FurnacePCE: CHIP_OR_HOST,
  FurnaceSNES: CHIP_OR_HOST,
  FurnaceVB: CHIP_OR_HOST,
  FurnaceLynx: CHIP_OR_HOST,
  FurnaceSWAN: CHIP_OR_HOST,
  FurnaceVRC6: CHIP_OR_HOST,
  FurnaceVRC7: CHIP_OR_HOST,
  FurnaceN163: CHIP_OR_HOST,
  FurnaceFDS: CHIP_OR_HOST,
  FurnaceMMC5: CHIP_OR_HOST,
  FurnaceC64: CHIP_OR_HOST,
  FurnaceSID6581: CHIP_OR_HOST,
  FurnaceSID8580: CHIP_OR_HOST,
  FurnaceSID3: CHIP_OR_HOST,
  FurnaceAY: CHIP_OR_HOST,
  FurnaceVIC: CHIP_OR_HOST,
  FurnaceSAA: CHIP_OR_HOST,
  FurnaceTED: CHIP_OR_HOST,
  FurnaceVERA: CHIP_OR_HOST,
  FurnaceSEGAPCM: CHIP_OR_HOST,
  FurnaceQSOUND: CHIP_OR_HOST,
  FurnaceES5506: CHIP_OR_HOST,
  FurnaceRF5C68: CHIP_OR_HOST,
  FurnaceC140: CHIP_OR_HOST,
  FurnaceK007232: CHIP_OR_HOST,
  FurnaceK053260: CHIP_OR_HOST,
  FurnaceGA20: CHIP_OR_HOST,
  FurnaceOKI: CHIP_OR_HOST,
  FurnaceYMZ280B: CHIP_OR_HOST,
  FurnaceSCC: CHIP_OR_HOST,
  FurnaceX1_010: CHIP_OR_HOST,
  FurnaceBUBBLE: CHIP_OR_HOST,
  FurnaceTIA: CHIP_OR_HOST,
  FurnaceSM8521: CHIP_OR_HOST,
  FurnaceT6W28: CHIP_OR_HOST,
  FurnaceSUPERVISION: CHIP_OR_HOST,
  FurnaceUPD1771: CHIP_OR_HOST,
  FurnaceOPN2203: CHIP_OR_HOST,
  FurnaceOPNBB: CHIP_OR_HOST,
  FurnaceAY8930: CHIP_OR_HOST,
  FurnaceNDS: CHIP_OR_HOST,
  FurnaceGBA: CHIP_OR_HOST,
  FurnacePOKEMINI: CHIP_OR_HOST,
  FurnaceNAMCO: CHIP_OR_HOST,
  FurnacePET: CHIP_OR_HOST,
  FurnacePOKEY: CHIP_OR_HOST,
  FurnaceMSM6258: CHIP_OR_HOST,
  FurnaceMSM5232: CHIP_OR_HOST,
  FurnaceMULTIPCM: CHIP_OR_HOST,
  FurnaceAMIGA: CHIP_OR_HOST,
  FurnacePCSPKR: CHIP_OR_HOST,
  FurnacePONG: CHIP_OR_HOST,
  FurnacePV1000: CHIP_OR_HOST,
  FurnaceDAVE: CHIP_OR_HOST,
  FurnaceSU: CHIP_OR_HOST,
  FurnacePOWERNOISE: CHIP_OR_HOST,
  FurnaceZXBEEPER: CHIP_OR_HOST,
  FurnaceSCVTONE: CHIP_OR_HOST,
  FurnacePCMDAC: CHIP_OR_HOST,
  C64SID: CHIP_OR_HOST,
  UpRoughSoftsynth: CHIP_OR_HOST,
  Buzzmachine: CHIP_OR_HOST,
  ChiptuneModule: CHIP_OR_HOST,
  MAMEASC: CHIP_OR_HOST,
  MAMEAstrocade: CHIP_OR_HOST,
  MAMEC352: CHIP_OR_HOST,
  MAMEES5503: CHIP_OR_HOST,
  MAMEICS2115: CHIP_OR_HOST,
  MAMEK054539: CHIP_OR_HOST,
  MAMEMSM5232: CHIP_OR_HOST,
  MAMERF5C400: CHIP_OR_HOST,
  MAMESNKWave: CHIP_OR_HOST,
  MAMETIA: CHIP_OR_HOST,
  MAMEUPD931: CHIP_OR_HOST,
  MAMEUPD933: CHIP_OR_HOST,
  MAMEYMF271: CHIP_OR_HOST,
  MAMEYMOPQ: CHIP_OR_HOST,
  MAMECMI: CHIP_OR_HOST,
  MAMEDOC: CHIP_OR_HOST,
  MAMESWP30: CHIP_OR_HOST,
  SCSP: CHIP_OR_HOST,
  WAMTinySynth: CHIP_OR_HOST,
  VibeHost: CHIP_OR_HOST,
  FluidSynth: CHIP_OR_HOST,
  Sfizz: CHIP_OR_HOST,
  HivelySynth: CHIP_OR_HOST,
  GTUltraSynth: CHIP_OR_HOST,
  SF2Synth: CHIP_OR_HOST,
  UADESynth: CHIP_OR_HOST,
  UADEEditableSynth: CHIP_OR_HOST,
  SoundMonSynth: CHIP_OR_HOST,
  SunTronicSynth: CHIP_OR_HOST,
  SidMonSynth: CHIP_OR_HOST,
  DigMugSynth: CHIP_OR_HOST,
  FCSynth: CHIP_OR_HOST,
  FredSynth: CHIP_OR_HOST,
  TFMXSynth: CHIP_OR_HOST,
  HippelCoSoSynth: CHIP_OR_HOST,
  RobHubbardSynth: CHIP_OR_HOST,
  HippelStSynth: CHIP_OR_HOST,
  MedleySynth: CHIP_OR_HOST,
  LMESynth: CHIP_OR_HOST,
  SynTrackerSynth: CHIP_OR_HOST,
  GlueMonSynth: CHIP_OR_HOST,
  MajorTomSynth: CHIP_OR_HOST,
  RobHubbardSTSynth: CHIP_OR_HOST,
  AProSysSynth: CHIP_OR_HOST,
  SteveTurnerSynth: CHIP_OR_HOST,
  SidMon1Synth: CHIP_OR_HOST,
  OctaMEDSynth: CHIP_OR_HOST,
  DavidWhittakerSynth: CHIP_OR_HOST,
  SymphonieSynth: CHIP_OR_HOST,
  MusicLineSynth: CHIP_OR_HOST,
  DeltaMusic1Synth: CHIP_OR_HOST,
  DeltaMusic2Synth: CHIP_OR_HOST,
  SonicArrangerSynth: CHIP_OR_HOST,
  InStereo2Synth: CHIP_OR_HOST,
  InStereo1Synth: CHIP_OR_HOST,
  JamCrackerSynth: CHIP_OR_HOST,
  MaxTraxSynth: CHIP_OR_HOST,
  PreTrackerSynth: CHIP_OR_HOST,
  FuturePlayerSynth: CHIP_OR_HOST,
  KlysSynth: CHIP_OR_HOST,
  SunVoxSynth: CHIP_OR_HOST,
  ModularSynth: CHIP_OR_HOST,
  SunVoxModular: CHIP_OR_HOST,
  SuperCollider: CHIP_OR_HOST,
  Sc68Synth: CHIP_OR_HOST,
  ZxtuneSynth: CHIP_OR_HOST,
  AyletSynth: CHIP_OR_HOST,
  PiyoPiyoSynth: CHIP_OR_HOST,
  PsgplaySynth: CHIP_OR_HOST,
  GmeSynth: CHIP_OR_HOST,
  S98Synth: CHIP_OR_HOST,
  TFMSynth: CHIP_OR_HOST,
  StoneTrackerSynth: CHIP_OR_HOST,
  AmigaHybridSynth: CHIP_OR_HOST,
  NuadeSynth: CHIP_OR_HOST,
  EaglePlayerSynth: CHIP_OR_HOST,
  MusicMakerSynth: CHIP_OR_HOST,
  QsfSynth: CHIP_OR_HOST,
  GsfSynth: CHIP_OR_HOST,
  MAMEFZPCM: CHIP_OR_HOST,
  MAMEPS1SPU: CHIP_OR_HOST,
  MAMEZSG2: CHIP_OR_HOST,
  MAMEKS0164: CHIP_OR_HOST,
  MAMESWP00: CHIP_OR_HOST,
  MAMESWP20: CHIP_OR_HOST,
  MAMERolandGP: CHIP_OR_HOST,
  MAMEMultiPCM: CHIP_OR_HOST,
  RonKlarenSynth: CHIP_OR_HOST,
  StartrekkerAMSynth: CHIP_OR_HOST,
  AsapSynth: CHIP_OR_HOST,
  FmplayerSynth: CHIP_OR_HOST,
  SawteethSynth: CHIP_OR_HOST,
  EupminiSynth: CHIP_OR_HOST,
  FutureComposerWasmSynth: CHIP_OR_HOST,
  QuadraComposerWasmSynth: CHIP_OR_HOST,
  ArtOfNoiseSynth: CHIP_OR_HOST,
  MusicAssemblerSynth: CHIP_OR_HOST,
  BenDaglishSynth: CHIP_OR_HOST,
  SoundControlWasmSynth: CHIP_OR_HOST,
  ActionamicsWasmSynth: CHIP_OR_HOST,
  JxsSynth: CHIP_OR_HOST,
  JxsWasmSynth: CHIP_OR_HOST,
  BeRoTrackerWasmSynth: CHIP_OR_HOST,
  AxsWasmSynth: CHIP_OR_HOST,
  BuzWasmSynth: CHIP_OR_HOST,
  KdmWasmSynth: CHIP_OR_HOST,
  PieceWasmSynth: CHIP_OR_HOST,
  T0astWasmSynth: CHIP_OR_HOST,
  Voices8WasmSynth: CHIP_OR_HOST,
  MonotoneWasmSynth: CHIP_OR_HOST,
  ActivisionProWasmSynth: CHIP_OR_HOST,
  FaceTheMusicWasmSynth: CHIP_OR_HOST,
  SonixSynth: CHIP_OR_HOST,
  PxtoneSynth: CHIP_OR_HOST,
  OrganyaSynth: CHIP_OR_HOST,
  IxalanceSynth: CHIP_OR_HOST,
  CpsycleSynth: CHIP_OR_HOST,
  ProTrekkrSynth: CHIP_OR_HOST,
  PumaTrackerSynth: CHIP_OR_HOST,
  HippelSynth: CHIP_OR_HOST,
  Cinter4Synth: CHIP_OR_HOST,
  DavidWhittakerWasmSynth: CHIP_OR_HOST,
  DeltaMusic1WasmSynth: CHIP_OR_HOST,
  DeltaMusic2WasmSynth: CHIP_OR_HOST,
  DigMugWasmSynth: CHIP_OR_HOST,
  DssWasmSynth: CHIP_OR_HOST,
  FredReplayerWasmSynth2: CHIP_OR_HOST,
  GmcWasmSynth: CHIP_OR_HOST,
  InStereo1WasmSynth: CHIP_OR_HOST,
  InStereo2WasmSynth: CHIP_OR_HOST,
  MdxminiSynth: CHIP_OR_HOST,
  OktalyzerWasmSynth: CHIP_OR_HOST,
  PmdminiSynth: CHIP_OR_HOST,
  RonKlarenWasmSynth: CHIP_OR_HOST,
  SidMon2Synth: CHIP_OR_HOST,
  SonicArrangerWasmSynth: CHIP_OR_HOST,
  SoundFactory2WasmSynth: CHIP_OR_HOST,
  SoundFxWasmSynth: CHIP_OR_HOST,
  SoundMonWasmSynth: CHIP_OR_HOST,
  SynthesisWasmSynth: CHIP_OR_HOST,
  TFMXModuleSynth: CHIP_OR_HOST,
  VoodooWasmSynth: CHIP_OR_HOST,
  Kontakt: CHIP_OR_HOST,
  AUPlugin: CHIP_OR_HOST,
};

// ============================================================================
// DEViLBOX Category <-> NKS Type mapping
// ============================================================================

import type { PresetCategory } from '@/stores/usePresetStore';

/**
 * Map DEViLBOX preset categories to official NKS bank chain + type.
 */
export const CATEGORY_TO_NKS_TYPE: Record<PresetCategory, { bankChain: string[]; type: NKSInstrumentType }> = {
  Bass: { bankChain: ['DEViLBOX', 'Bass'], type: 'Bass' },
  Lead: { bankChain: ['DEViLBOX', 'Lead'], type: 'Synth Lead' },
  Pad:  { bankChain: ['DEViLBOX', 'Pad'],  type: 'Synth Pad' },
  Drum: { bankChain: ['DEViLBOX', 'Drum'], type: 'Drums' },
  FX:   { bankChain: ['DEViLBOX', 'FX'],   type: 'Sound Effects' },
  User: { bankChain: ['DEViLBOX', 'User'], type: 'Synth Misc' },
};

/**
 * Map NKS Type back to the closest DEViLBOX category.
 */
export function nksTypeToCategory(nksType: string): PresetCategory {
  const lower = nksType.toLowerCase();
  if (lower.includes('bass')) return 'Bass';
  if (lower.includes('lead') || lower === 'synth lead') return 'Lead';
  if (lower.includes('pad') || lower === 'synth pad' || lower === 'soundscapes') return 'Pad';
  if (lower.includes('drum') || lower.includes('percussion')) return 'Drum';
  if (lower.includes('effect') || lower.includes('sound effects')) return 'FX';
  return 'User';
}

/**
 * Get NKS type info for a synth, with fallback to category-based default.
 */
export function getNKSTypeForSynth(
  synthType: SynthType,
  category?: PresetCategory,
): NKSTypeMapping {
  const specific = SYNTH_TYPE_TO_NKS[synthType] ?? CHIP_OR_HOST;
  // A preset's own category says more than a chip or host type does
  if (category && specific === CHIP_OR_HOST) return { type: CATEGORY_TO_NKS_TYPE[category].type };
  return specific;
}

/**
 * Convert freeform tags to validated NKS character tags.
 * Returns only tags that are in the official NKS character list.
 */
export function validateCharacterTags(tags: string[]): string[] {
  return tags.filter(tag =>
    NKS_INSTRUMENT_CHARACTERS.some(
      c => c.toLowerCase() === tag.toLowerCase()
    )
  ).map(tag =>
    // Normalize to official capitalization
    NKS_INSTRUMENT_CHARACTERS.find(
      c => c.toLowerCase() === tag.toLowerCase()
    ) || tag
  );
}

// ============================================================================
// NKS2 Effect Type Mapping
// Maps DEViLBOX effect names to official NKS effect taxonomy
// ============================================================================

export interface NKSEffectMapping {
  type: NKSEffectType;
  subType?: string;
  characters?: string[];
}

export const EFFECT_TYPE_TO_NKS: Record<string, NKSEffectMapping> = {
  'SpaceEcho':     { type: 'Delay', subType: 'Analog', characters: ['Synth', 'Keys'] },
  'TapeEcho':      { type: 'Delay', subType: 'Tape', characters: ['Guitar', 'Synth'] },
  'Delay':         { type: 'Delay', subType: 'Digital', characters: ['Synth'] },
  'PingPongDelay': { type: 'Delay', subType: 'Creative', characters: ['Synth'] },
  'Reverb':        { type: 'Reverb', subType: 'Room', characters: ['Synth', 'Vocal'] },
  'PlateReverb':   { type: 'Reverb', subType: 'Plate', characters: ['Synth', 'Vocal'] },
  'HallReverb':    { type: 'Reverb', subType: 'Hall', characters: ['Strings', 'Pads'] },
  'Distortion':    { type: 'Distortion', subType: 'Distortion', characters: ['Guitar', 'Synth'] },
  'Overdrive':     { type: 'Distortion', subType: 'Overdrive', characters: ['Guitar', 'Bass'] },
  'Bitcrusher':    { type: 'Distortion', subType: 'Bitcrusher', characters: ['Drums', 'Synth'] },
  'Filter':        { type: 'Filter', subType: 'Multimode', characters: ['Synth', 'Bass'] },
  'AutoFilter':    { type: 'Filter', subType: 'Modulated', characters: ['Synth', 'Bass'] },
  'WahWah':        { type: 'Filter', subType: 'Wah-Wah', characters: ['Guitar'] },
  'Chorus':        { type: 'Modulation', subType: 'Chorus', characters: ['Synth', 'Strings'] },
  'Phaser':        { type: 'Modulation', subType: 'Phaser', characters: ['Synth', 'Guitar'] },
  'Flanger':       { type: 'Modulation', subType: 'Flanger', characters: ['Synth', 'Guitar'] },
  'Tremolo':       { type: 'Modulation', subType: 'Tremolo', characters: ['Guitar', 'Keys'] },
  'Vibrato':       { type: 'Modulation', subType: 'Chorus', characters: ['Synth'] },
  'Compressor':    { type: 'Dynamics', subType: 'Compressor', characters: ['Drums', 'Mixbus'] },
  'Limiter':       { type: 'Dynamics', subType: 'Limiter', characters: ['Mastering'] },
  'Gate':          { type: 'Dynamics', subType: 'Gate', characters: ['Drums'] },
  'EQ':            { type: 'EQ', subType: 'Classic', characters: ['Mixbus'] },
  'EQ3':           { type: 'EQ', subType: 'Classic', characters: ['Mixbus'] },
  'PitchShift':    { type: 'Pitch', subType: 'Pitch Shift', characters: ['Synth', 'Vocal'] },
  'Vocoder':       { type: 'Pitch', subType: 'Vocoder', characters: ['Vocal', 'Synth'] },
};

/**
 * Get NKS effect type info for a DEViLBOX effect.
 */
export function getNKSEffectType(effectName: string): NKSEffectMapping {
  return EFFECT_TYPE_TO_NKS[effectName] || { type: 'Multi FX', subType: 'Creative' };
}
