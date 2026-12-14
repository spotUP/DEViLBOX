// SID 303 acid test song: the 303 must not sound like a second kick ("some 303 sounds sound like kicks so they
// interfere with the kicks"). Measured before the fix: every other kick row started an A-1 (55 Hz) / F-1 (44 Hz)
// from silence, a sub boom at the kick's own pitch (kick tail 49 Hz) and louder than it; the other kick rows held a
// tone-portamento target on the closed filter tail that died in 3-4 frames like a kick (row 4: RMS .039 .014 .002 0).
// LMan's acid line fills the rows around the kick, so on kick rows voice 1 plays a steady pitch above 70 Hz.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const DIR = join(__dirname, '../../../../public/gtultra');
const SONG = join(__dirname, '../../../../public/data/songs/goat-tracker-ultra/test/sid303-acid-test.sng');
const SR = 48000, TICK = SR / 50, SPEED = 6, FIRST = 5, ROWS = 64; // two 32-row patterns, note on frame 5 + 6 * row
interface M { cwrap: (n: string, r: string | null, a: string[]) => (...a: number[]) => number; _malloc: (n: number) => number; HEAPU8: Uint8Array }

async function load(): Promise<M> {
  const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
  const f = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js')) as (o: object) => Promise<M>;
  return f({ wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')), locateFile: () => '/x', print: () => {}, printErr: () => {} });
}

describe('SID 303 acid test song', () => {
  it('303 on the kick rows: steady pitch above 70 Hz, no sub note and no glide under the kick', async () => {
    const m = await load();
    const c = m.cwrap.bind(m);
    c('gt_init', null, ['number', 'number'])(SR, 1);
    const song = readFileSync(SONG);
    const p = m._malloc(song.length);
    m.HEAPU8.set(song, p);
    expect(c('gt_load_sng', 'number', ['number', 'number'])(p, song.length)).toBe(1);
    const regs = c('gt_get_sid_registers', 'number', ['number']);
    const render = c('gt_render_audio', null, ['number', 'number', 'number']);
    const L = m._malloc(TICK * 4), R = m._malloc(TICK * 4);
    c('gt_play', null, ['number', 'number', 'number'])(0, 0, 0);
    const hz: number[] = [];
    for (let f = 0; f < FIRST + SPEED * ROWS; f++) {
      render(L, R, TICK);
      const r = regs(0);
      hz.push(Math.round(((m.HEAPU8[r] | (m.HEAPU8[r + 1] << 8)) * 985248) / 16777216));
    }
    const bad: string[] = [];
    for (let row = 0; row < ROWS; row += 4) {
      const frames = hz.slice(FIRST + SPEED * row, FIRST + SPEED * (row + 1));
      if (Math.min(...frames) < 70 || new Set(frames).size > 1) bad.push(`row ${row}: ${frames.join(' ')} Hz`);
    }
    expect(bad).toEqual([]);
  }, 30000);
});
