/**
 * How loud a key plays the data of a sample instrument, split into the part its volume control moves and the rest.
 * The engine has two ways: a Tone.Sampler stands at the instrument's volume plus the Sampler offset; a Tone.Player
 * (period-played and looped samples) gets the key's velocity and how far the volume was moved from the loaded one
 * (setSampleNote), without the offset.
 */
import type { InstrumentConfig } from '@typedefs/instrument';
import { instrumentOffsetDb } from '../factories/volumeNormalization';
import { keyboardVelocity } from '../keyboardPeriod';
import { sampleLoops, volumeTrimDb } from './samplePlayerLoop';

type SampleInstrument = Pick<InstrumentConfig, 'synthType' | 'volume' | 'sample' | 'metadata'>;

const gainOf = (db: number): number => Math.pow(10, db / 20);

export interface SampleKeyLevel {
  /** Linear gain of the volume control. */
  volume: number;
  /** Linear gain over the sample data with the volume control taken out. */
  base: number;
  /** The volume (dB) at which the volume control gives `gain`. */
  volumeFor: (gain: number) => number;
}

/** `amigaPeriodSong`: ToneEngine.amigaPeriodSong, where a key is as loud as the sample's default volume. */
export function sampleKeyLevel(inst: SampleInstrument, amigaPeriodSong: boolean): SampleKeyLevel {
  const period = inst.metadata?.modPlayback;
  if (inst.synthType === 'Player' || period?.usePeriodPlayback || sampleLoops(inst.sample)) {
    const loaded = inst.metadata?.loadedVolume;
    return {
      volume: gainOf(volumeTrimDb(inst.volume, loaded)),
      base: keyboardVelocity(period, 1, amigaPeriodSong),
      volumeFor: (gain) => (loaded ?? inst.volume) + 20 * Math.log10(gain),
    };
  }
  return { volume: gainOf(inst.volume), base: gainOf(instrumentOffsetDb('Sampler')), volumeFor: (gain) => 20 * Math.log10(gain) };
}
