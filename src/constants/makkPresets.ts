/**
 * Makk M4 Wavetable Presets
 * Authentic presets for the Makk M4 Buzzmachine synth.
 * Uses wave index selection to demonstrate the 100+ internal waveforms.
 */

import type { InstrumentPreset } from '@typedefs/instrument';
import { BuzzmachineType } from '@engine/buzzmachines/BuzzmachineEngine';

export const MAKK_FACTORY_PRESETS: InstrumentPreset['config'][] = [
  // --- BASS ---
  {
    name: 'M4 Deep Bass',
    type: 'synth',
    synthType: 'BuzzM4',
    volume: -8,
    pan: 0,
    effects: [],
    buzzmachine: {
      machineType: BuzzmachineType.MAKK_M4,
      parameters: {
        0: 1, 2: 1, // Oscillator 1 and 2 Wave: BASS01
        8: 64, // Mix
        19: 32, // Cutoff
        20: 80, // Resonance
      },
    },
  },
  {
    name: 'M4 Sub Bass',
    type: 'synth',
    synthType: 'BuzzM4',
    volume: -6,
    pan: 0,
    effects: [],
    buzzmachine: {
      machineType: BuzzmachineType.MAKK_M4,
      parameters: {
        0: 5, 2: 5, // Oscillator 1 and 2 Wave: BASS05
        8: 0, // Mix
        19: 20, // Cutoff
      },
    },
  },
  {
    name: 'M4 Rezzy Growl',
    type: 'synth',
    synthType: 'BuzzM4',
    volume: -10,
    pan: 0,
    effects: [],
    buzzmachine: {
      machineType: BuzzmachineType.MAKK_M4,
      parameters: {
        0: 13, 2: 13, // Oscillator 1 and 2 Wave: BASS13
        8: 127, // Mix
        19: 45, // Cutoff
        20: 110, // Resonance
      },
    },
  },

  // --- LEADS ---
  {
    name: 'M4 Sharp Saw',
    type: 'synth',
    synthType: 'BuzzM4',
    volume: -10,
    pan: 0,
    effects: [],
    buzzmachine: {
      machineType: BuzzmachineType.MAKK_M4,
      parameters: {
        0: 20, 2: 20, // Oscillator 1 and 2 Wave: SAW01
        8: 64, // Mix
        19: 100, // Cutoff
        20: 20, // Resonance
      },
    },
  },
  {
    name: 'M4 Digi Lead',
    type: 'synth',
    synthType: 'BuzzM4',
    volume: -10,
    pan: 0,
    effects: [],
    buzzmachine: {
      machineType: BuzzmachineType.MAKK_M4,
      parameters: {
        0: 45, 2: 45, // Oscillator 1 and 2 Wave: SYNTH05
        8: 80, // Mix
        19: 120, // Cutoff
      },
    },
  },
  {
    name: 'M4 Sync Lead',
    type: 'synth',
    synthType: 'BuzzM4',
    volume: -12,
    pan: 0,
    effects: [],
    buzzmachine: {
      machineType: BuzzmachineType.MAKK_M4,
      parameters: {
        0: 30, 2: 30, // Oscillator 1 and 2 Wave: SAW10
        4: 76, // Semitone Detune: +12
        8: 64, // Mix
      },
    },
  },

  // --- PADS & TEXTURES ---
  {
    name: 'M4 Soft Pad',
    type: 'synth',
    synthType: 'BuzzM4',
    volume: -12,
    pan: 0,
    effects: [],
    buzzmachine: {
      machineType: BuzzmachineType.MAKK_M4,
      parameters: {
        0: 60, 2: 60, // Oscillator 1 and 2 Wave: SYNTH20
        8: 64, // Mix
        19: 60, // Cutoff
        20: 10, // Resonance
      },
    },
  },
  {
    name: 'M4 Metallic Text',
    type: 'synth',
    synthType: 'BuzzM4',
    volume: -14,
    pan: 0,
    effects: [],
    buzzmachine: {
      machineType: BuzzmachineType.MAKK_M4,
      parameters: {
        0: 85, 2: 85, // Oscillator 1 and 2 Wave: HARD05
        8: 100, // Mix
        19: 80, // Cutoff
        20: 90, // Resonance
      },
    },
  },
];
