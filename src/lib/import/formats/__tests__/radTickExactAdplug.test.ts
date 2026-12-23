/**
 * Reality AdLib Tracker grids against the shipped AdPlug WASM: every row starts at the update the speed says, and the
 * registers AdPlug writes there are those of the cells and the instruments they name.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { FurnaceConfig, InstrumentConfig } from '@/types/instrument';
import { exportToRAD } from '@/lib/export/AdPlugExporter';
import { migrateRadSong } from '@/lib/persistence/migrations/radSong';
import { savedSongToApply } from '@/lib/song/savedSong';
import { parseAdPlugFile, rad2InstrumentRegs } from '../AdPlugParser';
import { isRad2File, radNotice, radOrders, radPositionOf, radV1InstrumentSwap, readRad2 } from '../radFormat';
import { ROOT, adplugUpdates } from './cmfAdPlugTicks';

const DIR = path.join(ROOT, 'public/data/songs/ad-lib/Reality AdLib Tracker');
const files = (readdirSync(DIR, { recursive: true }) as string[]).filter((f) => f.endsWith('.rad')).sort();
const read = (f: string): Uint8Array => new Uint8Array(readFileSync(path.join(DIR, f)));
const parse = (b: Uint8Array): TrackerSong => parseAdPlugFile(b.slice().buffer as ArrayBuffer, 'song.rad');
const V1 = files.filter((f) => !isRad2File(read(f))), V2 = files.filter((f) => isRad2File(read(f)));
const cellsOf = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => [r.note, r.instrument, r.effTyp, r.eff])));

const FREQ = [0x16b, 0x181, 0x198, 0x1b0, 0x1ca, 0x1e5, 0x202, 0x220, 0x241, 0x263, 0x287, 0x2ae];
/** Operator register bases in the order modulator, carrier; C0 stands apart. */
const BASES = [0x20, 0x20, 0x40, 0x40, 0x60, 0x60, 0x80, 0x80, 0xe0, 0xe0];

function regsOf({ opl3: o }: InstrumentConfig): number[] {
  const c = o as unknown as Record<string, number>;
  const op = (n: number): number[] => [
    c[`op${n}Tremolo`] << 7 | c[`op${n}Vibrato`] << 6 | c[`op${n}SustainHold`] << 5 | c[`op${n}KSR`] << 4 | c[`op${n}Multi`],
    c[`op${n}KSL`] << 6 | (63 - c[`op${n}Level`]), c[`op${n}Attack`] << 4 | c[`op${n}Decay`], c[`op${n}Sustain`] << 4 | c[`op${n}Release`], c[`op${n}Waveform`],
  ];
  const [mod, car] = [op(1), op(2)];
  return [...mod.flatMap((v, i) => [v, car[i]]), c.feedback << 1 | c.connection];
}

/** The rows as they play, from the grid, the order list and the speed alone. */
function playedRows(song: TrackerSong, updates: number): Array<{ update: number; speed: number; pattern: number; row: number }> {
  const raw: number[] = [];
  for (let i = 0; i <= song.songPositions.length; i++) {
    for (const j of song.radOrderJumps ?? []) if (j.pos === i) raw.push(0x80 | j.target);
    if (i < song.songPositions.length) raw.push(song.songPositions[i]);
  }
  const out: ReturnType<typeof playedRows> = [];
  let speed = song.initialSpeed, order = 0, row = 0;
  const enter = (): void => { if (order >= raw.length) order = 0; if (raw[order] & 0x80) order = raw[order] & 0x7f; };
  enter();
  for (let update = 0; update < updates;) {
    const pattern = raw[order] & 0x7f;
    let jump = -1;
    for (const c of song.patterns[pattern].channels) {
      const { effTyp, eff } = c.rows[row];
      if (effTyp === 0xf) speed = eff || 256; // the player's 8-bit counter wraps
      if (effTyp === 0xd && eff < 64) jump = eff;
    }
    out.push({ update, speed, pattern, row });
    update += Math.max(1, speed);
    if (jump >= 0 || ++row >= 64) { row = Math.max(0, jump); order++; enter(); }
  }
  return out;
}

async function compare(bytes: Uint8Array, song: TrackerSong, updates: number): Promise<{ notes: number; instruments: number; wrong: string[] }> {
  const v2 = isRad2File(bytes) ? readRad2(bytes) : null;
  const ticks = await adplugUpdates(bytes, updates, 'song.rad');
  const regs = new Uint8Array(256), result = { notes: 0, instruments: 0, wrong: [] as string[] };
  const keyed = new Array<boolean>(9).fill(false), last = new Array<number>(9).fill(0);
  const noRiffs = !v2 || (!v2.channelRiffs && !v2.instruments.some((i) => i.riff));
  for (const at of playedRows(song, updates)) {
    const say = (ch: number, text: string): void => { result.wrong.push(`update ${at.update} pattern ${at.pattern} row ${at.row} channel ${ch + 1}: ${text}`); };
    const writes = ticks[at.update];
    // A register's value: written in this update (the log has no chip number, so version 2 must find the write itself), or kept.
    const has = (reg: number, v: number, mask = 0xff): boolean => {
      const hits = writes.filter(([r]) => r === reg);
      return hits.some(([, w]) => (w & mask) === (v & mask)) || (!v2 && !hits.length && (regs[reg] & mask) === (v & mask));
    };
    const before = regs.slice();
    song.patterns[at.pattern].channels.forEach(({ rows }, ch) => {
      const cell = rows[at.row], slide = cell.effTyp === 3;
      const chip = v2 ? [3, 4, 5, 3, 4, 5, 6, 7, 8][ch] : ch, op = Math.floor(chip / 3) * 8 + chip % 3;
      const starts = cell.instrument > 0 && !slide, midi = v2?.instruments[cell.instrument - 1]?.algorithm === 7;
      if (starts) last[ch] = cell.instrument;
      const used = v2?.instruments[last[ch] - 1];
      if (starts && !midi) {
        result.instruments++;
        keyed[ch] = true;
        regsOf(song.instruments[cell.instrument - 1]).forEach((v, i) => {
          const reg = i === 10 ? 0xc0 + chip : BASES[i] + op + (i % 2) * 3;
          if (!has(reg, v, i === 10 ? 0x0f : i >= 8 ? 7 : 0xff)) say(ch, `instrument ${cell.instrument} register ${reg.toString(16)} is not ${v}`);
        });
      }
      if (cell.note === 97) keyed[ch] = false;
      if (cell.note === 97 && !slide && !has(0xb0 + chip, 0, 0x20)) say(ch, 'key off is not written');
      const riff = !!used?.riff && (bytes[used.body + 2] & 15) > 0;
      const readable = !v2 || (starts ? !riff : noRiffs && !!used);
      if (cell.note > 0 && cell.note < 97 && !slide && cell.effTyp !== 29 && !midi && readable) {
        result.notes++;
        const f = FREQ[(cell.note - 1) % 12] + (used ? (bytes[used.body + 2] >> 4) + 1 >> 1 : 0), octave = Math.floor((cell.note - 1) / 12);
        const high = f >> 8 | octave << 2 | (keyed[ch] ? 0x20 : 0);
        if (!has(0xa0 + chip, f & 0xff) || !has(0xb0 + chip, high)) say(ch, `note ${cell.note} is not written`);
      }
      if (v2) return;
      // Nothing the grid does not show, in every update of the row.
      for (let u = at.update; u < Math.min(updates, at.update + at.speed); u++) for (const [reg, w] of ticks[u]) {
        if (reg === 0x20 + op && !starts) say(ch, 'an instrument starts, no cell shows it');
        if (reg === 0xb0 + ch && (w & 0x20) && !(before[reg] & 0x20) && !starts && !cell.note) say(ch, 'a note starts, no cell shows it');
        if (reg === 0xa0 + ch && !cell.note && ![1, 2, 3, 5].includes(cell.effTyp)) say(ch, 'the pitch changes, no cell shows it');
      }
    });
    for (let u = at.update; u < Math.min(updates, at.update + Math.max(1, at.speed)); u++) for (const [reg, w] of ticks[u]) regs[reg] = w;
  }
  return result;
}

describe('Reality AdLib Tracker grids are what AdPlug plays', () => {
  for (const [label, list, least] of [['version 1', V1, 100], ['version 2', V2, 15]] as const) {
    it(`${label}: notes, instruments and speed of every song, update by update`, async () => {
      expect(list.length).toBeGreaterThan(least);
      const total = { notes: 0, instruments: 0 }, wrong: string[] = [];
      for (const f of list) {
        const bytes = read(f), r = await compare(bytes, parse(bytes), 3000);
        total.notes += r.notes;
        total.instruments += r.instruments;
        if (r.wrong.length) wrong.push(`${f}: ${r.wrong.length} wrong, first ${r.wrong.slice(0, 2).join(' | ')}`);
      }
      console.log(`[rad] ${label}: ${list.length} songs, ${total.notes} notes, ${total.instruments} instrument starts, ${wrong.length} songs wrong`);
      expect(wrong).toEqual([]);
      expect(total.notes).toBeGreaterThan(1000);
    }, 120_000);

    it(`${label}: an edited export plays like the file, all songs`, async () => {
      const wrong: string[] = [];
      for (const f of list) {
        const bytes = read(f), song = parse(bytes);
        expect(Buffer.compare(new Uint8Array(exportToRAD(song)), bytes), f).toBe(0);
        // One more position at the end makes the writer encode the whole song; what plays before it is unchanged.
        const rows = playedRows(song, 1000);
        song.songPositions = [...song.songPositions, song.songPositions[0]];
        const now = playedRows(song, 1000), other = rows.findIndex((r, i) => JSON.stringify(r) !== JSON.stringify(now[i]));
        const same = other < 0 ? 1000 : rows[other].update;
        const out = new Uint8Array(exportToRAD(song));
        expect(Buffer.compare(out, bytes), f).not.toBe(0);
        if (JSON.stringify(cellsOf(parse(out)).slice(0, song.patterns.length).map((p) => p.map((c) => c.map((r) => [r[0], r[2], r[3]]))))
          !== JSON.stringify(cellsOf(song).map((p) => p.map((c) => c.map((r) => [r[0], r[2], r[3]]))))) wrong.push(`${f}: cells differ`);
        // Wave registers have three bits; some files hold more.
        const [a, b] = [bytes, out].map((x) => adplugUpdates(x, same, 'song.rad').then((t) => t.map((u) => u.map(([r, v]) => [r, r >= 0xe0 ? v & 7 : v]))));
        const [was, is] = [await a, await b];
        const at = was.findIndex((w, i) => JSON.stringify(w) !== JSON.stringify(is[i]));
        if (at >= 0) wrong.push(`${f}: update ${at} differs`);
      }
      expect(wrong).toEqual([]);
    }, 120_000);
  }
});

describe('Reality AdLib Tracker 2 export', () => {
  const file = read('Void (AU)/waterfall.rad');

  it('keeps riffs, description and further operators when a note, an instrument, the speed and the tempo change', () => {
    const song = parse(file), was = readRad2(file);
    const cell = song.patterns[song.songPositions[0]].channels.flatMap((c) => c.rows).find((c) => c.note > 0 && c.note < 90)!;
    cell.note += 2;
    song.instruments[0].opl3!.op1Attack! ^= 1;
    song.initialSpeed = 7;
    song.initialBPM = 140;
    const out = new Uint8Array(exportToRAD(song)), back = parse(out), now = readRad2(out);
    expect(cellsOf(back)).toEqual(cellsOf(song));
    expect([back.initialSpeed, back.initialBPM]).toEqual([7, 140]);
    expect(back.instruments.map((i) => i.opl3)).toEqual(song.instruments.map((i) => i.opl3));
    expect(out.subarray(now.tailAt)).toEqual(file.subarray(was.tailAt));
    now.instruments.forEach((inst, i) => {
      const [a, b] = [out.subarray(inst.at, inst.end), file.subarray(was.instruments[i].at, was.instruments[i].end)];
      expect([...a].filter((v, k) => v !== b[k]).length, inst.name).toBe(i === 0 ? 1 : 0);
    });
  });

  it('writes an added OPL instrument, and refuses a volume column instead of dropping it', () => {
    const song = parse(file), id = song.instruments.length + 1;
    song.instruments.push({ ...structuredClone(song.instruments[0]), id, name: 'New' });
    song.patterns[0].channels[8].rows[63] = { ...song.patterns[0].channels[8].rows[63], note: 30, instrument: id };
    const back = parse(new Uint8Array(exportToRAD(song)));
    expect(regsOf(back.instruments[back.patterns[0].channels[8].rows[63].instrument - 1])).toEqual(regsOf(song.instruments[0]));
    song.patterns[0].channels[8].rows[63].volume = 0x20;
    expect(() => exportToRAD(song)).toThrow(/RAD v2 cannot hold this song \(a volume column/);
  });

  it('says what the grid does not show', () => {
    expect(radNotice(file)).toMatch(/2 instrument riffs/);
    expect(radNotice(read(V1[0]))).toBeNull();
  });
});

describe('Reality AdLib Tracker details', () => {
  it('the version 1 instrument order is its own inverse, carrier first', () => {
    const b = Uint8Array.from({ length: 11 }, (_, i) => i);
    expect([...radV1InstrumentSwap(b)]).toEqual([1, 0, 3, 2, 5, 4, 7, 6, 10, 9, 8]);
    expect(radV1InstrumentSwap(radV1InstrumentSwap(b))).toEqual(b);
  });

  it('a Furnace OPL instrument exports the bytes of the same OPL3 instrument', () => {
    const song = parse(read(V1[0])), inst = song.instruments[0], o = inst.opl3 as unknown as Record<string, number>;
    delete song.radFileData;
    const viaOpl3 = new Uint8Array(exportToRAD(song));
    const op = (n: number) => ({
      enabled: true, am: !!o[`op${n}Tremolo`], vib: !!o[`op${n}Vibrato`], sus: !!o[`op${n}SustainHold`], ksr: !!o[`op${n}KSR`], mult: o[`op${n}Multi`],
      ksl: o[`op${n}KSL`], tl: 63 - o[`op${n}Level`], ar: o[`op${n}Attack`], dr: o[`op${n}Decay`], sl: o[`op${n}Sustain`], rr: o[`op${n}Release`], ws: o[`op${n}Waveform`],
    });
    const furnace = { chipType: 1, algorithm: o.connection, feedback: o.feedback, operators: [op(1), op(2)] } as unknown as FurnaceConfig;
    song.instruments[0] = { ...inst, synthType: 'FurnaceOPL', opl3: undefined, furnace };
    expect(new Uint8Array(exportToRAD(song))).toEqual(viaOpl3);
  });

  it('the playhead skips jump markers in the order list', () => {
    const f = V2.find((x) => x.endsWith('something about us.rad'))!, bytes = read(f), raw = readRad2(bytes).orders;
    const position = radPositionOf(bytes), { positions } = radOrders(raw);
    raw.forEach((o, i) => { if (!(o & 0x80)) expect(positions[position(i)]).toBe(o); });
  });

  it('the level of a version 2 carrier includes the instrument volume', () => {
    const bytes = read('Void (AU)/waterfall.rad').slice(), inst = readRad2(bytes).instruments.find((i) => i.algorithm < 7)!;
    bytes[inst.body + 3] = 32;
    bytes[inst.body + 5] = 0;
    expect(rad2InstrumentRegs(bytes, inst)[3]).toBe(63 - 31);
  });
});

describe('Reality AdLib Tracker songs saved before 2026-12-23', () => {
  it('version 1: the operators go back to their places, once; an added instrument stays', () => {
    const song = parse(read(V1[0]));
    const swap = (o: object) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.replace(/^op([12])/, (_, n) => `op${3 - Number(n)}`), v]));
    const old = song.instruments.map((i) => ({ ...i, opl3: swap(i.opl3!) as unknown as InstrumentConfig['opl3'] }));
    const added = { ...song.instruments[0], id: old.length + 1 };
    const engine: { radFileData?: Uint8Array | ArrayBuffer; adplugFileData?: ArrayBuffer } = { radFileData: song.radFileData };
    const fixed = migrateRadSong(song.patterns, [...old, added], engine)!;
    expect(fixed.instruments).toEqual([...song.instruments, added]);
    expect(engine.adplugFileData).toBeInstanceOf(ArrayBuffer);
    expect(migrateRadSong(fixed.patterns, fixed.instruments, engine)).toBeNull();
  });

  it('an old save opened through the restore path has the fresh song in it', () => {
    for (const f of [V1[0], 'Void (AU)/waterfall.rad']) {
      const song = parse(read(f)), v2 = f !== V1[0];
      const patterns = structuredClone(v2 ? song.patterns.slice(0, 1) : song.patterns);
      if (v2) for (const c of patterns[0].channels) c.rows = c.rows.map((r) => ({ ...r, note: 0, instrument: 0, effTyp: 0, eff: 0 }));
      const instruments = song.instruments.map((i) => ({
        ...i, opl3: Object.fromEntries(Object.entries(i.opl3!).map(([k, v]) => [k.replace(/^op([12])/, (_, n) => `op${3 - Number(n)}`), v])),
      }));
      const data = { patterns, instruments, patternOrder: v2 ? [0] : song.songPositions, bpm: 125, speed: 6, nativeEngineData: { radFileData: Buffer.from(song.radFileData!).toString('base64') } };
      const applied = savedSongToApply(data as unknown as Parameters<typeof savedSongToApply>[0]);
      expect(cellsOf({ ...song, patterns: applied.patterns }), f).toEqual(cellsOf(song));
      expect(applied.instruments.map((i) => i.opl3), f).toEqual(song.instruments.map((i) => i.opl3));
      expect(applied.order, f).toEqual(song.songPositions);
    }
  });

  it('version 2: the empty grid becomes the song; notes typed into it are kept', () => {
    const song = parse(read('Void (AU)/waterfall.rad')), empty = structuredClone(song.patterns.slice(0, 1));
    for (const c of empty[0].channels) c.rows = c.rows.map((r) => ({ ...r, note: 0, instrument: 0, effTyp: 0, eff: 0 }));
    expect(migrateRadSong(empty, [], { radFileData: song.radFileData })!.patterns).toEqual(song.patterns);
    empty[0].channels[0].rows[0].note = 25;
    const engine = { radFileData: song.radFileData };
    expect(migrateRadSong(empty, [], engine)).toBeNull();
    expect(engine).toEqual({});
  });
});
