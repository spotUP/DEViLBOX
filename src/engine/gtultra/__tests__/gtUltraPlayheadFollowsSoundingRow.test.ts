/**
 * The GT Ultra playhead must name the row that is sounding, not the row the
 * playroutine fetched ahead of it. GoatTracker fetches a row gatetimer ticks
 * before its TICK0 and moves pattptr/songptr on at once, so gt_get_current_row
 * leads the audio by a row plus the gate window. gt_get_play_row latches at
 * TICK0, the tick where the note's gate opens: every channel-0 gate-on must
 * fall within one tick of the row change the playhead reports.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const ROOT = join(__dirname, '../../../..');
const DIR = join(ROOT, 'public/gtultra');
const SONG = join(ROOT, 'public/data/songs/goat-tracker-ultra/$3jammar-akhbar.sng');
const SR = 48000;
const BLOCK = 128;
const TICK_FRAMES = SR / 50;

interface GTModule {
  cwrap: (n: string, r: string | null, a: string[]) => (...args: number[]) => number;
  _malloc: (n: number) => number;
  HEAPU8: Uint8Array;
  _gt_get_play_row?: unknown;
}

describe('GT Ultra playhead follows the sounding row', () => {
  it('reports each row change on the tick its channel-0 note gates on', async () => {
    const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
    const factory = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(
      createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js'),
    ) as (o: object) => Promise<GTModule>;
    const m = await factory({
      wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')),
      locateFile: () => '/nonexistent', print: () => {}, printErr: () => {},
    });
    const c = m.cwrap.bind(m);
    c('gt_init', null, ['number', 'number'])(SR, 0);
    const sng = readFileSync(SONG);
    const p = m._malloc(sng.length);
    m.HEAPU8.set(sng, p);
    c('gt_load_sng', 'number', ['number', 'number'])(p, sng.length);
    const row = c(m._gt_get_play_row ? 'gt_get_play_row' : 'gt_get_current_row', 'number', []);
    const regs = c('gt_get_sid_registers', 'number', ['number']);
    const render = c('gt_render_audio', null, ['number', 'number', 'number']);
    c('gt_play', null, ['number', 'number', 'number'])(0, 0, 0);
    const L = m._malloc(BLOCK * 4), R = m._malloc(BLOCK * 4);

    let prevRow = row(), lastChange = 0, prevGate = 0, frame = 0;
    const gaps: number[] = [];
    for (let b = 0; b < (SR * 12) / BLOCK; b++) {
      render(L, R, BLOCK);
      frame += BLOCK;
      const r = row();
      if (r !== prevRow) { prevRow = r; lastChange = frame; }
      const rp = regs(0);
      const gate = rp ? m.HEAPU8[rp + 4] & 1 : 0;
      if (gate && !prevGate && frame > TICK_FRAMES * 10) gaps.push(frame - lastChange);
      prevGate = gate;
    }
    expect(gaps.length).toBeGreaterThanOrEqual(4);
    expect(Math.max(...gaps)).toBeLessThan(TICK_FRAMES);
  });
});
