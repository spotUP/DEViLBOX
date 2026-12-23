/**
 * Professional Sound Artists: the grid is what the player plays. Every subsong of both songs runs headless in the real player
 * (nuade, id 'professionalsoundartists') for a whole pass and two positions into the next one. On every tick the player's position,
 * note, period, Paula period, instrument, volume and envelope phase are what the grid's cells say; nothing here reads the pattern
 * bytes. The edited module is played the same way.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { patchModuleByLayout } from '@/lib/export/layoutPatch';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import type { TrackerCell } from '@/types';
import { PSA_FX } from '../commandStreamEffectGlyphs';
import { parsePSAFile } from '../PSAParser';
import { decodePsaCell, encodePsaCell, psaCellRefusal } from '../psaGrid';

const DIR = 'public/data/songs/professional-sound-artists/';
const PUNISHER = 'the punisher - title.psa', TEST_MODULE = 'test module.psa';
const load = (name: string) => new Uint8Array(readFileSync(DIR + name));
const parse = (b: Uint8Array, name: string) => parsePSAFile(b.slice().buffer as ArrayBuffer, name);
/** PsaPlayer / PsaVoice (third-party/nuade/include/nuade/players/professionalsoundartists.h) in wasm32. */
const AT = { size: 520, speed: 72, position: 74, nextRow: 88, voices: 104, voiceSize: 104, paulaPeriod: 6, period: 42, note: 44, volume: 50, envState: 70, sustain: 77, lastInstrument: 96 };
const PERIODS = [856, 808, 762, 720, 678, 640, 604, 570, 538, 508, 480, 453, 428, 404, 381, 360, 339, 320, 302, 285, 269, 254, 240, 226, 214, 202, 190, 180, 170, 160, 151, 143, 135, 127, 120, 113, 107];
const FRAMES_PER_TICK = (48000 * 14187) / 709379;
const i16 = (v: number) => (v << 16) >> 16;

/** One voice, driven by grid cells and the instrument records. */
class Voice {
  note = 0; period = 0; paula = 0; volume = 0; instrument = -1;
  private porta = 0; private target = 0; private vib = { speed: 0, offset: 0, count: 0, length: 0 };
  env = new Uint8Array(11); private timer = 0;
  private readonly instruments: Uint8Array;
  constructor(instruments: Uint8Array) { this.instruments = instruments; }

  row(cell: TrackerCell): boolean {
    let started = false;
    if (cell.note && cell.note !== 97) {
      if (cell.effTyp === 3 && cell.instrument) {
        this.target = PERIODS[cell.note - 13]!;
        this.porta = i16(this.target - this.period) >= 0 ? -cell.eff : cell.eff;
      } else {
        this.note = cell.note - 13;
        this.period = PERIODS[this.note]!;
        if (cell.instrument) {
          started = true;
          this.instrument = cell.instrument - 1;
          const at = this.instrument * 64;
          this.volume = (this.instruments[at + 12]! << 8) | this.instruments[at + 13]!;
          this.env = this.instruments.slice(at + 0x16, at + 0x21);
          this.timer = 1;
        }
      }
    }
    if (cell.effTyp === 12) this.volume = cell.eff;
    if (cell.note === 97 || cell.effTyp === 20) this.env[7] = 1;
    return started;
  }

  tick(cell: TrackerCell, first: boolean, arpeggio: number): void {
    const { effTyp, eff } = cell;
    if (effTyp === 4) {
      if (first && eff) this.vib = { speed: eff >> 4, offset: 0, count: eff & 15, length: (eff & 15) * 2 };
      this.vib.offset += this.vib.speed;
      this.paula = (this.period + this.vib.offset) & 0xffff;
      this.vib.count = (this.vib.count - 1) & 0xff;
      if (this.vib.count === 0) { this.vib.count = this.vib.length; this.vib.speed = -this.vib.speed; }
    } else if (effTyp === 0 && eff) {
      this.paula = arpeggio === 0 ? this.period : PERIODS[this.note + (arpeggio === 1 ? eff >> 4 : eff & 15)]!;
    } else {
      if (effTyp === 1) this.period -= eff;
      if (effTyp === 2) this.period += eff;
      if (effTyp === 3 && this.porta) {
        const next = this.period - this.porta;
        const reached = this.porta > 0 ? next < this.target : next >= this.target;
        this.period = reached ? this.target : next;
        if (reached) this.porta = 0;
      }
      this.period &= 0xffff;
      this.paula = this.period;
      const up = effTyp === 10 ? eff >> 4 : effTyp === PSA_FX.volumeUp ? eff : 0;
      const down = effTyp === 10 ? eff & 15 : effTyp === PSA_FX.volumeDown ? eff : 0;
      if (up) this.volume = Math.min(0x40, this.volume + up);
      if (down) this.volume = Math.max(0, this.volume - down);
    }
    this.envelope();
  }

  private envelope(): void {
    const e = this.env;
    if (e[0] === 0) return;
    this.timer = (this.timer - 1) & 0xff;
    if (this.timer) return;
    if (e[0] === 3) {
      this.timer = 1;
      if (e[7] && --e[7]! === 0) e[0] = 4;
      return;
    }
    const at = e[0] === 1 ? 1 : e[0] === 2 ? 4 : 8;
    this.timer = e[at + 1]!;
    const low = (this.volume + (at === 1 ? e[at]! : -e[at]!)) & 0xff;
    e[at + 2]!--;
    if (e[at + 2] === 0) e[0] = at === 8 ? 0 : e[0]! + 1;
    this.volume = low & 0x80 ? 0 : (this.volume & 0xff00) | low;
  }
}

async function compare(bytes: Uint8Array, name: string, subsong: number): Promise<{ wrong: string[]; started: number; periodOnly: number; ticks: number }> {
  const song = parse(bytes, name);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const orders = dv.getUint32(44), patterns = dv.getUint32(48);
  const [start, end, loop] = [0, 2, 4].map((o) => dv.getUint16(56 + subsong * 8 + o)) as [number, number, number];
  if (subsong === 0) {
    expect(song.songPositions).toEqual(Array.from({ length: (end - start) / 2 }, (_, i) => dv.getUint16(orders + start + i * 2)));
    expect(song.restartPosition).toBe((loop - start) / 2);
  }
  const nu = await NuadeHeadless.create(48000);
  nu.open(bytes, name, 'professionalsoundartists');
  expect(nu.start(subsong)).not.toBe(false);
  expect(nu.m._nw_state_size()).toBeGreaterThanOrEqual(AT.size);
  const buf = nu.m._malloc(AT.size);
  const voices = Array.from({ length: 4 }, () => new Voice(bytes.slice(dv.getUint32(40), orders)));
  const wrong: string[] = [];
  let position = start, row = 0, speed = song.initialSpeed, left = 0, cells: TrackerCell[] = [];
  let frames = 0, started = 0, periodOnly = 0, tick = 0, extra = 0, passed = false;
  for (; extra <= 2 && tick < 60000; tick++) {
    const first = left === 0;
    let at = '';
    if (first) {
      const pattern = dv.getUint16(orders + position);
      at = `${pattern}:${row}`;
      cells = song.patterns[pattern]!.channels.map((c) => c.rows[row]!);
      let brk = false;
      cells.forEach((cell, v) => {
        if (voices[v]!.row(cell)) started++;
        else if (cell.note && cell.note !== 97 && !cell.instrument) periodOnly++;
        if (cell.effTyp === 13) brk = true;
        if (cell.effTyp === 15 || cell.effTyp === PSA_FX.speed) speed = cell.eff;
      });
      left = speed;
      row = brk ? 0 : (row + 1) & 63;
      if (row === 0) {
        position += 2;
        if (passed) extra++;
        if (position === end) { position = loop; passed = true; }
      }
    }
    left--;
    voices.forEach((voice, v) => voice.tick(cells[v]!, first, (tick + 1) % 3));
    const until = Math.round((tick + 0.5) * FRAMES_PER_TICK);
    while (frames < until) frames += nu.render(until - frames, true).frames;
    nu.m._nw_state_read(0, AT.size, buf);
    const s = new DataView(nu.m.HEAPU8.slice(buf, buf + AT.size).buffer);
    const check = (what: string, player: number, grid: number) => { if (player !== grid) wrong.push(`tick ${tick} ${at} ${what}: player ${player}, grid ${grid}`); };
    check('position', s.getUint16(AT.position, true), position);
    check('next row', Number(s.getBigInt64(AT.nextRow, true)), patterns + dv.getUint16(orders + position) * 1024 + row * 16);
    check('ticks', s.getUint8(AT.speed) + 1, speed);
    voices.forEach((voice, v) => {
      const base = AT.voices + v * AT.voiceSize;
      check(`voice ${v} note`, s.getUint16(base + AT.note, true), voice.note);
      check(`voice ${v} period`, s.getUint16(base + AT.period, true), voice.period);
      check(`voice ${v} Paula period`, s.getUint16(base + AT.paulaPeriod, true), voice.paula);
      check(`voice ${v} instrument`, s.getInt32(base + AT.lastInstrument, true), voice.instrument);
      check(`voice ${v} volume`, s.getUint16(base + AT.volume, true), voice.volume);
      check(`voice ${v} envelope`, s.getUint8(base + AT.envState), voice.env[0]!);
      check(`voice ${v} sustain`, s.getUint8(base + AT.sustain), voice.env[7]!);
    });
  }
  nu.m._free(buf);
  nu.close();
  return { wrong, started, periodOnly, ticks: tick };
}

describe('Professional Sound Artists: the pattern grid is what the player plays', () => {
  it.each([[PUNISHER, 0], [TEST_MODULE, 0], [TEST_MODULE, 1]])('%s, subsong %i: every tick of a pass and two positions', async (name, subsong) => {
    const r = await compare(load(name), name, subsong);
    console.log(`[psa] ${name} ${subsong}: ${r.ticks} ticks, ${r.started} notes, ${r.periodOnly} period only, ${r.wrong.length} wrong`);
    expect(r.wrong.slice(0, 8)).toEqual([]);
    expect(r.ticks).toBeLessThan(60000);
    expect(r.started).toBeGreaterThan(50);
  }, 180000);

  it('typed cells of every kind are exported, reload as typed, and the player plays them', async () => {
    const original = load(TEST_MODULE);
    const song = parse(original, TEST_MODULE);
    const layout = song.uadePatternLayout!;
    setGridBaseline(baselineOf(song.patterns));
    const free = song.patterns[song.songPositions[0]!]!.channels.flatMap((c, ch) => c.rows.flatMap((cell, r) => (r > 0 && !cell.note && !cell.effTyp && !cell.eff ? [{ ch, r }] : [])));
    const none = { note: 0, instrument: 0, effTyp: 0, eff: 0 };
    const typed: Array<Partial<TrackerCell>> = [
      { note: 25, instrument: 1 }, { note: 97 }, { note: 30 }, { note: 32, instrument: 2, effTyp: 3, eff: 4 }, { effTyp: 3, eff: 4 },
      { note: 25, instrument: 1, effTyp: 12, eff: 0x20 }, { effTyp: 10, eff: 0x30 }, { effTyp: 10, eff: 2 }, { effTyp: PSA_FX.volumeDown, eff: 0x12 },
      { note: 22, instrument: 2, effTyp: 0, eff: 0x37 }, { effTyp: 1, eff: 3 }, { effTyp: 2, eff: 3 }, { effTyp: 4, eff: 0x23 },
      { effTyp: 15, eff: 5 }, { effTyp: PSA_FX.speed, eff: 40 }, { effTyp: 15, eff: 6 }, { note: 24, instrument: 1, effTyp: 20 }, { effTyp: 13 },
    ];
    expect(free.length).toBeGreaterThan(typed.length);
    const pattern = song.songPositions[0]!;
    const cellAt = (s: typeof song, i: number) => s.patterns[pattern]!.channels[free[i]!.ch]!.rows[free[i]!.r]!;
    typed.forEach((over, i) => {
      const next = { ...cellAt(song, i), ...none, ...over };
      expect(layout.effectPatches!(pattern, free[i]!.r, free[i]!.ch, next).refusal ?? null).toBeNull();
      song.patterns[pattern]!.channels[free[i]!.ch]!.rows[free[i]!.r] = next;
    });
    const out = patchModuleByLayout(original, layout, song.patterns);
    setGridBaseline(null);
    expect(out.unplaced).toEqual([]);
    expect(out.bytes.length).toBe(original.length);
    const back = parse(out.bytes, TEST_MODULE);
    typed.forEach((_, i) => expect(cellAt(back, i)).toEqual(cellAt(song, i)));
    const played = await compare(out.bytes, TEST_MODULE, 0);
    expect(played.wrong.slice(0, 8)).toEqual([]);
  }, 180000);
});

describe('Professional Sound Artists: the cell codec', () => {
  it('every note, effect and param byte keeps its bytes when the cell is not changed', () => {
    for (let effect = 0; effect < 256; effect++) for (const note of [0, 1, 37, 38, 200]) for (const param of [0, 1, 0x1f, 0x7f, 0x80, 0xff]) {
      const bytes = Uint8Array.of(note, 3, effect, param);
      expect(encodePsaCell(decodePsaCell(bytes), bytes)).toEqual(bytes);
    }
  });

  it('a cell the grid shows without an effect has none after an edit', () => {
    // 0x8C: the period-only bit suppresses the volume. With an instrument the bit goes, and the volume must not come alive.
    const stored = Uint8Array.of(13, 0, 0x8c, 0x10);
    expect(Array.from(encodePsaCell({ ...decodePsaCell(stored), instrument: 2 }, stored))).toEqual([13, 1, 0, 0]);
  });

  it('refuses what the format cannot store or play', () => {
    const column = [Uint8Array.of(30, 0, 0, 0), new Uint8Array(4), Uint8Array.of(0, 0, 0, 0x37)];
    const why = (row: number, cell: Partial<TrackerCell>) => psaCellRefusal({ ...decodePsaCell(column[row]!), ...cell }, column, row, 4);
    expect(why(1, { note: 12, instrument: 1 })).toContain('C-1 to C-4');
    expect(why(1, { note: 50, instrument: 1 })).toContain('C-1 to C-4');
    expect(why(1, { note: 20, instrument: 5 })).toContain('1 to 4');
    expect(why(1, { instrument: 2 })).toContain('needs a note');
    expect(why(1, { note: 20, effTyp: 12, eff: 0x20 })).toContain('without an instrument');
    expect(why(1, { note: 20, effTyp: 3, eff: 2 })).toContain('needs an instrument');
    expect(why(1, { effTyp: 0, eff: 0x90 })).toContain('above C-4');
    expect(why(0, { note: 45 })).toContain('row 2');
    expect(why(1, { effTyp: 15, eff: 0x7d })).toContain('no tempo');
    expect(why(1, { effTyp: 13, eff: 5 })).toContain('row 0');
    expect(why(1, { effTyp: 10, eff: 0x12 })).toContain('not both');
    expect(why(1, { effTyp: 8, eff: 0x40 })).toContain('only');
    expect(why(1, { effTyp: 12, eff: 0x41 })).toContain('C40');
    expect(why(1, { volume: 0x20 })).toContain('no volume column');
    expect(why(2, { note: 97 })).toContain('note off');
    // the arpeggio on row 2 plays on the note above it: 42 + 7 is C-4
    expect(why(1, { note: 43, instrument: 4 })).toContain('row 2');
    for (const cell of [{ note: 42, instrument: 4 }, { note: 97 }, { note: 20 }, { effTyp: 15 }, { effTyp: 10 }]) expect(why(1, cell)).toBeNull();
  });
});
