/**
 * Two keys of a format synth with no song loaded, by the app's path: store, synth, engine class, real worklet and WASM.
 * The calling test mocks '@/utils/audio-context' with a context of 48000 Hz.
 */
import { expect, vi } from 'vitest';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import type { InstrumentConfig } from '@/types/instrument';
import { FPT, fundamentalHz, renderTicks } from './keyboardPreviewHarness';
import { loadSharedWorkletScripts, startWorklet, type JsTransform } from './workletHarness';

export interface KeySynth { instrumentId: number; triggerAttack(note: number): void; triggerRelease(): void }
export interface GlideSubject {
  dir: string; stem: string; transform: JsTransform;
  Engine: { prototype: object };
  synth: () => KeySynth;
  instruments: InstrumentConfig[];
}

/** `strike`: one key of instrument `id`, with its audio rendered; `hz`: its pitch in ticks `from` to `to`. */
export async function glideKeyboard({ dir, stem, transform, Engine, synth, instruments }: GlideSubject) {
  loadSharedWorkletScripts();
  const { proc, send } = await startWorklet(dir, stem, transform);
  useInstrumentStore.setState({ instruments });
  const sent: { type?: string }[] = [], done: Promise<void>[] = [];
  vi.spyOn(Engine.prototype as { initialize(): Promise<void> }, 'initialize').mockResolvedValue(undefined);
  const engine = Object.assign(new (Engine as unknown as new () => object)(), {
    _resolveInit: null,
    workletNode: { port: { postMessage: (m: { type?: string }) => { sent.push(m); done.push(send(structuredClone(m))); } }, connect() {}, disconnect() {} },
  });
  vi.spyOn(Engine as unknown as { getInstance(): unknown }, 'getInstance').mockReturnValue(engine);
  const synths = new Map(instruments.map((i) => {
    const s = synth();
    s.instrumentId = i.id;
    return [i.id, s];
  }));
  const count = (type: string) => sent.filter((m) => m.type === type).length;
  return {
    copies: () => count('previewLoad'),
    strike: async (id: number, note: number, ticks = 120) => {
      const before = count('noteOn');
      synths.get(id)!.triggerAttack(note);
      await vi.waitFor(() => expect(count('noteOn')).toBe(before + 1), { timeout: 5000 });
      await Promise.all(done);
      const audio = renderTicks(proc, ticks);
      synths.get(id)!.triggerRelease();
      await Promise.all(done);
      return (from: number, to: number) => fundamentalHz(audio.subarray(from * FPT, to * FPT));
    },
  };
}
