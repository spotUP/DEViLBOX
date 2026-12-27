/**
 * Regression: the sound table of a Delta Music 1 synth instrument. The original replayer (uade players/DeltaMusic1.3,
 * source docs/formats/Replayers/DeliPlayers/Delirium/Delta1.0.s, DM_new_sounddata) does `asl.l #5,d7` and
 * `move.l d7,h_sound(a4)` with no DMACON write: Paula takes the new wave when the current pass ends. The player
 * restarted the wave on every step (delay 0: 50 Hz for every key) and took the offset in a byte (wave 8 played wave 0).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fundamentalHz, renderTicks, FPT } from '@/engine/__tests__/keyboardPreviewHarness';
import { loadSharedWorkletScripts, startWorklet } from '@/engine/__tests__/workletHarness';
import { exportDeltaMusic1 } from '@/lib/export/DeltaMusic1Exporter';
import { previewSong } from '@/engine/wholeSongKeyboard/configKeyboardCopy';
import { DEFAULT_DELTAMUSIC1 } from '@/types/instrument/defaults';
import type { InstrumentConfig } from '@/types/instrument';
import { deltamusic1Transform } from '@/engine/deltamusic1/DeltaMusic1Engine';

const SYNTH = 1; // 448 bytes of waves: 14 waves of 32 bytes
const NOTE = 25;
const TICKS = 40;

/** crusaders1.dm with one long note of the synth on channel 1; wave n is a square of the given level. */
async function play(table: number[], levels: Record<number, number>): Promise<Float32Array> {
  const data = new Uint8Array(readFileSync('public/data/songs/delta-music/crusaders1.dm'));
  const view = new DataView(data.buffer, data.byteOffset);
  const section = (n: number) => { let at = 104; for (let i = 0; i < n; i++) at += view.getUint32(4 + i * 4); return at; };
  const blocks = section(4), inst = section(5 + SYNTH);
  data.fill(0, blocks, section(5));
  data.set([SYNTH, NOTE, 0, 0], blocks + data[section(0)] * 64);
  data.fill(0, inst, inst + 24);
  data[inst] = 64; // attack: full level at once
  data[inst + 8] = 64;
  view.setUint16(inst + 4, 0xffff); // sustain
  data.fill(0, inst + 30, inst + 78);
  data.set(table, inst + 30);
  data.fill(0, inst + 78, section(6 + SYNTH));
  for (const [wave, level] of Object.entries(levels)) {
    const at = inst + 78 + Number(wave) * 32;
    data.fill(level, at, at + 16);
    data.fill(256 - level, at + 16, at + 32);
  }
  loadSharedWorkletScripts();
  const { proc, send } = await startWorklet('deltamusic1', 'DeltaMusic1', deltamusic1Transform);
  await send({ type: 'loadModule', moduleData: data.buffer });
  await send({ type: 'play' });
  return renderTicks(proc, TICKS);
}

/** Every full pass of the wave: its length in frames and the levels heard in it. */
function passes(pcm: Float32Array): { frames: number; levels: number[] }[] {
  const starts = Array.from(pcm.keys()).filter((i) => i > 0 && pcm[i] > 0 && pcm[i - 1] <= 0);
  return starts.slice(1).map((end, i) => ({
    frames: end - starts[i],
    levels: [...new Set(Array.from(pcm.subarray(starts[i], end), (v) => Math.round(Math.abs(v) * 256)))],
  }));
}

describe('Delta Music 1 sound table', () => {
  it('a table step every tick does not restart the wave', async () => {
    const steady = passes(await play([0xfe, 0, 0xff, 1], { 0: 100 }));
    const stepped = passes(await play([0x80, 0, 0xff, 1], { 0: 100 }));
    expect(steady.length).toBeGreaterThan(20);
    expect(stepped).toEqual(steady);
  });

  it('a new wave starts when the current pass ends, never inside it', async () => {
    const heard = passes(await play([0x80, 0, 1, 0xff, 1], { 0: 40, 1: 100 }));
    const lengths = heard.map((p) => p.frames);
    expect(Math.max(...lengths) - Math.min(...lengths)).toBeLessThanOrEqual(1);
    expect(heard.every((p) => p.levels.length === 1)).toBe(true);
    expect(new Set(heard.map((p) => p.levels[0])).size).toBe(2);
  });

  it('wave 8 and up play their own data, and a wave past the data is silent', async () => {
    const level = async (wave: number) => Math.round(256 * Math.max(...await play([0xfe, wave, 0xff, 1], { 0: 10, 8: 80, 13: 100 })));
    expect([await level(0), await level(8), await level(13), await level(127)]).toEqual([10, 80, 100, 0]);
  });

  it('the keyboard preview keeps the pitch of the key with table delay 0', async () => {
    const pitch = async (tableDelay: number, note: number) => {
      const inst = {
        id: 1, name: 'dm1', type: 'synth', synthType: 'DeltaMusic1Synth', effects: [], volume: 0, pan: 0,
        deltaMusic1: { ...DEFAULT_DELTAMUSIC1, attackStep: 64, attackDelay: 0, tableDelay },
      } as unknown as InstrumentConfig;
      const { proc, send } = await startWorklet('deltamusic1', 'DeltaMusic1', deltamusic1Transform);
      await send({ type: 'previewLoad', buffer: await (await exportDeltaMusic1(previewSong(inst))).data.arrayBuffer() });
      await send({ type: 'noteOn', instrument: 0, note, key: 1 });
      return fundamentalHz(renderTicks(proc, 6, 0, 0).subarray(2 * FPT));
    };
    for (const note of [25, 37]) expect((await pitch(0, note)) / (await pitch(127, note))).toBeCloseTo(1, 2);
  });
});
