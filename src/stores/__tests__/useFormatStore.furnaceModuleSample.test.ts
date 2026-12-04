// A module sample edit pushes the whole sample list to the Furnace engine. That list must be plain
// data: a copy taken inside the immer producer held revoked draft proxies, and the next chip sample
// upload (a user instrument's synth init) threw "Cannot perform 'get' on a proxy that has been revoked".
import { describe, it, expect, vi } from 'vitest';

const replaceModuleSamples = vi.fn();
vi.mock('@engine/furnace-dispatch/FurnaceDispatchEngine', () => ({
  FurnaceDispatchEngine: { hasInstance: () => true, getInstance: () => ({ replaceModuleSamples }) },
}));
vi.mock('@lib/import/wasm/FurnaceFileOps', () => ({ setFurSampleWasm: vi.fn() }));

import { useFormatStore } from '@/stores/useFormatStore';
import type { FurnaceModuleSample } from '@typedefs';

const sample = (name: string) => ({ name, rate: 18500, data: new Int16Array(4) }) as unknown as FurnaceModuleSample;

describe('setFurnaceModuleSample', () => {
  it('gives the engine a sample list it can still read after the store update', async () => {
    useFormatStore.setState({ furnaceSamples: [sample('a'), sample('b'), sample('c')] });
    useFormatStore.getState().setFurnaceModuleSample(0, sample('edited'));
    await vi.waitFor(() => expect(replaceModuleSamples).toHaveBeenCalled());
    const list = replaceModuleSamples.mock.calls[0][0] as FurnaceModuleSample[];
    expect(list.map((s) => s.name)).toEqual(['edited', 'b', 'c']);
  });
});
