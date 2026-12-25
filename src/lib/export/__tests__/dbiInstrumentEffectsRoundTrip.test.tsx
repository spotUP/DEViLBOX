/**
 * Instrument effects saved in a .dbi come back with their preset after load.
 *
 * Owner 2026-12-17: "the instrument fx saved as companion files still fails to
 * set the correct presets". The .dbi kept every parameter, but MVerb,
 * SpringReverb and Leslie sent PARAM_MIX = 1.0 to the WASM when the worklet
 * answered 'ready', so a reloaded preset (MVerb Small Room, Int. Mix 20 %)
 * sounded unlike the one saved, while the knob still showed the saved value.
 * The ready handler now sends the saved mix, the same value setMix sends live.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { instrumentToDbiJson, importInstrument } from '@lib/export/exporters';
import { createDefaultTB303Instrument } from '@lib/instrumentFactory';
import { getDefaultEffectParameters } from '@engine/factories/effectDefaultParameters';
import { EffectRegistry } from '@engine/registry/EffectRegistry';
import { EffectPresetSelector } from '@components/effects/editors/EffectPresetSelector';
import type { EffectConfig } from '@typedefs/instrument';
import '@engine/registry/effects/wasm';

afterEach(cleanup);

const withPreset = (id: string, type: string, preset: string): EffectConfig => {
  const p = EffectRegistry.getPresets(type).find((x) => x.name === preset)!;
  return { id, category: 'wasm', type, enabled: true, wet: 70, parameters: { ...getDefaultEffectParameters(type), ...p.params } } as EffectConfig;
};

const EFFECTS: { fx: EffectConfig; preset?: string; mixId?: number }[] = [
  { fx: withPreset('fx-mverb', 'MVerb', 'Small Room'), preset: 'Small Room', mixId: 7 },
  { fx: withPreset('fx-spring', 'SpringReverb', 'Dark Spring'), preset: 'Dark Spring', mixId: 3 },
  { fx: withPreset('fx-leslie', 'Leslie', 'Fast'), preset: 'Fast' },
  { fx: { id: 'fx-delay', category: 'tonejs', type: 'FeedbackDelay', enabled: false, wet: 27, parameters: { time: 0.23, feedback: 0.1, bpmSync: 1, syncDivision: '1/8' } } as EffectConfig },
];

async function roundTrip(): Promise<EffectConfig[]> {
  const inst = { ...createDefaultTB303Instrument(), effects: EFFECTS.map((e) => e.fx) };
  const back = await importInstrument(new File([instrumentToDbiJson(inst)], 'Acid.dbi'));
  return back!.instrument.effects!;
}

describe('.dbi instrument effects', () => {
  it('keep type, preset and every parameter through save and load', async () => {
    const loaded = await roundTrip();
    expect(loaded).toEqual(EFFECTS.map((e) => e.fx));
    for (const [i, { preset }] of EFFECTS.entries()) {
      if (!preset) continue;
      render(<EffectPresetSelector effect={loaded[i]} />);
      expect(screen.getByText(new RegExp(`^${preset}`))).toBeTruthy();
      cleanup();
    }
  });

  it('send the saved mix to the WASM when the worklet is ready', async () => {
    const posted: { paramId: number; value: number }[][] = [];
    const ports: { onmessage: ((e: { data: { type: string } }) => void) | null }[] = [];
    class Gain { gain = { value: 1 }; connect() { return this; } disconnect() {} dispose() { return this; } }
    vi.doMock('tone', () => ({
      ToneAudioNode: class { dispose() { return this; } },
      Gain,
      getContext: () => ({ rawContext: { audioWorklet: { addModule: async () => {} } } }),
    }));
    vi.doMock('@utils/audio-context', () => ({ getNativeAudioNode: () => ({ connect() {} }) }));
    vi.doMock('@engine/audio/workletKeepalive', () => ({ connectKeepalive: () => {} }));
    vi.resetModules(); // MVerbEffect and friends load fresh against the mocks above
    vi.stubGlobal('fetch', async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8), text: async () => '// worklet js' }));
    vi.stubGlobal('AudioWorkletNode', class {
      sent: { paramId: number; value: number }[] = [];
      port = { onmessage: null as ((e: { data: { type: string } }) => void) | null, postMessage: (m: { type: string; paramId: number; value: number }) => { if (m.type === 'parameter') this.sent.push(m); } };
      constructor() { posted.push(this.sent); ports.push(this.port); }
      connect() {}
    });
    try {
      const loaded = await roundTrip();
      for (const [i, { fx, mixId }] of EFFECTS.entries()) {
        if (mixId === undefined) continue;
        const before = ports.length;
        await EffectRegistry.get(fx.type)!.create(loaded[i]);
        await vi.waitFor(() => expect(ports.length).toBe(before + 1));
        ports[before].onmessage!({ data: { type: 'ready' } });
        const mix = posted[before].filter((m) => m.paramId === mixId).at(-1);
        expect(mix?.value, fx.type).toBe(fx.parameters.mix);
      }
    } finally {
      vi.doUnmock('tone');
      vi.doUnmock('@utils/audio-context');
      vi.doUnmock('@engine/audio/workletKeepalive');
      vi.unstubAllGlobals();
    }
  });
});
