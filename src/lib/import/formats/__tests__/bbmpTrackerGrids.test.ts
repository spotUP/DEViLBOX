/**
 * Sagitta's FM Tracker (.fmt) and Shadowlands (.cal), played by bbmp's replayers in the AdPlug WASM.
 * The grid is checked against the register writes the replayer makes: each key-on is the note and
 * instrument in the cell of the row that plays, and each cell with a note keys on.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { parseModuleToSong } from '../../parseModuleToSong';
import { invalidateAdPlugModule } from '../AdPlugWasmExtractor';

const root = path.resolve(__dirname, '../../../../..');
const read = (file: string): Uint8Array<ArrayBuffer> => new Uint8Array(readFileSync(path.join(root, 'public/data/songs/ad-lib', file)));

const SONGS = [
  { file: 'FM Tracker/Morten Stenshorne/conquest of paradise (vangelis).fmt', channels: 9, patterns: 28, positions: 61, speed: 31, bpm: 146, names: 0 },
  { file: 'FM Tracker/Morten Stenshorne/lassie come home (alphaville).fmt', channels: 9, patterns: 21, positions: 33, speed: 15, bpm: 182, names: 0 },
  { file: 'Shadowlands/Matt Furniss/shadowlands (roofworlds).cal', channels: 11, patterns: 23, positions: 26, speed: 6, bpm: 125, names: 10 },
];

interface AdPlug {
  HEAPU8: Uint8Array;
  _malloc(n: number): number;
  _adplug_init(rate: number): number;
  _adplug_load(data: number, length: number, name: number): number;
  _adplug_rewind(subsong: number): void;
  /** `out` takes interleaved 16-bit stereo. */
  _adplug_render(out: number, frames: number): number;
  _adplug_get_position(): number;
  _adplug_get_row(): number;
  _adplug_get_channels(): number;
  _adplug_get_order_entry(index: number): number;
  _adplug_get_note(pattern: number, row: number, channel: number): number;
  _adplug_get_instrument_regs(index: number, out: number): number;
  _adplug_tick_writes(out: number, maxPairs: number): number;
}

async function loadedModule(file: string): Promise<AdPlug> {
  const js = readFileSync(path.join(root, 'public/adplug/AdPlugPlayer.js'), 'utf8');
  const create = new Function(`${js}\nreturn createAdPlugPlayer;`)() as (o: object) => Promise<AdPlug>;
  const m = await create({ wasmBinary: readFileSync(path.join(root, 'public/adplug/AdPlugPlayer.wasm')) });
  m._adplug_init(44100);
  const copy = (b: Uint8Array): number => { const p = m._malloc(b.length); m.HEAPU8.set(b, p); return p; };
  const song = read(file);
  expect(m._adplug_load(copy(song), song.length, copy(new TextEncoder().encode(`${path.basename(file)}\0`)))).toBe(0);
  return m;
}

const MODULATOR = [0, 1, 2, 8, 9, 10, 16, 17, 18];

describe.each(SONGS)('$file', ({ file, channels: expected }) => {
  it('keys on what the playing row shows', async () => {
    const m = await loadedModule(file);
    m._adplug_rewind(0);
    const channels = m._adplug_get_channels();
    const drums = channels === 11;
    const out = m._malloc(4096), patch = m._malloc(16);
    // a register stays undefined until a tick writes it: the writes of rewind are not in the tick log
    const regs = new Array<number | undefined>(256);
    const wrong: string[] = [];
    let keyOns = 0, cellsWithNote = 0;
    let row = '', cells: number[] = [];
    const heard = new Array<boolean>(channels).fill(false);
    const sliding = new Array<boolean>(channels).fill(false);
    const closeRow = (): void => cells.forEach((cell, c) => {
      const note = cell & 0xff;
      if ((cell >>> 16 & 0xff) === 3) sliding[c] = true;
      if (note === 0 || note === 127) return;
      cellsWithNote++;
      const slid = sliding[c];
      sliding[c] = false;
      // effect 3 holds the key for the note of its row, or for the next note when its row has none
      if (!heard[c] && !slid) wrong.push(`no key-on ${row} ch${c} ${cell.toString(16)}`);
    });
    for (let tick = 0; tick < 60000; tick++) {
      const pairs = m._adplug_tick_writes(out, 2048);
      const w = m.HEAPU8.slice(out, out + pairs * 2);
      const now = `${m._adplug_get_position()}:${m._adplug_get_row()}`;
      if (now !== row) {
        closeRow();
        row = now;
        const pattern = m._adplug_get_order_entry(m._adplug_get_position());
        cells = Array.from({ length: channels }, (_, c) => m._adplug_get_note(pattern, m._adplug_get_row(), c) >>> 0);
        heard.fill(false);
      }
      const on = new Set<number>();
      for (let i = 0; i < w.length; i += 2) {
        const [reg, value] = [w[i], w[i + 1]];
        if (reg >= 0xb0 && reg <= 0xb8 && !(drums && reg >= 0xb6) && value & 0x20 && !((regs[reg] ?? 0) & 0x20)) on.add(reg - 0xb0);
        if (reg === 0xbd && drums) for (let d = 0; d < 5; d++) if (value & ~(regs[reg] ?? 0) & (0x10 >> d)) on.add(6 + d);
        regs[reg] = value;
      }
      for (const c of on) {
        heard[c] = true;
        keyOns++;
        const cell = cells[c], note = cell & 0xff, instrument = cell >> 8 & 0xff;
        if (c >= 6 && drums) { if (note === 0) wrong.push(`drum without a note ${row} ch${c}`); continue; }
        // E9x keys the held note on again, on a row without a note
        if (note === 0 && (cell >>> 16 & 0xff) === 0x0e && cell >>> 28 === 9) continue;
        const f = ((regs[0xa0 + c] ?? 0) | ((regs[0xb0 + c] ?? 0) & 3) << 8) * 49716 / 2 ** (20 - ((regs[0xb0 + c] ?? 0) >> 2 & 7));
        const pitch = Math.round(49 + 12 * Math.log2(f / 261.63));
        if (pitch !== note) wrong.push(`pitch ${row} ch${c} heard ${pitch} cell ${cell.toString(16)}`);
        if (!instrument || !m._adplug_get_instrument_regs(instrument - 1, patch)) continue;
        const p = m.HEAPU8.subarray(patch, patch + 11), o = MODULATOR[c];
        const got = [0x20, 0x23, 0x60, 0x63, 0x80, 0x83, 0xe0, 0xe3].map((r) => regs[r + o]).concat(regs[0xc0 + c]);
        const want = [p[0], p[1], p[4], p[5], p[6], p[7], p[8], p[9], p[10]];
        if (got.some((v, i) => v !== undefined && v !== want[i])) wrong.push(`patch ${row} ch${c} ${got} / ${want}`);
      }
    }
    expect(wrong.slice(0, 20)).toEqual([]);
    expect(channels).toBe(expected);
    expect(cellsWithNote).toBeGreaterThan(1000);
    expect(keyOns).toBeGreaterThan(1000);
  }, 120_000);

  it('is not silent, and a rewind plays the same start as a fresh load', async () => {
    const start = async (rewind: boolean): Promise<Int16Array> => {
      const m = await loadedModule(file);
      if (rewind) m._adplug_rewind(0);
      const out = m._malloc(4096 * 4), pcm = new Int16Array(200 * 8192);
      for (let i = 0; i < 200; i++) {
        m._adplug_render(out, 4096);
        pcm.set(new Int16Array(m.HEAPU8.buffer, out, 8192), i * 8192);
      }
      return pcm;
    };
    const fresh = await start(false), rewound = await start(true);
    expect(fresh.reduce((peak, v) => Math.max(peak, Math.abs(v)), 0)).toBeGreaterThan(1600);
    expect(fresh.findIndex((v, i) => v !== rewound[i])).toBe(-1);
  }, 60_000);
});

describe('through parseModuleToSong', () => {
  beforeAll(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.stubGlobal('fetch', async (url: string) => {
      const f = path.join(root, 'public', url.split('?')[0]);
      return new Response(readFileSync(f), { headers: { 'Content-Type': f.endsWith('.wasm') ? 'application/wasm' : 'text/javascript' } });
    });
  });
  afterAll(() => { invalidateAdPlugModule(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it.each(SONGS)('$file opens with a grid', async ({ file, channels, patterns, positions, speed, bpm, names }) => {
    const song = await parseModuleToSong(new File([read(file)], path.basename(file)));
    expect(song.adplugFileData).toBeTruthy();
    expect([song.patterns[0].channels.length, song.patterns.length, song.songPositions.length, song.initialSpeed, song.initialBPM])
      .toEqual([channels, patterns, positions, speed, bpm]);
    // only the names the file holds
    expect(song.instruments.filter((i) => /[A-Z]{4}/.test(i.name)).length).toBe(names);
    expect(song.patterns.some((p) => p.channels.some((c) => c.rows.some((r) => r.note > 0 && r.note < 97)))).toBe(true);
  }, 180_000);
});
