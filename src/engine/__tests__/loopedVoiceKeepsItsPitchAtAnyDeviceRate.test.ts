/**
 * A held key of a Rob Hubbard or Future Composer instrument sounds at its Paula pitch whatever rate the audio device
 * runs at.
 *
 * Both voices dropped the part of a sample they had read past the loop end, so each pass of a 32-sample wave played
 * long by an amount set by the device rate: 17 cents flat at 44100 Hz against 6 cents at 48000 Hz on the same key.
 *
 * Runs the shipped worklets with their own wasm and counts the upward zero crossings in 4 seconds of output.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DEFAULT_FC, DEFAULT_ROB_HUBBARD } from '@/types/instrument/defaults';
import { serializeFCConfig } from '@/engine/fc/FCSynth';
import { serializeRobHubbardConfig } from '@/engine/robhubbard/RobHubbardSynth';
import { chainedHeapTransform } from './keyboardPreviewHarness';
import { ROOT, startWorklet, stereoOutputs } from './workletHarness';

const PAULA_CLOCK = 3546895;
const WAVE = 32;

async function heldKeyHz(dir: string, stem: string, blob: ArrayBuffer, note: number, rate: number): Promise<number> {
  const { proc, send, posted } = await startWorklet(dir, stem, chainedHeapTransform);
  await send({ type: 'dispose' });
  await send({
    type: 'init', sampleRate: rate,
    wasmBinary: readFileSync(resolve(ROOT, `public/${dir}/${stem}.wasm`)),
    jsCode: chainedHeapTransform(readFileSync(resolve(ROOT, `public/${dir}/${stem}.js`), 'utf8')),
  });
  await send({ type: 'createPlayer' });
  const { handle } = posted.filter((m) => m.type === 'playerCreated').at(-1) as unknown as { handle: number };
  await send({ type: 'loadInstrument', handle, buffer: blob });
  await send({ type: 'noteOn', handle, note, velocity: 100 });
  let first = -1, last = 0, crossings = 0, before = 0;
  for (let at = 0; at < 4 * rate; at += 128) {
    const out = stereoOutputs(1);
    proc.process([], out);
    out[0][0].forEach((v, i) => {
      if (before < 0 && v >= 0) {
        if (first < 0) first = at + i; else crossings++;
        last = at + i;
      }
      before = v;
    });
  }
  return (crossings * rate) / (last - first);
}

// rises: upward zero crossings in one pass of the default wave
describe.each([
  { name: 'Rob Hubbard', dir: 'robhubbard', stem: 'RobHubbard', blob: () => serializeRobHubbardConfig(DEFAULT_ROB_HUBBARD), rises: 1, keys: [[36, 428], [48, 214]] },
  { name: 'Future Composer', dir: 'fc', stem: 'FC', blob: () => serializeFCConfig(DEFAULT_FC), rises: 3, keys: [[48, 428], [60, 214]] },
])('$name held key', ({ dir, stem, blob, rises, keys }) => {
  it.each([44100, 48000, 96000])('sounds within 1 cent of its Paula pitch at %i Hz', async (rate) => {
    for (const [key, period] of keys) {
      const hz = await heldKeyHz(dir, stem, blob(), key, rate) / rises;
      expect(Math.abs(1200 * Math.log2(hz / (PAULA_CLOCK / period / WAVE))), `key ${key}: ${hz.toFixed(2)} Hz`).toBeLessThan(1);
    }
  });
});
