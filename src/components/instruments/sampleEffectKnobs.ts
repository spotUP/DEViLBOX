/** The knobs of the sample editor's effect dialogs. */
import { BAND_PASS_OFF, type ConvolutionOptions, type DelayOptions, type ReverbOptions } from '@lib/audio/tailEffects';
import type { EffectKnob } from './SampleEffectDialog';

const percent = (v: number) => `${Math.round(v)}%`;
const ms = (v: number) => `${Math.round(v)} ms`;
const mix = (defaultValue: number): EffectKnob => ({ label: 'Dry / Wet', min: 0, max: 100, defaultValue, format: percent, title: '0% is the sample alone, 100% is the effect alone' });

export const REVERB_KNOBS: Record<keyof ReverbOptions, EffectKnob> = {
  mix: mix(30),
  decayMs: { label: 'Decay', min: 50, max: 8000, defaultValue: 1200, format: ms, title: 'Time the reverb takes to die away', logarithmic: true },
};

export const CONVOLUTION_KNOBS: Record<keyof ConvolutionOptions, EffectKnob> = {
  mix: mix(50),
  length: { label: 'Impulse Length', min: 1, max: 100, defaultValue: 100, format: percent, title: 'How much of the impulse sample is used, from its start (10 seconds at most)' },
};

export const DELAY_KNOBS: Record<keyof DelayOptions, EffectKnob> = {
  mix: mix(35),
  delayMs: { label: 'Delay', min: 1, max: 1000, defaultValue: 180, format: ms, title: 'Time between echoes', logarithmic: true },
  echoes: { label: 'Echoes', min: 1, max: 16, defaultValue: 5, format: (v) => `${Math.round(v)}`, title: 'Number of echoes' },
  feedback: { label: 'Feedback', min: 0, max: 100, defaultValue: 60, format: percent, title: 'Level of each echo against the one before' },
  detune: { label: 'Detune', min: 0, max: 100, defaultValue: 0, format: (v) => `${Math.round(v)} cents`, title: 'Slow pitch swing of the echoes, every second echo the other way' },
  bandPassHz: { label: 'Band Pass', min: BAND_PASS_OFF, max: 12000, defaultValue: BAND_PASS_OFF, format: (v) => (Math.round(v) <= BAND_PASS_OFF ? 'Off' : `${Math.round(v)} Hz`), title: 'Centre of the band-pass filter on the echoes; fully left is off', logarithmic: true },
  saturation: { label: 'Saturation', min: 0, max: 100, defaultValue: 0, format: percent, title: 'Tape-like drive on the echoes' },
};
