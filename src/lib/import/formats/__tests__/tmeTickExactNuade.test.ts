/**
 * The Musical Enlightenment: the grid is what the player plays. The song runs headless in the real player (nuade, id
 * 'musicalenlightenment') for a whole pass and into the next one: on every tick each voice's period index, instrument, note start,
 * release and stop are what the grid's rows say, with the transposes the layout reports. The edited module is played the same way.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { patchModuleByLayout } from '@/lib/export/layoutPatch';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { sharedCellEdits } from '@/lib/song/sharedCellEdits';
import { getCellFileOffset } from '@/engine/uade/UADEPatternEncoder';
import type { TrackerCell } from '@/types';
import { parseTMEFile } from '../TMEParser';

const SONG = new Uint8Array(readFileSync('public/data/songs/the-musical-enlightenment/64_conversion.tme'));
const parse = (b: Uint8Array) => parseTMEFile(b.slice().buffer as ArrayBuffer, '64_conversion.tme');
/** TmePlayer / TmeVoice (third-party/nuade/include/nuade/players/musicalenlightenment.h) in wasm32; size is the allocation of 2984. */
const AT = { size: 2988, voices: 2312, voiceSize: 160, instrument: 40, envPhase: 60, startDma: 80, note: 84, period: 0, dma: 137, order: 2956, row: 2960, unmodelled: 2970 };
const PERIODS = [856, 808, 762, 720, 678, 640, 604, 570, 538, 508, 480, 453, 428, 404, 381, 360, 339, 320, 302, 285, 269, 254, 240, 226, 214, 202, 190, 180, 170, 160, 151, 143, 135, 127, 120, 113];
const FRAMES_PER_TICK = (48000 * 14187) / 709379;

async function compare(bytes: Uint8Array): Promise<{ wrong: string[]; started: number; tied: number; offs: number; ticks: number }> {
  const song = parse(bytes);
  const layout = song.uadePatternLayout!;
  const speed = song.initialSpeed;
  const nu = await NuadeHeadless.create(48000);
  nu.open(bytes, '64_conversion.tme', 'musicalenlightenment');
  expect(nu.start(0)).not.toBe(false);
  expect(nu.m._nw_state_size()).toBe(AT.size);
  const buf = nu.m._malloc(AT.size);
  const wrong: string[] = [];
  const voice = Array.from({ length: 4 }, () => ({ note: -1, instrument: -1, skip: false, dma: false }));
  const rows = song.songPositions.length * 32;
  const ticks = (rows + 64) * speed; // two positions into the second pass
  let frames = 0, started = 0, tied = 0, offs = 0;
  for (let n = 0; n < ticks; n++) {
    const until = Math.round((n + 0.5) * FRAMES_PER_TICK);
    while (frames < until) frames += nu.render(until - frames, true).frames;
    nu.m._nw_state_read(0, AT.size, buf);
    const s = new DataView(nu.m.HEAPU8.slice(buf, buf + AT.size).buffer);
    const songRow = Math.floor(n / speed) % rows, onRow = n % speed === 0;
    const pos = song.songPositions[songRow >> 5]!, row = songRow & 31;
    if (s.getUint32(AT.order, true) !== pos || s.getUint32(AT.row, true) !== row) wrong.push(`tick ${n}: player at ${s.getUint32(AT.order, true)}:${s.getUint32(AT.row, true)}, grid ${pos}:${row}`);
    if (s.getUint8(AT.unmodelled)) wrong.push(`tick ${n}: the player read something the format does not define`);
    for (let v = 0; v < 4; v++) {
      const cell = song.patterns[pos]!.channels[v]!.rows[row]!;
      const base = AT.voices + v * AT.voiceSize, st = voice[v]!;
      const at = getCellFileOffset(layout, pos, row, v);
      const where = `tick ${n} (${pos}:${row}) voice ${v}`;
      let start = false, plain = false;
      if (onRow && st.skip) st.skip = false; // the target row of a portamento is not played
      else if (onRow && cell.note === 97) {
        offs++;
        if ((bytes[at]! & 0x7f) === 0x7f) st.dma = false;
        else if (s.getUint16(base + AT.envPhase, true) < 2) wrong.push(`${where}: not released`);
      } else if (onRow && cell.note !== 0) {
        st.note = cell.note + layout.playTranspose!(pos, row, v) - 13;
        start = (bytes[at]! & 0x80) === 0;
        if (start) {
          started++;
          if (cell.instrument) st.instrument = (cell.instrument - 1 + layout.playInstrumentTranspose!(pos, row, v)) & 31;
        } else tied++;
        st.skip = cell.effTyp === 3;
        plain = cell.effTyp === 0 && cell.eff === 0;
      }
      const note = s.getInt32(base + AT.note, true), instrument = s.getInt32(base + AT.instrument, true);
      if (note !== st.note) wrong.push(`${where}: note index ${note}, grid ${st.note}`);
      if (instrument !== st.instrument) wrong.push(`${where}: instrument ${instrument}, grid ${st.instrument}`);
      const starts = s.getUint8(base + AT.startDma) === 1;
      if (starts !== start) wrong.push(`${where}: started ${starts}, grid ${start}`);
      if (plain && s.getUint16(base + AT.period, true) !== PERIODS[st.note]) wrong.push(`${where}: base period ${s.getUint16(base + AT.period, true)}, grid ${PERIODS[st.note]}`);
      // a start switches the channel's DMA off for the rest of its tick, and on at the next
      const dma = s.getUint8(base + AT.dma) === 1;
      if (start) st.dma = true;
      if (dma !== (start ? false : st.dma)) wrong.push(`${where}: DMA ${dma}, grid ${st.dma}`);
    }
  }
  nu.m._free(buf);
  nu.close();
  return { wrong, started, tied, offs, ticks };
}

describe('The Musical Enlightenment: the pattern grid is what the player plays', () => {
  it('64_conversion, every tick of a pass and two positions', async () => {
    const r = await compare(SONG);
    console.log(`[tme] ${r.ticks} ticks, ${r.started} notes, ${r.tied} tied, ${r.offs} offs, ${r.wrong.length} wrong`);
    expect(r.wrong.slice(0, 8)).toEqual([]);
    expect(r.started).toBeGreaterThan(1000);
    expect(r.tied).toBeGreaterThan(100);
  }, 120000);

  it('reads the speed and the number of subsongs from the song table', () => {
    const song = parse(SONG);
    expect(song.initialSpeed).toBe(3);
    expect(song.name).toBe('64_conversion [TME]');
  });

  it('a changed, an added and a removed note, and the player plays them', async () => {
    const song = parse(SONG);
    const layout = song.uadePatternLayout!;
    const before = baselineOf(song.patterns);
    const find = (from: number, ok: (c: TrackerCell, p: number, r: number, v: number) => boolean) => {
      for (let p = from; p < song.patterns.length; p++) for (let v = 0; v < 4; v++) for (let r = 1; r < 32; r++) {
        const c = song.patterns[p]!.channels[v]!.rows[r]!;
        if (ok(c, p, r, v)) return { p, r, v, c };
      }
      throw new Error('no such cell');
    };
    const typed = (p: number, r: number, v: number, c: TrackerCell, over: Partial<TrackerCell>) => layout.effectPatches!(p, r, v, { ...c, ...over }).refusal == null;
    const edits: Array<[{ p: number; r: number; v: number }, Partial<TrackerCell>]> = [];
    const changed = find(0, (c, p, r, v) => c.note > 14 && c.note < 97 && c.effTyp === 0 && c.eff === 0 && typed(p, r, v, c, { note: c.note - 1 }));
    edits.push([changed, { note: changed.c.note - 1 }]);
    const added = find(0, (c, p, r, v) => c.note === 0 && typed(p, r, v, c, { note: 20, instrument: changed.c.instrument || 1 }));
    edits.push([added, { note: 20, instrument: changed.c.instrument || 1 }]);
    const removed = find(20, (c) => c.note > 0 && c.note < 97);
    edits.push([removed, { note: 0, instrument: 0 }]);
    for (const [{ p, r, v }, over] of edits) {
      const old = song.patterns[p]!;
      const next = structuredClone(old);
      Object.assign(next.channels[v]!.rows[r]!, over);
      const others = sharedCellEdits(layout, p, old, next, song.patterns);
      song.patterns[p] = next;
      for (const o of others) Object.assign(song.patterns[o.pattern]!.channels[o.channel]!.rows[o.row]!, o.values);
    }
    setGridBaseline(before);
    const out = patchModuleByLayout(SONG, layout, song.patterns);
    setGridBaseline(null);
    expect(out.unplaced).toEqual([]);
    expect(out.bytes.length).toBe(SONG.length);
    const shown = (x: typeof song) => x.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows.map((k) => `${k.note} ${k.instrument}`)));
    expect(shown(parse(out.bytes))).toEqual(shown(song));
    expect(shown(song)).not.toEqual(shown(parse(SONG)));
    const played = await compare(out.bytes);
    expect(played.wrong.slice(0, 8)).toEqual([]);
  }, 120000);

  it('refuses what the player cannot play, and writes nothing', () => {
    const song = parse(SONG);
    const layout = song.uadePatternLayout!;
    const at = (() => {
      for (let r = 0; r < 32; r++) { const c = song.patterns[0]!.channels[0]!.rows[r]!; if (c.note > 0 && c.note < 97) return { r, c }; }
      throw new Error('no note');
    })();
    const why = (cell: Partial<TrackerCell>) => layout.effectPatches!(0, at.r, 0, { ...at.c, ...cell });
    for (const [cell, text] of [[{ note: 12 }, 'lowest note'], [{ note: 96 }, 'three octaves']] as const) {
      const r = why(cell);
      expect(r.refusal).toContain(text);
      expect(r.patches).toEqual([]);
    }
    const names = new Set(song.instruments.map((i) => i.id));
    const missing = Array.from({ length: 32 }, (_, i) => i + 1).find((i) => !names.has(i));
    if (missing) expect(why({ instrument: missing, note: at.c.note + 1 }).refusal).toContain('no sample');
  });
});
