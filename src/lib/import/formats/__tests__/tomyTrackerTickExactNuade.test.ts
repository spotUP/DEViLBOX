/**
 * Tomy Tracker: the grid is what the player plays. Both songs run headless in the real player (nuade, id 'tomytracker') for a whole
 * pass and two positions into the next one. On every tick the player's position, speed, note, period, Paula period, instrument,
 * volume and slide target are what the grid's cells say; nothing here reads the pattern bytes. The edited module is played the same way.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { decodeTomyCell, encodeTomyCell, tomyCellRefusal } from '@/engine/uade/encoders/TomyTrackerEncoder';
import { patchModuleByLayout } from '@/lib/export/layoutPatch';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import type { TrackerCell } from '@/types';
import { PSA_FX } from '../commandStreamEffectGlyphs';
import { parseTomyTrackerFile } from '../TomyTrackerParser';

const DIR = 'public/data/songs/tomy-tracker/';
const INCONVENIENT = 'inconvenient intro.sg', IRREPRESSIBLE = 'irrepressible intro.sg';
const load = (name: string) => new Uint8Array(readFileSync(DIR + name));
const parse = (b: Uint8Array, name: string) => parseTomyTrackerFile(b.slice().buffer as ArrayBuffer, name);
/** TmyPlayer / TmyVoice (third-party/nuade/include/nuade/players/tomytracker.h) in wasm32. */
const AT = { size: 256, counter: 12, speed: 14, order: 16, rowOffset: 20, voices: 32, voiceSize: 56, paulaPeriod: 6, paulaVolume: 8, instrument: 28, note: 29, volume: 38, period: 40, target: 42, vibratoPos: 47 };
const PERIODS = [0, 856, 808, 762, 720, 678, 640, 604, 570, 538, 508, 480, 453, 428, 404, 381, 360, 339, 320, 302, 285, 269, 254, 240, 226, 214, 202, 190, 180, 170, 160, 151, 143, 135, 127, 120, 113];
const QUARTER_SINE = [0x00, 0x18, 0x31, 0x4a, 0x61, 0x78, 0x8d, 0xa1, 0xb4, 0xc5, 0xd4, 0xe0, 0xeb, 0xf4, 0xfa, 0xfd, 0xff, 0xfd, 0xfa, 0xf4, 0xeb, 0xe0, 0xd4, 0xc5, 0xb4, 0xa1, 0x8d, 0x78, 0x61, 0x4a, 0x31, 0x18];
const FRAMES_PER_TICK = (48000 * 14187) / 709379;

/** One voice, driven by grid cells and the instrument volumes. */
class Voice {
  note = 0; period = 0; paula = 0; volume = 0; instrument = 0; target = 0; vibratoPos = 0;
  private portaDown = false; private portaSpeed = 0; private vibrato = 0;
  private readonly volumes: number[];
  constructor(volumes: number[]) { this.volumes = volumes; }

  row(cell: TrackerCell): boolean {
    if (cell.instrument) { this.instrument = cell.instrument; this.volume = this.volumes[cell.instrument - 1]!; }
    if (cell.note && cell.effTyp === 3) {
      const target = PERIODS[cell.note - 12]!;
      this.portaSpeed = this.volume >> 8;
      this.portaDown = target < this.period;
      this.target = target === this.period ? 0 : target;
      return false;
    }
    if (cell.note) { this.note = cell.note - 12; this.period = PERIODS[this.note]!; this.vibratoPos = 0; }
    if (cell.effTyp === 12) this.volume = cell.eff;
    this.paula = this.period;
    return cell.note !== 0;
  }

  tick({ effTyp, eff }: TrackerCell, sinceRow: number): void {
    if (effTyp === 3) {
      if (eff) this.portaSpeed = eff;
      if (this.target) {
        this.period += this.portaDown ? -this.portaSpeed : this.portaSpeed;
        if (this.portaDown ? this.period <= this.target : this.period >= this.target) { this.period = this.target; this.target = 0; }
        this.paula = this.period;
      }
    }
    if (effTyp === 1) this.paula = this.period = Math.max(113, this.period - eff);
    if (effTyp === 2) this.paula = this.period = Math.min(856, this.period + eff);
    if (effTyp === 4 || effTyp === 6) {
      if (eff) this.vibrato = eff;
      const delta = (QUARTER_SINE[(this.vibratoPos >> 2) & 31]! * (this.vibrato & 15)) >> 7;
      this.paula = this.vibratoPos & 0x80 ? this.period - delta : this.period + delta;
      this.vibratoPos = (this.vibratoPos + (this.vibrato >> 4) * 4) & 0xff;
    }
    if (effTyp === 10 || effTyp === 6) this.volume = eff & 15 ? Math.max(0, this.volume - (eff & 15)) : Math.min(64, this.volume + (eff >> 4));
    if (effTyp === 0 && eff) {
      const phase = sinceRow % 3;
      this.paula = phase === 0 ? this.period : PERIODS[Math.min(36, this.note + (phase === 1 ? eff >> 4 : eff & 15))]!;
    }
  }
}

async function compare(bytes: Uint8Array, name: string): Promise<{ wrong: string[]; started: number; ticks: number; effects: Set<number> }> {
  const song = parse(bytes, name);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const nu = await NuadeHeadless.create(48000);
  nu.open(bytes, name, 'tomytracker');
  expect(nu.start(0)).not.toBe(false);
  expect(nu.m._nw_state_size()).toBeGreaterThanOrEqual(AT.size);
  const buf = nu.m._malloc(AT.size);
  const voices = Array.from({ length: 4 }, () => new Voice(Array.from({ length: 31 }, (_, i) => dv.getUint16(8 + i * 14))));
  const wrong: string[] = [], effects = new Set<number>();
  let position = 0, row = 0, speed = song.initialSpeed, left = 0, cells: TrackerCell[] = [];
  let frames = 0, started = 0, tick = 0, extra = 0, passed = false, at = '';
  for (; extra <= 2 && tick < 60000; tick++) {
    if (left === 0) {
      at = `${song.songPositions[position]}:${row}`;
      cells = song.patterns[song.songPositions[position]!]!.channels.map((c) => c.rows[row]!);
      cells.forEach((cell, v) => {
        if (voices[v]!.row(cell)) started++;
        if (cell.effTyp || cell.eff) effects.add(cell.effTyp);
        if (cell.effTyp === 15 || cell.effTyp === PSA_FX.speed) speed = cell.eff;
      });
      left = speed;
      row = cells.some((c) => c.effTyp === 13) ? 0 : (row + 1) & 63;
      if (row === 0) {
        position++;
        if (passed) extra++;
        if (position === song.songPositions.length) { position = song.restartPosition; passed = true; }
      }
    } else voices.forEach((voice, v) => voice.tick(cells[v]!, speed - left));
    const until = Math.round((tick + 0.5) * FRAMES_PER_TICK);
    while (frames < until) frames += nu.render(until - frames, true).frames;
    nu.m._nw_state_read(0, AT.size, buf);
    const s = new DataView(nu.m.HEAPU8.slice(buf, buf + AT.size).buffer);
    const check = (what: string, player: number, grid: number) => { if (player !== grid) wrong.push(`tick ${tick} ${at} ${what}: player ${player}, grid ${grid}`); };
    check('position', s.getUint32(AT.order, true), position);
    check('next row', s.getUint16(AT.rowOffset, true) / 16, row);
    check('speed', s.getUint16(AT.speed, true), speed);
    check('ticks left', s.getUint16(AT.counter, true), left);
    voices.forEach((voice, v) => {
      const base = AT.voices + v * AT.voiceSize;
      check(`voice ${v} note`, s.getUint8(base + AT.note) / 2, voice.note);
      check(`voice ${v} period`, s.getInt16(base + AT.period, true), voice.period);
      check(`voice ${v} Paula period`, s.getUint16(base + AT.paulaPeriod, true), voice.paula);
      check(`voice ${v} instrument`, s.getUint8(base + AT.instrument), voice.instrument);
      check(`voice ${v} volume`, s.getUint16(base + AT.volume, true), voice.volume);
      check(`voice ${v} Paula volume`, s.getUint8(base + AT.paulaVolume), voice.volume & 0x7f);
      check(`voice ${v} slide target`, s.getInt16(base + AT.target, true), voice.target);
      check(`voice ${v} vibrato`, s.getUint8(base + AT.vibratoPos), voice.vibratoPos);
    });
    left--;
  }
  nu.m._free(buf);
  nu.close();
  return { wrong, started, ticks: tick, effects };
}

describe('Tomy Tracker: the pattern grid is what the player plays', () => {
  it.each([INCONVENIENT, IRREPRESSIBLE])('%s: every tick of a pass and two positions', async (name) => {
    const r = await compare(load(name), name);
    console.log(`[tomy] ${name}: ${r.ticks} ticks, ${r.started} notes, effects ${[...r.effects].map((e) => e.toString(16)).join(' ')}, ${r.wrong.length} wrong`);
    expect(r.wrong.slice(0, 8)).toEqual([]);
    expect(r.ticks).toBeLessThan(60000);
    expect(r.started).toBeGreaterThan(50);
  }, 180000);

  it('typed cells of every effect are exported, reload as typed, and the player plays them', async () => {
    const original = load(IRREPRESSIBLE);
    const song = parse(original, IRREPRESSIBLE);
    const layout = song.uadePatternLayout!;
    setGridBaseline(baselineOf(song.patterns));
    const pattern = song.songPositions[0]!;
    const free = Array.from({ length: 64 }, (_, r) => [0, 1, 2, 3].map((ch) => ({ ch, r }))).flat()
      .filter(({ ch, r }) => { const c = song.patterns[pattern]!.channels[ch]!.rows[r]!; return r > 0 && !c.note && !c.effTyp && !c.eff; });
    const typed: Array<Partial<TrackerCell>> = [
      { note: 25, instrument: 1 }, { note: 25, instrument: 1 }, { note: 25, instrument: 1 }, { note: 32, instrument: 2, effTyp: 3, eff: 4 }, { effTyp: 3, eff: 4 }, { effTyp: 3 },
      { note: 25, instrument: 1, effTyp: 12, eff: 0x20 }, { effTyp: 10, eff: 0x30 }, { effTyp: 10, eff: 2 }, { effTyp: 0, eff: 0x37 }, { note: 48, effTyp: 0, eff: 0x37 },
      { effTyp: 1, eff: 3 }, { effTyp: 2, eff: 3 }, { effTyp: 4, eff: 0x23 }, { effTyp: 4 }, { effTyp: 6, eff: 0x21 }, { effTyp: 14 }, { effTyp: 14, eff: 1 },
      { effTyp: 15, eff: 5 }, { effTyp: PSA_FX.speed, eff: 32 }, { effTyp: 15, eff: 6 }, { note: 13, instrument: 3 }, { effTyp: 12, eff: 0 }, { effTyp: 13 },
    ];
    expect(free.length).toBeGreaterThan(typed.length);
    const cellAt = (s: typeof song, i: number) => s.patterns[pattern]!.channels[free[i]!.ch]!.rows[free[i]!.r]!;
    typed.forEach((over, i) => {
      const next = { ...cellAt(song, i), ...over };
      expect(layout.effectPatches!(pattern, free[i]!.r, free[i]!.ch, next).refusal ?? null, JSON.stringify(over)).toBeNull();
      song.patterns[pattern]!.channels[free[i]!.ch]!.rows[free[i]!.r] = next;
    });
    const out = patchModuleByLayout(original, layout, song.patterns);
    setGridBaseline(null);
    expect(out.unplaced).toEqual([]);
    expect(out.bytes.length).toBe(original.length);
    const back = parse(out.bytes, IRREPRESSIBLE);
    typed.forEach((_, i) => expect(cellAt(back, i)).toEqual(cellAt(song, i)));
    const played = await compare(out.bytes, IRREPRESSIBLE);
    expect(played.wrong.slice(0, 8)).toEqual([]);
    expect([...played.effects].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 6, 10, 12, 13, 14, 15, PSA_FX.speed]);
  }, 180000);

  it('the song goes on from its restart position', () => {
    const bytes = load(INCONVENIENT);
    bytes[0x1bb] = 5;
    expect(parse(bytes, INCONVENIENT).restartPosition).toBe(4);
  });
});

describe('Tomy Tracker: the cell codec', () => {
  it('every command and argument keeps its bytes when the cell is not changed, and when only its note is', () => {
    for (let command = 0; command < 14; command++) for (let arg = 0; arg < 256; arg++) {
      const bytes = Uint8Array.of(command << 2, arg, 7, 26);
      expect(encodeTomyCell(decodeTomyCell(bytes), bytes)).toEqual(bytes);
      expect(Array.from(encodeTomyCell({ ...decodeTomyCell(bytes), note: 26 }, bytes))).toEqual([command << 2, arg, 7, 28]);
    }
  });

  it('a new speed of the second tone portamento keeps its number', () => {
    const bytes = Uint8Array.of(2 << 2, 5, 0, 26);
    expect(Array.from(encodeTomyCell({ ...decodeTomyCell(bytes), eff: 6 }, bytes))).toEqual([2 << 2, 6, 0, 26]);
  });

  it('refuses what the format cannot store or play', () => {
    const module = load(IRREPRESSIBLE);
    const song = parse(module, IRREPRESSIBLE);
    const p = song.songPositions[0]!;
    const why = (cell: Partial<TrackerCell>, row = 1, ch = 0) => {
      const at = 704 + p * 1024 + (row * 4 + ch) * 4;
      return tomyCellRefusal({ ...decodeTomyCell(module.subarray(at, at + 4)), ...cell }, module, at);
    };
    expect(why({ note: 12 })).toContain('C-1 to B-3');
    expect(why({ note: 49 })).toContain('C-1 to B-3');
    expect(why({ note: 97 })).toContain('no note off');
    expect(why({ volume: 0x20 })).toContain('no volume column');
    expect(why({ instrument: 32 })).toContain('1 to 31');
    expect(why({ note: 25, instrument: 31 })).toContain('no sample');
    expect(why({ effTyp: 12, eff: 0x41 })).toContain('C40');
    expect(why({ effTyp: 13, eff: 5 })).toContain('row 0');
    expect(why({ effTyp: 14, eff: 0x93 })).toContain('filter only');
    expect(why({ effTyp: 15, eff: 0x7d })).toContain('no tempo');
    expect(why({ effTyp: PSA_FX.speed, eff: 33 })).toContain('32 ticks');
    expect(why({ effTyp: 10, eff: 0x12 })).toContain('not both');
    expect(why({ effTyp: 9, eff: 0x12 })).toContain('only');
    // The player refuses a whole song whose first note on a voice has no instrument.
    const first = song.songPositions.flatMap((pat) => song.patterns[pat]!.channels[0]!.rows.map((c, r) => ({ pat, c, r }))).find(({ c }) => c.note)!;
    const at = 704 + first.pat * 1024 + first.r * 16;
    expect(tomyCellRefusal({ ...first.c, instrument: 0 }, module, at)).toContain('needs an instrument');
  });
});
