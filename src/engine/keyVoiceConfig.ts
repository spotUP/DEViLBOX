/**
 * The config a key plays. A SynTracker synth slot stays a Sampler in the store (its start wave is what the list, the
 * sample exports and the typing octave read), but a key on it must run the player's envelope, filter and morph, so the
 * engine builds the format's key voice from the same record. An AProSys instrument is the same case: its envelopes run
 * over a plain sample too, and a silent one (type Synth) can be given a sound in the editor.
 * A MaxTrax instrument is a Sampler of its first octave; the key plays the song's bank, so only while that song is open and
 * not for a copy under another number. The player applies the volume and tuning of the bank: modPlayback would add them again.
 */
import type { InstrumentConfig } from '@typedefs/instrument';
import { getFormatStoreRefOrNull } from '@/stores/storeAccess';

const maxTraxSongOpen = (): boolean => {
  const store = getFormatStoreRefOrNull()?.getState() as { maxTraxData?: unknown; maxTraxFileData?: unknown } | undefined;
  return !!(store?.maxTraxData ?? store?.maxTraxFileData);
};

export const keyVoiceConfig = (config: InstrumentConfig): InstrumentConfig => {
  if (config.synthType === 'Sampler' && config.synTracker) return { ...config, synthType: 'SynTrackerSynth' };
  if (['Sampler', 'Synth', 'UADEEditableSynth'].includes(config.synthType) && config.aProSys) return { ...config, synthType: 'AProSysSynth' };
  if (config.synthType === 'Sampler' && config.metadata?.maxTraxInstrument === config.id && maxTraxSongOpen()) {
    return { ...config, synthType: 'MaxTraxSynth', metadata: { ...config.metadata, modPlayback: undefined } };
  }
  return config;
};
