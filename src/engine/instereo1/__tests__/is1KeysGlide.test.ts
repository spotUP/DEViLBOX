// @vitest-environment node
/**
 * Every key of an InStereo! 1 instrument with portamento fell in from far above its pitch (6.64 times the first key for a key
 * an octave up) instead of gliding from the key before, as the player glides from note to note in a song.
 */
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', async (orig) => {
  const node = () => ({ gain: { value: 1 }, connect: () => {}, disconnect: () => {} });
  const context = { createGain: node, destination: {}, sampleRate: 48000 };
  return { ...(await orig<typeof import('@/utils/audio-context')>()), getDevilboxAudioContext: () => context };
});

import { glideKeyboard } from '@/engine/__tests__/keyGlideHarness';
import { FPT, fundamentalHz, renderTicks } from '@/engine/__tests__/keyboardPreviewHarness';
import { loadSharedWorkletScripts, startWorklet } from '@/engine/__tests__/workletHarness';
import { previewSong } from '@/engine/wholeSongKeyboard/configKeyboardCopy';
import { exportInStereo1 } from '@/lib/export/InStereo1Exporter';
import { useFormatStore } from '@/stores/useFormatStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useSongLoadStore } from '@/stores/useSongLoadStore';
import { DEFAULT_INSTEREO1 } from '@/types/instrument/defaults';
import type { InstrumentConfig } from '@/types/instrument';
import { InStereo1Engine, instereo1Transform } from '../InStereo1Engine';
import { InStereo1Synth } from '../InStereo1Synth';

afterEach(() => { vi.restoreAllMocks(); });

const instrument = (portamentoSpeed: number, id = 1) => ({
  id, name: 'glide', type: 'synth', synthType: 'InStereo1Synth', effects: [], volume: 0, pan: 0,
  inStereo1: { ...DEFAULT_INSTEREO1, portamentoSpeed, waveformLength: 64, vibratoDelay: 255 },
}) as unknown as InstrumentConfig;
const keyboard = (...instruments: InstrumentConfig[]) => {
  useFormatStore.setState({ inStereo1FileData: null });
  return glideKeyboard({ dir: 'instereo1', stem: 'InStereo1', transform: instereo1Transform, Engine: InStereo1Engine, synth: () => new InStereo1Synth(), instruments });
};
const edit = () => useInstrumentStore.setState((s) => ({ instruments: s.instruments.map((i) => ({ ...i, inStereo1: { ...i.inStereo1!, volume: 50 } })) }));

/** Keys 60 and 72: the first right after it is struck, the second then, halfway and at its end, as multiples of the first's settled pitch. */
async function twoKeys(portamento: number, between: () => void = () => {}) {
  const keys = await keyboard(instrument(portamento));
  const a = await keys.strike(1, 60), first = a(110, 120), copies = keys.copies();
  between();
  const b = await keys.strike(1, 72);
  return { start: a(2, 8) / first, struck: b(2, 8) / first, half: b(18, 24) / first, later: b(110, 120) / first, newCopy: keys.copies() > copies };
}

it('the second key glides from the first, without and with an edit between them', async () => {
  const unedited = await twoKeys(40), edited = await twoKeys(40, edit);
  console.log('[MEASURED]', JSON.stringify({ unedited, edited }));
  expect([unedited.newCopy, edited.newCopy]).toEqual([false, true]);
  for (const k of [unedited, edited]) {
    expect(k.start, 'the first key starts at its own pitch').toBeCloseTo(1, 1);
    expect(k.struck).toBeGreaterThan(0.99);
    expect(k.struck).toBeLessThan(1.15);
    expect(k.half).toBeGreaterThan(1.2);
    expect(k.half).toBeLessThan(1.6);
    expect(k.later).toBeCloseTo(2, 1);
  }
  expect(edited.struck).toBe(unedited.struck);
}, 60000);

it('without portamento it starts on its own pitch', async () => {
  for (const k of [await twoKeys(0), await twoKeys(0, edit)]) expect(k.struck).toBeCloseTo(2, 1);
}, 60000);

it('no glide from another song or another instrument', async () => {
  const nextSong = await twoKeys(40, () => { useSongLoadStore.setState((s) => ({ generation: s.generation + 1 })); edit(); });
  expect(nextSong.struck).toBeCloseTo(2, 1);
  const keys = await keyboard(instrument(40), instrument(40, 2));
  const first = (await keys.strike(1, 60))(110, 120);
  expect((await keys.strike(2, 72))(2, 8) / first).toBeCloseTo(2, 1);
  // Instrument 1 still glides from its own last key.
  expect((await keys.strike(1, 72))(2, 8) / first).toBeLessThan(1.15);
}, 60000);

it('a key glides as the same two notes do in a song', async () => {
  const song = previewSong(instrument(40));
  for (const [row, note] of [[0, 37], [20, 49]]) Object.assign(song.patterns[0].channels[0].rows[row], { note, instrument: 1 });
  loadSharedWorkletScripts();
  const { proc, send } = await startWorklet('instereo1', 'InStereo1', instereo1Transform);
  await send({ type: 'loadModule', moduleData: await (await exportInStereo1(song)).data.arrayBuffer() });
  await send({ type: 'play' });
  const audio = renderTicks(proc, 240); // six ticks a row: the second note on tick 120
  const at = (from: number, to: number) => fundamentalHz(audio.subarray(from * FPT, to * FPT)) / fundamentalHz(audio.subarray(100 * FPT, 110 * FPT));
  const key = await twoKeys(40);
  expect(at(122, 128) / key.struck).toBeCloseTo(1, 1);
  expect(at(138, 144) / key.half).toBeCloseTo(1, 1);
}, 60000);
