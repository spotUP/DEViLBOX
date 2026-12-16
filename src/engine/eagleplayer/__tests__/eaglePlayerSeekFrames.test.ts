/**
 * Play Song from an order position (EaglePlayer): the router posts seekFrames(rowStartFrame) and then 'play'; the
 * worklet's 'play' renders ahead silently to that frame. Its first blocks must be the straight playback advanced by the
 * same frames, sample for sample. (rowStartFrame itself = the row preview's clip.startFrame, which
 * eaglePlayerRowClipEqualsPlayback.test.ts proves is the playback's own frame.) Real songs, real EaglePlayer.wasm.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { ROOT, loadSharedWorkletScripts, startWorklet, stereoOutputs } from '../../__tests__/workletHarness';
import { EAGLE_PLAYER_FORMATS, eaglePlayerModuleName, type EaglePlayerFormat } from '../eaglePlayerFormats';

const RATE = 48000;
const QUANTUM = 128;
const FRAME = 5 * RATE + 77;   // not on a block edge
const BLOCKS = 40;
const FORMATS = ['WallyBeben', 'DaveLowe'].map((id) => EAGLE_PLAYER_FORMATS[id]!);

const bytes = (p: string) => { const b = readFileSync(resolve(ROOT, p)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };

/** The worklet's stereo output for `blocks` quanta after play, optionally started at `seek` frames. */
async function play(fmt: EaglePlayerFormat, blocks: number, seek?: number): Promise<Float32Array> {
  const { proc, send } = await startWorklet('eagleplayer', 'EaglePlayer');
  const files = (fmt.companions ?? []).map((c) => ({ name: basename(c), data: bytes(c) }));
  await send({ type: 'loadModule', moduleData: bytes(fmt.corpus), playerData: bytes(`public/eagleplayer/players/${fmt.player}`), moduleName: eaglePlayerModuleName(fmt, basename(fmt.corpus)), files });
  if (seek !== undefined) await send({ type: 'seekFrames', frame: seek });
  await send({ type: 'play' });
  const out = new Float32Array(blocks * QUANTUM * 2);
  for (let b = 0; b < blocks; b++) {
    const o = stereoOutputs(5);
    proc.process([], o);
    for (let i = 0; i < QUANTUM; i++) { out[(b * QUANTUM + i) * 2] = o[0]![0]![i]!; out[(b * QUANTUM + i) * 2 + 1] = o[0]![1]![i]!; }
  }
  return out;
}

describe('EaglePlayer Play Song from an order position', () => {
  beforeAll(() => loadSharedWorkletScripts());
  for (const fmt of FORMATS) {
    it(`${fmt.label} (${basename(fmt.corpus)}): play after seekFrames(${FRAME}) = straight playback from frame ${FRAME} (max diff 0)`, async () => {
      const straight = await play(fmt, Math.ceil(FRAME / QUANTUM) + BLOCKS + 1);
      const seeked = await play(fmt, BLOCKS, FRAME);
      let diff = 0, peak = 0;
      for (let i = 0; i < seeked.length; i++) {
        diff = Math.max(diff, Math.abs(seeked[i]! - straight[FRAME * 2 + i]!));
        peak = Math.max(peak, Math.abs(seeked[i]!));
      }
      expect(peak).toBeGreaterThan(0.001);
      expect(diff).toBe(0);
    }, 60000);
  }
});
