/**
 * A Vital .vital import is carried by the instrument (config.parameters.vitalPatch, the JSON text): it is saved to the
 * user presets, survives a JSON save/load, and the synth the registry builds from the restored config sends the Vital
 * WASM the file through 'loadPreset' (VitalWASM.cpp loadPresetJson). Audio context and worklet are stubs; the sentinel
 * is the command message the worklet would receive.
 * Fixture: "Low-mid Simplicity" by Abstraction Mage (CC0 1.0), copied from public/data/presets/vital/abstractionmage.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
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

const FILE = resolve(__dirname, '../../import/__tests__/fixtures/vital/Low-mid Simplicity.vital');

describe('Vital .vital import is saved with the instrument', () => {
  const fileBytes = new Uint8Array(readFileSync(FILE));

  it('a real preset is saved as a user preset, comes back from a saved song and reaches the engine unchanged', async () => {
    usePresetStore.setState({ userPresets: [] });
    expect(presetFormatFor(fileBytes, 'Low-mid Simplicity.vital')?.id).toBe('vital-preset');
    const result = await importPresetFiles([new File([fileBytes], 'Low-mid Simplicity.vital')]);
    expect(result.errors).toEqual([]);
    expect(result.presets[0].name).toBe('Low-mid Simplicity');
    expect(result.savedIds).toHaveLength(1);
    const saved = usePresetStore.getState().userPresets.find((p) => p.id === result.savedIds[0]);
    expect(saved?.synthType).toBe('Vital');

    const restored = JSON.parse(JSON.stringify({ id: 1, ...result.presets[0].config })) as InstrumentConfig;
    const synth = SynthRegistry.get('Vital')!.create(restored) as unknown as VSTBridgeSynth;
    await synth.ensureInitialized();
    const loads = sent.filter((m) => m.type === 'command' && m.commandType === 'loadPreset');
    expect(loads, 'the restored synth loads the imported file only, not a bundled preset').toHaveLength(1);
    expect(new TextDecoder().decode(new Uint8Array(loads[0].data!))).toBe(new TextDecoder().decode(fileBytes));
  });
});
