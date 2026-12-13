/**
 * EDLIB-D00-SCROLL (2026-12-13): `.d00` and `.edl` songs played but the pattern stood still.
 * The AdPlug WASM had no row for them: it reported position 0 for the whole song, and the
 * grid was a guess filled up to 256 patterns. Grid and position now both come from the
 * D00 player's own sequence reads.
 */
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';

interface AdPlugModule {
  HEAPU8: Uint8Array;
  _malloc(n: number): number;
  _adplug_init(rate: number): number;
  _adplug_load(data: number, len: number, name: number): number;
  _adplug_render(buf: number, frames: number): number;
  _adplug_get_position(): number;
  _adplug_get_row(): number;
  _adplug_get_patterns(): number;
  _adplug_get_speed(): number;
  _adplug_get_note(pattern: number, row: number, channel: number): number;
}

const ADLIB = join(process.cwd(), 'public/data/songs/ad-lib');
const SECONDS = 10;

/** One song per D00 version, plus packed EdLib. */
function songs(): Array<[string, string]> {
  const all = readdirSync(ADLIB, { recursive: true }).map(String).sort();
  const byVersion = new Map<string, string>();
  for (const f of all.filter((n) => n.toLowerCase().endsWith('.d00'))) {
    const d = readFileSync(join(ADLIB, f));
    const version = d.subarray(0, 3).toString('latin1') === 'JCH' ? `v${d[7]}` : 'old style';
    if (!byVersion.has(version)) byVersion.set(version, f);
  }
  const packed = all.find((n) => n.toLowerCase().endsWith('.edl')
    && readFileSync(join(ADLIB, n)).subarray(0, 4).toString('hex') === '0006fefd');
  return [...byVersion, ['packed .edl', packed ?? 'missing']];
}

async function play(file: string) {
  const js = readFileSync(join(process.cwd(), 'public/adplug/AdPlugPlayer.js'), 'utf8');
  const factory = new Function(`${js}\nreturn createAdPlugPlayer;`)() as
    (opts: Record<string, unknown>) => Promise<AdPlugModule>;
  const m = await factory({ wasmBinary: readFileSync(join(process.cwd(), 'public/adplug/AdPlugPlayer.wasm')) });
  m._adplug_init(44100);
  const put = (b: Uint8Array) => { const p = m._malloc(b.length); m.HEAPU8.set(b, p); return p; };
  const data = readFileSync(join(ADLIB, file));
  const name = new TextEncoder().encode(`${file.split('/').pop()}\0`);
  expect(m._adplug_load(put(data), data.length, put(name))).toBe(0);

  const rows: number[] = [];
  const buf = m._malloc(512 * 4);
  for (let frames = 0; frames < 44100 * SECONDS; frames += 512) {
    if (!m._adplug_render(buf, 512)) break;
    const row = m._adplug_get_position() * 64 + m._adplug_get_row();
    if (row !== rows[rows.length - 1]) rows.push(row);
  }
  return { m, rows };
}

describe('EdLib songs scroll', () => {
  it.each(songs())('%s: %s', async (_version, file) => {
    const { m, rows } = await play(file);
    expect(rows.length, 'rows passed in 10 s').toBeGreaterThan(20);
    expect(rows, 'one row at a time, never back').toEqual(rows.map((_, i) => rows[0] + i));
    expect(rows[rows.length - 1]).toBeLessThan(m._adplug_get_patterns() * 64);
    expect(m._adplug_get_speed()).toBeGreaterThan(0);

    const notes = rows.filter((r) => Array.from({ length: 9 }, (_, c) => m._adplug_get_note(r >> 6, r & 63, c) & 0xff)
      .some((n) => n > 0 && n < 97));
    expect(notes.length, 'rows with a note among those played').toBeGreaterThan(0);
  }, 60_000);
});
