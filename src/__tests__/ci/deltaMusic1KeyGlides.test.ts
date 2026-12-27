// Portamento of a Delta Music 1 instrument did nothing on the keyboard: every key cleared the period it glides from.
// The song's player keeps the period from note to note (dm1_portamento_handler).
import { expect, it } from 'vitest';
import { fundamentalHz, renderTicks, FPT } from '@/engine/__tests__/keyboardPreviewHarness';
import { loadSharedWorkletScripts, startWorklet } from '@/engine/__tests__/workletHarness';
import { deltamusic1Transform } from '@/engine/deltamusic1/DeltaMusic1Engine';
import { exportDeltaMusic1 } from '@/lib/export/DeltaMusic1Exporter';
import { previewSong } from '@/engine/wholeSongKeyboard/configKeyboardCopy';
import { DEFAULT_DELTAMUSIC1 } from '@/types/instrument/defaults';
import type { InstrumentConfig } from '@/types/instrument';

/** Hz of a first key (period 1712), and of a key an octave up (period 856): right after it is struck and five seconds later. */
async function twoKeys(portamento: number): Promise<{ first: number; struck: number; later: number }> {
  loadSharedWorkletScripts();
  // Table delay 127: a wave set again on every tick starts over 50 times a second, and that is then the pitch read.
  const inst = { id: 1, name: 'glide', type: 'synth', synthType: 'DeltaMusic1Synth', effects: [], volume: 0, pan: 0, deltaMusic1: { ...DEFAULT_DELTAMUSIC1, attackStep: 64, attackDelay: 0, tableDelay: 127, portamento } } as unknown as InstrumentConfig;
  const buffer = await (await exportDeltaMusic1(previewSong(inst))).data.arrayBuffer();
  const { proc, send } = await startWorklet('deltamusic1', 'DeltaMusic1', deltamusic1Transform);
  await send({ type: 'previewLoad', buffer });
  await send({ type: 'noteOn', instrument: 0, note: 25, key: 1 });
  const first = fundamentalHz(renderTicks(proc, 20).subarray(10 * FPT));
  await send({ type: 'noteOff', key: 1 });
  await send({ type: 'noteOn', instrument: 0, note: 36, key: 1 });
  const second = renderTicks(proc, 270);
  return { first, struck: fundamentalHz(second.subarray(2 * FPT, 8 * FPT)), later: fundamentalHz(second.subarray(255 * FPT)) };
}

it('a second key glides from the first with portamento, and starts on its own pitch without', async () => {
  const plain = await twoKeys(0);
  expect(plain.first).toBeGreaterThan(0);
  expect(plain.struck / plain.first).toBeCloseTo(2, 1);
  const glide = await twoKeys(4);
  console.log('[MEASURED]', JSON.stringify({ plain, glide }));
  expect(glide.struck / glide.first, 'still near the first key').toBeLessThan(1.3);
  expect(glide.later / glide.first, 'arrived an octave up').toBeCloseTo(2, 1);
}, 60000);
