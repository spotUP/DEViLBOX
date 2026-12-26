/**
 * The create dialog plays its preview under id -1. The key reader gave 65535 back, so a knob turned there never
 * reached the preview and closing the dialog left its worklet running (PREVIEW-ID-65535, 2026-12-25).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ToneEngine } from '@engine/ToneEngine';
import { endWorklet } from '@engine/audio/endWorklet';
import { instrumentIdFromKey } from '@engine/instrumentKey';
import { instanceKeysOf } from '@engine/tone/InstrumentEffectsChain';
import { PAD_INSTRUMENT_BASE } from '@typedefs/drumpad';
import type { InstrumentConfig } from '@typedefs/instrument';
import { useInstrumentStore } from '@stores/useInstrumentStore';

const PREVIEW = -1, SONG = 7;

/** A sounding synth with its own worklet, as the DevilboxSynths are built. */
function synth() {
  const messages: string[] = [];
  const node = { port: { postMessage: (m: { type: string }) => messages.push(m.type), onmessage: null }, disconnect() {} };
  return { messages, applyConfig: vi.fn(), dispose: () => endWorklet(node as unknown as AudioWorkletNode) };
}

let engine: ToneEngine;
let preview: ReturnType<typeof synth>, song: ReturnType<typeof synth>;
beforeEach(() => {
  engine = Object.create(ToneEngine.prototype) as ToneEngine;
  preview = synth(); song = synth();
  Object.assign(engine, {
    instruments: new Map([[engine.getInstrumentKey(PREVIEW), preview], [engine.getInstrumentKey(SONG), song]]),
    releaseRestores: new Map(), instrumentSynthTypes: new Map(), instrumentLoadingPromises: new Map(), pendingEffectChains: new Map(),
    disposeInstrumentEffectChain: vi.fn(),
  });
  vi.spyOn(ToneEngine, 'getInstance').mockReturnValue(engine);
});

const open = (id: number) => useInstrumentStore.getState().setPreviewInstrument({ id, synthType: 'Plaits' } as InstrumentConfig);

describe('preview of the create dialog', () => {
  it.each([[PREVIEW, 'preview'], [SONG, 'song']])('a knob of instrument %i reaches only the %s synth', (id) => {
    engine.updateComplexSynthParameters(id, { timbre: 0.7 });
    const [turned, other] = id === PREVIEW ? [preview, song] : [song, preview];
    expect(turned.applyConfig).toHaveBeenCalledWith({ timbre: 0.7 });
    expect(other.applyConfig).not.toHaveBeenCalled();
  });

  it('closing the dialog ends the worklet of the preview and leaves the song synth', () => {
    open(PREVIEW);
    expect(preview.messages).toEqual([]);
    useInstrumentStore.getState().setPreviewInstrument(null);
    expect(preview.messages).toEqual(['dispose']);
    expect(engine.instancesOf(PREVIEW)).toEqual([]);
    expect(song.messages).toEqual([]);
    expect(engine.instancesOf(SONG)).toEqual([song]);
  });

  it.each([-256, -2, -1, 0, 1, 255, 999, 32000, 32767, 32768, PAD_INSTRUMENT_BASE, PAD_INSTRUMENT_BASE + 128, 0xfeff])(
    'id %i comes back from its keys', (id) => {
      const keys = [undefined, 0, 63].map((channel) => engine.getInstrumentKey(id, channel));
      expect(keys.map(instrumentIdFromKey)).toEqual([id, id, id]);
      expect(instanceKeysOf(new Map(keys.map((key) => [key, null])), id)).toEqual(keys);
    });
});
