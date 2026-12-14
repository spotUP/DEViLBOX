/**
 * SID-HOLD-KEY-MESS: the SID engine owns GT Ultra instruments. A store edit must reach the engine in place (no synth rebuild that cancels held jam notes), and an
 * ADSR knob must keep the other nibble of its AD/SR byte.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const calls = vi.hoisted(() => ({ engine: [] as Array<[string, ...number[]]>, invalidated: [] as number[] }));

vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({
    invalidateInstrument: (id: number) => { calls.invalidated.push(id); },
    setInstrumentVolume: () => {},
    ensureInstrumentReady: () => {},
  }),
}));

vi.mock('tone', async (importOriginal) => ({
  ...(await importOriginal<typeof import('tone')>()),
  getContext: () => ({ rawContext: { createGain: () => ({ gain: { value: 0 }, connect: () => {}, disconnect: () => {} }) } }),
}));

import { useGTUltraStore } from '@stores/useGTUltraStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { GTUltraSynth, withNibble } from '../GTUltraSynth';
import type { GTUltraEngine } from '../GTUltraEngine';
import type { InstrumentConfig } from '@/types/instrument';

const rec = (name: string) => (...a: number[]) => { calls.engine.push([name, ...a]); };
const fakeEngine = {
  setInstrumentAD: rec('ad'), setInstrumentSR: rec('sr'), setInstrumentFirstwave: rec('firstwave'),
  setInstrumentVibdelay: rec('vibdelay'), setInstrumentGatetimer: rec('gatetimer'), setInstrumentTablePtr: rec('ptr'),
  pushInstrument: rec('pushInstrument'),
} as unknown as GTUltraEngine;

beforeEach(() => {
  calls.engine.length = 0;
  calls.invalidated.length = 0;
  useGTUltraStore.setState({ engine: fakeEngine });
});

describe('GT Ultra instrument survives a held key', () => {
  it('(c) an ADSR knob keeps the other nibble of the byte', () => {
    expect(withNibble(0x5A, 4, 1)).toBe(0xFA);
    expect(withNibble(0x5A, 0, 0)).toBe(0x50);
    const data = [...useGTUltraStore.getState().instrumentData];
    data[3] = { ...data[3], ad: 0x29, sr: 0x8C };
    useGTUltraStore.setState({ instrumentData: data });
    const synth = new GTUltraSynth();
    synth.setInstrumentIndex(3);
    synth.set('attack', 1);
    synth.set('decay', 0);
    synth.set('release', 1);
    expect(calls.engine).toEqual([['ad', 3, 0xF9], ['ad', 3, 0xF0], ['sr', 3, 0x8F]]);
  });

  it('(b) a gtUltra store edit goes to the engine in place, changed fields only, no rebuild', () => {
    const cfg = { ad: 0x11, sr: 0x22, firstwave: 0x41, vibdelay: 0, gatetimer: 2, name: 'x', wavePtr: 1, pulsePtr: 2, filterPtr: 3, speedPtr: 4 };
    useInstrumentStore.getState().addInstrument({ id: 7, name: 'x', type: 'synth', synthType: 'GTUltraSynth', volume: 0, pan: 0, effects: [], gtUltra: cfg } as InstrumentConfig);
    calls.engine.length = 0;
    useInstrumentStore.getState().updateInstrument(7, { gtUltra: { ...cfg, ad: 0x99 } });
    expect(calls.engine).toEqual([['ad', 7, 0x99]]);
    expect(calls.invalidated).toEqual([]);
  });

});
