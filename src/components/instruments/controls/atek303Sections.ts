import type { Atek303Group } from '../curves/atek303Curves';

/** The module's voice, envelope and analog-option pages plus the four effects of fx.c; every param sits in exactly one */
export const ATEK303_SECTIONS: { title: string; group: Atek303Group; keys: string[] }[] = [
  { title: 'Oscillator and Filter', group: 'voice', keys: ['wave', 'tuning', 'cutoff', 'resonance', 'pulseWidth', 'filterDrive'] },
  { title: 'Envelope, Accent and Slide', group: 'envelope', keys: ['envMod', 'decay', 'accent', 'slideTime', 'autoLegato'] },
  { title: 'Analog Options', group: 'analog', keys: ['otaSaturation', 'outputSaturation', 'squareDroop', 'sawReset', 'sawDroop', 'drift', 'unit'] },
  { title: 'Drive', group: 'drive', keys: ['driveType', 'drive', 'driveTone', 'driveLevel'] },
  { title: 'Modulation', group: 'modulation', keys: ['modType', 'modRate', 'modDepth', 'modMix'] },
  { title: 'Delay', group: 'delay', keys: ['delayTime', 'delayFeedback', 'delayTone', 'delayMix'] },
  { title: 'Reverb', group: 'reverb', keys: ['reverbDecay', 'reverbDamp', 'reverbPreDelay', 'reverbMix'] },
];

export const ATEK303_CREDIT = 'ATEK303 by Javier (Animatek), fm1-dock open firmware (GPL-3.0); filter after Open303 by Robin Schmidt (MIT)';
