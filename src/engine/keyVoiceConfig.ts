/**
 * The config a key plays. A SynTracker synth slot stays a Sampler in the store (its start wave is what the list, the
 * sample exports and the typing octave read), but a key on it must run the player's envelope, filter and morph, so the
 * engine builds the format's key voice from the same record.
 */
import type { InstrumentConfig } from '@typedefs/instrument';

export const keyVoiceConfig = (config: InstrumentConfig): InstrumentConfig =>
  config.synthType === 'Sampler' && config.synTracker ? { ...config, synthType: 'SynTrackerSynth' } : config;
