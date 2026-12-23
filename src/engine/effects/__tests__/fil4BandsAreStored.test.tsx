/**
 * The bands of a Fil4 EQ belong to the effect's stored parameters.
 *
 * They lived on the audio node only: the factory made every node flat, a
 * parameter change had no route to the node and the editor never wrote the
 * store. A chain rebuild, a saved and reopened song and a new instrument copy
 * all came out flat.
 */
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import type { EffectConfig } from '@typedefs/instrument';
import type { Fil4EqEffect } from '../Fil4EqEffect';
import { installRealWebAudio } from '@/test/audio/realWebAudio';

const live = vi.hoisted(() => ({ nodes: [] as unknown[] }));
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({ getEffectNodes: () => live.nodes }) }));
vi.mock('@components/effects/Fil4EqPanel', () => ({ Fil4EqPanel: () => null }));

const fil4 = (parameters: EffectConfig['parameters']): EffectConfig =>
  ({ id: 'eq', category: 'wasm', type: 'Fil4EQ', enabled: true, wet: 100, parameters });

let make: (parameters: EffectConfig['parameters']) => Promise<Fil4EqEffect>;
let applyDiff: typeof import('@/engine/tone/EffectParameterEngine').applyEffectParametersDiff;

beforeAll(async () => {
  installRealWebAudio();
  vi.spyOn(console, 'warn').mockImplementation(() => {}); // no worklet file is served here
  vi.stubGlobal('fetch', async () => { throw new Error('offline'); });
  const Tone = await import('tone');
  Tone.setContext(new Tone.OfflineContext(2, 0.1, 44100));
  const { createEffect } = await import('@/engine/factories/EffectFactory');
  applyDiff = (await import('@/engine/tone/EffectParameterEngine')).applyEffectParametersDiff;
  make = async (parameters) => {
    const node = await createEffect(fil4(parameters));
    return ((node as unknown as { _innerEffect?: unknown })._innerEffect ?? node) as Fil4EqEffect;
  };
}, 120_000);

afterEach(cleanup);

/** Mount the editor on `nodes`, run `edit`, and return every store write. */
async function writesOf(nodes: Fil4EqEffect[], edit: () => void): Promise<Record<string, number | string>[]> {
  const { Fil4EqEditor } = await import('@components/effects/editors/Fil4EqEditor');
  live.nodes = nodes;
  const writes: Record<string, number | string>[] = [];
  render(<Fil4EqEditor effect={fil4({})} onUpdateParameter={() => {}} onUpdateWet={() => {}} onUpdateParameters={(p) => writes.push(p)} />);
  edit();
  await Promise.resolve();
  return writes;
}

describe('Fil4 EQ bands are stored in the effect', () => {
  it('writes a preset once, and a node made from what was written has the same bands', async () => {
    const eq = await make({});
    const writes = await writesOf([eq], () => {
      eq.setHP(true, 45, 0.9);
      eq.setHighShelf(true, 6000, -4, 0.8);
      eq.setBand(2, true, 1500, 0.5, 6);
      eq.setMasterGain(0.8);
    });
    expect(writes).toHaveLength(1);
    const saved = JSON.parse(JSON.stringify(writes[0]));
    const reopened = await make(saved);
    expect(reopened.getParams()).toEqual(eq.getParams());
    expect(reopened.getParams().p[2]).toEqual({ enabled: true, freq: 1500, bw: 0.5, gain: 6 });
  });

  it('gives a changed band to a playing node and leaves the others', async () => {
    const [a, b] = [await make({}), await make({})];
    a.setBand(0, true, 300, 1, 3);
    const [stored] = await writesOf([a], () => a.setBand(1, true, 700, 2, -5));
    applyDiff(b, 'Fil4EQ', stored);
    expect(b.getParams()).toEqual(a.getParams());
  });

  it('does not write back what the store gave it', async () => {
    const [a, b] = [await make({}), await make({})];
    const [stored] = await writesOf([a], () => a.setLP(true, 9000, 1));
    cleanup();
    expect(stored).toBeDefined();
    expect(await writesOf([b], () => applyDiff(b, 'Fil4EQ', stored))).toEqual([]);
    expect(b.getParams().lp).toEqual({ enabled: true, freq: 9000, q: 1 });
  });

  it('opens an old song without bands flat, and ignores values that are not numbers', async () => {
    const flat = (await make({})).getParams();
    expect(flat.p.every((x) => !x.enabled && x.gain === 0)).toBe(true);
    expect((await make({ p1Gain: 'loud', masterGain: NaN, other: 3 })).getParams()).toEqual(flat);
  });

  it('reaches the playing master EQ when a chain with the same effect ids is loaded', async () => {
    const { useAudioStore } = await import('@stores/useAudioStore');
    const eq = await make({});
    const [stored] = await writesOf([eq], () => eq.setBand(0, true, 300, 1, 3));
    const sent: EffectConfig[] = [];
    useAudioStore.setState({
      masterEffects: [fil4(stored ?? {})],
      toneEngineInstance: { updateMasterEffectParams: (_id: string, c: EffectConfig) => sent.push(c) } as never,
    });
    // An old song, saved before bands were stored: the edited node must go flat.
    useAudioStore.getState().setMasterEffects([fil4({})]);
    expect(sent).toHaveLength(1);
    applyDiff(eq, 'Fil4EQ', sent[0].parameters);
    expect(eq.getParams().p[0]).toEqual({ enabled: false, freq: 200, bw: 1, gain: 0 });
    useAudioStore.setState({ masterEffects: [], toneEngineInstance: null });
  });
});
