/**
 * A turned knob does not end the held note of a Future Composer instrument. Every edit uploads the whole instrument
 * again, and the upload used to stop the voice. The song replayer reads its tables where they lie in memory, so an
 * edited table is heard from the place the note has reached; the key voice does the same now.
 *
 * Runs the shipped worklet with its own wasm.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_FC } from '@/types/instrument/defaults';
import type { FCConfig } from '@/types/instrument';
import { encodeFCFreqMacro } from '@/engine/uade/chipRamEncoders';
import { serializeFCConfig } from '@/engine/fc/FCSynth';
import { chainedHeapTransform } from './keyboardPreviewHarness';
import { startWorklet, stereoOutputs } from './workletHarness';

const BLOCKS = 375; // one second at the harness's 48000 Hz
const EDIT = 150; // the block before which the edit arrives, 0.4 s

/** One second of a held key, with an upload at EDIT. */
async function held(first: FCConfig, edit?: FCConfig, then?: { type: string }): Promise<Float32Array> {
  const { proc, send, posted } = await startWorklet('fc', 'FC', chainedHeapTransform);
  await send({ type: 'createPlayer' });
  const { handle } = posted.filter((m) => m.type === 'playerCreated').at(-1) as unknown as { handle: number };
  await send({ type: 'loadInstrument', handle, buffer: serializeFCConfig(first) });
  await send({ type: 'noteOn', handle, note: 60, velocity: 100 });
  const made = new Float32Array(BLOCKS * 128);
  for (let block = 0; block < BLOCKS; block++) {
    if (block === EDIT && edit) await send({ type: 'loadInstrument', handle, buffer: serializeFCConfig(edit) });
    if (block === EDIT && then) await send({ ...then, handle });
    const out = stereoOutputs(1);
    proc.process([], out);
    made.set(out[0][0], block * 128);
  }
  return made;
}
const level = (x: Float32Array) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);
const after = (x: Float32Array) => x.subarray((EDIT + 8) * 128);
/** The most two renders differ from the edit on. */
const apart = (a: Float32Array, b: Float32Array) => after(a).reduce((most, v, i) => Math.max(most, Math.abs(v - after(b)[i])), 0);

describe('an edit under a held Future Composer key', () => {
  it('that changes nothing leaves the sound sample for sample as it was', async () => {
    const plain = await held(DEFAULT_FC);
    expect(level(after(plain)), 'the key sounds').toBeGreaterThan(0.01);
    expect(apart(plain, await held(DEFAULT_FC, { ...DEFAULT_FC }))).toBe(0);
  });

  it('of the vibrato or of the wave is heard in the same note', async () => {
    const plain = await held(DEFAULT_FC);
    // The wave the key plays, turned into a pulse of the same length
    const slot = encodeFCFreqMacro(DEFAULT_FC.synthTable, DEFAULT_FC.arpTable)[1];
    const pulse = { data: Array.from({ length: 64 }, (_, i) => (i < 8 ? 127 : -127)), loopStart: 0, loopLength: 64 };
    const edits: Record<string, FCConfig> = {
      vibrato: { ...DEFAULT_FC, vibSpeed: 9, vibDepth: 30 },
      wave: { ...DEFAULT_FC, waveBank: { ...DEFAULT_FC.waveBank, [slot]: pulse } },
    };
    for (const [name, edit] of Object.entries(edits)) {
      const edited = await held(DEFAULT_FC, edit);
      expect(level(after(edited)), `${name}: still sounds`).toBeGreaterThan(0.01);
      expect(apart(plain, edited), `${name}: is heard`).toBeGreaterThan(0.01);
    }
  });

  it('does not keep the note after the key is up', async () => {
    expect(level(after(await held(DEFAULT_FC, DEFAULT_FC, { type: 'noteOff' })))).toBe(0);
  });
});
