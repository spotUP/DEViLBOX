import type { SynthPreset } from './types';

export const MONO_SYNTH_PRESETS: SynthPreset[] = [
  {
    id: 'mono-acid-bass',
    name: 'Acid Bass',
    description: 'Squelchy resonant acid line',
    category: 'bass',
    config: {
      oscillator: { type: 'sawtooth' },
      envelope: { attack: 5, decay: 200, sustain: 40, release: 100 },
      filter: { type: 'lowpass', frequency: 800, Q: 12 },
      filterEnvelope: { attack: 1, decay: 300, sustain: 10, release: 200, baseFrequency: 200, octaves: 4 },
    },
  },
  {
    id: 'mono-sub-bass',
    name: 'Sub Bass',
    description: 'Deep sine sub bass',
    category: 'bass',
    config: {
      oscillator: { type: 'sine' },
      envelope: { attack: 10, decay: 100, sustain: 100, release: 300 },
      filter: { type: 'lowpass', frequency: 400, Q: 1 },
      filterEnvelope: { attack: 10, decay: 100, sustain: 100, release: 300, baseFrequency: 100, octaves: 1 },
    },
  },
  {
    id: 'mono-reese-bass',
    name: 'Reese Bass',
    description: 'Dark detuned DnB bass',
    category: 'bass',
    config: {
      oscillator: { type: 'sawtooth' },
      envelope: { attack: 10, decay: 300, sustain: 80, release: 200 },
      filter: { type: 'lowpass', frequency: 1200, Q: 4 },
      filterEnvelope: { attack: 10, decay: 500, sustain: 30, release: 300, baseFrequency: 150, octaves: 3 },
    },
  },
  {
    id: 'mono-plucky-lead',
    name: 'Plucky Lead',
    description: 'Short percussive pluck lead',
    category: 'lead',
    config: {
      oscillator: { type: 'square' },
      envelope: { attack: 1, decay: 150, sustain: 0, release: 50 },
      filter: { type: 'lowpass', frequency: 3000, Q: 6 },
      filterEnvelope: { attack: 1, decay: 200, sustain: 0, release: 100, baseFrequency: 500, octaves: 5 },
    },
  },
  {
    id: 'mono-squelchy-lead',
    name: 'Squelchy Lead',
    description: 'High resonance filter sweep lead',
    category: 'lead',
    config: {
      oscillator: { type: 'sawtooth' },
      envelope: { attack: 5, decay: 300, sustain: 60, release: 150 },
      filter: { type: 'lowpass', frequency: 1500, Q: 15 },
      filterEnvelope: { attack: 5, decay: 400, sustain: 20, release: 200, baseFrequency: 300, octaves: 5 },
    },
  },
  {
    id: 'mono-warm-bass',
    name: 'Warm Bass',
    description: 'Smooth moog-style bass',
    category: 'bass',
    config: {
      oscillator: { type: 'triangle' },
      envelope: { attack: 10, decay: 400, sustain: 60, release: 200 },
      filter: { type: 'lowpass', frequency: 600, Q: 3 },
      filterEnvelope: { attack: 10, decay: 500, sustain: 40, release: 300, baseFrequency: 100, octaves: 2 },
    },
  },
  {
    id: 'mono-buzzy-lead',
    name: 'Buzzy Lead',
    description: 'Bright buzzy square lead',
    category: 'lead',
    config: {
      oscillator: { type: 'square' },
      envelope: { attack: 5, decay: 200, sustain: 70, release: 200 },
      filter: { type: 'lowpass', frequency: 4000, Q: 8 },
      filterEnvelope: { attack: 10, decay: 300, sustain: 50, release: 200, baseFrequency: 800, octaves: 3 },
    },
  },
  {
    id: 'mono-screamer',
    name: 'Screamer',
    description: 'Aggressive high-resonance screaming lead',
    category: 'lead',
    config: {
      oscillator: { type: 'sawtooth' },
      envelope: { attack: 2, decay: 100, sustain: 90, release: 100 },
      filter: { type: 'lowpass', frequency: 2000, Q: 18 },
      filterEnvelope: { attack: 2, decay: 600, sustain: 40, release: 150, baseFrequency: 400, octaves: 6 },
    },
  },
  {
    id: 'mono-rubber-bass',
    name: 'Rubber Bass',
    description: 'Bouncy filter envelope bass',
    category: 'bass',
    config: {
      oscillator: { type: 'square' },
      envelope: { attack: 5, decay: 300, sustain: 30, release: 150 },
      filter: { type: 'lowpass', frequency: 500, Q: 10 },
      filterEnvelope: { attack: 1, decay: 150, sustain: 0, release: 100, baseFrequency: 100, octaves: 5 },
    },
  },
];
