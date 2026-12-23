/**
 * PMD: the part state PMDGrid.ts reads, against the part state of the driver this app plays PMD with (the shipped
 * public/pmdmini WASM), in every tick. The corpus holds one real song (ah01.m); a second one is compared when the local
 * Modland cache has it. The songs written here use what those two do not: ADPCM, PPZ8, the extra FM 3 parts, portamento,
 * masks, nested loops, one-note volumes, all tempo commands and a repeated key.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { applyPmdGridEdits, buildPmdGrid, PmdReader, PMD_DRUM_NOTE, PMD_ROWS_PER_PATTERN } from '../PMDGrid';
import { parsePMDFile } from '../PMDParser';
import { exportPmd } from '@/lib/export/PMDExporter';
import { NOTE_OFF_VALUE, noteValueToPitch } from '@/lib/tracker/noteValue';

const DIR = resolve(process.cwd(), 'public/pmdmini');
const REAL = new Uint8Array(readFileSync(resolve(process.cwd(), 'public/data/songs/pmd/ah01.m')));
const SECOND = resolve(process.cwd(), 'server/data/modland-cache/files/pub__modules__PMD___unknown__Ash__ah34.m');

interface PmdminiModule {
  HEAPU8: Uint8Array;
  _malloc(n: number): number;
  _pmdmini_wasm_init(rate: number): void;
  _pmdmini_wasm_load(p: number, n: number): number;
  _pmdmini_wasm_render(p: number, frames: number): number;
}

/** Word offsets in the driver's part work area (QQ) and its global one (OPEN_WORK), pmdwin.h. */
const QQ = { address: 0, length: 2, fnum: 4, volume: 10, shift: 11, nextVolume: 21, voice: 41, key: 76 };
const OPEN = { rhythm: 29, loops: 38, tempo: 39, clock: 44, drums: 59 };

/** The frequency word the driver holds, by `tick:part`. */
type Pitches = Map<string, number>;

/** One line per tick: `part:address/length/key/voice/volume/next volume/shift` of every part that plays. */
async function driverTrace(song: Uint8Array, ticks: number, pitches?: Pitches): Promise<string[][]> {
  const holder: { exports: unknown } = { exports: {} };
  const source = readFileSync(resolve(DIR, 'Pmdmini.js'), 'utf8').replace(/import\.meta\.url/g, "'.'").replace(/export\s+default\s+\w+;?/g, '');
  new Function('module', 'exports', 'require', '__dirname', '__filename', `${source};module.exports=createPmdmini`)(
    holder, holder.exports, createRequire(import.meta.url), DIR, resolve(DIR, 'Pmdmini.js'));
  const m = await (holder.exports as (o: object) => Promise<PmdminiModule>)({ wasmBinary: readFileSync(resolve(DIR, 'Pmdmini.wasm')), print() {}, printErr() {} });
  m._pmdmini_wasm_init(44100);
  const p = m._malloc(song.length), out = m._malloc(16);
  m.HEAPU8.set(song, p);
  expect(m._pmdmini_wasm_load(p, song.length)).toBe(0);

  // OPEN_WORK is 24 part pointers and then the pointer to the song area, one byte into the driver's copy of the file
  const heap = Buffer.from(m.HEAPU8.buffer), words = new Int32Array(m.HEAPU8.buffer);
  let open = -1, base = 0;
  for (let i = heap.indexOf(song.subarray(0, 26)); i >= 0; i = heap.indexOf(song.subarray(0, 26), i + 1)) {
    for (let k = 24; k < words.length; k++) {
      if (words[k] === i + 1 && words.subarray(k - 24, k).every((x) => x > 1000 && x % 4 === 0)) { open = k - 24; base = i + 1; }
    }
  }
  expect(open).toBeGreaterThan(0);

  const lines: string[][] = [];
  let clock = -1;
  for (let frame = 0; lines.length <= ticks && frame < 44100 * 600; frame++) {
    m._pmdmini_wasm_render(out, 1);
    const w = new Int32Array(m.HEAPU8.buffer);
    if (w[open + OPEN.clock] === clock) continue;
    clock = w[open + OPEN.clock];
    const line = [`tempo ${w[open + OPEN.tempo]} loops ${w[open + OPEN.loops]} drums ${w[open + OPEN.drums]}`];
    for (let i = 0; i < 24; i++) {
      const q = w[open + i] / 4;
      if (i === 14 || i === 15 || !w[q]) continue;
      pitches?.set(`${lines.length - 1}:${i}`, w[q + QQ.fnum]);
      line.push(`${i}:${[w[q] - base, w[q + QQ.length] & 0xff, w[q + QQ.key], w[q + QQ.voice], w[q + QQ.volume], w[q + QQ.nextVolume], w[q + QQ.shift]].join('/')}`);
    }
    lines.push(line);
  }
  return lines.slice(1); // the first look is before the first tick
}

function readerTrace(song: Uint8Array, ticks: number): string[][] {
  const reader = new PmdReader(song);
  return Array.from({ length: ticks }, () => {
    reader.tick();
    return [
      `tempo ${reader.tempo} loops ${reader.loops} drums ${reader.drums}`,
      ...reader.parts.flatMap((p, i) => (p.address < 0 ? [] : [`${i}:${[p.address, p.length & 0xff, p.key, p.voice, p.volume, p.nextVolume, p.shift].join('/')}`])),
    ];
  });
}

/** Ticks whose lines differ, with the first difference. */
async function wrongTicks(song: Uint8Array, ticks: number): Promise<{ wrong: number; compared: number; first: string }> {
  const want = await driverTrace(song, ticks), got = readerTrace(song, want.length);
  let wrong = 0, first = '';
  want.forEach((line, t) => {
    if (line.join(' ') === got[t].join(' ')) return;
    wrong++;
    first ||= `tick ${t}: driver ${line.filter((x) => !got[t].includes(x)).join(' ')} | reader ${got[t].filter((x) => !line.includes(x)).join(' ')}`;
  });
  return { wrong, compared: want.length, first };
}

type Bytes = Array<number | string>;
/**
 * A song file from part streams. A string `name` in a stream marks an address, `@name` is its word.
 * A loop is F9 `back` @end ... F8 `end` count counter @back.
 * Parts: 0..5 FM, 6..8 SSG, 9 ADPCM, 10 rhythm; `extra` holds streams that only commands start.
 */
function makeSong(parts: Record<number, Bytes>, rhythms: Bytes[] = [], extra: Bytes[] = []): Uint8Array {
  const out: number[] = Array(24).fill(0), names = new Map<string, number>(), links: Array<[number, string]> = [];
  const put = (bytes: Bytes): number => {
    const at = out.length;
    for (const b of bytes) {
      if (typeof b === 'number') out.push(b);
      else if (b[0] === '@') { links.push([out.length, b.slice(1)]); out.push(0, 0); } else names.set(b, out.length);
    }
    return at;
  };
  const word = (o: number, v: number): void => { out[o] = v & 255; out[o + 1] = v >> 8; };
  for (let i = 0; i < 11; i++) word(i * 2, put([...(parts[i] ?? []), 0x80]));
  extra.forEach((s) => put([...s, 0x80]));
  const at = rhythms.map((r) => put([...r, 0xff]));
  word(22, out.length);
  at.forEach((a) => out.push(a & 255, a >> 8));
  out.push(0, 0);
  links.forEach(([o, name]) => word(o, names.get(name)!));
  return Uint8Array.from([0, ...out]);
}

const SONGS: Record<string, Uint8Array> = {
  'shifts, repeats, rests, ties and gates': makeSong({
    0: [0xf6, 0xff, 3, 0xfd, 100, 0xfe, 4, 0x40, 24, 0xfb, 0x40, 12, 0xf5, 5, 0x4a, 12, 0x0c, 12, 0xe7, 0xf0, 0x02, 24, 0xb2, 3, 0x45, 12, 0x0f, 12, 0x0c, 12, 0xf5, 0, 0xb2, 0, 0xc4, 128, 0x7b, 24, 0xc1, 0x50, 24],
    6: [0xf6, 0xfd, 12, 0x30, 24, 0xf5, 0xfe, 0x31, 24, 0xf5, 0, 0x3f, 48, 0x41, 96],
  }),
  'volumes and one-note volumes': makeSong({
    0: [0xf6, 0xf4, 0x40, 12, 0xf3, 0x41, 12, 0xe3, 30, 0x42, 12, 0xe2, 100, 0x43, 12, 0xde, 9, 0x44, 12, 0x45, 12, 0xdd, 200, 0x0f, 12, 0x46, 12, 0x47, 12],
    7: [0xf6, 0xf4, 0x40, 12, 0xf3, 0x41, 12, 0xe3, 9, 0x42, 12, 0xe2, 3, 0x43, 12, 0xde, 9, 0x44, 12, 0x45, 12, 0xdd, 20, 0x46, 12, 0x47, 24],
    9: [0xf6, 0xff, 2, 0xf4, 0x40, 12, 0xf3, 0x65, 12, 0xe3, 30, 0x62, 12, 0xe2, 100, 0x43, 12, 0xde, 9, 0x44, 12, 0x45, 12, 0xdd, 200, 0x46, 36],
  }),
  'nested loops, loop exits and an endless loop': makeSong({
    0: [0xf9, 'backA', '@endA', 0xf9, 'backB', '@endB', 0x40, 6, 0xf8, 'endB', 3, 0, '@backB', 0xf7, '@endA', 0x42, 12, 0xf8, 'endA', 2, 0, '@backA', 0xf6, 0x44, 48],
    1: [0x43, 24, 0xf9, 'backE', '@endE', 0x45, 8, 0x47, 8, 0xf8, 'endE', 0, 0, '@backE'],
  }),
  'every tempo command': makeSong({
    0: [0xf6, 0xfc, 180, 0x40, 6, 0xfc, 0xff, 90, 0x40, 6, 0xfc, 0xfe, 20, 0x40, 6, 0xfc, 0xfd, 0xe0, 0x40, 6, 0xfc, 0xfd, 40, 0x40, 6, 0xfc, 0xfe, 0x90, 0x40, 6, 0xfc, 0xff, 5, 0x40, 6, 0xfc, 200],
  }),
  'portamento and masks': makeSong({
    0: [0xf6, 0xda, 0x40, 0x47, 24, 0xc0, 1, 0x40, 12, 0xc1, 0xda, 0x40, 0x41, 12, 0xc0, 0, 0x42, 24, 0xcf, 0, 0x43, 12, 0xcf, 0xf0, 0x44, 12],
    6: [0xf6, 0xf5, 2, 0xda, 0x30, 0x2a, 24, 0x0c, 24, 0xc0, 1, 0x40, 24, 0xc0, 0, 0xf5, 0, 0x33, 24],
    9: [0xf6, 0xda, 0x50, 0x55, 48, 0x60, 24, 0x6b, 24],
  }),
  'rhythm patterns': makeSong({ 10: [0xf6, 0, 0xfd, 10, 1, 0, 0xeb, 1] }, [
    [0x80, 1, 24, 0x80, 2, 12, 0x0f, 12], [0xfd, 13, 0x81, 0x80, 24, 0x82, 5, 24, 0xfa, 0, 0, 0x0f, 24],
  ]),
  'extra FM 3 and PPZ8 parts': makeSong({
    2: [0xcf, 0x10, 0xc6, '@e1', '@e2', 0, 0, 0xf6, 0x40, 96],
    9: [0xb4, '@z1', '@z2', ...Array<number>(12).fill(0), 0xf6, 0x50, 96],
  }, [], [
    ['e1', 0xcf, 0x20, 0xf6, 0x41, 48, 0x42, 48], ['e2', 0xf6, 0x44, 96],
    ['z1', 0xff, 1, 0xf6, 0x47, 24, 0x0f, 24, 0x7b, 48], ['z2', 0xff, 2, 0xfd, 90, 0xf6, 0x37, 96],
  ]),
  'a song that stops': makeSong({ 0: [0x40, 24, 0x42, 24], 6: [0x30, 12, 0x0f, 12] }),
};

describe('PMD parts, tick by tick against the driver', () => {
  it('reads ah01.m as the driver does', async () => {
    const grid = buildPmdGrid(REAL)!;
    const r = await wrongTicks(REAL, grid.ticks + 500);
    expect(r.first).toBe('');
    expect(r.compared).toBeGreaterThan(1000);
  });

  it.skipIf(!existsSync(SECOND))('reads ah34.m as the driver does', async () => {
    const song = new Uint8Array(readFileSync(SECOND)), grid = buildPmdGrid(song)!;
    const r = await wrongTicks(song, grid.ticks + 500);
    expect(r.first).toBe('');
  });

  it.each(Object.keys(SONGS))('reads %s as the driver does', async (name) => {
    const r = await wrongTicks(SONGS[name], 700);
    expect(r.first).toBe('');
    expect(r.compared).toBeGreaterThan(40);
  });

  it('compares the extra parts too, and sees one changed key', async () => {
    const extra = readerTrace(SONGS['extra FM 3 and PPZ8 parts'], 20).at(-1)!.map((x) => x.split(':')[0]);
    expect(extra).toEqual(expect.arrayContaining(['2', '9', '11', '12', '16', '17']));
    const song = SONGS['a song that stops'], other = song.slice();
    other[song.indexOf(0x42)] = 0x43;
    const want = await driverTrace(song, 60), got = readerTrace(other, want.length);
    expect(want.filter((line, t) => line.join() !== got[t].join()).length).toBeGreaterThan(0);
  });
});

describe('PMD grid', () => {
  const grid = buildPmdGrid(REAL)!;
  /** Grid cell of a placed note, as `pattern:channel:row`, in song order. */
  const cells = [...grid.placed].map(([key, pl]) => { const [p, c, r] = key.split(':').map(Number); return { p, c, r, pl, tick: (p * PMD_ROWS_PER_PATTERN + r) * grid.rowTicks }; });

  it('shows title, composer and the voices of the song', () => {
    const song = parsePMDFile(REAL.slice().buffer);
    expect(song.name).toContain('Miniature Town');
    expect(song.author).toBe('Kazuhiro.Kanae');
    expect(grid.instruments.map((x) => [x.kind, x.number])).toEqual([['fm', 72], ['fm', 86], ['fm', 244], ['fm', 245], ['ssg', 0]]);
    // The file stores no voice names, so none are shown.
    expect(song.instruments.map((x) => x.name)).toEqual(['', '', '', '', '']);
  });

  it('names FM key 0x40 and SSG key 0x30 C-4 (261.6 Hz in the frequency tables)', () => {
    const g = buildPmdGrid(SONGS['a song that stops'])!;
    expect(g.stops).toBe(true);
    expect(g.patterns[0].channels.map((c) => c.rows[0].note)).toEqual([49, 49]);
    expect(g.patterns[0].channels[1].rows[1].note).toBe(NOTE_OFF_VALUE);
  });

  it('writes note, note off and drum edits, and refuses the rest', () => {
    const copy = structuredClone(grid.patterns);
    expect(applyPmdGridEdits(REAL, copy)).toMatchObject({ patched: 0, warnings: [] });
    const drumSong = SONGS['rhythm patterns'], drums = buildPmdGrid(drumSong)!, hit = structuredClone(drums.patterns);
    const bass = hit[0].channels.findIndex((c) => c.name === 'Drum Bass Drum');
    hit[0].channels[bass].rows[0] = { ...hit[0].channels[bass].rows[0], note: 0, instrument: 0 };
    const cut = applyPmdGridEdits(drumSong, hit);
    expect(cut.warnings).toEqual([]);
    expect(buildPmdGrid(cut.data)!.patterns[0].channels.find((c) => c.name === 'Drum Bass Drum')?.rows[0].note ?? 0).toBe(0);
    expect(PMD_DRUM_NOTE).toBe(49);
  });

  it('names every note of ah01.m by the frequency the driver sets', async () => {
    const pitches: Pitches = new Map();
    await driverTrace(REAL, grid.ticks, pitches);
    const wrong: string[] = [];
    let compared = 0;
    for (const { p, c, r, pl, tick } of cells) {
      if (pl.drum >= 0 || pl.note === NOTE_OFF_VALUE) continue;
      const word = pitches.get(`${tick}:${pl.part}`) ?? 0;
      const hz = pl.kind === 'ssg' ? 124800 / word : ((word & 0x7ff) * 2 ** ((word >> 11) - 1) * 7987200) / 144 / 2 ** 20;
      const heard = noteValueToPitch(49)! + 12 * Math.log2(hz / 261.63);
      const shown = noteValueToPitch(pl.note)! + (grid.layout.playTranspose?.(p, r, c) ?? 0);
      compared++;
      if (Math.abs(heard - shown) > 0.5) wrong.push(`${p}:${c}:${r} shown ${shown} heard ${heard.toFixed(2)}`);
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(compared).toBeGreaterThan(500);
  });

  it('writes a changed note where the driver plays it, and nothing else', async () => {
    const x = cells.find(({ pl }) => pl.drum < 0 && pl.kind === 'fm' && pl.note !== NOTE_OFF_VALUE && !pl.locked)!;
    const copy = structuredClone(grid.patterns);
    copy[x.p].channels[x.c].rows[x.r].note++;
    const { data, patched, warnings } = applyPmdGridEdits(REAL, copy);
    expect({ patched, warnings }).toEqual({ patched: 1, warnings: [] });
    expect([...data].flatMap((b, i) => (b === REAL[i] ? [] : [i]))).toEqual([x.pl.offset]);
    expect(buildPmdGrid(data)!.patterns[x.p].channels[x.c].rows[x.r].note).toBe(x.pl.note + 1);
    const before = await driverTrace(REAL, x.tick + 2), after = await driverTrace(data, x.tick + 2);
    const key = (line: string[]): number => Number(line.find((l) => l.startsWith(`${x.pl.part}:`))!.split('/')[2]);
    expect(key(after[x.tick])).toBe(key(before[x.tick]) + 1);
  });

  it('exports an unedited song byte for byte and refuses what the file has no byte for', async () => {
    const song = parsePMDFile(REAL.slice().buffer);
    const same = await exportPmd(song);
    expect(same.warnings).toEqual([]);
    expect(new Uint8Array(await same.data.arrayBuffer())).toEqual(REAL);
    const x = cells.find(({ pl }) => pl.drum < 0 && pl.note !== NOTE_OFF_VALUE && !pl.locked)!;
    const refusal = (change: object, at: { p: number; c: number; r: number } = x): string => {
      const copy = structuredClone(grid.patterns), rows = copy[at.p].channels[at.c].rows;
      rows[at.r] = { ...rows[at.r], ...change };
      const { patched, warnings, data } = applyPmdGridEdits(REAL, copy);
      expect(patched).toBe(0);
      expect(data).toEqual(REAL);
      return warnings.join();
    };
    expect(refusal({ volume: 0x11 })).toContain('only the note of this cell can change');
    expect(refusal({ instrument: 99 })).toContain('only the note can change, the song plays instrument');
    expect(refusal({ note: 0 })).toContain('not removed');
    const row = grid.patterns[0].channels[x.c].rows.findIndex((_, r) => !grid.placed.has(`0:${x.c}:${r}`));
    expect(refusal({ note: 49 }, { p: 0, c: x.c, r: row })).toContain('no note stored');
  });
});
