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
import { gridNoteOfName } from './keyboardPeriod';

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

/**
 * The sample a note plays on an instrument with several samples (XM, IT): the key map names it. The config itself holds
 * the first sample; the others wait in metadata.multiSamples. `mappedSample` marks the result, so the engine keeps one
 * voice per sample (sharedKeyChannel). The result has no sample list, so mapping it again (a retry) changes nothing.
 */
export const mappedSampleConfig = (config: InstrumentConfig, note: string): InstrumentConfig => {
  const meta = config.metadata;
  if (config.synthType !== 'Sampler' || !meta?.sampleMap || !meta.multiSamples) return config;
  const index = meta.sampleMap[gridNoteOfName(note) - 1] ?? 0;
  const entry = index > 0 ? meta.multiSamples[index] : undefined;
  if (!entry) return config;
  return {
    ...config,
    sample: entry.sample,
    pan: entry.panning === undefined ? config.pan : ((entry.panning - 128) / 127) * 100,
    parameters: { ...config.parameters, sampleUrl: entry.sample.url },
    metadata: {
      ...meta,
      multiSamples: undefined,
      sampleMap: undefined,
      mappedSample: index,
      modPlayback: meta.modPlayback && {
        ...meta.modPlayback, finetune: entry.finetune, relativeNote: entry.relativeNote, defaultVolume: entry.defaultVolume,
      },
    },
  };
};

/** The channel half of a shared instrument's key: -1, or a number of its own (above every real channel) for a mapped sample. */
export const sharedKeyChannel = (config: InstrumentConfig): number => {
  const mapped = config.metadata?.mappedSample;
  return mapped ? MAPPED_SAMPLE_CHANNEL + mapped : -1;
};
const MAPPED_SAMPLE_CHANNEL = 0xfe00;

/** True when the key belongs to a mapped sample's own voice, not to the instrument's first sample. */
export const isMappedSampleKey = (key: number): boolean => (key & 0xff00) === MAPPED_SAMPLE_CHANNEL;
