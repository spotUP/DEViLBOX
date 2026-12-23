/**
 * MusicMaker V8: the grid is what the player plays. The five songs in the repo (4 and 8 voices, single files and split ones) run
 * headless in the real player (nuade, id 'musicmaker') for a whole pass and the rows after the loop. On every tick a voice runs an
 * event exactly where the grid has a cell, and the note byte, volume, instrument, sample start, loop, slides, bends and tempo the
 * player then holds are what the cell says; nothing here reads the song's bytes. Edited songs, and songs with every command
 * the five do not use written into them, are played the same way.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { editedMusicMakerIff } from '@/lib/export/MusicMakerExporter';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { TrackerCell } from '@/types';
import { MM_FX } from '../commandStreamEffectGlyphs';
import { exportedEditRefusal } from '../exportedEditRefusal';
import {
  buildMusicMakerGrid, cellEffects, MM_NOTE_PERIODS, musicMakerNoteByte, parseMusicMaker4VFile, parseMusicMaker8VFile,
  parseMusicMakerSongFile, readChunks, readMusicMakerIff,
} from '../MusicMakerParser';

const DIR = 'public/data/songs/';
const OLD = 'musicmaker-v8/old/- unknown/';
const FOUR = 'music-maker-4v/easystyleofmsx.mm4', MOVEBACK = OLD + 'moveback.sdata';
const HOUSE = 'musicmaker-v8/house2.mm8', ROETZ = 'musicmaker-v8/roetzmegoem.mm8', GUITARS = OLD + 'best of guitars.sdata';
const SONGS = [FOUR, MOVEBACK, HOUSE, ROETZ, GUITARS];
const read = (name: string): ArrayBuffer => new Uint8Array(readFileSync(DIR + name)).buffer;
const reparse = (iff: ArrayBuffer, voices: number) => (voices === 8 ? parseMusicMaker8VFile : parseMusicMaker4VFile)(iff, `song.mm${voices}`);
const load = (name: string): TrackerSong => name.endsWith('.sdata')
  ? parseMusicMakerSongFile(read(name), name, new Map([[name.replace('.sdata', '.ip'), read(name.replace('.sdata', '.ip'))]]))
  : reparse(read(name), name.endsWith('8') ? 8 : 4);

/** MmPlayer, MmVoice and the replayers' channels (third-party/nuade/include/nuade/players/musicmaker.h) in wasm32. */
const AT = { size: 7072, songTempo: 4 + 34, hasTrack: 4 + 38, records: 4248, pitchTables: 4536, four: 4600, eight: 5552, voices: 16, voiceSize: 76,
  slotTable: 624, tempoBase: 772, channel4: 784, channel4Size: 40, voice8: 784, voice8Size: 44, pendingTempo: 1508 };
const s8 = (n: number) => (n << 24) >> 24;
const s4 = (n: number) => (n << 28) >> 28;
const fxOf = (cell: TrackerCell, type: number): number | undefined => cellEffects(cell).find(([t]) => t === type)?.[1];
const isEmpty = (cell: TrackerCell) => !cell.note && cellEffects(cell).every(([t]) => !t);

async function compare(iff: ArrayBuffer): Promise<{ wrong: string[]; wrongs: number; ticks: number; notes: number; legato: number; offs: number; commands: number; noSample: number }> {
  const { song: data } = readMusicMakerIff(iff);
  const song = reparse(iff.slice(0), data.voices);
  const four = data.voices === 4;
  const nu = await NuadeHeadless.create(48000);
  nu.clearFiles();
  nu.open(new Uint8Array(iff), `song.mm${data.voices}`, 'musicmaker');
  expect(nu.start(0)).toBe(true);
  expect(nu.m._nw_state_size()).toBeGreaterThanOrEqual(AT.size);
  expect(nu.m._nw_state_size()).toBeLessThan(AT.size + 16);
  const buf = nu.m._malloc(AT.size);
  const state = () => { nu.m._nw_state_read(0, AT.size, buf); return new DataView(nu.m.HEAPU8.slice(buf, buf + AT.size).buffer); };
  const core = four ? AT.four : AT.eight;
  const voiceAt = (v: number) => core + AT.voices + v * AT.voiceSize;
  const wrong: string[] = [];
  let wrongs = 0;
  const count = { notes: 0, legato: 0, offs: 0, commands: 0, noSample: 0 };
  const rows = song.patterns.flatMap((p, pi) => Array.from({ length: p.length }, (_, r) => ({ pi, r })));
  const again = rows.findIndex((x) => x.pi === song.restartPosition);
  const total = (rows.length + 200) * 2;
  const last = Array.from({ length: data.voices }, () => ({ countdown: 1, starts: 0, instrument: -1, note: -1 }));
  let tick = 0;
  for (let polls = 0; tick < total && polls < total * 40; polls++) {
    nu.render(100, true);
    const s = state();
    // Every voice counts down on every tick.
    if (last.every((l, v) => s.getUint16(voiceAt(v) + 16, true) === l.countdown)) continue;
    const n = tick >> 1;
    const { pi, r } = rows[n < rows.length ? n : again + ((n - rows.length) % (rows.length - again))]!;
    last.forEach((l, v) => {
      const at = voiceAt(v);
      const u16 = (o: number) => s.getUint16(at + o, true);
      const check = (what: string, player: number, grid: number) => {
        if (player === grid) return;
        wrongs++;
        if (wrong.length < 20) wrong.push(`tick ${tick} position ${pi} row ${r} voice ${v} ${what}: player ${player}, grid ${grid}`);
      };
      const cell = song.patterns[pi]!.channels[v]!.rows[r]!;
      const countdown = u16(16), ran = countdown !== l.countdown - 1;
      const here = !(tick & 1) && !isEmpty(cell);
      check('runs an event', Number(ran), Number(here));
      l.countdown = countdown;
      const slide = s.getInt16(at + 40, true), volumeSlide = s.getInt16(at + 42, true);
      if (here && cell.note > 0 && cell.note < 97) {
        const stored = fxOf(cell, MM_FX.storedNote) ?? musicMakerNoteByte(cell.note);
        const legato = [MM_FX.legato, MM_FX.glide, MM_FX.glideDouble, MM_FX.glideTo].some((t) => fxOf(cell, t) !== undefined);
        const resumes = !four && cell.instrument === 37;
        l.note = 12 + stored;
        if (!legato && !resumes) { l.starts++; l.instrument = cell.instrument - 1; }
        if (legato) count.legato++; else count.notes++;
        const nibbles = fxOf(cell, MM_FX.glide) ?? fxOf(cell, MM_FX.glideDouble) ?? 0;
        check('slide', slide, s4(nibbles) * (fxOf(cell, MM_FX.glideDouble) !== undefined ? 2 : 1));
        check('volume slide', volumeSlide, s4(nibbles >> 4));
        const target = fxOf(cell, MM_FX.glideTo);
        // 4 voices: a note of an instrument slot without a sample is played as a rest (mm_event.c note_step)
        const noSample = four && !legato && s.getUint16(AT.records + (cell.instrument - 1) * 8, true) === 0;
        if (noSample) count.noSample++;
        if (target === undefined) {
          check('volume', u16(26), noSample ? 0 : Math.max(0, Math.min(128, 2 * (cell.volume - 0x10) + volumeSlide)));
          check('no glide', u16(46) + u16(48), 0);
          if (!slide) check('period', u16(20), MM_NOTE_PERIODS[stored]!);
        } else {
          // the glide reaches its note and level in the ticks of the event, in 128ths (mm_event.c start_glide)
          const level = [0, 1, 2, 3, 5, 7, 11, 16, 22, 28, 34, 40, 46, 52, 58, 64, s.getUint16(AT.songTempo, true)][fxOf(cell, MM_FX.glideLevel)!]!;
          const step = (from: number, to: number) => Math.floor((Math.abs(to - from) * 128) / countdown);
          check('glide to note', u16(46), step(MM_NOTE_PERIODS[stored]!, MM_NOTE_PERIODS[target]!));
          check('glide to level', u16(48), step(cell.volume - 0x10, level));
        }
        if (!legato && !resumes && s.getUint8(AT.hasTrack + v)) {
          const record = AT.records + (cell.instrument - 1) * 8;
          const looped = fxOf(cell, MM_FX.loop) === 1;
          const loopWords = s.getUint16(record + 6, true);
          if (four) {
            if (s.getUint16(record, true)) check('loop', s.getUint16(AT.four + AT.channel4 + v * AT.channel4Size + 32, true), looped && s.getUint16(record + 2, true) ? loopWords : 1);
          } else if (cell.instrument <= 36) {
            check('loop', Number(s.getUint32(AT.eight + AT.voice8 + v * AT.voice8Size + 16, true) !== 0), Number(looped && loopWords !== 0));
          }
        }
      } else if (here && cell.note === 97) {
        count.offs++;
        l.note = s.getInt32(at + 64, true); // the note byte of a rest is not heard and not in the grid
        check('silent', u16(26), 0);
        check('no slide', slide + volumeSlide, 0);
      } else if (here && fxOf(cell, MM_FX.mark) !== undefined) {
        l.note = s.getInt32(at + 64, true);
      } else if (here) {
        count.commands++;
        const [type, value] = cellEffects(cell)[0]!;
        const signed = s8(value);
        if (type === MM_FX.volumeByNote) check('volume by note', s.getUint8(at + 58), Number(value !== 0));
        // a bend steps in the same tick; with 8 voices it is over when it stands at its limit
        else if (type === MM_FX.bend && four) { check('bend down', s.getUint8(at + 56), Number(signed < 0)); check('bend up', s.getUint8(at + 57), Number(signed > 0)); }
        else if (type === MM_FX.pitchScale && !s.getUint8(at + 56) && !s.getUint8(at + 57)) check('pitch scale', u16(24), value ? 0x100 : 0x2000);
        else if (type === MM_FX.periodSlide) check('period slide', slide, signed);
        else if (type === MM_FX.volumeSlide) check('volume slide', volumeSlide, signed);
        else if (type === MM_FX.alternate) {
          check('alternates', s.getInt8(at + 44), signed < 0 ? 1 : -1);
          check('alternating slide', signed < 0 ? volumeSlide : slide, Math.abs(signed));
        } else if (type === MM_FX.table) {
          const slot = (value >> 4) + (fxOf(cell, MM_FX.tableBank) ?? 0);
          const table = value & 15 ? s.getUint32(AT.pitchTables + ((value & 15) - 1) * 4, true) : 0;
          const set = s.getUint32(core + AT.slotTable + slot * 4, true);
          check('table', set, table && set ? table + 2 : 0);
        } else if (type === MM_FX.tempoRatio && value & 15) {
          const base = s.getUint16(AT.songTempo, true);
          const tempo = Math.floor(((value >> 4) * base) / (value & 15));
          check('tempo', s.getUint16(four ? AT.four + AT.tempoBase : AT.eight + AT.pendingTempo, true),
            four ? Math.min(2800, Math.max(300, tempo)) : Math.min(base, Math.max(600, tempo)));
        }
      }
      check('notes started', s.getUint32(at + 72, true), l.starts);
      check('instrument', s.getInt32(at + 68, true), l.instrument);
      check('note', s.getInt32(at + 64, true), l.note);
    });
    tick++;
  }
  nu.m._free(buf);
  nu.close();
  nu.clearFiles();
  return { wrong, wrongs, ticks: tick, ...count };
}

const cells = (song: TrackerSong) => song.patterns.map((p) => p.channels.map((c) => c.rows.map((x) => ({ ...x }))));

/** The places of events that play once in the grid, so an edit changes one cell. */
function once(iff: ArrayBuffer) {
  const { song } = readMusicMakerIff(iff);
  const { sources, patterns } = buildMusicMakerGrid(song);
  const uses = new Map<number, number>();
  const all = sources.flatMap((pp, p) => pp.flatMap((vv, v) => vv.flatMap((src, r) => (src ? [{ p, v, r, src }] : []))));
  all.forEach(({ src }) => uses.set(src.at, (uses.get(src.at) ?? 0) + 1));
  const pair = (at: number) => song.sdata[at + 3] === 0xf2 || song.sdata[at + 3] === 0xfb;
  return all.filter(({ src, p }) => uses.get(src.at) === 1 && !pair(src.at) && p > 0)
    .map((x) => ({ ...x, cell: patterns[x.p]!.channels[x.v]!.rows[x.r]!, length: song.sdata[x.src.at + 2]! & 0x3f }));
}

describe('MusicMaker V8: the pattern grid is what the player plays', () => {
  it.each(SONGS)('%s: every tick of a pass and 200 rows', async (name) => {
    const song = load(name);
    const r = await compare(song.musicMakerFileData!);
    console.info(name, JSON.stringify({ ...r, wrong: r.wrongs }));
    expect(r.wrong).toEqual([]);
    expect(r.ticks).toBe((song.patterns.reduce((n, p) => n + p.length, 0) + 200) * 2);
    expect(r.notes).toBeGreaterThan(1000);
  }, 240000);

  it.each([MOVEBACK, GUITARS])('%s with every command written into it', async (name) => {
    const iff = load(name).musicMakerFileData!.slice(0);
    const bytes = new Uint8Array(iff);
    const sdata = readChunks(bytes).get('SDAT')!.offset + 4;
    const spots = once(iff).filter(({ src }) => src.kind === 'note' && !src.legato);
    const commands: [number, number, number][] = [[0xf4, 1, 0], [0xf5, 3, 0], [0xf6, 0xf0, 0], [0xf6, 0x11, 0], [0xf6, 0, 0], [0xf7, 0, 0],
      [0xf7, 1, 0], [0xf9, 0xfe, 0], [0xf9, 3, 0x80], [0xf9, 0xfc, 0xc0], [0xf9, 5, 0xc0], [0xfa, 0x10, 0], [0xfa, 0x21, 0], [0xfc, 0x45, 0], [0xfd, 7, 0]];
    // Not after a bank prefix: the prefix would belong to the command.
    const plain = spots.filter(({ src }) => bytes[sdata + src.at - 3] !== 0xf8);
    expect(plain.length).toBeGreaterThan(commands.length);
    const used = plain.slice(0, commands.length);
    used.forEach(({ src }, i) => {
      const [op, value, flags] = commands[i]!;
      bytes.set([op, value, flags | (bytes[sdata + src.at + 2]! & 0x3f)], sdata + src.at);
    });
    // Timed glides: two notes in a row become one glide as long as both.
    const at = new Map(plain.slice(commands.length).map((x) => [x.src.at, x]));
    let glides = 0;
    for (const [a, x] of at) {
      const y = at.get(a + 3);
      // Not before the end of a pattern: a pause there makes the countdown longer than the glide.
      if (!y || x.length + y.length + 1 > 63 || glides === 4 || bytes[sdata + a + 6] === 0xff) continue;
      at.delete(a + 3);
      bytes.set([bytes[sdata + a]!, x.src.at & 0x1f, 0x80 | (20 + glides * 9), 0xf2, 0, 0x40 | (glides & 1) << 7 | (x.length + y.length + 1)], sdata + a);
      glides++;
    }
    const r = await compare(iff);
    console.info(name, 'commands', JSON.stringify({ ...r, wrong: r.wrongs, glides }));
    expect(r.wrong).toEqual([]);
    expect(r.commands).toBeGreaterThanOrEqual(commands.length);
    expect(glides).toBeGreaterThan(0);
  }, 240000);

  it.each(SONGS)('%s: edits are written, read back alone, and played', async (name) => {
    const song = load(name);
    const before = cells(song);
    const spots = once(song.musicMakerFileData!).filter(({ src }) => src.kind === 'note' && !src.legato);
    const apart = spots.filter((_, i) => i % 2 === 0);
    const cellOf = ({ p, v, r }: { p: number; v: number; r: number }) => song.patterns[p]!.channels[v]!.rows[r]!;
    const edited: { p: number; v: number; r: number }[] = [];
    const edit = (x: { p: number; v: number; r: number }, change: Partial<TrackerCell>) => { Object.assign(cellOf(x), change); edited.push(x); };
    const plain = (c: TrackerCell) => fxOf(c, MM_FX.storedNote) === undefined;
    const take = (want: (x: (typeof apart)[number]) => boolean) => { const i = apart.findIndex(want); expect(i).toBeGreaterThanOrEqual(0); return apart.splice(i, 1)[0]!; };
    const a = take((x) => plain(x.cell) && x.cell.note < 40);
    edit(a, { note: a.cell.note + 1 });
    const b = take((x) => plain(x.cell));
    edit(b, { volume: 0x10 + (b.cell.volume === 0x10 + 22 ? 40 : 22) });
    const c = take((x) => plain(x.cell));
    edit(c, { effTyp: fxOf(c.cell, MM_FX.loop) ? 0 : MM_FX.loop, eff: fxOf(c.cell, MM_FX.loop) ? 0 : 1 });
    const d = take((x) => plain(x.cell));
    edit(d, { note: 97, instrument: 0, volume: 0, effTyp: 0, eff: 0 });
    // Typed on an empty row, with the song's highest instrument: above 15 it needs a bank prefix.
    const high = Math.max(16, ...before.flat(2).map((x) => x.instrument).filter((n) => n <= 36));
    const e = take((x) => x.length > 0 && x.r + 1 < before[x.p]![x.v]!.length && isEmpty(before[x.p]![x.v]![x.r + 1]!));
    edit({ p: e.p, v: e.v, r: e.r + 1 }, { note: 30, instrument: high, volume: 0x10 + 34 });

    const why = edited.map(({ p, v, r }) => exportedEditRefusal('musicMaker', song.musicMakerFileData!, song.patterns, p, v, r));
    expect(why).toEqual(edited.map(() => null));
    const out = editedMusicMakerIff(song);
    const got = cells(reparse(out, song.numChannels));
    expect(got).toEqual(cells(song));
    expect((await compare(out)).wrong).toEqual([]);
    // One typed note alone adds an odd number of bytes; the instruments behind the song are still found.
    const one = load(name);
    Object.assign(one.patterns[e.p]!.channels[e.v]!.rows[e.r + 1]!, { note: 30, instrument: 1, volume: 0x10 + 34 });
    const single = await compare(editedMusicMakerIff(one));
    expect(single.wrong).toEqual([]);
    expect(single.notes).toBeGreaterThan(1000);
    for (const { p, v, r } of edited) Object.assign(got[p]![v]![r]!, before[p]![v]![r]!);
    expect(got).toEqual(before);
  }, 240000);

  it('refuses while typing what the song cannot store', () => {
    const song = load(GUITARS);
    const all = once(song.musicMakerFileData!);
    const why = (x: { p: number; v: number; r: number }, change: Partial<TrackerCell>) => {
      const patterns = structuredClone(song.patterns);
      Object.assign(patterns[x.p]!.channels[x.v]!.rows[x.r]!, change);
      return exportedEditRefusal('musicMaker', song.musicMakerFileData!, patterns, x.p, x.v, x.r) ?? '';
    };
    const note = all.find((x) => x.src.kind === 'note' && !x.src.legato && x.length > 0)!;
    const command = buildMusicMakerGrid(readMusicMakerIff(song.musicMakerFileData!).song);
    let slide: { p: number; v: number; r: number } | undefined;
    command.sources.forEach((pp, p) => pp.forEach((vv, v) => vv.forEach((src, r) => { if (!slide && src?.kind === 'command') slide = { p, v, r }; })));
    expect(why(note, { note: 0, instrument: 0, volume: 0 })).toContain('cannot be removed');
    expect(why(note, { note: 12 })).toContain('C-1 to B-3');
    expect(why(note, { note: 49 })).toContain('C-1 to B-3');
    expect(why(note, { volume: 0 })).toContain('always stores a volume');
    expect(why(note, { instrument: note.src.bank + 16 })).toContain('holds instruments');
    expect(why(note, { effTyp2: 12, eff2: 0x20 })).toContain('cannot be added');
    expect(why(slide!, { note: 25, instrument: 1 })).toContain('a command uses this row');
    expect(why({ ...note, r: note.r + 1 }, { note: 97 })).toContain('takes only a note');
    expect(why({ ...note, r: note.r + 1 }, { note: 25 })).toContain('needs an instrument');
    expect(why(note, { note: note.cell.note === 20 ? 21 : 20 })).toBe('');
  });
});
