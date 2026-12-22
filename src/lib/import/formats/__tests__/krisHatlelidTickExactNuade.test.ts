/**
 * Kris Hatlelid: the grid is what the player plays. Each subsong runs headless in the real player (nuade, id
 * 'krishatlelid') for the grid's whole length: on every tick a voice starts a note exactly where the grid has a cell,
 * from the stored note byte of that cell, with the cell's sample and at the cell's pitch plus the track list's transpose.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { parseKrisHatlelidFile } from '../KrisHatlelidParser';
import { KRIS_HATLELID_ROWS_PER_PATTERN as R, buildKrisHatlelidGrid, krisHatlelidFileOffset, krisHatlelidSubsongCount } from '../KrisHatlelidGrid';

const DIR = 'public/data/songs/kris-hatlelid/';
const FREDDY = `${DIR}fiendish freddys - songs.kh`;
const SMALL = `${DIR}hatlelid_smallest.kh`;
/** The second driver version; only in the local Modland cache, not in git. */
const CYCLES = 'server/data/modland-cache/files/pub__modules__Kris Hatlelid__Kris Hatlelid__The Cycles__';
const load = (path: string): Uint8Array => new Uint8Array(readFileSync(path));
/** KhPlayer / KhVoice (third-party/nuade/players/krishatlelid/krishatlelid.c) in wasm32. */
const AT = { voices: 1084, voiceSize: 100, active: 28, stream: 36, duration: 44, vhdr: 52, body: 56, basePeriod: 64, tie: 74, note: 80, end: 84 };

/** File offsets of the 8SVX samples, in file order as the parser numbers its instruments. */
function formsOf(b: Uint8Array): number[] {
  const s = Buffer.from(b);
  const out: number[] = [];
  for (let at = s.indexOf('FORM'); at >= 0; at = s.indexOf('FORM', at + 4)) if (s.toString('latin1', at + 8, at + 12) === '8SVX') out.push(at);
  return out;
}

async function compare(path: string, driverPath: string, subsong: number) {
  const bytes = load(path), driver = load(driverPath), forms = formsOf(bytes);
  const grid = buildKrisHatlelidGrid(bytes, driver, forms, subsong)!;
  expect(grid.reason).toBeUndefined();
  const placed = new Map(grid.placements.map((p) => [`${p.voice}:${p.tick}`, p]));
  const nu = await NuadeHeadless.create(48000);
  nu.addFile('songplay', driver);
  nu.open(bytes, path.split('/').pop()!, 'krishatlelid');
  expect(nu.start(subsong)).not.toBe(false);
  const size = nu.m._nw_state_size();
  const buf = nu.m._malloc(size);
  const read = () => { nu.m._nw_state_read(0, size, buf); return nu.m.HEAPU8.slice(buf, buf + size); };
  const at = (v: number, field: number): number => AT.voices + v * AT.voiceSize + field;
  const key = (b: Uint8Array): string => [0, 1, 2, 3].map((v) => b.subarray(at(v, AT.active), at(v, AT.end)).join()).join('|');
  const wrong: string[] = [];
  const prev = [0, 1, 2, 3].map(() => ({ duration: 0, tie: 0 }));
  let before = key(read()), tick = -1, played = 0, still = 0;
  while (tick < grid.ticks - 1 && still < 48000) {
    const r = nu.render(64, true);
    if (!r.frames) break;
    const b = read(), now = key(b);
    if (now === before) { still += r.frames; continue; }
    before = now;
    still = 0;
    tick++;
    const s = new DataView(b.buffer, b.byteOffset, size);
    for (let v = 0; v < 4; v++) {
      const active = s.getUint8(at(v, AT.active)) !== 0;
      const duration = s.getUint16(at(v, AT.duration), true), tie = s.getUint8(at(v, AT.tie));
      const stream = krisHatlelidFileOffset(bytes, s.getUint32(at(v, AT.stream), true));
      const event = active && prev[v]!.duration === 0;
      if (active && !event && duration !== prev[v]!.duration - 1) wrong.push(`tick ${tick} voice ${v}: a tick was missed`);
      const holds = event && (bytes[stream - 2]! & 0x80) !== 0 && prev[v]!.tie === 1;
      const started = event && !holds && s.getUint32(at(v, AT.vhdr), true) !== 0;
      prev[v] = { duration, tie };
      const p = placed.get(`${v}:${tick}`);
      if (started !== !!p) { wrong.push(`tick ${tick} voice ${v}: started ${started}, cell ${!!p}`); continue; }
      if (!p) continue;
      played++;
      const row = tick / grid.rowTicks;
      const cell = grid.patterns[Math.floor(row / R)]!.channels[v]!.rows[row % R]!;
      if (stream !== p.offset + 2) wrong.push(`tick ${tick} voice ${v}: stream ${stream}, cell byte ${p.offset}`);
      if (s.getUint16(at(v, AT.note), true) !== p.pitch + p.transpose) wrong.push(`tick ${tick} voice ${v}: pitch ${s.getUint16(at(v, AT.note), true)}, cell ${p.pitch} + ${p.transpose}`);
      const body = krisHatlelidFileOffset(bytes, s.getUint32(at(v, AT.body), true));
      if (forms.filter((f) => f <= body).length !== cell.instrument) wrong.push(`tick ${tick} voice ${v}: sample at ${body}, cell instrument ${cell.instrument}`);
      const period = s.getUint16(at(v, AT.basePeriod), true);
      if (periodToGridNote(period) !== cell.note + p.transpose) wrong.push(`tick ${tick} voice ${v}: period ${period} is note ${periodToGridNote(period)}, cell ${cell.note} + ${p.transpose}`);
    }
  }
  nu.m._free(buf);
  nu.close();
  return { grid, wrong, played, tick };
}

const cases: Array<[string, string, string, number]> = [
  ...[0, 1, 2, 5, 13, 15].map((n): [string, string, string, number] => ['fiendish freddys', FREDDY, `${DIR}songplay`, n]),
  ['hatlelid_smallest (short stub)', SMALL, `${DIR}songplay`, 0],
  ...(existsSync(`${CYCLES}the cycles.kh`) ? [['the cycles (second driver)', `${CYCLES}the cycles.kh`, `${CYCLES}songplay`, 0] as [string, string, string, number]] : []),
];

describe('Kris Hatlelid: the pattern grid is what the player plays', () => {
  it.each(cases)('%s, %s, %s, subsong %i', async (_name, path, driver, subsong) => {
    const { grid, wrong, played, tick } = await compare(path, driver, subsong);
    expect(wrong.slice(0, 8)).toEqual([]);
    expect(played).toBe(grid.placements.length);
    expect(played).toBeGreaterThan(0);
    expect(tick).toBe(grid.ticks - 1);
  }, 120000);

  it('shows the list transpose beside the cell, and every subsong', () => {
    const bytes = load(FREDDY), driver = load(`${DIR}songplay`);
    expect(krisHatlelidSubsongCount(bytes)).toBe(19);
    const { layout, placements, rowTicks } = buildKrisHatlelidGrid(bytes, driver, formsOf(bytes), 0)!;
    expect(new Set(placements.map((p) => p.transpose)).size).toBeGreaterThan(1);
    for (const p of placements) {
      const row = p.tick / rowTicks;
      expect(layout.playTranspose!(Math.floor(row / R), row % R, p.voice)).toBe(p.transpose);
    }
  });

  it('without its driver file, or with an unknown one, shows no notes and says why', () => {
    const bytes = load(FREDDY);
    for (const driver of [undefined, new Uint8Array(5148)]) {
      const song = parseKrisHatlelidFile(bytes.slice().buffer, 'fiendish freddys - songs.kh', driver);
      expect(song.gridUnmatchedReason).toContain('songplay');
      expect(song.patterns.every((p) => p.channels.every((c) => c.rows.every((r) => !r.note)))).toBe(true);
      expect(song.uadeVariableLayout!.blockRows!.length).toBeGreaterThan(0);
    }
  });
});
