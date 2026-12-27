/**
 * Regression: the sound table of a Delta Music 2 synth instrument. The replayer inside every song writes AUDxLC and
 * AUDxLEN (0x65e, 0x662) with no DMACON write: Paula takes the new wave when the current pass ends. The player
 * restarted the wave on every step, and dropped the position fraction at every wrap (short waves played flat).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { renderTicks, risingEdges, FPT, SR } from '@/engine/__tests__/keyboardPreviewHarness';
import { loadSharedWorkletScripts, startWorklet } from '@/engine/__tests__/workletHarness';
import { emscriptenTransform } from '@/components/instruments/curves/__tests__/wasmRig';

const TRACKS = 0xbca + 64 * 16 + 16;
const STEADY = 0xfe; // no such wave: the player leaves the table where it is

/** anthrox_intro.dm2 with one long note on channel 1; wave n is a square of the given level. */
async function play(note: number, words: number, table: number[], levels: Record<number, number>): Promise<Float32Array> {
  const data = new Uint8Array(readFileSync('public/data/songs/delta-music-2/anthrox_intro.dm2'));
  const view = new DataView(data.buffer, data.byteOffset);
  const trackBytes = [0, 1, 2, 3].map((i) => view.getUint16(TRACKS - 14 + i * 4));
  const blocks = TRACKS + trackBytes.reduce((a, b) => a + b, 0) + 4;
  const offsets = blocks + view.getUint32(blocks - 4);
  const inst = offsets + 256 + view.getUint16(offsets); // instrument 1
  const waves = offsets + 256 + view.getUint16(offsets + 254) + 4;
  for (let at = TRACKS; at < blocks - 4; at += 2) data.set([1, 0], at); // block 1: empty
  data[TRACKS] = 0;
  data.fill(0, blocks, offsets);
  data.set([note, 1, 0, 0], blocks);
  data.fill(0, inst, inst + 88);
  view.setUint16(inst, words);
  data.fill(255, inst + 6, inst + 21); // full level at once, held
  data.set(table, inst + 40);
  for (const [wave, level] of Object.entries(levels)) {
    const at = waves + Number(wave) * 256;
    data.fill(level, at, at + words);
    data.fill(256 - level, at + words, at + 2 * words);
  }
  loadSharedWorkletScripts();
  const { proc, send } = await startWorklet('deltamusic2', 'DeltaMusic2', emscriptenTransform);
  await send({ type: 'loadModule', moduleData: data.buffer });
  await send({ type: 'play' });
  return renderTicks(proc, 60).subarray(12 * FPT);
}

/** Every full pass of the wave: its length in frames and the levels heard in it. */
function passes(pcm: Float32Array): { frames: number; levels: number[] }[] {
  const starts = Array.from(pcm.keys()).filter((i) => i > 0 && pcm[i] > 0 && pcm[i - 1] <= 0);
  return starts.slice(1).map((end, i) => ({
    frames: end - starts[i],
    levels: [...new Set(Array.from(pcm.subarray(starts[i], end), (v) => Math.round(Math.abs(v) * 256)))],
  }));
}

describe('Delta Music 2 sound table', () => {
  it('a table step every tick does not restart the wave', async () => {
    const steady = passes(await play(37, 16, [1, STEADY], { 1: 100 }));
    const stepped = passes(await play(37, 16, [1, 0xff, 0], { 1: 100 }));
    expect(steady.length).toBeGreaterThan(20);
    expect(stepped).toEqual(steady);
  });

  it('a new wave starts when the current pass ends, never inside it', async () => {
    const heard = passes(await play(37, 16, [1, 2, 0xff, 0], { 1: 40, 2: 100 }));
    const lengths = heard.map((p) => p.frames);
    expect(Math.max(...lengths) - Math.min(...lengths)).toBeLessThanOrEqual(1);
    expect(heard.every((p) => p.levels.length === 1)).toBe(true);
    expect(new Set(heard.map((p) => p.levels[0])).size).toBe(2);
  });

  // [note, period of that note]
  it.each([[61, 214], [72, 113]])('a 16-byte wave: note %i plays at the pitch of period %i', async (note, period) => {
    const pcm = await play(note, 8, [1, STEADY], { 1: 100 });
    const heard = risingEdges(pcm) / (pcm.length / SR), right = 3546895 / (period * 16);
    console.log(`PITCH dm2 period ${period}: ${heard.toFixed(2)} Hz, right ${right.toFixed(2)}, ${(1200 * Math.log2(heard / right)).toFixed(1)} cents`);
    expect(Math.abs(heard / right - 1)).toBeLessThan(0.002);
  });
});
