/**
 * The Ron Klaren playhead runs on the replayer's own tick count (rk_tick_count -> RonKlarenEngine
 * GridFollow), not the TS scheduler's rounded BPM: tick 1 reads grid row 0, tick 2 writes it to Paula
 * (heard), and the count runs at the CIA rate. Before, the engine posted no position (owner: rk.journey audio/video out of sync).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { parseRonKlarenFile } from '@/lib/import/formats/RonKlarenParser';
import { GridFollow, songTickGrid } from '@engine/replayer/tickGridFollow';

const ROOT = resolve(__dirname, '../../..');
const SONG = resolve(ROOT, 'public/data/songs/ron-klaren/rk.journey');
const RATE = 44100;

/* eslint-disable @typescript-eslint/no-explicit-any */
async function loadModule(): Promise<any> {
  const src = readFileSync(resolve(ROOT, 'public/ronklaren/RonKlaren.js'), 'utf8');
  const factory = new Function('self', `${src}\n;return createRonKlaren;`)({ location: { href: 'file:///rk/' } });
  return factory({ wasmBinary: readFileSync(resolve(ROOT, 'public/ronklaren/RonKlaren.wasm')) });
}

describe('Ron Klaren tick position', () => {
  it('tick 1 sounds grid row 0 and the count runs at the song tempo', async () => {
    const bytes = new Uint8Array(readFileSync(SONG));
    const song = parseRonKlarenFile(bytes, 'rk.journey')!;
    const m = await loadModule();
    const dp = m._malloc(bytes.length);
    m.HEAPU8.set(bytes, dp);
    const h = m._rk_create(dp, bytes.length, RATE);
    expect(h).not.toBe(0);
    expect(m._rk_tick_count(h)).toBe(0);

    const buf = m._malloc(2 * 4);
    let firstSoundTick = -1;
    const frames = RATE * 20;
    for (let f = 0; f < frames && firstSoundTick < 0; f++) {
      m._rk_render(h, buf, 1);
      const out = new Float32Array(m.HEAPU8.buffer, buf, 2);
      if (out[0] !== 0 || out[1] !== 0) firstSoundTick = m._rk_tick_count(h);
    }
    // Row 0 is read on tick 1 and heard from tick 2 (apply_hardware runs a tick behind parse_track_data).
    expect(firstSoundTick).toBe(2);
    const row0Notes = song.patterns[song.songPositions[0]].channels.filter((c) => (c.rows[0]?.note ?? 0) > 0).length;
    expect(row0Notes).toBeGreaterThan(0);

    // 30 s of song: the count runs at the CIA rate the parser's BPM rounds (BPM / 2.5 ticks per second).
    m._rk_select_subsong(h, 0);
    const big = m._malloc(4096 * 8);
    for (let n = 0; n < 30 * RATE; n += 4096) m._rk_render(h, big, Math.min(4096, 30 * RATE - n));
    const tickHz = m._rk_tick_count(h) / 30;
    expect(Math.abs(tickHz - song.initialBPM / 2.5)).toBeLessThan(0.5 / 2.5 + 0.05);

    // The engine's follow: tick count - 1 through the song's grid (RonKlarenEngine 'position').
    const follow = new GridFollow();
    follow.setGrid(songTickGrid(song));
    const seen: Array<{ songPos: number; row: number }> = [];
    follow.onPosition((p) => seen.push(p));
    const speed = song.initialSpeed;
    follow.followTicks(2 - 2);
    follow.followTicks(2 + 3 * speed - 2);
    expect(seen).toEqual([{ songPos: 0, row: 0, ticks: 0 }, { songPos: 0, row: 3, ticks: 3 * speed }]);
  });
});
