/**
 * Sound Images (.tw): the grid of every local song the C player (third-party/nuade/players/soundimages, the driver
 * itself in C) knows, compared with that player on every tick: the note each voice holds, the instrument each note
 * starts with, and the row it starts on. The cells hold the typed note, so the transpose the layout reports is added
 * here, and the result is looked up in the module's own period table as the driver does (index & 63 or & 127; entries behind the
 * 36 periods are the code that follows, which sound-effect songs really play).
 *
 * The player names a note by the period it starts with. The bend command (89, off with 8A; 8B/8C in future basketball-3,
 * 8A/8B in shinobi: the one command with five operands and the one behind it) adds its first operand word
 * to that period; it stays a command in the grid, so its offset is added here from the stream.
 *
 * Not seen by this comparison: a note that starts again on the pitch already held.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync } from 'node:fs';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { expectPlayerSample, gridInstrumentsMissing, samplers, songFile } from '../../__tests__/helpers/playerInstruments';
import { exportTonyWilliams } from '@lib/export/TonyWilliamsExporter';
import { songTickGrid } from '@engine/replayer/tickGridFollow';
import { gridRowSpan } from '@/lib/tracker/tickGridPosition';
import { walkTonyWilliams } from '../tonyWilliamsWalk';
import { parseTonyWilliamsFile } from '../TonyWilliamsParser';
import playerSamples from './fixtures/soundImagesPlayerSamples.json';

const RATE = 48000;
const TICK_FRAMES = RATE * 14187 / 709379; // the driver's 50 Hz vertical blank
const DIR = 'public/data/songs/sound-images';
/** Driver versions the C player has no image of; their grids are read by the same code but not proven here. */
const UNKNOWN_DRIVER = ['warinthegulf', 'chuckie egg 2'];
const FILES = readdirSync(DIR, { recursive: true }).map(String).filter((f) => f.endsWith('.tw')).sort();
const baseName = (f: string): string => f.split('/').pop()!.replace(/\.tw$/, '');

/** nuade_period_to_note: the player's name for a period (856 = 12); it reads bent and out-of-table periods too. */
const playerNote = (period: number): number => (period === 0 ? -1 : Math.max(0, 12 + Math.round(12 * Math.log2(856 / period))));

function periodTable(b: Uint8Array): number[] {
  const u16 = (o: number): number => (b[o]! << 8) | b[o + 1]!;
  for (let i = 0; i < 0x1000; i += 2) if (u16(i) === 856 && u16(i + 2) === 808) return Array.from({ length: 128 }, (_, k) => u16(i + 2 * k));
  throw new Error('no period table');
}

/** Period offset of the bend command in force at each note start, by voice and tick. */
function bends(bytes: Uint8Array, sub: number): Map<string, number> {
  const at = new Map<string, number>();
  const now = new Map<number, number>();
  const { events, info } = walkTonyWilliams(bytes, sub)!;
  const bendOp = [...info.cmds!].find(([, c]) => c.len === 5)?.[0] ?? 0x89;
  for (const e of events) {
    const { op, args } = e.cmd;
    if (op === bendOp) {
      if (args.length !== 5) throw new Error('bend command without its 5 operands');
      now.set(e.channel, (args[1]! << 8) | args[0]!);
    } else if (op === bendOp + 1) now.delete(e.channel);
    else if (op < 0x80) at.set(`${e.channel}/${e.tick}`, now.get(e.channel) ?? 0);
  }
  return at;
}

interface Result { ticks: number; notes: number; bad: string[] }

function compare(h: NuadeHeadless, bytes: Uint8Array, song: TrackerSong, sub: number): Result {
  if (!h.start(sub)) throw new Error(`subsong ${sub} does not start`);
  const table = periodTable(bytes);
  const bend = bends(bytes, sub);
  const layout = song.uadeVariableLayout!;
  const noteMask = walkTonyWilliams(bytes, sub)!.info.noteMask!;
  let step = 0;
  const held = Array.from({ length: song.numChannels }, () => ({ note: -1, instrument: -1 }));
  const out: Result = { ticks: 0, notes: 0, bad: [] };
  let frame = 0;
  for (const [pi, p] of song.patterns.entries()) for (let r = 0; r < p.length; r++) {
    const starts = p.channels.map((c, ch) => {
      const x = c.rows[r]!;
      if (x.instrument) held[ch]!.instrument = x.instrument - 1;
      if (!x.note) return false;
      const index = (x.note - 13 + layout.playTranspose!(pi, r, ch)) & noteMask;
      held[ch]!.note = playerNote((table[index]! + (bend.get(`${ch}/${step}`) ?? 0)) & 0xffff);
      out.notes++;
      return true;
    });
    step++;
    for (let t = layout.rowTicks?.[pi]![r] ?? song.initialSpeed; t > 0; t--, out.ticks++) {
      const mid = Math.round((out.ticks + 0.5) * TICK_FRAMES);
      const ended = (h.render(mid - frame).flags & 2) !== 0;
      frame = mid;
      const v = h.snapshot(frame)!.voices;
      held.forEach((w, ch) => {
        const at = `${sub}: tick ${out.ticks} voice ${ch}`;
        if (v[ch]!.note !== w.note) out.bad.push(`${at} grid note ${w.note}, player ${v[ch]!.note}${ended ? ' (ended)' : ''}`);
        if (starts[ch] && w.instrument >= 0 && v[ch]!.instrument !== w.instrument) out.bad.push(`${at} grid instrument ${w.instrument}, player ${v[ch]!.instrument}`);
      });
    }
  }
  return out;
}

async function open(file: string): Promise<{ h: NuadeHeadless; bytes: Uint8Array }> {
  const bytes = songFile(`sound-images/${file}`);
  const h = await NuadeHeadless.create(RATE);
  h.clearFiles();
  h.open(bytes, file.split('/').pop()!, 'soundimages');
  return { h, bytes };
}

describe('Sound Images grid against the player, tick by tick', () => {
  const known = FILES.filter((f) => !UNKNOWN_DRIVER.includes(baseName(f)));

  it.each(known)('%s: every subsong', async (file) => {
    const { h, bytes } = await open(file);
    try {
      const lines: string[] = [];
      let notes = 0;
      let ticks = 0;
      for (let s = 0; s < h.subsongCount; s++) {
        const song = await parseTonyWilliamsFile(bytes.slice().buffer, file, s);
        const r = compare(h, bytes, song, s);
        notes += r.notes;
        ticks += r.ticks;
        if (r.bad.length) lines.push(`${r.bad.length} of ${r.ticks} ticks x voices: ${r.bad.slice(0, 4).join(' | ')}`);
      }
      if (process.env.SI_LOG) console.log(`PROOF ${file}: ${h.subsongCount} songs, ${ticks} ticks, ${notes} notes`);
      expect(lines).toEqual([]);
      expect(notes).toBeGreaterThan(0);
    } finally { h.close(); }
  }, 120000);

  it('one changed grid note is reported', async () => {
    const { h, bytes } = await open('Tony Williams/smash tv.tw');
    try {
      const song = await parseTonyWilliamsFile(bytes.slice().buffer, 'smash tv.tw', 0);
      const cell = song.patterns[0]!.channels.flatMap((c) => c.rows).find((x) => x.note > 0)!;
      cell.note += 1;
      expect(compare(h, bytes, song, 0).bad.length).toBeGreaterThan(0);
    } finally { h.close(); }
  }, 120000);

  // One song per driver: the instrument command (C0-DF or D0-DF), the end-note byte and the row lengths differ.
  // Subsongs with a block played once: a note in a repeated block would sound in every repeat, so the exporter refuses it.
  // The last three were known drivers whose player refused the grown file: the samples had moved.
  it.each([['judge dredd', 4], ['nevermind', 0], ['nevermind ingame', 3], ['shinobi', 1], ['future basketball-3', 3], ['int ice hockey-2', 1],
    ['int ice hockey-1', 0], ['super monaco gp-2', 0], ['future basketball-2', 3]] as const)('%s subsong %i: a note typed into a held note plays on that row', async (name, sub) => {
    const file = `Tony Williams/${name}.tw`;
    const { h, bytes } = await open(file);
    try {
      const song = await parseTonyWilliamsFile(bytes.slice().buffer, file, sub);
      song.fileSubsongs = { count: sub + 1, current: sub, fileName: file };
      let written: Uint8Array | null = null;
      search: for (const p of song.patterns) for (const c of p.channels) for (let r = 1; r < p.length; r++) {
        const cell = c.rows[r]!;
        if (cell.note || cell.effTyp || !c.rows[r - 1]!.note) continue;
        cell.note = c.rows[r - 1]!.note + 1;
        const out = await exportTonyWilliams(song);
        if (out.warnings.length === 0) { written = new Uint8Array(await out.data.arrayBuffer()); break search; }
        cell.note = 0;
      }
      if (!written) expect.fail('no row takes a note');
      expect(written.length).toBeGreaterThan(bytes.length);
      h.clearFiles();
      h.open(written, `${name}.tw`, 'soundimages');
      const r = compare(h, written, song, sub);
      expect(r.ticks).toBeGreaterThan(20);
      expect(r.bad).toEqual([]);
    } finally { h.close(); }
  }, 120000);

  it('int ice hockey-2: the playhead skips the calls the driver sleeps through', async () => {
    const song = await parseTonyWilliamsFile(songFile('sound-images/Tony Williams/int ice hockey-2.tw').slice().buffer, 'int ice hockey-2.tw', 0);
    // two driver ticks a row, no tick on every fourth call
    expect([0, 1, 2, 3, 4, 8].map((row) => gridRowSpan(songTickGrid(song), 0, row).from)).toEqual([0, 2, 5, 8, 10, 21]);
  });
});

/** File to [instrument, bytes, loop start, loop bytes, md5]: the C player's own sample export (si_sample_pcm). */
const SAMPLES = playerSamples as unknown as Record<string, [number, number, number, number, string][]>;

describe('Sound Images samples are the ones the player uses', () => {
  it.each(Object.keys(SAMPLES))('%s: every subsong', async (file) => {
    const bytes = songFile(`sound-images/${file}`);
    const rows = SAMPLES[file]!;
    const first = await parseTonyWilliamsFile(bytes.slice().buffer, file, 0);
    for (let s = 0; s < (first.fileSubsongs?.count ?? 1); s++) {
      const song = s === 0 ? first : await parseTonyWilliamsFile(bytes.slice().buffer, file, s);
      for (const inst of samplers(song)) {
        const row = rows.find(([id]) => id === inst.id);
        if (!row) expect.fail(`song ${s}: the player has no sample ${inst.id}`);
        // the format stores no names
        expectPlayerSample(song, [...row, inst.name]);
      }
      // an instrument without a sample must be one the player has no sample for either
      expect(gridInstrumentsMissing(song).filter((id) => rows.some((r) => r[0] === id)), `song ${s}`).toEqual([]);
    }
  }, 60000);
});
