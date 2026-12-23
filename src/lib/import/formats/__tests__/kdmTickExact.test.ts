/**
 * KDM: every voice the player starts, against the grid, in every tick. The player is the one this app plays KDM with
 * (the shipped public/kdm WASM, kdm-wasm/src/kdm_engine.c); its song state is read from the heap. Only two songs exist.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { songFile } from '@/test/songPath';
import { decodeKdmModule } from '../kdmGrid';
import { parseKdmFile } from '../KdmParser';

const DIR = resolve(process.cwd(), 'public/kdm');
/** Byte offsets in the player's state `g` (kdm_engine.c). */
const G = { next: 1104, counter: 1112, waves: 1120, waveSize: 56, noteInc: 15472, voices: 35952, voiceSize: 88 };
const TICK_FRAMES = 400;

interface KdmModuleWasm {
  HEAPU8: Uint8Array;
  _malloc(n: number): number;
  _kdm_set_bank(p: number, n: number): number;
  _kdm_open(p: number, n: number): number;
  _kdm_total_ticks(): number;
  _kdm_render(p: number, frames: number): number;
}

/** Per tick: the started voices as `channel/wave/pitch step/left/right/frequency effect/volume effect`, and the events read so far. */
async function playerTrace(song: Uint8Array, notes: number, tracks: number) {
  const holder: { exports: unknown } = { exports: {} };
  const source = readFileSync(resolve(DIR, 'Kdm.js'), 'utf8').replace(/import\.meta\.url/g, "'.'").replace(/export\s+default\s+\w+;?/g, '');
  new Function('module', 'exports', 'require', '__dirname', '__filename', 'self', source)(
    holder, holder.exports, createRequire(import.meta.url), DIR, resolve(DIR, 'Kdm.js'), { location: { href: '' } });
  const m = await (holder.exports as (o: object) => Promise<KdmModuleWasm>)({ wasmBinary: readFileSync(resolve(DIR, 'Kdm.wasm')), print() {}, printErr() {} });
  const put = (b: Uint8Array): number => { const p = m._malloc(b.length); m.HEAPU8.set(b, p); return p; };
  const bank = new Uint8Array(readFileSync(songFile('waves.kwv')));
  expect(m._kdm_set_bank(put(bank), bank.length)).toBe(1);
  expect(m._kdm_open(put(song), song.length)).toBe(1);
  const out = m._malloc(TICK_FRAMES * 8);

  const w = new Int32Array(m.HEAPU8.buffer);
  const word = w.findIndex((_, i) => w[i] === 1 && w[i + 1] === 48000 && w[i + 2] === TICK_FRAMES && w[i + 4] === notes && w[i + 5] === tracks);
  expect(word).toBeGreaterThan(0);
  const g = word * 4;
  const view = (): DataView => new DataView(m.HEAPU8.buffer);
  const long = (v: DataView, at: number): number => Number(v.getBigInt64(at, true));

  const first = long(view(), g + G.counter);
  const ticks: Array<{ started: string[]; read: number }> = [];
  const total = m._kdm_total_ticks();
  const before = new Array<number>(16).fill(0);
  for (let t = 0; t < total; t++) {
    expect(m._kdm_render(out, TICK_FRAMES)).toBe(TICK_FRAMES);
    const v = view(), started: string[] = [];
    for (let i = 0; i < 16; i++) {
      const x = g + G.voices + i * G.voiceSize, wave = v.getInt32(x, true), pos = long(v, x + 8), inc = long(v, x + 32);
      const length = long(v, g + G.waves + wave * G.waveSize + 8);
      // A started voice stands one tick past the head of its wave, where a playing one was not a tick before.
      if (inc > 0 && pos === -length * 4096 + TICK_FRAMES * inc && pos !== before[i] + TICK_FRAMES * inc) {
        started.push([v.getInt32(x + 80, true), wave, long(v, x + 24), v.getInt32(x + 40, true), v.getInt32(x + 44, true), v.getInt32(x + 56, true), v.getInt32(x + 60, true)].join('/'));
      }
      before[i] = pos;
    }
    ticks.push({ started: started.sort(), read: v.getInt32(g + G.next, true) });
  }
  /** The pitch step the player gives a pitch byte on a wave (increment()). */
  const step = (wave: number, pitch: number): number => {
    const v = view(), fine = v.getInt32(g + G.waves + wave * G.waveSize + 32, true);
    return Number((v.getBigInt64(g + G.noteInc + (pitch & 0xff) * 8, true) * BigInt(fine + 748)) >> 24n);
  };
  return { ticks, first, step };
}

describe.each(['flysong.kdm', 'kdmsong.kdm'])('%s: the grid shows what the player starts', (name) => {
  it('every note at its tick with its wave, pitch, volume, panning and effect, and no other', async () => {
    const bytes = new Uint8Array(readFileSync(songFile(name)));
    const m = decodeKdmModule(bytes)!;
    const song = parseKdmFile(bytes, name)!;
    const { ticks, first, step } = await playerTrace(bytes, m.notes, m.tracks);
    expect(first).toBe(m.times[0]);
    // 300 BPM: a tracker tick is 1/120 s, the player's own tick.
    expect(song.initialBPM).toBe(300);

    const wrong: string[] = [];
    let events = 0, notes = 0;
    ticks.forEach(({ started, read }, tick) => {
      const row = tick / song.initialSpeed;
      const want: string[] = [];
      if (Number.isInteger(row)) {
        song.patterns[Math.floor(row / 64)]?.channels.forEach((c, ch) => {
          const cell = c.rows[row % 64];
          if (cell.note === 0) return;
          events++;
          if (cell.note === 97) return;
          notes++;
          const wave = cell.instrument - 1;
          want.push([ch, wave, step(wave, cell.note - 15), cell.volume - 0x10, cell.eff2, cell.effTyp, cell.eff].join('/'));
        });
      }
      // The volume column has 64 steps for the player's 256.
      const got = started.map((s) => { const f = s.split('/').map(Number); f[3] >>= 2; return f.join('/'); }).sort();
      if (got.join() !== want.sort().join()) wrong.push(`tick ${tick}: player ${got} grid ${want}`);
      if (events !== read) wrong.push(`tick ${tick}: player read ${read} events, grid ${events}`);
    });
    expect(notes).toBeGreaterThan(100);
    // The player ends on the tick of the last event without reading it; the grid shows those events too.
    const end = m.times[m.notes - 1];
    expect(ticks.length).toBe(end - first);
    expect(events).toBe(m.times.filter((t) => t < end).length);
    expect(wrong.slice(0, 10)).toEqual([]);
  }, 60000);
});
