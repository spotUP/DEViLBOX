import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

type RsState = { pos: number; carry: number };
type ResampleBlock = (
  rs: RsState, win: Float32Array, ratio: number, outL: Float32Array, outR: Float32Array,
  count: number, render: (n: number) => Float32Array,
) => number;

/** Pull the pure resampleBlock() out of the worklet source with stub worklet globals. */
function loadResampleBlock(): ResampleBlock {
  const src = readFileSync(join(__dirname, '../../../../public/musicline/MusicLine.worklet.js'), 'utf8');
  return new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', `${src}\nreturn resampleBlock;`)(
    class {}, () => {}, 48000,
  ) as ResampleBlock;
}

describe('MusicLine worklet resampler plays every native frame exactly once', () => {
  const resampleBlock = loadResampleBlock();

  for (const dst of [48000, 44100]) {
    it(`28150 -> ${dst}: output follows the native ramp with no skipped frame over 1000 blocks`, () => {
      const ratio = 28150 / dst;
      const rs: RsState = { pos: 0, carry: 0 };
      const win = new Float32Array((Math.ceil(128 * ratio) + 4) * 2);
      const outL = new Float32Array(128);
      const outR = new Float32Array(128);
      let next = 0; // next native frame index; frame k holds value k (ramp)
      for (let b = 0; b < 1000; b++) {
        resampleBlock(rs, win, ratio, outL, outR, 128, (n) => {
          const f = new Float32Array(n * 2);
          for (let i = 0; i < n; i++) { f[i * 2] = next; f[i * 2 + 1] = -next; next++; }
          return f;
        });
        // A linear ramp interpolates to the exact source position: any dropped frame shows as a jump.
        for (const i of [0, 127]) {
          const t = (b * 128 + i) * ratio;
          expect(outL[i]).toBeCloseTo(t, 1);
          expect(outR[i]).toBeCloseTo(-t, 1);
        }
      }
      // Rendered frames = frames passed + frames still carried: nothing lost.
      expect(next).toBe(Math.floor(1000 * 128 * ratio) + rs.carry);
    });
  }
});
