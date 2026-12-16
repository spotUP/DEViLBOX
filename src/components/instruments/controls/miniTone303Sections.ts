import type { MiniTone303Group } from '../curves/miniTone303Curves';

/** The firmware's own pages (VCO VCF, ENV OUT) plus the voice host's amp page; every param sits in exactly one */
export const MINITONE303_SECTIONS: { title: string; group: MiniTone303Group; keys: string[] }[] = [
  { title: 'Oscillator and Filter', group: 'vcoVcf', keys: ['wave', 'cutoff', 'resonance', 'envMod', 'pulseWidth'] },
  { title: 'Envelope and Output', group: 'envOut', keys: ['decay', 'accent', 'drive'] },
  { title: 'Amplifier and Slide', group: 'amp', keys: ['attack', 'ampDecay', 'sustain', 'release', 'glide', 'legato'] },
];

export const MINITONE303_CREDIT = 'TB-303 engine by Stephane Schmitz, Mini-Tone open firmware (GPL-3.0)';
