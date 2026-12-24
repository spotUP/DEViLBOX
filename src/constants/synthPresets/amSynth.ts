import type { SynthPreset } from './types';

export const AM_SYNTH_PRESETS: SynthPreset[] = [
  {
    id: 'am-tremolo-pad',
    name: 'Tremolo Pad',
    description: 'Warm pad with gentle tremolo',
    category: 'pad',
    config: {
      oscillator: { type: 'sine' },
      harmonicity: 2,
      envelope: { attack: 600, decay: 1500, sustain: 70, release: 1800 },
      modulationEnvelope: { attack: 800, decay: 1000, sustain: 50, release: 1200 },
    },
  },
  {
    id: 'am-bright-lead',
    name: 'AM Lead',
    description: 'Bright amplitude-modulated lead',
    category: 'lead',
    config: {
      oscillator: { type: 'sawtooth' },
      harmonicity: 3,
      envelope: { attack: 10, decay: 300, sustain: 60, release: 200 },
      modulationEnvelope: { attack: 5, decay: 200, sustain: 80, release: 150 },
    },
  },
  {
    id: 'am-ring-mod',
    name: 'Ring Mod',
    description: 'Inharmonic ring modulation tones',
    category: 'fx',
    config: {
      oscillator: { type: 'square' },
      harmonicity: 1.414,
      envelope: { attack: 5, decay: 400, sustain: 30, release: 300 },
      modulationEnvelope: { attack: 1, decay: 300, sustain: 70, release: 200 },
    },
  },
  {
    id: 'am-warm-keys',
    name: 'Warm Keys',
    description: 'Soft AM electric piano feel',
    category: 'key',
    config: {
      oscillator: { type: 'triangle' },
      harmonicity: 2,
      envelope: { attack: 10, decay: 800, sustain: 30, release: 600 },
      modulationEnvelope: { attack: 10, decay: 500, sustain: 20, release: 400 },
    },
  },
  {
    id: 'am-shimmer-pad',
    name: 'Shimmer Pad',
    description: 'Evolving shimmering texture',
    category: 'pad',
    config: {
      oscillator: { type: 'sine' },
      harmonicity: 4,
      envelope: { attack: 1000, decay: 2000, sustain: 50, release: 2500 },
      modulationEnvelope: { attack: 1500, decay: 2500, sustain: 30, release: 2000 },
    },
  },
  {
    id: 'am-staccato',
    name: 'AM Staccato',
    description: 'Tight choppy rhythmic sound',
    category: 'lead',
    config: {
      oscillator: { type: 'square' },
      harmonicity: 1,
      envelope: { attack: 1, decay: 100, sustain: 0, release: 50 },
      modulationEnvelope: { attack: 1, decay: 80, sustain: 0, release: 30 },
    },
  },
  {
    id: 'am-glass-bell',
    name: 'Glass Bell',
    description: 'Delicate bell-like AM tone',
    category: 'key',
    config: {
      oscillator: { type: 'sine' },
      harmonicity: 5.07,
      envelope: { attack: 1, decay: 1800, sustain: 0, release: 1200 },
      modulationEnvelope: { attack: 1, decay: 1000, sustain: 0, release: 800 },
    },
  },
  {
    id: 'am-thick-lead',
    name: 'Thick Lead',
    description: 'Full-bodied harmonically rich lead',
    category: 'lead',
    config: {
      oscillator: { type: 'sawtooth' },
      harmonicity: 1,
      envelope: { attack: 10, decay: 200, sustain: 80, release: 150 },
      modulationEnvelope: { attack: 10, decay: 150, sustain: 90, release: 100 },
    },
  },
];
