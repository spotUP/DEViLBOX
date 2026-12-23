/**
 * An instrument's effects are placed on the voices whose player reports that instrument (NUADE_INSTRUMENT_BASE). That is
 * only right where the player's number is the grid's: played headless, the instrument each voice sounds at the end of a row
 * is compared with the cell of that row.
 *
 * NUADE_INSTRUMENT_SWEEP=<file.json> compares every nuade format on its corpus songs instead and writes the counts there,
 * one format at a time (a format already in the file is skipped): the evidence for a new row of the table.
 */
import { describe, it, expect, vi } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@/utils/audio-context', () => {
  const ctx = {
    createGain: () => ({ gain: { value: 0 }, connect: () => {}, disconnect: () => {} }),
    audioWorklet: { addModule: () => new Promise(() => {}) }, destination: {}, sampleRate: 48000,
  };
  return { getDevilboxAudioContext: () => ctx, setDevilboxAudioContext: () => {}, getAudioContext: () => ctx };
});

import type { TrackerSong } from '@engine/TrackerReplayer';
import { isReplacedInstrument, ownModuleKeyVoices } from '@engine/replayer/hybridInstruments';
import { GridFollow, songTickGrid, type GridFollowPosition } from '@engine/replayer/tickGridFollow';
import { importThroughUade } from '../../__tests__/uadeImportHarness';
import { NUADE_FORMATS, NUADE_INSTRUMENT_BASE } from '../nuadeFormats';
import { NuadeHeadless } from '../nuadeHeadless';

const ROOT = join(__dirname, '../../../..');
const CORPUS = 'public/data/songs/';
const RATE = 48000;
const STEP = 240;

/** `shares[base]` = the part of the notes where player number + base is the cell's instrument. */
interface Compared { notes: number; instruments: number; shares: Record<string, number>; synthTypes: string[]; missing: number[]; replaced: string[] }

async function compare(id: string, path: string, song: TrackerSong, seconds: number): Promise<Compared> {
  const follow = new GridFollow();
  follow.setGrid(songTickGrid(song));
  let at: GridFollowPosition = { songPos: 0, row: 0, ticks: 0 };
  follow.onPosition((p) => { at = p; });
  const moved = (song.uadePatternLayout ?? song.uadeVariableLayout)?.playInstrumentTranspose;
  const counts = new Map<number, number>();
  const used = new Set<number>();
  let notes = 0;
  const nu = await NuadeHeadless.create(RATE);
  nu.open(new Uint8Array(readFileSync(join(ROOT, path))), path.split('/').pop()!, id);
  nu.start(0);
  let sounding: number[] = [];
  const close = (): void => {
    const pattern = song.songPositions[at.songPos]!;
    song.patterns[pattern]?.channels.forEach((ch, c) => {
      const cell = ch.rows[at.row];
      if (!cell || cell.note < 1 || cell.note > 96 || !cell.instrument || sounding[c] === undefined) return;
      const instrument = cell.instrument + (moved?.(pattern, at.row, c) ?? 0);
      notes++;
      used.add(instrument);
      const base = instrument - sounding[c]!;
      counts.set(base, (counts.get(base) ?? 0) + 1);
    });
  };
  for (let frame = 0; frame < RATE * seconds;) {
    const r = nu.render(STEP);
    frame += r.frames;
    const s = nu.snapshot(frame);
    if (s) {
      const shown = { ...at };
      if (NUADE_FORMATS[id]!.followBy === 'tick') follow.followTicks(s.row * Math.max(1, s.speed) + s.tick);
      else follow.followOrderRow(s.order, s.row);
      if (at.songPos !== shown.songPos || at.row !== shown.row) { const next = at; at = shown; close(); at = next; }
      sounding = s.voices.map((v) => v.instrument);
    }
    if (r.flags & 3 || r.frames === 0) break;
  }
  nu.close();
  const listed = new Map(song.instruments.map((i) => [i.id, i.synthType as string]));
  const bytes = readFileSync(join(ROOT, path));
  const own = ownModuleKeyVoices({ nuadeFileData: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer });
  return {
    notes, instruments: used.size,
    shares: Object.fromEntries([...counts].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([base, n]) => [base, n / notes])),
    synthTypes: [...new Set([...used].map((i) => listed.get(i) ?? 'none'))],
    missing: [...used].filter((i) => !listed.has(i)),
    replaced: [...new Set(song.instruments.filter((i) => used.has(i.id) && isReplacedInstrument(i, false, own)).map((i) => i.synthType as string))],
  };
}

const sweepFile = process.env.NUADE_INSTRUMENT_SWEEP;

describe.skipIf(!!sweepFile)('the instrument the player reports is the one in the grid', () => {
  it.each(Object.keys(NUADE_INSTRUMENT_BASE))('%s', async (id) => {
    let c!: Compared;
    // The first corpus song with enough notes to compare.
    for (const path of NUADE_FORMATS[id]!.corpus) {
      c = await compare(id, path, (await importThroughUade(path.slice(CORPUS.length))).song, 60);
      if (c.notes > 100 && c.instruments > 1) break;
    }
    expect(c.notes).toBeGreaterThan(100);
    expect(c.instruments).toBeGreaterThan(1);
    expect(c.missing).toEqual([]);
    expect(c.replaced, 'instruments the planner leaves to ToneEngine').toEqual([]);
    expect(c.shares[String(NUADE_INSTRUMENT_BASE[id])], JSON.stringify(c.shares)).toBeGreaterThan(0.98);
  }, 120000);
});

describe.skipIf(!sweepFile)('sweep: every nuade format', () => {
  it.each(Object.keys(NUADE_FORMATS).filter((id) => NUADE_FORMATS[id]!.role !== 'own'))('%s', async (id) => {
    const done: Record<string, unknown> = existsSync(sweepFile!) ? JSON.parse(readFileSync(sweepFile!, 'utf8')) as Record<string, unknown> : {};
    if (id in done) return;
    const songs: Record<string, Compared | string> = {};
    for (const path of NUADE_FORMATS[id]!.corpus) {
      try {
        const { song } = await importThroughUade(path.slice(CORPUS.length));
        const c = songs[path] = await compare(id, path, song, 60);
        if (Math.max(0, ...Object.values(c.shares)) < 0.9) break; // refused already: the other songs cannot change that
      } catch (e) { songs[path] = String(e).slice(0, 160); }
    }
    writeFileSync(sweepFile!, JSON.stringify({ ...done, [id]: songs }, null, 1));
  }, 180000);
});
