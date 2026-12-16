import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

// Owner: "spamming the kick drum on the keyboard produces clicks". A drum hit restarted while the last one still
// sounds must not jump: the retrigger may be no steeper than the hit's own attack.
const dir = path.resolve(__dirname, '../../../../public/fm1dub');
type M = {
  _fm1dub_create(sr: number): number; _fm1dub_note_on(v: number, n: number, vel: number): void;
  _fm1dub_process(l: number, r: number, n: number): void; _malloc(n: number): number; HEAPF32: Float32Array;
  _fm1dub_num_params(): number; _fm1dub_param_name(i: number): number; _fm1dub_set_param(i: number, v: number): void;
  UTF8ToString(p: number): string;
};
const factory = new Function(`${fs.readFileSync(path.join(dir, 'Fm1Dub.js'), 'utf8')}\nreturn createFm1Dub;`)() as
  (o: { wasmBinary: Uint8Array }) => Promise<M>;
const wasmBinary = fs.readFileSync(path.join(dir, 'Fm1Dub.wasm'));

/** the largest sample-to-sample step of a voice struck at each of `hits` (frames), dry */
async function maxJump(voice: number, hits: number[], total: number): Promise<number> {
  const m = await factory({ wasmBinary });
  expect(m._fm1dub_create(44100)).toBe(0);
  for (let i = 0; i < m._fm1dub_num_params(); i++)   // the echo, plate and cloud off: only the dry voice measured
    if (['Echo', 'Reverb', 'Cloud'].includes(m.UTF8ToString(m._fm1dub_param_name(i)))) m._fm1dub_set_param(i, 0);
  const l = m._malloc(total * 4), r = m._malloc(total * 4);
  const out: number[] = [];
  let t = 0;
  for (const h of [...hits, total]) {
    if (h > t) {
      m._fm1dub_process(l, r, h - t);
      out.push(...new Float32Array(m.HEAPF32.buffer, l, h - t));
      t = h;
    }
    if (h < total) m._fm1dub_note_on(voice, 36, 110);
  }
  let j = 0;
  for (let i = 1; i < out.length; i++) j = Math.max(j, Math.abs(out[i] - out[i - 1]));
  return j;
}

describe('DUB-1 drum retrigger', () => {
  it.each([['kick', 6], ['rim', 9]])('restarts the %s without a click when hit every 30-60 ms', async (_n, voice) => {
    const single = await maxJump(voice, [0], 8000);
    expect(single).toBeGreaterThan(0);
    // retriggers at uneven gaps (30..60 ms) so they land on every part of the waveform
    const hits: number[] = [];
    for (let t = 0, k = 0; hits.length < 24; k++) { hits.push(t); t += 1323 + ((k * 397) % 1324); }
    const spam = await maxJump(voice, hits, hits[hits.length - 1] + 8000);
    console.log(`voice ${voice}: single hit max step ${single.toFixed(4)}, retriggered max step ${spam.toFixed(4)}`);
    expect(spam).toBeLessThan(single * 1.5);
  });
});
