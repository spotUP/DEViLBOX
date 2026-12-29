/**
 * MAME Chip Synth Factory Presets
 * Hardware-accurate presets for MAME-emulated sound chips.
 * Uses _program parameter for built-in WASM preset selection.
 */

import type { InstrumentPreset } from '@typedefs/instrument';
import { ASC_PRESETS } from '@engine/asc/ascPresets';
import { ES5503_PRESETS } from '@engine/es5503/es5503Presets';
import { CHIP_SYNTH_DEFS } from './chipParameters';
import { CMI_PRESETS } from './cmiPresets';
import { TMS5220_VOICE_PRESETS, resolvePresetParams } from '@engine/tms5220/voicePresets';

/** Speak & Spell first (auto-applied to fresh instruments), then the rest. */
const TMS5220_FACTORY_PRESETS: InstrumentPreset['config'][] = [...TMS5220_VOICE_PRESETS]
  .sort((a, b) => (a.id === 'speakandspell' ? -1 : 0) - (b.id === 'speakandspell' ? -1 : 0))
  .map((preset) => ({
    type: 'synth' as const,
    name: preset.id === 'speakandspell' ? 'Speak & Spell' : preset.name,
    synthType: 'MAMETMS5220' as const,
    parameters: {
      ...resolvePresetParams(preset.id)!,
      sing_mode: 1,
      syllable_mode: 1,
      use_rom_words: 1,
      rom_knobs: 1,
      volume: 0.8,
      speechText: 'HELLO WORLD',
    },
    effects: [],
    volume: -8,
    pan: 0,
  }));

/** A sound of the Roland wave ROMs: bank (A low, A high, B low, B high), addresses, and the note it has at 32000 Hz. */
const gpRegion = (bank: number, start: number, loop: number, end: number, note: number): Record<string, number> => ({
  bank,
  startCoarse: start >> 12, startFine: start & 4095,
  loopCoarse: loop >> 12, loopFine: loop & 4095,
  endCoarse: end >> 12, endFine: end & 4095,
  rootKey: Math.round(note), fineTune: Math.round((Math.round(note) - note) * 100),
});

/**
 * More Fairlight waves of the whole wave RAM (wave_select 23 and up, cmiComputedWaves.ts), one preset each:
 * [name, wave, level in dB, filter cutoff, attack, release, envelope rate, envelope mode, Volume control if not 200].
 * Envelope values are the panel's 0-255; mode 1 lets a struck sound ring out by itself, whatever the key does.
 */
const CMI_MORE_PRESETS: InstrumentPreset['config'][] = ([
  ['Orchestra Hit', 23, 0, 255, 1, 70, 200, 0],
  ['Minor Chord Stab', 24, -2, 255, 1, 60, 200, 0],
  ['Pizzicato Strings', 25, 0, 255, 1, 50, 200, 0],
  ['Deep Choir', 26, -3.5, 240, 70, 200, 200, 0],
  ['Bright Voices', 27, -3, 255, 50, 180, 200, 0],
  ['Whisper Choir', 28, -1, 255, 80, 200, 200, 0],
  ['Vocal Stab', 29, 0, 255, 2, 150, 200, 1, 255],
  ['Harp', 30, -2.5, 255, 1, 255, 150, 1],
  ['Solo Cello', 31, -7.5, 250, 45, 60, 200, 0],
  ['Tremolo Strings', 32, -1, 255, 40, 90, 200, 0],
  ['Buzzing String', 33, -1, 255, 1, 255, 140, 1],
  ['Soft Horns', 34, -5.5, 235, 30, 70, 200, 0],
  ['Solo Trumpet', 35, -3.5, 255, 8, 35, 200, 0],
  ['Low Brass', 36, -4.5, 250, 12, 50, 200, 0],
  ['Pan Pipes', 37, -6.5, 250, 10, 60, 200, 0],
  ['Bamboo Flute', 38, 0, 250, 20, 70, 200, 0, 255],
  ['Pipe Organ', 39, -3.5, 255, 3, 45, 200, 0],
  ['Clarinet', 40, -4.5, 250, 12, 40, 200, 0],
  ['Accordion', 41, -2, 255, 15, 30, 200, 0],
  ['Church Bell', 42, -3, 255, 1, 255, 100, 1],
  ['Rubbed Glass', 43, -7.5, 255, 220, 255, 180, 0],
  ['Gong', 44, -2, 255, 2, 255, 90, 1],
  ['Steel Drum', 45, -2.5, 255, 1, 90, 200, 0],
  ['Vibraphone', 46, -6.5, 255, 1, 255, 100, 1],
  ['Timpani', 47, -4, 255, 1, 120, 200, 0],
  ['Electric Piano', 48, -5, 255, 1, 255, 170, 1],
  ['Harpsichord', 49, 0, 255, 1, 200, 160, 1, 255],
  ['Kick Drum', 50, -9, 255, 1, 255, 200, 1],
  ['Snare Drum', 51, -3, 255, 1, 255, 200, 1],
  ['Tom Drum', 52, -6.5, 255, 1, 255, 200, 1],
  ['Hand Clap', 53, -1.5, 255, 1, 255, 200, 1],
  ['Hand Drum', 54, -5, 255, 1, 255, 200, 1],
  ['Crash Cymbal', 55, 0, 255, 1, 255, 150, 1, 255],
  ['Fretless Bass', 56, -9, 245, 3, 40, 200, 0],
  ['Slap Bass', 57, 0, 255, 1, 35, 200, 0, 255],
  ['Resonant Bass', 58, -10, 255, 1, 40, 200, 0],
  ['Sweeping Pad', 59, -5.5, 250, 180, 230, 200, 0],
  ['Shimmer Pad', 60, -4.5, 255, 200, 255, 170, 0],
  ['Morphing Voices', 61, -3, 250, 120, 220, 200, 0],
  ['Warm Pad', 62, -7.5, 220, 200, 240, 200, 0],
  ['Digital Rain', 63, -2, 255, 1, 120, 200, 0],
  ['Overtone Sweep', 64, -5.5, 255, 60, 150, 200, 0],
  ['Ring Modulator', 65, -5, 255, 5, 100, 200, 0],
  ['Sync Sweep', 66, -7, 255, 3, 60, 200, 0],
  ['Wind', 67, -2, 255, 255, 255, 170, 0],
  ['Laser Zap', 68, -5.5, 255, 1, 255, 200, 1],
  ['Explosion', 69, -7, 255, 1, 255, 150, 1],
  ['Water Drops', 70, -1, 255, 1, 255, 200, 1],
  ['Breaking Glass', 71, 0, 255, 1, 255, 150, 1, 255],
] as Array<[string, number, number, number, number, number, number, number, number?]>).map(([name, wave_select, volume, filter_cutoff, attack_time, release_time, envelope_rate, env_mode, level = 200]) => ({
  type: 'synth' as const, name: `CMI ${name}`, synthType: 'MAMECMI' as const, effects: [], volume, pan: 0,
  parameters: { volume: level, wave_select, filter_cutoff, filter_track: 128, attack_time, release_time, envelope_rate, env_mode },
}));

const WRITTEN_PRESETS: InstrumentPreset['config'][] = [
  // ============================================
  // ASTROCADE - Bally Astrocade custom sound
  // ============================================
  {
    type: 'synth',
    name: 'Astrocade Clean Square',
    synthType: 'MAMEAstrocade',
    parameters: { _program: 0 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'Astrocade Vibrato Lead',
    synthType: 'MAMEAstrocade',
    parameters: { _program: 1 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'Astrocade Noise Buzz',
    synthType: 'MAMEAstrocade',
    parameters: { _program: 5 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'Astrocade Noise Rumble',
    synthType: 'MAMEAstrocade',
    parameters: { _program: 7 },
    effects: [],
    volume: -13,
    pan: 0,
  },

  // ============================================
  // SN76477 - TI Complex Sound Generator
  // ============================================
  // Every sound of the chip comes from its program table (CHIP_PROGRAM_PRESETS below)

  // ============================================
  // MSM5232 - OKI 8-Voice Organ/Synth
  // ============================================
  {
    type: 'synth',
    name: 'MSM5232 Organ',
    synthType: 'MAMEMSM5232',
    parameters: { _program: 0 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'MSM5232 Full Brass',
    synthType: 'MAMEMSM5232',
    parameters: { _program: 1 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'MSM5232 Strings',
    synthType: 'MAMEMSM5232',
    parameters: { _program: 2 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'MSM5232 Reedy Combo',
    synthType: 'MAMEMSM5232',
    parameters: { _program: 3 },
    effects: [],
    volume: -10,
    pan: 0,
  },

  // ============================================
  // TMS36XX - TI Electronic Organ
  // ============================================
  {
    type: 'synth',
    name: 'TMS36XX Piano',
    synthType: 'MAMETMS36XX',
    parameters: { _program: 0 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'TMS36XX Banjo',
    synthType: 'MAMETMS36XX',
    parameters: { _program: 1 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'TMS36XX Organ',
    synthType: 'MAMETMS36XX',
    parameters: { _program: 2 },
    effects: [],
    volume: -10,
    pan: 0,
  },

  // ============================================
  // SNKWave - SNK Custom Wavetable
  // ============================================
  {
    type: 'synth',
    name: 'SNKWave Sine',
    synthType: 'MAMESNKWave',
    parameters: { _program: 0 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'SNKWave Square',
    synthType: 'MAMESNKWave',
    parameters: { _program: 1 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'SNKWave Triangle',
    synthType: 'MAMESNKWave',
    parameters: { _program: 2 },
    effects: [],
    volume: -10,
    pan: 0,
  },

  // ============================================
  // YMOPQ - Yamaha OPQ (YM3806 FM)
  // ============================================
  {
    type: 'synth',
    name: 'YMOPQ E.Piano',
    synthType: 'MAMEYMOPQ',
    parameters: { _program: 0 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'YMOPQ Brass',
    synthType: 'MAMEYMOPQ',
    parameters: { _program: 1 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'YMOPQ Strings',
    synthType: 'MAMEYMOPQ',
    parameters: { _program: 2 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'YMOPQ Bass',
    synthType: 'MAMEYMOPQ',
    parameters: { _program: 3 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'YMOPQ Organ',
    synthType: 'MAMEYMOPQ',
    parameters: { _program: 4 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'YMOPQ Lead',
    synthType: 'MAMEYMOPQ',
    parameters: { _program: 5 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'YMOPQ Pad',
    synthType: 'MAMEYMOPQ',
    parameters: { _program: 6 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'YMOPQ Bell',
    synthType: 'MAMEYMOPQ',
    parameters: { _program: 7 },
    effects: [],
    volume: -8,
    pan: 0,
  },

  // ============================================
  // MEA8000 - Philips 4-Formant LPC Speech
  // ============================================
  {
    type: 'synth',
    name: 'MEA Choir Pad',
    synthType: 'MAMEMEA8000',
    parameters: { _program: 0, mode: 1, sing_mode: 1, syllable_mode: 1, volume: 0.85, speechText: 'AAAH' },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'MEA Robot Voice',
    synthType: 'MAMEMEA8000',
    parameters: { _program: 1, mode: 1, sing_mode: 0, volume: 0.9, speechText: 'I AM A ROBOT' },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'MEA Bright Vowel',
    synthType: 'MAMEMEA8000',
    parameters: { _program: 1, mode: 0, volume: 0.8, noise_mode: 0 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'MEA Nasal Drone',
    synthType: 'MAMEMEA8000',
    parameters: { _program: 5, mode: 0, volume: 0.7, f1_index: 4, f2_index: 2, bw_index: 2 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'MEA Whisper Noise',
    synthType: 'MAMEMEA8000',
    parameters: { _program: 7, mode: 0, volume: 0.6, noise_mode: 1 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'MEA Wide Formant',
    synthType: 'MAMEMEA8000',
    parameters: { _program: 3, mode: 0, volume: 0.85, f1_index: 2, f2_index: 6, bw_index: 0 },
    effects: [],
    volume: -10,
    pan: 0,
  },

  // ============================================
  // SP0250 - GI LPC Speech (Q*bert era)
  // ============================================
  {
    type: 'synth',
    name: 'SP0 Singing AH',
    synthType: 'MAMESP0250',
    parameters: { _program: 0, mode: 1, sing_mode: 1, syllable_mode: 1, volume: 0.85, vowel: 0, voiced: 1, brightness: 0.5, speechText: 'AAAH' },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'SP0 Robot Talk',
    synthType: 'MAMESP0250',
    parameters: { _program: 0, mode: 1, sing_mode: 0, volume: 0.9, brightness: 0.6, speechText: 'HELLO WORLD' },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'SP0 Bright EE',
    synthType: 'MAMESP0250',
    parameters: { _program: 1, mode: 0, volume: 0.8, vowel: 1, voiced: 1, brightness: 0.9, stereo_width: 0.6 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'SP0 Dark OO',
    synthType: 'MAMESP0250',
    parameters: { _program: 4, mode: 0, volume: 0.8, vowel: 4, voiced: 1, brightness: 0.2, stereo_width: 0.3 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'SP0 Buzz Noise',
    synthType: 'MAMESP0250',
    parameters: { _program: 6, mode: 0, volume: 0.7, vowel: 6, voiced: 0, brightness: 0.8 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'SP0 Nasal Hum',
    synthType: 'MAMESP0250',
    parameters: { _program: 5, mode: 0, volume: 0.75, vowel: 5, voiced: 1, brightness: 0.3, stereo_width: 0.5 },
    effects: [],
    volume: -10,
    pan: 0,
  },

  // ============================================
  // VOTRAX SC-01 - 64-Phoneme Formant Speech
  // ============================================
  {
    type: 'synth',
    name: 'Votrax Singing',
    synthType: 'MAMEVotrax',
    parameters: { _program: 0, mode: 1, sing_mode: 1, syllable_mode: 1, volume: 0.85, speechText: 'OOOH AAAH' },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'Votrax Q*bert',
    synthType: 'MAMEVotrax',
    parameters: { _program: 0, mode: 1, sing_mode: 0, volume: 0.9, speechText: 'HELLO I AM QBERT' },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'Votrax Phoneme ZH',
    synthType: 'MAMEVotrax',
    parameters: { _program: 0, mode: 0, volume: 0.8, phoneme: 7, inflection: 0 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'Votrax Rising OO',
    synthType: 'MAMEVotrax',
    parameters: { _program: 3, mode: 0, volume: 0.8, phoneme: 22, inflection: 1 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'Votrax Emphasis',
    synthType: 'MAMEVotrax',
    parameters: { _program: 2, mode: 0, volume: 0.85, phoneme: 10, inflection: 3 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'Votrax Wide Stereo',
    synthType: 'MAMEVotrax',
    parameters: { _program: 1, mode: 0, volume: 0.8, phoneme: 15, inflection: 2, stereo_width: 0.9 },
    effects: [],
    volume: -10,
    pan: 0,
  },

  // ============================================
  // ES5503 - Ensoniq 32-Oscillator Wavetable
  // ============================================
  {
    type: 'synth',
    name: 'ES5503 Default',
    synthType: 'MAMEES5503',
    parameters: { volume: 0.8 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  ...ES5503_PRESETS,

  // ============================================
  // YMF271 - Yamaha OPX (12-Voice FM+PCM)
  // ============================================
  {
    type: 'synth',
    name: 'YMF271 FM Piano',
    synthType: 'MAMEYMF271',
    parameters: { _program: 0 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'YMF271 FM Brass',
    synthType: 'MAMEYMF271',
    parameters: { _program: 1 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'YMF271 FM Strings',
    synthType: 'MAMEYMF271',
    parameters: { _program: 2 },
    effects: [],
    volume: -8,
    pan: 0,
  },

  // ============================================
  // TR-707 - Roland PCM Drum Machine
  // ============================================
  {
    type: 'synth',
    name: 'TR707 Default Kit',
    synthType: 'MAMETR707',
    parameters: { _program: 0 },
    effects: [],
    volume: -8,
    pan: 0,
  },

  // ============================================
  // VASynth - Virtual Analog Modeling
  // ============================================
  {
    type: 'synth',
    name: 'VA Synth Bass',
    synthType: 'MAMEVASynth',
    parameters: { _program: 0 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'VA Synth Lead',
    synthType: 'MAMEVASynth',
    parameters: { _program: 1 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'VA Synth Pad',
    synthType: 'MAMEVASynth',
    parameters: { _program: 2 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'VA Synth Pluck',
    synthType: 'MAMEVASynth',
    parameters: { _program: 5 },
    effects: [],
    volume: -8,
    pan: 0,
  },

  // ============================================
  // TIA - Atari 2600
  // ============================================
  {
    type: 'synth',
    name: 'TIA Square',
    synthType: 'MAMETIA',
    parameters: { _program: 4 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'TIA Buzz',
    synthType: 'MAMETIA',
    parameters: { _program: 1 },
    effects: [],
    volume: -10,
    pan: 0,
  },

  // ============================================
  // UPD931 - NEC Speech/Keyboard Voice
  // ============================================
  {
    type: 'synth',
    name: 'uPD931 Speech',
    synthType: 'MAMEUPD931',
    parameters: { _program: 0, mode: 1, sing_mode: 1, volume: 0.85, speechText: 'HELLO' },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'uPD931 Robot',
    synthType: 'MAMEUPD931',
    parameters: { _program: 0, mode: 1, sing_mode: 0, volume: 0.9, speechText: 'I AM A MACHINE' },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'uPD931 Tone',
    synthType: 'MAMEUPD931',
    parameters: { _program: 2, mode: 0, volume: 0.8 },
    effects: [],
    volume: -10,
    pan: 0,
  },

  // ============================================
  // UPD933 - NEC CZ Phase Distortion
  // ============================================
  {
    type: 'synth',
    name: 'UPD933 Default',
    synthType: 'MAMEUPD933',
    parameters: { _program: 0 },
    effects: [],
    volume: -10,
    pan: 0,
  },

  // ============================================
  // TMS5220 - TI Speak & Spell (LPC Speech)
  // ============================================
  // Generated from the voice presets (single source of truth in
  // src/engine/tms5220/voicePresets.ts) via the spread below. Speak & Spell
  // comes FIRST: createTempInstrument auto-applies the first factory preset,
  // so it is what a fresh TMS5220 instrument sounds like. The old hand-typed
  // "TMS ..." presets carried stale parameters (mode, K-index offsets) that
  // left a fresh editor with broken speech until a preset was picked.
  ...TMS5220_FACTORY_PRESETS,

  // ============================================
  // S14001A - SSi TSI Berzerk Speech (Delta Mod)
  // ============================================
  {
    type: 'synth',
    name: 'S14 Berzerk Talk',
    synthType: 'MAMES14001A',
    parameters: { _program: 0, mode: 1, sing_mode: 0, volume: 0.9, speechText: 'INTRUDER ALERT' },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'S14 Singing',
    synthType: 'MAMES14001A',
    parameters: { _program: 0, mode: 1, sing_mode: 1, syllable_mode: 1, volume: 0.85, speechText: 'AAAH OOOH' },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'S14 Open AH',
    synthType: 'MAMES14001A',
    parameters: { _program: 0, mode: 0, preset: 0, voiced: 1, brightness: 0.5, delta_depth: 1.0, volume: 0.8 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'S14 Bright EE',
    synthType: 'MAMES14001A',
    parameters: { _program: 1, mode: 0, preset: 1, voiced: 1, brightness: 0.9, delta_depth: 1.0, volume: 0.8 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'S14 Deep OO',
    synthType: 'MAMES14001A',
    parameters: { _program: 4, mode: 0, preset: 4, voiced: 1, brightness: 0.2, delta_depth: 0.8, volume: 0.8 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'S14 Soft Delta',
    synthType: 'MAMES14001A',
    parameters: { _program: 0, mode: 0, preset: 0, voiced: 1, brightness: 0.3, delta_depth: 0.4, volume: 0.7, stereo_width: 0.6 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'S14 Noise Burst',
    synthType: 'MAMES14001A',
    parameters: { _program: 6, mode: 0, preset: 6, voiced: 0, brightness: 0.8, delta_depth: 1.0, volume: 0.7 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'S14 Wide Stereo',
    synthType: 'MAMES14001A',
    parameters: { _program: 3, mode: 0, preset: 3, voiced: 1, brightness: 0.5, delta_depth: 0.9, stereo_width: 1.0, volume: 0.8 },
    effects: [],
    volume: -10,
    pan: 0,
  },

  // ============================================
  // VLM5030 - Sanyo Konami LPC Speech
  // ============================================
  {
    type: 'synth',
    name: 'VLM Konami Talk',
    synthType: 'MAMEVLM5030',
    parameters: { _program: 0, mode: 1, sing_mode: 0, volume: 0.9, speechText: 'READY SET GO' },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'VLM Singing',
    synthType: 'MAMEVLM5030',
    parameters: { _program: 0, mode: 1, sing_mode: 1, syllable_mode: 1, volume: 0.85, speechText: 'LA LA LA' },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'VLM Open AH',
    synthType: 'MAMEVLM5030',
    parameters: { _program: 0, mode: 0, vowel: 0, voiced: 1, brightness: 0.5, formant_shift: 0, volume: 0.8 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'VLM High Formant',
    synthType: 'MAMEVLM5030',
    parameters: { _program: 1, mode: 0, vowel: 1, voiced: 1, brightness: 0.8, formant_shift: 0.5, volume: 0.8 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'VLM Low Formant',
    synthType: 'MAMEVLM5030',
    parameters: { _program: 4, mode: 0, vowel: 4, voiced: 1, brightness: 0.3, formant_shift: -0.5, volume: 0.8 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'VLM Nasal',
    synthType: 'MAMEVLM5030',
    parameters: { _program: 5, mode: 0, vowel: 5, voiced: 1, brightness: 0.4, formant_shift: 0.2, stereo_width: 0.5, volume: 0.75 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'VLM Hiss',
    synthType: 'MAMEVLM5030',
    parameters: { _program: 6, mode: 0, vowel: 6, voiced: 0, brightness: 0.9, volume: 0.65 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'VLM Breathy Wide',
    synthType: 'MAMEVLM5030',
    parameters: { _program: 7, mode: 0, vowel: 7, voiced: 0, brightness: 0.4, formant_shift: -0.3, stereo_width: 0.8, volume: 0.6 },
    effects: [],
    volume: -10,
    pan: 0,
  },

  // ============================================
  // HC55516 - Harris CVSD (Williams/Bally)
  // ============================================
  {
    type: 'synth',
    name: 'HC5 Sinistar',
    synthType: 'MAMEHC55516',
    parameters: { _program: 0, mode: 1, sing_mode: 0, volume: 0.9, speechText: 'I HUNGER', grittiness: 0.9 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'HC5 Singing',
    synthType: 'MAMEHC55516',
    parameters: { _program: 0, mode: 1, sing_mode: 1, syllable_mode: 1, volume: 0.85, speechText: 'RUN COWARD', grittiness: 0.7 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'HC5 Clean AH',
    synthType: 'MAMEHC55516',
    parameters: { _program: 0, mode: 0, preset: 0, voiced: 1, brightness: 0.5, grittiness: 0.5, volume: 0.8 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'HC5 Gritty EE',
    synthType: 'MAMEHC55516',
    parameters: { _program: 1, mode: 0, preset: 1, voiced: 1, brightness: 0.8, grittiness: 1.0, volume: 0.8 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'HC5 Deep OO',
    synthType: 'MAMEHC55516',
    parameters: { _program: 4, mode: 0, preset: 4, voiced: 1, brightness: 0.2, grittiness: 0.8, volume: 0.8 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'HC5 Lo-Fi Nasal',
    synthType: 'MAMEHC55516',
    parameters: { _program: 5, mode: 0, preset: 5, voiced: 1, brightness: 0.4, grittiness: 0.6, stereo_width: 0.5, volume: 0.75 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'HC5 Static Noise',
    synthType: 'MAMEHC55516',
    parameters: { _program: 6, mode: 0, preset: 6, voiced: 0, brightness: 0.9, grittiness: 1.0, volume: 0.7 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'HC5 Smooth Low',
    synthType: 'MAMEHC55516',
    parameters: { _program: 3, mode: 0, preset: 3, voiced: 1, brightness: 0.3, grittiness: 0.3, stereo_width: 0.7, volume: 0.7 },
    effects: [],
    volume: -10,
    pan: 0,
  },

  // ============================================
  // ASC - Apple Sound Chip (IIGS/Mac)
  // ============================================
  ...ASC_PRESETS,

  // ============================================
  // ============================================
  // PCM Chips - Default presets
  // ============================================
  {
    type: 'synth',
    name: 'SCSP Default',
    synthType: 'SCSP',
    parameters: { volume: 0.8 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'C352 Default',
    synthType: 'MAMEC352',
    parameters: { volume: 0.8 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'RF5C400 Default',
    synthType: 'MAMERF5C400',
    parameters: { volume: 0.8 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'ICS2115 Default',
    synthType: 'MAMEICS2115',
    parameters: { volume: 0.8 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'K054539 Default',
    synthType: 'MAMEK054539',
    parameters: { volume: 0.8 },
    effects: [],
    volume: -10,
    pan: 0,
  },

  // ============================================
  // CEM3394 - Curtis Electromusic Analog Voice
  // ============================================
  {
    type: 'synth',
    name: 'CEM3394 Bass',
    synthType: 'CEM3394',
    parameters: { _program: 0, volume: 0.8 },
    effects: [],
    volume: -8,
    pan: 0,
  },

  // ============================================
  // SCSP - Sega Saturn 32-voice sound processor
  // ============================================
  {
    type: 'synth',
    name: 'SCSP Synth Bass',
    synthType: 'SCSP',
    parameters: { _program: 0, volume: 0.8 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'SCSP Poly Pad',
    synthType: 'SCSP',
    parameters: { _program: 1, volume: 0.8 },
    effects: [],
    volume: -12,
    pan: 0,
  },

  // ============================================
  // MAMECMI - Fairlight CMI IIx 8-Voice Sampler
  // 8-bit offset-binary wave RAM, each voice has unique waveform. Volume is 0-255
  // ============================================
  {
    type: 'synth',
    name: 'CMI Sine Voice',
    synthType: 'MAMECMI',
    parameters: { volume: 204, wave_select: 0 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'CMI Sawtooth Lead',
    synthType: 'MAMECMI',
    parameters: { volume: 178, wave_select: 1 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'CMI Square Bass',
    synthType: 'MAMECMI',
    parameters: { volume: 153, wave_select: 2 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'CMI Organ',
    synthType: 'MAMECMI',
    parameters: { volume: 191, wave_select: 6 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'CMI Soft Square',
    synthType: 'MAMECMI',
    parameters: { volume: 166, wave_select: 5 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'CMI Harmonic Pad',
    synthType: 'MAMECMI',
    parameters: { volume: 140, wave_select: 4 },
    effects: [],
    volume: -6,
    pan: 0,
  },

  // Waves that fill the whole 16 KB wave RAM, computed in cmiComputedWaves.ts (wave_select 9 and up). Envelope
  // values are the panel's 0-255; env_mode 1 lets a bell ring out after the key
  {
    type: 'synth',
    name: 'CMI Breathy Choir',
    synthType: 'MAMECMI',
    parameters: { volume: 200, wave_select: 9, filter_cutoff: 255, filter_track: 128, attack_time: 60, release_time: 200, envelope_rate: 200, env_mode: 0 },
    effects: [],
    volume: -1.5,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'CMI Soft Voices',
    synthType: 'MAMECMI',
    parameters: { volume: 200, wave_select: 10, filter_cutoff: 240, filter_track: 128, attack_time: 90, release_time: 220, envelope_rate: 200, env_mode: 0 },
    effects: [],
    volume: -6,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'CMI Orchestra Stab',
    synthType: 'MAMECMI',
    parameters: { volume: 200, wave_select: 11, filter_cutoff: 255, filter_track: 128, attack_time: 1, release_time: 60, envelope_rate: 200, env_mode: 0 },
    effects: [],
    volume: -1.5,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'CMI Plucked String',
    synthType: 'MAMECMI',
    parameters: { volume: 200, wave_select: 12, filter_cutoff: 255, filter_track: 128, attack_time: 1, release_time: 80, envelope_rate: 200, env_mode: 0 },
    effects: [],
    volume: -0.5,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'CMI Bowed Strings',
    synthType: 'MAMECMI',
    parameters: { volume: 200, wave_select: 13, filter_cutoff: 250, filter_track: 128, attack_time: 50, release_time: 110, envelope_rate: 200, env_mode: 0 },
    effects: [],
    volume: -6,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'CMI Glass Bells',
    synthType: 'MAMECMI',
    parameters: { volume: 200, wave_select: 14, filter_cutoff: 255, filter_track: 128, attack_time: 1, release_time: 255, envelope_rate: 120, env_mode: 1 },
    effects: [],
    volume: -7,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'CMI Digital Flute',
    synthType: 'MAMECMI',
    parameters: { volume: 255, wave_select: 15, filter_cutoff: 250, filter_track: 128, attack_time: 15, release_time: 50, envelope_rate: 200, env_mode: 0 },
    effects: [],
    volume: -1.5,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'CMI Blown Bottle',
    synthType: 'MAMECMI',
    parameters: { volume: 200, wave_select: 16, filter_cutoff: 245, filter_track: 128, attack_time: 25, release_time: 70, envelope_rate: 200, env_mode: 0 },
    effects: [],
    volume: -3.5,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'CMI Sampled Bass',
    synthType: 'MAMECMI',
    parameters: { volume: 200, wave_select: 17, filter_cutoff: 255, filter_track: 128, attack_time: 1, release_time: 40, envelope_rate: 200, env_mode: 0 },
    effects: [],
    volume: -5.5,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'CMI Brass Stab',
    synthType: 'MAMECMI',
    parameters: { volume: 200, wave_select: 18, filter_cutoff: 255, filter_track: 128, attack_time: 3, release_time: 45, envelope_rate: 200, env_mode: 0 },
    effects: [],
    volume: -2.5,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'CMI Wooden Percussion',
    synthType: 'MAMECMI',
    parameters: { volume: 200, wave_select: 19, filter_cutoff: 255, filter_track: 128, attack_time: 1, release_time: 60, envelope_rate: 200, env_mode: 0 },
    effects: [],
    volume: 0,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'CMI Metal Percussion',
    synthType: 'MAMECMI',
    parameters: { volume: 200, wave_select: 20, filter_cutoff: 255, filter_track: 128, attack_time: 1, release_time: 120, envelope_rate: 200, env_mode: 0 },
    effects: [],
    volume: -1,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'CMI Evolving Pad',
    synthType: 'MAMECMI',
    parameters: { volume: 200, wave_select: 21, filter_cutoff: 235, filter_track: 128, attack_time: 255, release_time: 255, envelope_rate: 140, env_mode: 0 },
    effects: [],
    volume: -4.5,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'CMI Glass Pad',
    synthType: 'MAMECMI',
    parameters: { volume: 200, wave_select: 22, filter_cutoff: 250, filter_track: 128, attack_time: 160, release_time: 255, envelope_rate: 170, env_mode: 0 },
    effects: [],
    volume: -4.5,
    pan: 0,
  },
  ...CMI_MORE_PRESETS,

  // ============================================
  // MAMEFZPCM - Casio FZ-1 8-Voice 16-bit Sampler
  // Each preset plays the built-in wave of its name (Wave control). Volume is 0-255
  // ============================================
  {
    type: 'synth',
    name: 'FZ Sine Tone',
    synthType: 'MAMEFZPCM',
    parameters: { wave: 1, volume: 200 },
    effects: [],
    volume: -12,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'FZ Sawtooth Lead',
    synthType: 'MAMEFZPCM',
    parameters: { wave: 3, volume: 200 },
    effects: [],
    volume: -12,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'FZ Square Buzz',
    synthType: 'MAMEFZPCM',
    parameters: { wave: 4, volume: 200 },
    effects: [],
    volume: -12,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'FZ Triangle Bass',
    synthType: 'MAMEFZPCM',
    parameters: { wave: 2, volume: 200 },
    effects: [],
    volume: -12,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'FZ Organ Stack',
    synthType: 'MAMEFZPCM',
    parameters: { wave: 9, volume: 200 },
    effects: [],
    volume: -12,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'FZ Pulse 25%',
    synthType: 'MAMEFZPCM',
    parameters: { wave: 5, volume: 200 },
    effects: [],
    volume: -12,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'FZ Soft Clip Lead',
    synthType: 'MAMEFZPCM',
    parameters: { wave: 10, volume: 200 },
    effects: [],
    volume: -12,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'FZ Rich Harmonic',
    synthType: 'MAMEFZPCM',
    parameters: { wave: 11, volume: 200 },
    effects: [],
    volume: -12,
    pan: 0,
  },

  // ============================================
  // MAMEPS1SPU - PlayStation 1 SPU 24-Voice ADPCM
  // Register settings; a parameter that is not named keeps its default
  // ============================================
  {
    type: 'synth',
    name: 'PS1 SPU Lead',
    synthType: 'MAMEPS1SPU',
    parameters: { volume: 0.8, wave: 3, attackRate: 20, decayRate: 10, sustainLevel: 12, releaseRate: 11, reverb: 1, reverbType: 2, reverbLeft: 60, reverbRight: 60 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'PS1 SPU Pad',
    synthType: 'MAMEPS1SPU',
    parameters: { volume: 0.6, wave: 7, attackRate: 53, decayRate: 14, sustainLevel: 12, releaseRate: 15, reverb: 1, reverbType: 4, reverbLeft: 70, reverbRight: -70 },
    effects: [],
    volume: -12,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'PS1 SPU Bass',
    synthType: 'MAMEPS1SPU',
    parameters: { volume: 0.9, wave: 2, transpose: -12, attackRate: 8, decayRate: 11, sustainLevel: 9, releaseRate: 9 },
    effects: [],
    volume: -6,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'PS1 SPU Pluck',
    synthType: 'MAMEPS1SPU',
    parameters: { volume: 0.75, wave: 4, attackRate: 4, decayRate: 11, sustainLevel: 7, sustainMode: 1, sustainDirection: 1, sustainRate: 56, releaseRate: 12 },
    effects: [],
    volume: -9,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'PS1 SPU Strings',
    synthType: 'MAMEPS1SPU',
    parameters: { volume: 0.55, wave: 7, attackRate: 46, decayRate: 13, sustainLevel: 13, releaseRate: 13, reverb: 1, reverbType: 3, reverbLeft: 60, reverbRight: 60 },
    effects: [],
    volume: -12,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'PS1 SPU Choir',
    synthType: 'MAMEPS1SPU',
    parameters: { volume: 0.5, wave: 6, attackRate: 47, decayRate: 13, sustainLevel: 13, releaseRate: 13, reverb: 1, reverbType: 4, reverbLeft: 70, reverbRight: 70 },
    effects: [],
    volume: -14,
    pan: 0,
  },

  // ============================================
  // MAMEZSG2 - ZOOM ZSG-2 48-Channel ROM PCM
  // ADPCM 2:1 compressed; 32552Hz native rate
  // ============================================
  {
    type: 'synth',
    name: 'ZSG-2 Lead',
    synthType: 'MAMEZSG2',
    parameters: { volume: 204 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'ZSG-2 Pad',
    synthType: 'MAMEZSG2',
    parameters: { volume: 153 },
    effects: [],
    volume: -12,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'ZSG-2 Bass',
    synthType: 'MAMEZSG2',
    parameters: { volume: 230 },
    effects: [],
    volume: -6,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'ZSG-2 Pluck',
    synthType: 'MAMEZSG2',
    parameters: { volume: 191 },
    effects: [],
    volume: -9,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'ZSG-2 FX Tone',
    synthType: 'MAMEZSG2',
    parameters: { volume: 178 },
    effects: [],
    volume: -10,
    pan: 0,
  },

  // ============================================
  // MAMEKS0164 - Samsung KS0164 32-Voice Wavetable GM
  // Roland SC-88 Pro compatible; 8-bit decode table
  // ============================================
  {
    type: 'synth',
    name: 'KS0164 GM Piano',
    synthType: 'MAMEKS0164',
    parameters: { volume: 0.8 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'KS0164 GM Strings',
    synthType: 'MAMEKS0164',
    parameters: { volume: 0.65 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'KS0164 GM Bass',
    synthType: 'MAMEKS0164',
    parameters: { volume: 0.85 },
    effects: [],
    volume: -7,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'KS0164 GM Pad',
    synthType: 'MAMEKS0164',
    parameters: { volume: 0.55 },
    effects: [],
    volume: -12,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'KS0164 GM Lead',
    synthType: 'MAMEKS0164',
    parameters: { volume: 0.75 },
    effects: [],
    volume: -9,
    pan: 0,
  },

  // ============================================
  // MAMESWP00 - Yamaha SWP00 AWM2 32-Voice (MU50/XG)
  // Chamberlin SVF + LFO; full AWM2 streaming
  // ============================================
  {
    type: 'synth',
    name: 'SWP00 XG Piano',
    synthType: 'MAMESWP00',
    parameters: { volume: 204 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'SWP00 XG Strings',
    synthType: 'MAMESWP00',
    parameters: { volume: 166 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'SWP00 XG Bass',
    synthType: 'MAMESWP00',
    parameters: { volume: 230 },
    effects: [],
    volume: -6,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'SWP00 XG Pad',
    synthType: 'MAMESWP00',
    parameters: { volume: 140 },
    effects: [],
    volume: -12,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'SWP00 XG Lead',
    synthType: 'MAMESWP00',
    parameters: { volume: 191 },
    effects: [],
    volume: -9,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'SWP00 XG Brass',
    synthType: 'MAMESWP00',
    parameters: { volume: 178 },
    effects: [],
    volume: -9,
    pan: 0,
  },

  // ============================================
  // MAMESWP20 - Yamaha SWP20 AWM2 32-Voice (MU50/MU80)
  // Same AWM2 family as SWP00; MAME stub implementation
  // ============================================
  {
    type: 'synth',
    name: 'SWP20 Piano',
    synthType: 'MAMESWP20',
    parameters: { volume: 0.8 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'SWP20 Strings',
    synthType: 'MAMESWP20',
    parameters: { volume: 0.65 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'SWP20 Bass',
    synthType: 'MAMESWP20',
    parameters: { volume: 0.9 },
    effects: [],
    volume: -6,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'SWP20 Pad',
    synthType: 'MAMESWP20',
    parameters: { volume: 0.55 },
    effects: [],
    volume: -12,
    pan: 0,
  },
  {
    type: 'synth',
    name: 'SWP20 Lead',
    synthType: 'MAMESWP20',
    parameters: { volume: 0.75 },
    effects: [],
    volume: -9,
    pan: 0,
  },

  // ============================================
  // Roland GP (TC6116) - JV-80 / JV-880 PCM, 28 voices. Requires the wave ROMs.
  // Sounds found by measuring the ROMs, named by where they are. Roland's own tone table is in the control ROM,
  // which the project does not have, so these are not Roland's tones or names.
  // ============================================
  { type: 'synth', name: 'JV-880 ROM B 0x13CC60 loop', synthType: 'MAMERolandGP', parameters: { volume: 0.8, ...gpRegion(3, 0x3cc60, 0x3e860, 0x3e92a, 91.09) }, effects: [], volume: -4, pan: 0 },
  { type: 'synth', name: 'JV-880 ROM B 0x144000 loop', synthType: 'MAMERolandGP', parameters: { volume: 0.8, ...gpRegion(3, 0x44000, 0x45b76, 0x45c68, 48.12) }, effects: [], volume: -5, pan: 0 },
  { type: 'synth', name: 'JV-880 ROM B 0x13E960 loop', synthType: 'MAMERolandGP', parameters: { volume: 0.8, ...gpRegion(3, 0x3e960, 0x3fc45, 0x3fcdc, 56.24) }, effects: [], volume: -6, pan: 0 },
  { type: 'synth', name: 'JV-880 ROM B 0x10C7A0 loop', synthType: 'MAMERolandGP', parameters: { volume: 0.8, ...gpRegion(3, 0xc7a0, 0xe7b9, 0xe806, 67.79) }, effects: [], volume: -3, pan: 0 },
  { type: 'synth', name: 'JV-880 ROM B 0x0F94E0 loop', synthType: 'MAMERolandGP', parameters: { volume: 0.8, ...gpRegion(2, 0xf94e0, 0xfb8f8, 0xfb9d0, 74.07) }, effects: [], volume: -8, pan: 0 },
  { type: 'synth', name: 'JV-880 ROM B 0x176600 loop', synthType: 'MAMERolandGP', parameters: { volume: 0.8, ...gpRegion(3, 0x76600, 0x77a7a, 0x77d32, 71.39), attackSpeed: 64, releaseSpeed: 32, chorusSend: 90, reverbSend: 60 }, effects: [], volume: -10, pan: 0 },
  { type: 'synth', name: 'JV-880 ROM B 0x137504 loop', synthType: 'MAMERolandGP', parameters: { volume: 0.8, ...gpRegion(3, 0x37504, 0x37d6e, 0x37e9d, 84.1) }, effects: [], volume: -9, pan: 0 },
  { type: 'synth', name: 'JV-880 ROM B 0x125F20 loop', synthType: 'MAMERolandGP', parameters: { volume: 0.8, ...gpRegion(3, 0x25f20, 0x29852, 0x29e94, 27.45), decaySpeed: 30, sustainLevel: 120, cutoff: 60, cutoffSpeed: 50 }, effects: [], volume: -6, pan: 0 },
  { type: 'synth', name: 'JV-880 ROM B 0x152320 loop', synthType: 'MAMERolandGP', parameters: { volume: 0.8, ...gpRegion(3, 0x52320, 0x53b9d, 0x53c8f, 48.12) }, effects: [], volume: -10, pan: 0 },
  { type: 'synth', name: 'JV-880 ROM B 0x145CC0 loop', synthType: 'MAMERolandGP', parameters: { volume: 0.8, ...gpRegion(3, 0x45cc0, 0x47837, 0x47966, 72.1) }, effects: [], volume: -4, pan: 0 },
  { type: 'synth', name: 'JV-880 ROM A 0x14C801 once', synthType: 'MAMERolandGP', parameters: { volume: 0.8, ...gpRegion(1, 0x4c801, 0x53903, 0x53903, 60) }, effects: [], volume: -4, pan: 0 },
  { type: 'synth', name: 'JV-880 ROM A 0x153920 once', synthType: 'MAMERolandGP', parameters: { volume: 0.8, ...gpRegion(1, 0x53920, 0x5a746, 0x5a746, 60) }, effects: [], volume: -5, pan: 0 },
  { type: 'synth', name: 'JV-880 ROM B 0x00D1A0 once', synthType: 'MAMERolandGP', parameters: { volume: 0.8, ...gpRegion(2, 0xd1a0, 0x12303, 0x12303, 60) }, effects: [], volume: -7, pan: 0 },
  { type: 'synth', name: 'JV-880 ROM B 0x094B82 once', synthType: 'MAMERolandGP', parameters: { volume: 0.8, ...gpRegion(2, 0x94b82, 0x98001, 0x98001, 60) }, effects: [], volume: 0, pan: 0 },

];

/**
 * The programs built into each chip that the list above does not hold as they are. The ASC
 * and the CZ-101 have a preset list of their own; the TMS5220's programs are phonemes, played from its panel.
 */
const CHIP_PROGRAM_PRESETS: InstrumentPreset['config'][] = Object.values(CHIP_SYNTH_DEFS)
  .filter((def) => !['MAMEASC', 'CZ101', 'MAMETMS5220'].includes(def.synthType))
  .flatMap((def) => Array.from({ length: def.presetCount }, (_, program) => ({
    type: 'synth' as const,
    name: `${def.name} ${def.presetNames?.[program] ?? `Program ${program + 1}`}`,
    synthType: def.synthType as InstrumentPreset['config']['synthType'],
    parameters: { _program: program },
    effects: [],
    volume: -10,
    pan: 0,
  })))
  .filter((made) => !WRITTEN_PRESETS.some((p) => p.synthType === made.synthType
    && p.parameters?._program === made.parameters._program && Object.keys(p.parameters).length === 1))
  .map((made) => (WRITTEN_PRESETS.some((p) => p.synthType === made.synthType && p.name === made.name) ? { ...made, name: `${made.name} (Built-in)` } : made));

/** The Fairlight patches with filter and envelope settings, which its panel used to list on its own */
const CMI_PATCH_PRESETS: InstrumentPreset['config'][] = CMI_PRESETS.map((p) => ({
  type: 'synth', name: `CMI ${p.name} Patch`, synthType: 'MAMECMI', parameters: { ...p.params }, effects: [], volume: -10, pan: 0,
}));

/** The voices of the Roland SA pianos, which their panel used to list on its own. Chorus on is their default. */
const SA_PIANO_PRESETS: InstrumentPreset['config'][] = CHIP_SYNTH_DEFS.MAMERSA.parameters.find((p) => p.key === 'preset')!.options!.map((voice) => ({
  type: 'synth', name: voice.label, synthType: 'MAMERSA', parameters: { preset: voice.value, chorusEnabled: 1 }, effects: [], volume: -10, pan: 0,
}));

/** A preset that picks a built-in program also stores the knob values of that program: a choice is merged into what the instrument holds, so a knob turned earlier would win over it. */
const withProgramKnobs = (preset: InstrumentPreset['config']): InstrumentPreset['config'] => {
  const program = preset.parameters?._program;
  const knobs = typeof program === 'number' ? CHIP_SYNTH_DEFS[preset.synthType!]?.presetParameters?.(program) : undefined;
  return knobs ? { ...preset, parameters: { ...knobs, ...preset.parameters } } : preset;
};

export const MAME_CHIP_PRESETS: InstrumentPreset['config'][] = [...WRITTEN_PRESETS, ...CMI_PATCH_PRESETS, ...SA_PIANO_PRESETS, ...CHIP_PROGRAM_PRESETS].map(withProgramKnobs);
