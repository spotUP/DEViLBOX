/**
 * A Surge XT .fxp import is carried by the instrument (config.parameters.surgePatch): it is saved to the user presets,
 * survives a JSON save/load, and the synth the registry builds from the restored config sends the Surge WASM the file's
 * own bytes through 'loadPatch' (SurgeWASM.cpp strips the VST2 header). Audio context and worklet are stubs; the
 * sentinel is the command message the worklet would receive. Fixture: a vendored factory patch (skips without the submodule).
 */
import { describe, it, expect, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const makeGain = () => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() });
vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ createGain: makeGain, sampleRate: 48000 }),
  noteToMidi: (n: number) => n,
}));

type Message = { type: string; commandType?: string; data?: number[] };
const sent: Message[] = [];
vi.mock('@engine/vstbridge/vstbridge-loader', () => ({
  ensureVSTBridgeLoaded: async () => ({ wasmBinary: new ArrayBuffer(0), jsCode: '' }),
  createVSTBridgeNode: () => {
    const listeners = new Set<(e: { data: unknown }) => void>();
    const port = {
      onmessage: null as ((e: { data: unknown }) => void) | null,
      addEventListener: (_: string, fn: (e: { data: unknown }) => void) => listeners.add(fn),
      removeEventListener: (_: string, fn: (e: { data: unknown }) => void) => listeners.delete(fn),
      postMessage: (m: Message) => {
        sent.push(m);
        if (m.type === 'getParams') queueMicrotask(() => port.onmessage?.({ data: { type: 'params', params: [] } }));
        if (m.type === 'command') queueMicrotask(() => listeners.forEach((fn) => fn({ data: { type: 'commandResult', commandType: m.commandType, handled: true } })));
      },
    };
    return { workletNode: { port, disconnect: () => {} }, readyPromise: Promise.resolve() };
  },
}));

import { importPresetFiles, presetFormatFor } from '../index';
import { SynthRegistry } from '@engine/registry/SynthRegistry';
import '@engine/registry/sdk/vstbridge';
import type { VSTBridgeSynth } from '@engine/vstbridge/VSTBridgeSynth';
import { usePresetStore } from '@stores/usePresetStore';
import type { InstrumentConfig } from '@typedefs/instrument';

const FXP = resolve(__dirname, '../../../../third-party/surge-xt/resources/data/patches_factory/Basses/FM Bass 1.fxp');

describe.skipIf(!existsSync(FXP))('Surge .fxp import is saved with the instrument', () => {
  const fileBytes = existsSync(FXP) ? new Uint8Array(readFileSync(FXP)) : new Uint8Array();

  it('a factory patch is saved as a user preset, comes back from a saved song and reaches the engine unchanged', async () => {
    usePresetStore.setState({ userPresets: [] });
    const result = await importPresetFiles([new File([fileBytes], 'FM Bass 1.fxp')]);
    expect(result.errors).toEqual([]);
    expect(result.presets[0].name).toBe('FM Bass 1');
    expect(result.savedIds).toHaveLength(1);
    const saved = usePresetStore.getState().userPresets.find((p) => p.id === result.savedIds[0]);
    expect(saved?.synthType).toBe('Surge');

    const restored = JSON.parse(JSON.stringify({ id: 1, ...result.presets[0].config })) as InstrumentConfig;
    const synth = SynthRegistry.get('Surge')!.create(restored) as unknown as VSTBridgeSynth;
    await synth.ensureInitialized();
    const load = sent.find((m) => m.type === 'command' && m.commandType === 'loadPatch');
    expect(load, 'the restored synth loads the patch').toBeDefined();
    expect(load!.data).toEqual(Array.from(fileBytes));
  });

  it('an .fxp of another plugin is not taken for a Surge patch', () => {
    const other = fileBytes.slice();
    other.set([0x5a, 0x5a, 0x5a, 0x5a], 16); // plugin id 'ZZZZ', no importer claims it
    expect(presetFormatFor(other, 'x.fxp')).toBeUndefined();
  });
});
