/** A new WaveSabre instrument starts at 0 dB for its quiet engine. Switched to another synth it kept 0 dB, 12 dB too loud. */
import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_INSTRUMENT_VOLUME_DB } from '@engine/factories/volumeNormalization';
import { WAVESABRE_START_VOLUME_DB } from '@typedefs/wavesabreInstrument';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';
import { useInstrumentStore } from '../useInstrumentStore';

/** A type with no factory preset: a preset brings its own volume on every switch. */
const PLAIN: SynthType = 'TunefishSynth';
let id = 0;
const edit = (updates: Partial<InstrumentConfig>) => useInstrumentStore.getState().updateInstrument(id, updates);
const pick = (key: string) => edit({ synthType: key as SynthType });
const volume = () => useInstrumentStore.getState().instruments.find((inst) => inst.id === id)?.volume;

beforeEach(() => {
  id = useInstrumentStore.getState().createInstrument({ name: 'x', type: 'synth', synthType: PLAIN });
  pick('WaveSabreFalcon');
});

describe('the volume of a WaveSabre instrument switched to another synth', () => {
  it('goes back to the volume of every new instrument, and up again on return', () => {
    expect(volume()).toBe(WAVESABRE_START_VOLUME_DB);
    pick(PLAIN);
    expect(volume()).toBe(DEFAULT_INSTRUMENT_VOLUME_DB);
    pick('WaveSabreFalcon');
    expect(volume()).toBe(WAVESABRE_START_VOLUME_DB);
  });

  it('is kept when the user set it', () => {
    edit({ volume: -5 });
    pick(PLAIN);
    expect(volume()).toBe(-5);
    pick('WaveSabreFalcon');
    expect(volume()).toBe(-5);
  });

  it('is the one the switch itself brings', () => {
    edit({ synthType: PLAIN, volume: 0 });
    expect(volume()).toBe(0);
  });

  it('stays up between the two quiet engines and drops for the sampler', () => {
    pick('WaveSabreSlaughter');
    expect(volume()).toBe(WAVESABRE_START_VOLUME_DB);
    pick('WaveSabreAdultery');
    expect(volume()).toBe(DEFAULT_INSTRUMENT_VOLUME_DB);
  });
});
