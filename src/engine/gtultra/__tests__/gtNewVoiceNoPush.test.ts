/**
 * SID-HOLD-KEY-MESS (a): the SID engine owns GT Ultra instruments. A new keyboard voice built by
 * InstrumentFactory must not push the store copy over the engine instrument (stale store copies
 * overwrote the engine's AD/SR/table pointers on every new voice).
 */
import { describe, it, expect, vi } from 'vitest';
import type { InstrumentConfig } from '@/types/instrument';
import { InstrumentFactory } from '@/engine/InstrumentFactory';
import { GTUltraSynth } from '../GTUltraSynth';
import { useGTUltraStore } from '@stores/useGTUltraStore';
import type { GTUltraEngine } from '../GTUltraEngine';

vi.mock('tone', async (importOriginal) => ({
  ...(await importOriginal<typeof import('tone')>()),
  getContext: () => ({ rawContext: { createGain: () => ({ gain: { value: 0 }, connect: () => {}, disconnect: () => {} }) } }),
}));
vi.mock('@/stores/useFormatStore', () => ({ useFormatStore: { getState: () => ({}) } }));
vi.mock('@/stores/useInstrumentStore', () => ({ useInstrumentStore: { getState: () => ({ instruments: [] }) } }));

describe('GT Ultra new voice', () => {
  it('(a) a new keyboard voice does not push the store copy over the engine instrument', () => {
    const calls: string[] = [];
    const engine = new Proxy({}, { get: (_t, k) => (...a: unknown[]) => { calls.push(`${String(k)}(${a.join(',')})`); } });
    useGTUltraStore.setState({ engine: engine as unknown as GTUltraEngine });
    const cfg = { ad: 0x11, sr: 0x22, firstwave: 0x41, vibdelay: 0, gatetimer: 2, name: 'x', wavePtr: 1, pulsePtr: 2, filterPtr: 3, speedPtr: 4 };
    const synth = InstrumentFactory.createInstrument({ id: 5, name: 'x', type: 'synth', synthType: 'GTUltraSynth', volume: 0, pan: 0, effects: [], gtUltra: cfg } as InstrumentConfig);
    expect(synth).toBeInstanceOf(GTUltraSynth);
    expect(calls.filter((c) => /^(setInstrument|pushInstrument)/.test(c))).toEqual([]);
  });
});
