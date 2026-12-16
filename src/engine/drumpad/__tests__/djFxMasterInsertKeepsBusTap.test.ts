/**
 * DJFX-DISCONNECT: the filter / bitcrush / overdrive / stutter pads re-route the master node
 * (Tone.Destination's GainNode) through an insert. They used to call masterNode.disconnect() with no
 * argument, which also cut the AudioDataBus analyser taps on that node, so get_audio_level and the
 * VJ visualizers read 0 until reload. Only the speaker connection may be cut and restored.
 */
import '@/engine/dj/DJEngine'; // the mock first, alone: it must be registered before the store/engine import cycle starts
import { describe, it, expect, vi, afterEach } from 'vitest';

interface FakeNode { name: string; outs: Set<FakeNode>; connect(n: FakeNode): FakeNode; disconnect(n?: FakeNode): void }

const fake = vi.hoisted(() => {
  const node = (name: string): FakeNode & Record<string, unknown> => {
    const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} });
    const n: FakeNode & Record<string, unknown> = {
      name,
      outs: new Set<FakeNode>(),
      gain: param(), frequency: param(), Q: param(),
      connect(t: FakeNode) { n.outs.add(t); return t; },
      disconnect(t?: FakeNode) {
        if (t === undefined) { n.outs.clear(); return; }
        if (!n.outs.delete(t)) throw new DOMException('not connected', 'InvalidAccessError');
      },
    };
    return n;
  };
  const destination = node('speakers');
  const master = node('master');
  const busTap = node('busTap');
  const ctx = {
    currentTime: 0, sampleRate: 48000, destination,
    createGain: () => node('gain'),
    createBiquadFilter: () => node('filter'),
    createWaveShaper: () => node('shaper'),
  };
  return { destination, master, busTap, ctx };
});

vi.mock('tone', async (orig) => {
  const actual = await orig<typeof import('tone')>();
  return {
    ...actual,
    now: () => 0,
    getContext: () => ({ rawContext: fake.ctx, state: 'running' }),
    getDestination: () => ({ output: { _gainNode: fake.master } }),
  };
});
vi.mock('@/engine/dj/DJEngine', () => ({
  getDJEngine: () => ({ getDeck: () => ({ id: 'A' }), mixer: { samplerInput: null } }),
  getDJEngineIfActive: () => null,
}));

import { DJ_FX_ACTIONS, fireDjFx, releaseDjFx, type DjFxActionId } from '@/engine/drumpad/DjFxActions';

function idOf(name: string): DjFxActionId {
  const a = DJ_FX_ACTIONS.find(x => x.name === name);
  if (!a) throw new Error(`no pad named ${name}`);
  return a.id;
}

function resetGraph(): void {
  fake.master.outs.clear();
  fake.master.connect(fake.destination);
  fake.master.connect(fake.busTap); // AudioDataBus analyser on the same GainNode
}

describe('DJ FX master inserts keep the AudioDataBus tap', () => {
  afterEach(() => { vi.useRealTimers(); });

  for (const name of ['LP Sweep', 'Bitcrush']) {
    it(`${name}: tap survives engage and release; speakers restored`, () => {
      vi.useFakeTimers();
      resetGraph();
      const id = idOf(name);
      expect(fireDjFx(id, { source: 'mcp' })).toBe(true);
      expect(fake.master.outs.has(fake.busTap)).toBe(true);
      expect(fake.master.outs.has(fake.destination)).toBe(false);
      expect(fake.master.outs.size).toBe(2); // tap + the insert

      releaseDjFx(id, { source: 'mcp' });
      vi.runAllTimers(); // the filter sweeps back before it unhooks
      expect([...fake.master.outs].map(n => n.name).sort()).toEqual(['busTap', 'speakers']);
    });
  }

  it('two stacked inserts: releasing the newest goes back to the older one, then to the speakers', () => {
    vi.useFakeTimers();
    resetGraph();
    fireDjFx(idOf('Bitcrush'), { source: 'mcp' });
    fireDjFx(idOf('Overdrive'), { source: 'mcp' });
    releaseDjFx(idOf('Overdrive'), { source: 'mcp' });
    expect([...fake.master.outs].map(n => n.name).sort()).toEqual(['busTap', 'shaper']);
    releaseDjFx(idOf('Bitcrush'), { source: 'mcp' });
    expect([...fake.master.outs].map(n => n.name).sort()).toEqual(['busTap', 'speakers']);
  });
});
