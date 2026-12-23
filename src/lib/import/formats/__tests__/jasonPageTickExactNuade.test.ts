/**
 * Jason Page: the grid is what the player plays. Both corpus songs run headless in the real player (nuade, id 'jasonpage')
 * for one pass and 32 rows into the next. On every tick the notes the player reads are the grid's note cells, at the same
 * byte of the module, and the note index and instrument each voice sounds are the ones the cell and its play transpose say.
 * The instruments are programs that bend the pitch and the volume from there on; the grid does not show those.
 * Fire & Ice is the Graftgold replayer, Virocop its own: the two have different period tables.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { exportJasonPage } from '@/lib/export/JasonPageExporter';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { noteValueToPitch } from '@/lib/tracker/noteValue';
import { emptyRowRefusal } from '../../emptyRowRefusal';
import { exportedEditRefusal } from '../exportedEditRefusal';
import { JASON_PAGE_ROWS_PER_PATTERN as R } from '../jasonPageGrid';
import { parseJasonPageFile } from '../JasonPageParser';

const DIR = 'public/data/songs/jason-page/';
const load = (name: string) => new Uint8Array(readFileSync(DIR + name));
const parse = (b: Uint8Array, song: string) => parseJasonPageFile(b.slice().buffer as ArrayBuffer, `jpn.${song}`,
  new Map([[`smp.${song}`, load(`smp.${song}`).buffer as ArrayBuffer]]));
type Song = Awaited<ReturnType<typeof parse>>;
/** JpPlayer / JpVoice (third-party/nuade/include/nuade/players/jasonpage.h) in wasm32. */
const AT = { size: 692, patternTable: 64, patternBase: 68, speedReload: 102, speedCount: 104, trackList: 108, voices: 124, voiceSize: 140,
  trackPos: 30, patternPos: 32, stepCount: 36, stepReload: 37, period: 86, note: 132, instrument: 136 };
const FRAMES_PER_TICK = (48000 * 14187) / 709379;

/** Plays `bytes`; `song` is the grid, `pitch(index)` the grid pitch of a note index of this replayer. */
async function compare(bytes: Uint8Array, name: string, song: Song): Promise<{ wrong: string[]; ticks: number; notes: number; steps: Record<string, number> }> {
  const layout = song.uadeVariableLayout!;
  const offsets = new Map(layout.noteBytes!.map((n) => [`${n.pattern * R + n.row}:${n.channel}`, n.offset]));
  const rows = songRows(bytes, song);
  const nu = await NuadeHeadless.create(48000);
  nu.addFile(`smp.${name}`, load(`smp.${name}`));
  nu.open(bytes, `jpn.${name}`, 'jasonpage');
  expect(nu.start(0)).not.toBe(false);
  expect(nu.m._nw_state_size()).toBe(AT.size);
  const buf = nu.m._malloc(AT.size);
  const wrong: string[] = [];
  const sounding = [0, 1, 2, 3].map(() => ({ pitch: null as number | null, instrument: 0 }));
  const speed = song.initialSpeed;
  const word = (o: number) => (bytes[o]! << 8) | bytes[o + 1]!;
  const table = periodsOf(name);
  let frames = 0, notes = 0;
  // Period on a note's first tick, as steps of the table above the note: the instrument program may add an octave,
  // and Fire & Ice's detune by one or two period units (AddPeriod).
  const steps: Record<string, number> = {};
  const ticks = (rows + 32) * speed;
  for (let tick = 0; tick < ticks; tick++) {
    const until = Math.round((tick + 0.5) * FRAMES_PER_TICK);
    while (frames < until) frames += nu.render(until - frames, true).frames;
    nu.m._nw_state_read(0, AT.size, buf);
    const s = new DataView(nu.m.HEAPU8.slice(buf, buf + AT.size).buffer);
    const step = Math.floor(tick / speed), row = step % rows, first = tick % speed === 0;
    const check = (what: string, player: unknown, grid: unknown) => { if (player !== grid) wrong.push(`tick ${tick} row ${row} ${what}: player ${player}, grid ${grid}`); };
    check('ticks per row', s.getUint16(AT.speedReload, true) + 1, speed);
    check('tick in row', s.getInt16(AT.speedCount, true), speed - 1 - (tick % speed));
    for (let v = 0; v < 4; v++) {
      const at = AT.voices + v * AT.voiceSize;
      const cell = song.patterns[Math.floor(row / R)]!.channels[v]!.rows[row % R]!;
      const last = sounding[v]!;
      if (first) {
        // The byte the voice read last on this row, when it read any: the player's own position in the module.
        const read = s.getUint8(at + AT.stepCount) === s.getUint8(at + AT.stepReload);
        const track = s.getUint32(AT.trackList + v * 4, true) + s.getInt16(at + AT.trackPos, true);
        const pattern = s.getUint32(AT.patternBase, true) + word(s.getUint32(AT.patternTable, true) + bytes[track]! * 2);
        const byteAt = pattern + ((s.getUint8(at + AT.patternPos) - 1) & 0xff);
        const noteAt = read && bytes[byteAt]! < 0x40 ? byteAt : -1;
        check(`voice ${v} note byte at`, noteAt, cell.note ? offsets.get(`${row}:${v}`) ?? -2 : -1);
        if (cell.note) {
          notes++;
          last.pitch = noteValueToPitch(cell.note)! + layout.playTranspose!(Math.floor(row / R), row % R, v);
          if (cell.instrument) last.instrument = cell.instrument;
        }
      }
      if (last.pitch === null) continue;
      const index = s.getInt32(at + AT.note, true);
      check(`voice ${v} pitch`, noteValueToPitch(periodToGridNote(table[index]!)), last.pitch);
      check(`voice ${v} instrument`, s.getInt32(at + AT.instrument, true) + 1, last.instrument);
      if (first && cell.note) {
        const period = s.getUint16(at + AT.period, true);
        const k = table.findIndex((p) => Math.abs(p - period) <= 2);
        const step = k < 0 ? 'off the table' : String(k - index);
        steps[step] = (steps[step] ?? 0) + 1;
      }
    }
  }
  nu.m._free(buf);
  nu.close();
  return { wrong, ticks, notes, steps };
}

/** Rows of one pass: every voice's track list of these songs ends in a loop word to its start, so the song length is the restart row. */
function songRows(bytes: Uint8Array, song: Song): number {
  const word = (o: number) => (bytes[o]! << 8) | bytes[o + 1]!;
  const length = (v: number): number => {
    const track = word(28 + 2 * v) + word(word(12 + 2 * v)), table = word(44), base = word(46);
    let rows = 0, wait = 0;
    for (let t = track; ; t += 2) {
      if (word(t) === 0xfe00) return rows;
      expect(bytes[t]).toBeLessThan(0xfc);
      for (let p = base + word(table + bytes[t]! * 2); bytes[p] !== 0xff; p++) {
        if (bytes[p]! >= 0x40 && bytes[p]! < 0x80) wait = bytes[p]! & 0x3f;
        else if (bytes[p]! < 0x40 || bytes[p] === 0xf9) rows += wait + 1;
      }
    }
  };
  const lengths = [0, 1, 2, 3].map(length);
  expect(new Set(lengths).size).toBe(1);
  expect(song.patterns.length).toBe(Math.ceil(lengths[0]! / R));
  return lengths[0]!;
}

/** The two replayers' period tables (jp_voice.c), first two octaves and the rest as each table has them. */
function periodsOf(name: string): number[] {
  return name.startsWith('fire')
    ? [0xeee, 0xe17, 0xd4d, 0xc8e, 0xbd9, 0xb2f, 0xa8e, 0x9f7, 0x967, 0x8e0, 0x861, 0x7e8, 0x777, 0x70b, 0x6a6, 0x647, 0x5ec, 0x597, 0x547, 0x4fb, 0x4b3, 0x470, 0x430, 0x3f4, 0x3bb, 0x385, 0x353, 0x323,
      0x2f6, 0x2cb, 0x2a3, 0x27d, 0x25a, 0x238, 0x218, 0x1fa, 0x1dd, 0x1c3, 0x1a9, 0x191, 0x17b, 0x165, 0x151, 0x13e, 0x12d, 0x11c, 0x10c, 0xfd, 0xee, 0xe1, 0xd4, 0xc8, 0xbd, 0xb3, 0xa8, 0x9f, 0x96, 0x8e, 0x86, 0x7e, 0x77, 0x70, 0x6a, 0x64, 0x5e]
    : [0x6b0, 0x650, 0x5f4, 0x5a0, 0x54c, 0x500, 0x4b8, 0x474, 0x434, 0x3f8, 0x3c0, 0x38a, 0x358, 0x328, 0x2fa, 0x2d0, 0x2a6, 0x280, 0x25c, 0x23a, 0x21a, 0x1fc, 0x1e0, 0x1c5, 0x1ac, 0x194, 0x17d, 0x168,
      0x153, 0x140, 0x12e, 0x11d, 0x10d, 0xfe, 0xf0, 0xe2, 0xd6, 0xca, 0xbe, 0xb4, 0xa9, 0xa0, 0x97, 0x8e, 0x86, 0x7f, 0x78, 0x71, 0x6b, 0x65, 0x5f, 0x5a, 0x54, 0x50, 0x4b, 0x47, 0x43, 0x3f, 0x3c, 0x38, 0x35, 0x32, 0x2f, 0x2d, 0x2a];
}

describe.each([['fire and ice-1', 1000], ['virocop-14', 300]] as const)('Jason Page, %s: the grid is what the player plays', (name, least) => {
  it('every tick of a pass and 32 rows of the next', async () => {
    const bytes = load(`jpn.${name}`);
    const r = await compare(bytes, name, await parse(bytes, name));
    console.log(`[jasonPage] ${name}: ${r.ticks} ticks, ${r.notes} notes, first period in table steps above the note ${JSON.stringify(r.steps)}, ${r.wrong.length} wrong`);
    expect(r.wrong.slice(0, 8)).toEqual([]);
    expect(r.notes).toBeGreaterThan(least);
    expect((r.steps['0'] ?? 0) + (r.steps['12'] ?? 0) + (r.steps['-12'] ?? 0)).toBeGreaterThan(r.notes * 0.95);
  }, 180000);

  it('a changed, a removed and an added note are exported, reload as typed, and the player plays them', async () => {
    const bytes = load(`jpn.${name}`);
    const song = await parse(bytes, name);
    const { noteBytes, holds } = song.uadeVariableLayout!;
    const cellAt = (s: Song, c: { pattern: number; channel: number; row: number }) => s.patterns[c.pattern]!.channels[c.channel]!.rows[c.row]!;
    const [changed, removed] = [...new Set(noteBytes!.map((n) => n.offset))].slice(3, 5) as [number, number];
    const added = holds![0]!;
    // The editor shows an edit at every play of its byte (sharedCellEdits); here each is typed.
    const typed = [
      ...noteBytes!.filter((n) => n.offset === changed).map((n) => ({ at: n, note: n.note + 2, instrument: cellAt(song, n).instrument })),
      ...noteBytes!.filter((n) => n.offset === removed).map((n) => ({ at: n, note: 0, instrument: 0 })),
      ...holds!.filter((h) => h.at === added.at).map((h) => ({ at: h, note: 20, instrument: h.instrument! })),
    ];
    for (const { at, note, instrument } of typed) Object.assign(cellAt(song, at), { note, instrument });
    const out = await exportJasonPage(song);
    expect(out.warnings).toEqual([]);
    expect(Array.from(out.data).flatMap((b, i) => (b !== bytes[i] ? [i] : [])).length).toBe(3);
    const back = await parse(out.data, name);
    expect(back.patterns.map((p) => p.channels.map((c) => c.rows))).toEqual(song.patterns.map((p) => p.channels.map((c) => c.rows)));
    const r = await compare(out.data, name, back);
    expect(r.wrong.slice(0, 8)).toEqual([]);
  }, 180000);

  it('refuses what the module cannot store, with the reason', async () => {
    const bytes = load(`jpn.${name}`);
    const song = await parse(bytes, name);
    const layout = song.uadeVariableLayout!;
    const refusal = (c: { pattern: number; channel: number; row: number }, over: object) => {
      const patterns = structuredClone(song.patterns);
      Object.assign(patterns[c.pattern]!.channels[c.channel]!.rows[c.row]!, over);
      return exportedEditRefusal('jasonPage', bytes.slice().buffer as ArrayBuffer, patterns, c.pattern, c.channel, c.row);
    };
    const note = layout.noteBytes!.find((n) => n.note > 0)!;
    const rest = layout.holds![0]!;
    expect(refusal(note, { note: note.note + 1 })).toBeNull();
    expect(refusal(note, { note: 0, instrument: 0 })).toBeNull();
    expect(refusal(note, { note: 97 })).toBe('the format has no note off');
    expect(refusal(note, { note: 96 })).toBe('the note is outside the range of the pattern bytes');
    expect(refusal(note, { instrument: 40 })).toContain('set by an earlier byte');
    expect(refusal(note, { effTyp: 1, eff: 2 })).toContain('notes only');
    expect(refusal(rest, { note: 20, instrument: rest.instrument })).toBeNull();
    expect(refusal(rest, { note: 20, instrument: 40 })).toContain('set by an earlier byte');
    const taken = new Set([...layout.noteBytes!, ...layout.holds!].map((c) => `${c.pattern}:${c.channel}:${c.row}`));
    const wait = [0, 1, 2, 3].flatMap((channel) => Array.from({ length: R }, (_, row) => ({ pattern: 0, channel, row }))).find((c) => !taken.has(`${c.pattern}:${c.channel}:${c.row}`));
    if (wait) {
      expect(refusal(wait, { note: 20, instrument: 1 })).toMatch(/waits on this row|before the voice has an instrument/);
      expect(emptyRowRefusal(null, layout, wait.pattern, wait.channel, wait.row, 20, 0)).toBe('The module has no note stored on this row');
    }
    expect(emptyRowRefusal(null, layout, rest.pattern, rest.channel, rest.row, 20, 0)).toBeNull();
  });
});
