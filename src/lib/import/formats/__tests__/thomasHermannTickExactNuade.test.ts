/**
 * Thomas Hermann: the grid is what the player plays. Every tune of both songs runs headless in the real player (nuade, id
 * 'thomashermann') for a whole pass and two positions past the loop. On every tick the player's position, row and tick counter, and per
 * voice the instrument, note period, slide, note off, stop and the cut before a note are what the grid's cells say; nothing here reads
 * the pattern bytes. The edited module is played the same way.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { patchModuleByLayout } from '@/lib/export/layoutPatch';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { periodToNote } from '@/lib/amiga/periodNotes';
import type { TrackerCell } from '@/types';
import { THM_FX } from '../commandStreamEffectGlyphs';
import { parseThomasHermannFile } from '../ThomasHermannParser';
import { decodeThomasHermannCell, encodeThomasHermannCell, thmCellOffset, thmPositions, thmTunes, thomasHermannCellRefusal } from '../thomasHermannGrid';

const DIR = 'public/data/songs/thomas-hermann/Thomas Hermann/';
const ANGEL = 'thm.blueangel69', DAWN = 'thm.nightdawn';
const read = (name: string) => new Uint8Array(readFileSync(DIR + name));
const samplesOf = (name: string) => name.replace('thm.', 'smp.');
const parse = (b: Uint8Array, name: string, tune = 0) => parseThomasHermannFile(b.slice().buffer as ArrayBuffer, name, tune,
  new Map([[samplesOf(name), read(samplesOf(name)).buffer as ArrayBuffer]]));
/** ThmPlayer / ThmChannel (third-party/nuade/include/nuade/players/thomashermann.h) in wasm32. */
const AT = { size: 336, voices: 4, voiceSize: 72, loop: 292, last: 293, position: 294, counter: 296, row: 297,
  dma: 9, envelope: 46, release: 47, instrument: 57, sliding: 58, period: 60, target: 62, notePeriod: 64, readRow: 66 };
/** The player's periods of C-2 to B-2. */
const PERIODS = [0x1ac, 0x194, 0x17c, 0x168, 0x154, 0x140, 0x12e, 0x11e, 0x10e, 0xfe, 0xf0, 0xe2];
/**
 * thm_note_build: the period a note plays, 0 when it starts nothing (a halved period of 0x82 or less). An instrument of type 1 has
 * one sample; the others hold a part per octave and get the period of the part. Only the empty record 0 is one here: nightdawn has
 * notes without an instrument, which play it at volume 0.
 */
const periodOf = (note: number, type: number): number => {
  const base = PERIODS[(note - 1) % 12]!;
  const half = base >> 1 > 0x82 ? base >> 1 : 0;
  return (type === 1 ? [base * 4, base * 2, base, half] : [base * 2, base, base, base, half])[Math.floor((note - 1) / 12)] ?? 0;
};
const isNote = (cell: TrackerCell) => cell.note > 0 && cell.note < 97;
const startFlags = (cell: TrackerCell) => (cell.effTyp === THM_FX.start ? cell.eff : cell.effTyp2 === THM_FX.start ? cell.eff2 : 0);

async function compare(bytes: Uint8Array, name: string, tune: number): Promise<{ wrong: string[]; ticks: number; silent: number; notes: number; offs: number; retriggers: number; stops: number }> {
  const song = await parse(bytes, name, tune);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const layout = song.uadePatternLayout!;
  const speed = song.initialSpeed - 2;
  const nu = await NuadeHeadless.create(48000);
  nu.clearFiles();
  nu.addFile(samplesOf(name), read(samplesOf(name)));
  nu.open(bytes, name, 'thomashermann');
  expect(nu.start(tune)).toBe(true);
  // the usable size of the allocation: the struct rounded up by the allocator
  expect(nu.m._nw_state_size()).toBeGreaterThanOrEqual(AT.size);
  expect(nu.m._nw_state_size()).toBeLessThan(AT.size + 8);
  const buf = nu.m._malloc(AT.size);
  const framesPerTick = (48000 * (dv.getUint16(0x2a) + 1)) / 709379;
  const wrong: string[] = [];
  const voices = Array.from({ length: 4 }, () => ({ instrument: 0, period: 0, release: false }));
  const count = { silent: 0, notes: 0, offs: 0, retriggers: 0, stops: 0 };
  const rows = song.patterns[0]!.length;
  const total = (song.patterns.length + 2) * rows;
  let frames = 0, tick = 0;
  for (; tick < song.uadePlayerFirstTick! + total * song.initialSpeed - 1; tick++) {
    // Tick 0 runs at time 0. Sampled just after the tick: the envelope timer moves a sliding period on its own.
    const until = Math.round((tick + 0.1) * framesPerTick);
    while (frames < until) frames += nu.render(until - frames, true).frames;
    nu.m._nw_state_read(0, AT.size, buf);
    const s = new DataView(nu.m.HEAPU8.slice(buf, buf + AT.size).buffer);
    const since = tick - song.uadePlayerFirstTick!;
    const step = Math.floor(since / song.initialSpeed);
    const phase = since - step * song.initialSpeed;
    const where = (n: number) => {
      const p = Math.floor(n / rows);
      const len = song.patterns.length - song.restartPosition;
      return { p: p < song.patterns.length ? p : song.restartPosition + (p - song.patterns.length) % len, r: n % rows };
    };
    const check = (what: string, player: number, grid: number) => { if (player !== grid) wrong.push(`tick ${tick} ${what}: player ${player}, grid ${grid}`); };
    const next = where(step + 1);
    const positionByte = (p: number) => Number(song.patterns[p]!.name.replace('Position ', ''));
    check('position', s.getUint8(AT.position), positionByte(next.p));
    check('row', s.getUint8(AT.row), next.r);
    check('counter', s.getInt8(AT.counter), speed - phase);
    const readAhead = phase === song.initialSpeed - 1;
    if (!readAhead && (phase !== 0 || step < 0)) {
      voices.forEach((v, ch) => {
        const at = AT.voices + ch * AT.voiceSize;
        check(`voice ${ch} instrument`, s.getUint8(at + AT.instrument), v.instrument);
        check(`voice ${ch} note period`, s.getUint16(at + AT.notePeriod, true), v.period);
        check(`voice ${ch} note off`, s.getUint8(at + AT.release), Number(v.release));
      });
      continue;
    }
    const { p, r } = readAhead ? next : where(step);
    voices.forEach((v, ch) => {
      const at = AT.voices + ch * AT.voiceSize;
      const cell = song.patterns[p]!.channels[ch]!.rows[r]!;
      const flags = startFlags(cell);
      const retrigger = cell.effTyp === THM_FX.retrigger || cell.effTyp2 === THM_FX.retrigger;
      const stop = cell.effTyp === THM_FX.stop;
      const id = `position ${p} row ${r} voice ${ch}`;
      if (readAhead) {
        if (isNote(cell) || retrigger) {
          check(`${id} slide`, s.getUint8(at + AT.readRow + 2), flags & 1);
          check(`${id} runs on`, s.getUint8(at + AT.readRow + 3), flags >> 1);
          if (!(flags & 2)) { check(`${id} cut`, s.getUint8(at + AT.dma), 0); check(`${id} cut envelope`, s.getUint8(at + AT.envelope), 0); }
        } else {
          check(`${id} starts nothing`, Number(s.getUint8(at + AT.readRow) >= 0xd0), 1);
        }
        return;
      }
      const played = isNote(cell) ? periodOf(cell.note + layout.playTranspose!(p, r, ch), bytes[0x14c0 + cell.instrument * 0x30 + 3]!) : 0;
      if (isNote(cell) && !played) { // the voice keeps what it had
        count.silent++;
        if (!(flags & 2)) check(`${id} silent`, s.getUint8(at + AT.dma), 0);
      } else if (isNote(cell) || retrigger) {
        v.instrument = cell.instrument;
        v.period = retrigger ? dv.getUint16(0x14c0 + cell.instrument * 0x30 + 0xc) : played;
        v.release = false;
        if (retrigger) count.retriggers++; else count.notes++;
        check(`${id} target`, s.getUint16(at + AT.target, true), v.period);
        if (flags & 1) { if (!s.getUint8(at + AT.sliding)) check(`${id} slid`, s.getUint16(at + AT.period, true), v.period); }
        else check(`${id} period`, s.getUint16(at + AT.period, true), v.period);
        check(`${id} sounds`, s.getUint8(at + AT.dma), 1);
      }
      if (cell.note === 97) { v.release = true; count.offs++; }
      if (stop) { count.stops++; check(`${id} stop`, s.getUint8(at + AT.dma), 0); }
      check(`${id} instrument`, s.getUint8(at + AT.instrument), v.instrument);
      check(`${id} note period`, s.getUint16(at + AT.notePeriod, true), v.period);
      check(`${id} note off`, s.getUint8(at + AT.release), Number(v.release));
    });
  }
  nu.m._free(buf);
  nu.close();
  nu.clearFiles();
  return { wrong, ticks: tick, ...count };
}

describe('Thomas Hermann: the pattern grid is what the player plays', () => {
  it.each([[ANGEL, 0], [ANGEL, 1], [ANGEL, 2], [ANGEL, 3], [ANGEL, 4], [DAWN, 0]])('%s, tune %i: every tick of a pass and two positions', async (name, tune) => {
    const r = await compare(read(name), name, tune);
    console.log(`[thm] ${name} ${tune}: ${r.ticks} ticks, ${r.notes} notes, ${r.retriggers} retriggers, ${r.offs} offs, ${r.stops} stops, ${r.silent} silent, ${r.wrong.length} wrong`);
    expect(r.wrong.slice(0, 8)).toEqual([]);
    expect(r.notes + r.retriggers).toBeGreaterThan(10);
  }, 180000);

  it('typed cells of every kind are exported, reload as typed, and the player plays them', async () => {
    const original = read(DAWN);
    const song = await parse(original, DAWN);
    const layout = song.uadePatternLayout!;
    setGridBaseline(baselineOf(song.patterns));
    const S = THM_FX.start;
    const none = { note: 0, instrument: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
    const typed: Array<Partial<TrackerCell>> = [
      { note: 25, instrument: 1 }, { note: 97 }, { note: 20, instrument: 2, effTyp: S, eff: 1 }, { note: 22, instrument: 3, effTyp: S, eff: 2 },
      { note: 30, instrument: 4, effTyp: S, eff: 3 }, { instrument: 5, effTyp: THM_FX.retrigger }, { instrument: 5, effTyp: THM_FX.retrigger, effTyp2: S, eff2: 2 },
      { effTyp: THM_FX.stop }, { note: 13, instrument: 6 }, {},
    ];
    // One stored cell can be several grid cells: take cells with an offset of their own each.
    const used = new Set<number>();
    const places = song.patterns.flatMap((pat, p) => pat.channels.flatMap((c, ch) => c.rows.flatMap((_, r) => {
      const off = layout.getCellFileOffset!(p, r, ch);
      if (r === 0 || used.has(off) || used.size >= typed.length * 7) return [];
      used.add(off);
      return [{ p, ch, r, off }];
    }))).filter((_, i) => i % 7 === 0);
    expect(places.length).toBe(typed.length);
    typed.forEach((over, i) => {
      const { p, ch, r } = places[i]!;
      const next = { ...song.patterns[p]!.channels[ch]!.rows[r]!, ...none, ...over };
      expect(layout.effectPatches!(p, r, ch, next).refusal ?? null).toBeNull();
      song.patterns[p]!.channels[ch]!.rows[r] = next;
    });
    const out = patchModuleByLayout(original, layout, song.patterns);
    setGridBaseline(null);
    expect(out.unplaced).toEqual([]);
    expect(out.bytes.length).toBe(original.length);
    const back = await parse(out.bytes, DAWN);
    places.forEach(({ p, ch, r }) => expect(back.patterns[p]!.channels[ch]!.rows[r]).toEqual(song.patterns[p]!.channels[ch]!.rows[r]));
    const played = await compare(out.bytes, DAWN, 0);
    expect(played.wrong.slice(0, 8)).toEqual([]);
  }, 180000);
});

describe('Thomas Hermann: cells and instruments', () => {
  it('every note and flag byte keeps its bytes when the cell is not changed', () => {
    for (let note = 0; note < 256; note++) for (const flags of [0, 1, 2, 3, 0x84, 0xff]) {
      const bytes = Uint8Array.of(note, 3, flags);
      expect(encodeThomasHermannCell(decodeThomasHermannCell(bytes), bytes)).toEqual(bytes);
    }
  });

  it('a grid note is named by the period the player writes', () => {
    for (let note = 1; note <= 45; note++) expect(periodToNote(periodOf(note, 1))).toBe(note);
  });

  it('the samples come from the sample file and fill it exactly', async () => {
    for (const name of [ANGEL, DAWN]) {
      const song = await parse(read(name), name);
      const sizes = song.instruments.map((i) => (i.sample?.audioBuffer ? 1 : 0));
      expect(sizes.length).toBe(name === ANGEL ? 13 : 20);
      expect(existsSync(DIR + samplesOf(name))).toBe(true);
      expect(song.instruments.filter((i) => i.synthType === 'Sampler').length).toBeGreaterThan(sizes.length - 3);
    }
  });

  it('refuses what the format cannot store or play', () => {
    const b = read(DAWN);
    const position = thmPositions(thmTunes(b)[0]!)[1]!;
    const off = thmCellOffset(b, 0, position, 1);
    const none = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
    const why = (cell: Partial<TrackerCell>) => thomasHermannCellRefusal(b, 0, off, { ...none, ...cell });
    const S = THM_FX.start, R = THM_FX.retrigger, X = THM_FX.stop;
    expect(why({ note: 25, instrument: 1, volume: 0x20 })).toContain('volume column');
    expect(why({ note: 25 })).toContain('1 to 20');
    expect(why({ note: 25, instrument: 21 })).toContain('1 to 20');
    expect(why({ note: 70, instrument: 1 })).toContain('C-0 to G#3');
    expect(why({ note: 60, instrument: 1 })).toContain('C-0 to G#3');
    expect(why({ instrument: 1 })).toContain('needs a note');
    expect(why({ effTyp: S, eff: 1 })).toContain('needs a note');
    expect(why({ note: 25, instrument: 1, effTyp: S, eff: 4 })).toContain('S takes');
    expect(why({ note: 25, instrument: 1, effTyp: R })).toContain('one of');
    expect(why({ note: 97, effTyp: X })).toContain('one of');
    expect(why({ effTyp: 12, eff: 0x20 })).toContain('only');
    expect(why({ effTyp: X, eff: 1 })).toContain('no parameter');
    for (const cell of [{ note: 25, instrument: 1 }, { note: 97 }, { instrument: 2, effTyp: R }, { effTyp: X }, {}]) expect(why(cell)).toBeNull();
  });
});
