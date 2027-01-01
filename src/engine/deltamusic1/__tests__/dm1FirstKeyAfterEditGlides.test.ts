// @vitest-environment node
/**
 * With no song loaded, every edit of a Delta Music 1 instrument makes a new copy of its module, and the first key after
 * it did not glide: the copy had no period to glide from. The player keeps a voice's period when an instrument is edited.
 * The path is the app's: store, synth, engine class, real worklet and WASM.
 */
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', async (orig) => {
  const node = () => ({ gain: { value: 1 }, connect: () => {}, disconnect: () => {} });
  const context = { createGain: node, destination: {}, sampleRate: 48000 };
  return { ...(await orig<typeof import('@/utils/audio-context')>()), getDevilboxAudioContext: () => context };
});

import { FPT, fundamentalHz, renderTicks } from '@/engine/__tests__/keyboardPreviewHarness';
import { loadSharedWorkletScripts, startWorklet } from '@/engine/__tests__/workletHarness';
import { useFormatStore } from '@/stores/useFormatStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useSongLoadStore } from '@/stores/useSongLoadStore';
import { DEFAULT_DELTAMUSIC1 } from '@/types/instrument/defaults';
import type { InstrumentConfig } from '@/types/instrument';
import { DeltaMusic1Engine, deltamusic1Transform } from '../DeltaMusic1Engine';
import { DeltaMusic1Synth } from '../DeltaMusic1Synth';

afterEach(() => { vi.restoreAllMocks(); });

/** One instrument; the second key is struck after `between`. Hz of the first key, and of the second right after it is struck and at its end. */
async function twoKeys(portamento: number, between: (edit: () => void) => void, holdFirst = false) {
  loadSharedWorkletScripts();
  const { proc, send } = await startWorklet('deltamusic1', 'DeltaMusic1', deltamusic1Transform);
  // Table delay 127: a wave set again on every tick starts over 50 times a second, and that is then the pitch read.
  const inst = { id: 1, name: 'glide', type: 'synth', synthType: 'DeltaMusic1Synth', effects: [], volume: 0, pan: 0, deltaMusic1: { ...DEFAULT_DELTAMUSIC1, attackStep: 64, attackDelay: 0, tableDelay: 127, portamento } } as unknown as InstrumentConfig;
  useFormatStore.setState({ deltaMusic1FileData: null });
  useInstrumentStore.setState({ instruments: [inst] });
  const sent: { type?: string }[] = [], done: Promise<void>[] = [];
  vi.spyOn(DeltaMusic1Engine.prototype as unknown as { initialize(): Promise<void> }, 'initialize').mockResolvedValue(undefined);
  const engine = Object.assign(new (DeltaMusic1Engine as unknown as new () => DeltaMusic1Engine)(), {
    _resolveInit: null,
    workletNode: { port: { postMessage: (m: { type?: string }) => { sent.push(m); done.push(send(structuredClone(m))); } }, connect() {}, disconnect() {} },
  });
  vi.spyOn(DeltaMusic1Engine, 'getInstance').mockReturnValue(engine);
  const synth = new DeltaMusic1Synth();
  synth.instrumentId = 1;
  const strike = async (note: number) => {
    const keys = () => sent.filter((m) => m.type === 'noteOn').length, before = keys();
    synth.triggerAttack(note);
    await vi.waitFor(() => expect(keys()).toBe(before + 1), { timeout: 5000 });
    await Promise.all(done);
  };
  await strike(48);
  const first = fundamentalHz(renderTicks(proc, 20).subarray(10 * FPT));
  if (!holdFirst) synth.triggerRelease();
  const copies = sent.filter((m) => m.type === 'previewLoad').length;
  between(() => {
    const now = useInstrumentStore.getState().instruments[0];
    useInstrumentStore.setState({ instruments: [{ ...now, deltaMusic1: { ...now.deltaMusic1!, volume: 50 } }] });
  });
  await strike(60);
  const second = renderTicks(proc, 270);
  return {
    struck: fundamentalHz(second.subarray(2 * FPT, 8 * FPT)) / first, later: fundamentalHz(second.subarray(255 * FPT)) / first,
    newCopy: sent.filter((m) => m.type === 'previewLoad').length > copies,
  };
}

it.each([['let go', false], ['still held', true]])('the first key after an edit glides from the key before, %s', async (_name, hold) => {
  const unedited = await twoKeys(4, () => {}, hold);
  const edited = await twoKeys(4, (edit) => edit(), hold);
  console.log('[MEASURED]', JSON.stringify({ unedited, edited }));
  expect([unedited.newCopy, edited.newCopy]).toEqual([false, true]);
  expect(edited.struck).toBeLessThan(1.3);
  expect(edited.struck).toBeCloseTo(unedited.struck, 1);
  expect(edited.later).toBeCloseTo(2, 1);
}, 60000);

it('without portamento it starts on its own pitch', async () => {
  expect((await twoKeys(0, (edit) => edit())).struck).toBeCloseTo(2, 1);
}, 60000);

it('the first key of another song does not glide from the song before', async () => {
  const next = await twoKeys(4, (edit) => { useSongLoadStore.setState((s) => ({ generation: s.generation + 1 })); edit(); });
  expect(next.struck).toBeCloseTo(2, 1);
}, 60000);
