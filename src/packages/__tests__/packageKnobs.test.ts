/** Every parameter of every packaged synth has a lane and a MIDI route onto its own row, and moves nothing on another synth. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => undefined });
  return { getToneEngine: () => engine };
});
vi.stubGlobal('requestAnimationFrame', (run: () => void) => { queueMicrotask(run); return 1; });

import { SYNTH_PACKAGES } from '..';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { routeParameterToEngine } from '@/midi/performance/parameterRouter';
import { getNKSParametersForSynth } from '@/midi/performance/synthParameterMaps';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

const settle = () => new Promise((r) => setTimeout(r, 0));
const load = (synthType: SynthType) => useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Test', synthType, effects: [], volume: -12, pan: 0 } as unknown as InstrumentConfig], currentInstrumentId: 1 });
const stored = (configKey: string) => (useInstrumentStore.getState().instruments[0] as unknown as Record<string, { params: number[] } | undefined>)[configKey];

describe.each(SYNTH_PACKAGES.map((p) => [p.id, p] as const))('%s', (id, { configKey, params }) => {
  beforeEach(() => load(id));

  it('has a lane and a route for every parameter', async () => {
    const lanes = getNKSParametersForSynth(id).filter((p) => p.isAutomatable).map((p) => p.id);
    for (const [row, p] of params.entries()) {
      expect(lanes).toContain(`${configKey}.${p.key}`);
      for (const [turn, value] of [[1, p.max], [0, p.min]]) {
        routeParameterToEngine(`${configKey}.${p.key}`, turn, 1);
        await settle();
        expect(stored(configKey)?.params[row], p.key).toBe(value);
      }
    }
  });

  it('moves nothing on another synth, though a parameter there has the same name', async () => {
    load('Chordism');
    for (const p of [...params.map((q) => q.key), 'resonance', 'chord_spread']) routeParameterToEngine(`${configKey}.${p}`, 1, 1);
    await settle();
    expect(stored(configKey)).toBeUndefined();
  });
});
