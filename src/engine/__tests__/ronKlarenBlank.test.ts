/**
 * Ron Klaren New Song: the blank template plays silence through the shipped
 * Ron Klaren WASM replayer, a note typed on it saves into the track data and
 * that saved module sounds, and unedited modules save byte-identical.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { parseRonKlarenFile } from '@lib/import/formats/RonKlarenParser';
import { exportRonKlaren } from '@lib/export/RonKlarenExporter';
import { setGridBaseline, baselineOf } from '@lib/song/gridBaseline';

const ROOT = resolve(__dirname, '../../..');
const BLANK = resolve(ROOT, 'public/templates/ronklaren-blank.rk');
const SOURCE = resolve(ROOT, 'public/templates/ronklaren.rk');
const SONG = resolve(ROOT, 'public/data/songs/ron-klaren/astra 2.rk');

/* eslint-disable @typescript-eslint/no-explicit-any */
async function loadModule(): Promise<any> {
  const src = readFileSync(resolve(ROOT, 'public/ronklaren/RonKlaren.js'), 'utf8');
  const factory = new Function('self', `${src}\n;return createRonKlaren;`)({ location: { href: 'file:///rk/' } });
  return factory({ wasmBinary: readFileSync(resolve(ROOT, 'public/ronklaren/RonKlaren.wasm')) });
}

/** RMS of the first four seconds the replayer renders from a module. */
async function songRms(data: Uint8Array): Promise<number> {
  const m = await loadModule();
  const dp = m._malloc(data.length);
  m.HEAPU8.set(data, dp);
  const h = m._rk_create(dp, data.length, 44100);
  expect(h).not.toBe(0);
  const frames = 4096;
  const buf = m._malloc(frames * 8);
  let sum = 0;
  let n = 0;
  for (let b = 0; b < 44; b++) {
    m._rk_render(h, buf, frames);
    const out = new Float32Array(m.HEAPU8.buffer, buf, frames * 2);
    for (let i = 0; i < out.length; i++) sum += out[i] * out[i];
    n += out.length;
  }
  return Math.sqrt(sum / n);
}

function parse(data: Uint8Array, name: string) {
  const song = parseRonKlarenFile(data, name);
  expect(song).not.toBeNull();
  return song!;
}

describe('Ron Klaren blank template', () => {
  it('the source module sounds and the blank is silent', async () => {
    expect(await songRms(new Uint8Array(readFileSync(SOURCE)))).toBeGreaterThan(1e-3);
    expect(await songRms(new Uint8Array(readFileSync(BLANK)))).toBeLessThan(1e-4);
  }, 60_000);

  it('the blank grid is empty and keeps every instrument of the source', () => {
    const blank = parse(new Uint8Array(readFileSync(BLANK)), 'ronklaren-blank.rk');
    const source = parse(new Uint8Array(readFileSync(SOURCE)), 'ronklaren.rk');
    const notes = blank.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows.filter((r) => r.note !== 0)));
    expect(notes).toEqual([]);
    expect(blank.instruments.length).toBe(source.instruments.length);
  });

  it('a note typed on the blank saves, reopens and sounds', async () => {
    const blank = parse(new Uint8Array(readFileSync(BLANK)), 'ronklaren-blank.rk');
    setGridBaseline(baselineOf(blank.patterns));
    const cell = blank.patterns[0].channels[0].rows[0];
    cell.note = 37;
    cell.instrument = 6;
    const out = await exportRonKlaren(blank);
    expect(out.warnings).toEqual([]);
    const again = parse(out.data, 'ronklaren-blank.rk');
    expect(again.patterns[0].channels[0].rows[0].note).toBe(37);
    expect(again.patterns[0].channels[0].rows[0].instrument).toBe(6);
    expect(await songRms(out.data)).toBeGreaterThan(1e-3);
  }, 60_000);

  it('a note typed on the blank shows, once saved, with the rest that ends it and nothing else; cleared, the grid is empty again', async () => {
    const shown = (song: ReturnType<typeof parse>) => song.patterns.flatMap((p, pi) => p.channels.flatMap((c, ch) =>
      c.rows.flatMap((x, r) => (x.note ? [[pi, ch, r, x.instrument]] : []))));
    const blank = parse(new Uint8Array(readFileSync(BLANK)), 'ronklaren-blank.rk');
    setGridBaseline(baselineOf(blank.patterns));
    Object.assign(blank.patterns[0].channels[1].rows[5], { note: 37, instrument: 6 });
    const typed = parse((await exportRonKlaren(blank)).data, 'ronklaren-blank.rk');
    expect(shown(typed)).toEqual([[0, 1, 5, 6], [0, 1, 6, 1]]);

    setGridBaseline(baselineOf(typed.patterns));
    Object.assign(typed.patterns[0].channels[1].rows[5], { note: 0, instrument: 0 });
    const out = await exportRonKlaren(typed);
    setGridBaseline(null);
    expect(out.warnings).toEqual([]);
    expect(shown(parse(out.data, 'ronklaren-blank.rk'))).toEqual([]);
    expect(await songRms(out.data)).toBeLessThan(1e-4);
  }, 60_000);

  it('unedited modules save byte-identical', async () => {
    for (const file of [BLANK, SONG]) {
      const data = new Uint8Array(readFileSync(file));
      const song = parse(data, file.split('/').pop()!);
      setGridBaseline(baselineOf(song.patterns));
      const out = await exportRonKlaren(song);
      expect(Buffer.compare(Buffer.from(out.data), Buffer.from(data)), file).toBe(0);
    }
  });
});
