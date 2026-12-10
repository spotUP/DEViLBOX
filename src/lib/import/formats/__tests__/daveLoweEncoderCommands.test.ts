/**
 * Dave Lowe / Dave Lowe New: the grid re-encode keeps the instrument (word 4) and volume-envelope (word 12) commands.
 * The encoder wrote only notes and rests, so an edited section lost its commands (m-bison.dln: 1214 bytes -> 1194).
 * Invariant: re-encoding a section whose cells were not changed gives its bytes back, and an edit of one note changes
 * only that note's period word.
 *
 * Fixtures: public/data/songs/dave-lowe-new/m-bison.dln, public/data/songs/dave-lowe/incredibleshrinkingsphere.dl.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseDaveLoweNewFile } from '../DaveLoweNewParser';
import { parseDaveLoweFile, daveLoweEncoderForStep } from '../DaveLoweParser';
import type { TrackerCell } from '@/types';
import { patchModuleByVariableLayout } from '@/lib/export/layoutPatch';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import type { UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { DL_COMMAND_EFFECT, DL_FX_VIBRATO } from '../daveLoweEffectGlyphs';
import { dlPlayRows } from '../daveLoweTimeline';

/** Each section once (its first play on the shared timeline): file pattern, channel, play index, its rows incl. the tail. */
function sections(song: TrackerSong): Array<{ fp: number; ch: number; play: number; rows: TrackerCell[] }> {
  const tl = (song as unknown as { uadeVariableLayout: UADEVariablePatternLayout }).uadeVariableLayout.sectionTimeline!;
  const seen = new Set<number>();
  const out: Array<{ fp: number; ch: number; play: number; rows: TrackerCell[] }> = [];
  tl.plays.forEach((plays, ch) => plays.forEach((pl, play) => {
    if (seen.has(pl.fp)) return;
    seen.add(pl.fp);
    out.push({ fp: pl.fp, ch, play, rows: dlPlayRows(tl, song.patterns, ch, play) });
  }));
  return out;
}

afterAll(() => setGridBaseline(null));

const read = (rel: string) => {
  const f = readFileSync(resolve(process.cwd(), rel));
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer;
};

/** The words of a section as [word, ...args] groups, so a diff names the command. */
function commandWords(b: Uint8Array): string[] {
  const out: string[] = [];
  for (let p = 0; p + 1 < b.length;) {
    const w = (b[p] << 8) | b[p + 1];
    const n = w > 100 ? 4 : w === 4 || w === 12 || w === 56 ? 6 : w === 32 ? 4 : w === 16 ? 10 : w === 20 ? 14 : 2;
    out.push(Array.from(b.subarray(p, p + n)).map((x) => x.toString(16).padStart(2, '0')).join(''));
    p += n;
  }
  return out;
}

async function check(song: TrackerSong, ab: ArrayBuffer) {
  const layout = (song as unknown as { uadeVariableLayout: UADEVariablePatternLayout }).uadeVariableLayout;
  const orig = new Uint8Array(ab);
  let commandsSeen = 0;
  const mismatched: string[] = [];
  // the song's step: the gcd of every note and rest duration
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  let step = 0;
  for (let fp = 0; fp < layout.filePatternAddrs.length; fp++) {
    for (const w of commandWords(orig.subarray(layout.filePatternAddrs[fp], layout.filePatternAddrs[fp] + layout.filePatternSizes[fp]))) {
      if (parseInt(w.slice(0, 4), 16) > 100 || w.startsWith('0020')) step = gcd(step, parseInt(w.slice(-4), 16));
    }
  }
  expect(step).toBeGreaterThan(0);
  // every section's rows on the shared timeline (its zero-time tail included) re-encode to its own commands
  for (const { fp, ch, rows } of sections(song)) {
    const want = orig.subarray(layout.filePatternAddrs[fp], layout.filePatternAddrs[fp] + layout.filePatternSizes[fp]);
    const words = commandWords(want);
    const got = rows.length ? layout.encoder.encodePattern(rows, ch) : want;
    commandsSeen += words.filter((w) => w.startsWith('0004') || w.startsWith('000c')).length;
    if (got.length > want.length) mismatched.push(`${fp}:${ch} longer ${got.length} vs ${want.length}`);
    else if (commandWords(got).join() !== words.slice(0, commandWords(got).length).join()) {
      const g = commandWords(got);
      const k = Math.max(0, g.findIndex((w, j) => w !== words[j]) - 2);
      mismatched.push(`${fp}:${ch} differs at ${k + 2}: ${g.slice(k, k + 6).join(' ')} | ${words.slice(k, k + 6).join(' ')}`);
    }
  }
  return { layout, orig, commandsSeen, mismatched };
}

describe('Dave Lowe grid re-encode keeps instrument and envelope commands', () => {
  it('m-bison.dln: every section re-encodes to its own commands, and one note edit changes only that note', async () => {
    const ab = read('public/data/songs/dave-lowe-new/m-bison.dln');
    const song = parseDaveLoweNewFile(ab.slice(0), 'm-bison.dln');
    const { layout, orig, commandsSeen, mismatched } = await check(song, ab);
    expect(commandsSeen, 'the song has setInstrument/setVolEnv commands').toBeGreaterThan(20);
    expect(mismatched).toEqual([]);

    // the long section: unedited grid re-encode has the original length, commands included
    const long = sections(song).find((x) => x.rows.length > 256)!;
    const { fp, ch, play } = long;
    const row = long.rows.map((c) => c.note > 0).lastIndexOf(true);
    expect(row, 'a note past row 256 of the long section').toBeGreaterThanOrEqual(256);
    const addr = layout.filePatternAddrs[fp];
    const size = layout.filePatternSizes[fp];
    const want = orig.slice(addr, addr + size);
    expect(layout.encoder.encodePattern(long.rows, ch).length, 'byte length of the re-encoded long section').toBe(size);

    setGridBaseline(baselineOf(song.patterns));
    // the grid cell of that row: the timeline is cut into sliceRows-row patterns
    const tl = layout.sectionTimeline!;
    const g = tl.plays[ch][play].start + row;
    const cell = song.patterns[Math.floor(g / tl.sliceRows)].channels[ch].rows[g % tl.sliceRows] as unknown as Record<string, number>;
    const was = cell.note;
    cell.note = was + 1;
    const out = patchModuleByVariableLayout(ab, layout, song.patterns);
    cell.note = was;
    expect(out.refused).toEqual([]);
    const after = out.bytes.slice(addr, addr + size);
    const a = commandWords(want), b = commandWords(after);
    expect(b.length).toBe(a.length);
    const diff = a.map((w, i) => (w === b[i] ? -1 : i)).filter((i) => i >= 0);
    expect(diff.length, 'exactly one command word differs').toBe(1);
    expect(a[diff[0]].slice(4), 'the duration of the edited note is untouched').toBe(b[diff[0]].slice(4));
    // everything outside the section is untouched
    expect(Array.from(out.bytes.slice(0, addr))).toEqual(Array.from(orig.slice(0, addr)));
    expect(Array.from(out.bytes.slice(addr + size))).toEqual(Array.from(orig.slice(addr + size)));
  });

  it('incredibleshrinkingsphere.dl: every section re-encodes to its own commands', async () => {
    const ab = read('public/data/songs/dave-lowe/incredibleshrinkingsphere.dl');
    const song = await parseDaveLoweFile(ab.slice(0), 'incredibleshrinkingsphere.dl');
    const { commandsSeen, mismatched } = await check(song, ab);
    expect(commandsSeen, 'the song has setInstrument/setVolEnv commands').toBeGreaterThan(50);
    // Pattern 44 channel 1 sets the instrument by 0x2332, 8 bytes past the descriptor table's end (0x232a); the row carries the raw pointer.
    expect(mismatched).toEqual([]);
  });
});

/** Sections of a song whose untouched full grid channel (padding rows included) does not re-encode to the section's bytes. */
function untouchedMismatches(song: TrackerSong, ab: ArrayBuffer): string[] {
  const layout = (song as unknown as { uadeVariableLayout: UADEVariablePatternLayout }).uadeVariableLayout;
  const orig = new Uint8Array(ab);
  const seen = new Set<number>();
  const bad: string[] = [];
  for (const { fp, ch, rows } of sections(song)) {
    if (seen.has(fp)) continue;
    seen.add(fp);
    const want = orig.subarray(layout.filePatternAddrs[fp], layout.filePatternAddrs[fp] + layout.filePatternSizes[fp]);
    const got = layout.encoder.encodePattern(rows, ch);
    if (got.length !== want.length || got.some((x, i) => x !== want[i])) {
      const g = commandWords(got), w = commandWords(want);
      const k = Math.max(0, g.findIndex((x, j) => x !== w[j]) - 2);
      bad.push(`${fp}:${ch} at ${k + 2}: ${g.slice(k, k + 5).join(' ')} | ${w.slice(k, k + 5).join(' ')}`);
    }
  }
  return bad;
}

const cell = (o: Partial<TrackerCell> = {}): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0, ...o });
const tables = { envFirst: true, instrumentPtr: (id: number) => 0x2000 + id * 14, envPtrs: [] as number[] };
const hex = (b: Uint8Array) => Array.from(b).map((x) => x.toString(16).padStart(2, '0')).join('');

describe('Dave Lowe grid re-encode of a short channel and of a repeated instrument command', () => {
  it('padding rows after a channel end never become duration (unedited channel is byte-exact)', () => {
    const enc = daveLoweEncoderForStep(8, tables);
    const note = cell({ note: 40 });
    const padded = [note, cell({ dlPadding: true }), cell({ dlPadding: true }), cell({ dlPadding: true })];
    const bare = enc.encodePattern([note], 0);
    expect(hex(enc.encodePattern(padded, 0))).toBe(hex(bare));
    expect(hex(bare).slice(4)).toBe('00080008');
    // a note typed into the padding is real; only the padding after it is dropped
    const typed = [note, cell({ dlPadding: true }), cell({ note: 42, dlPadding: true }), cell({ dlPadding: true })];
    expect(commandWords(enc.encodePattern(typed, 0)).length).toBe(3);
  });

  it('a repeated setInstrument of the running instrument is written again; an unflagged repeat is not', () => {
    const enc = daveLoweEncoderForStep(8, tables);
    const a = cell({ note: 40, instrument: 1, period: 0x1e0 });
    const repeat = cell({ note: 40, instrument: 1, period: 0x1e0, dlInstrRepeat: true });
    const plain = cell({ note: 40, instrument: 1, period: 0x1e0 });
    const withRepeat = commandWords(enc.encodePattern([a, repeat], 0));
    expect(withRepeat.filter((w) => w.startsWith('0004')).length).toBe(2);
    expect(commandWords(enc.encodePattern([a, plain], 0)).filter((w) => w.startsWith('0004')).length).toBe(1);
  });

  it('parser records both: padding cells of a short channel and untouched sections of both corpus songs', async () => {
    const mb = read('public/data/songs/dave-lowe-new/m-bison.dln');
    const sphere = read('public/data/songs/dave-lowe/incredibleshrinkingsphere.dl');
    const bison = parseDaveLoweNewFile(mb.slice(0), 'm-bison.dln');
    const sph = await parseDaveLoweFile(sphere.slice(0), 'incredibleshrinkingsphere.dl');
    // the zero-time tail rows (commands after a section's last note) live in the timeline, not the drawn grid
    expect(sph.uadeVariableLayout!.sectionTimeline!.tails.some((t) => t.some((r) => r.dlPadding))).toBe(true);
    // Words 20 (vibrato, 3 longs), 28 (vibrato off) and 48 (LED filter off) do not end a section (Dave Lowe New_v2.asm
    // lbC00A49E / lbC00A4BC / lbC00A406): rows carry them in dlCmds and the sections run on to their SEQ_ADVANCE.
    expect(untouchedMismatches(bison, mb)).toEqual([]);
    expect(untouchedMismatches(sph, sphere)).toEqual([]);
    const ends = new Set<number>();
    const raw = new Set<number>();
    for (const song of [bison, sph]) for (const { rows } of sections(song)) for (const r of rows) {
      if (r.dlEnd !== undefined) ends.add(r.dlEnd);
      if (r.dlCmds) raw.add((r.dlCmds[0] << 8) | r.dlCmds[1]);
    }
    // only the padding rows that hold a trailing vibrato-off before SEQ_ADVANCE carry an end word
    expect([...ends]).toEqual([8]);
    expect([...raw].sort((x, y) => x - y)).toEqual([0x14, 0x1c, 0x30]);
  });

  it('a section flagged with a terminator word ends on it; an unflagged section ends on SEQ_ADVANCE', () => {
    const enc = daveLoweEncoderForStep(8, tables);
    for (const w of [0, 36, 40]) {
      expect(hex(enc.encodePattern([cell({ note: 40 }), cell({ dlPadding: true, dlEnd: undefined }), cell({ dlEnd: w })], 0)).slice(-4)).toBe(w.toString(16).padStart(4, '0'));
    }
    // the jump (word 56) keeps its long target
    expect(hex(enc.encodePattern([cell({ note: 40, dlEnd: 56, dlEndArg: 0x1234 })], 0)).slice(-12)).toBe('003800001234');
    expect(hex(enc.encodePattern([cell({ note: 40 })], 0)).slice(-4)).toBe('0008');
  });

  it('raw commands show in the second effect column; clearing it drops them on re-encode', async () => {
    // owner 2026-12-10: "two effect columns, I see no effects" - dlCmds were a hidden carrier (effTyp2 always 0)
    const mb = read('public/data/songs/dave-lowe-new/m-bison.dln');
    const bison = parseDaveLoweNewFile(mb.slice(0), 'm-bison.dln');
    const withCmds = bison.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows.filter((r) => r.dlCmds)));
    expect(withCmds.length).toBeGreaterThan(0);
    for (const r of withCmds) expect(DL_COMMAND_EFFECT[(r.dlCmds![0] << 8) | r.dlCmds![1]]).toBe(r.effTyp2);
    const enc = daveLoweEncoderForStep(8, tables);
    const vib = [0x00, 0x14, ...new Array<number>(12).fill(1)];
    const shown = cell({ note: 40, dlCmds: vib, effTyp2: DL_FX_VIBRATO });
    expect(commandWords(enc.encodePattern([shown], 0))[0].startsWith('0014')).toBe(true);
    expect(commandWords(enc.encodePattern([{ ...shown, effTyp2: 0 }], 0)).some((w) => w.startsWith('0014'))).toBe(false);
  });
});

describe('Dave Lowe portamento, vibrato, filter and jump commands', () => {
  // Every corpus song: each section parses through words 16-28 and 44-52 with the argument bytes the replayer reads,
  // and an untouched grid writes those commands back verbatim, in order. (Other re-encode gaps, such as per-section
  // envelope / instrument order and merged rests, are outside this check.)
  const dir = (d: string) => readdirSync(resolve(process.cwd(), d), { recursive: true }).map(String).filter((f) => /\.(dln|dl)$/i.test(f)).map((f) => `${d}/${f}`);
  const files = [...dir('public/data/songs/dave-lowe-new'), ...dir('public/data/songs/dave-lowe')];
  const RAW = /^00(10|14|18|1c|2c|30|34)/;
  it.each(files)('%s keeps its raw commands', async (rel) => {
    const ab = read(rel);
    const name = rel.split('/').pop()!;
    const song = rel.endsWith('.dln') ? parseDaveLoweNewFile(ab.slice(0), name) : await parseDaveLoweFile(ab.slice(0), name);
    const layout = (song as unknown as { uadeVariableLayout?: UADEVariablePatternLayout }).uadeVariableLayout;
    if (!layout) return; // no editable layout for this song
    const orig = new Uint8Array(ab);
    const bad: string[] = [];
    for (const { fp, ch, rows } of sections(song)) {
      const want = commandWords(orig.subarray(layout.filePatternAddrs[fp], layout.filePatternAddrs[fp] + layout.filePatternSizes[fp])).filter((w) => RAW.test(w));
      const got = commandWords(layout.encoder.encodePattern(rows, ch)).filter((w) => RAW.test(w));
      if (got.join() !== want.join()) bad.push(`${fp}:${ch} ${got.join(' ')} | ${want.join(' ')}`);
    }
    expect(bad).toEqual([]);
  });
});
