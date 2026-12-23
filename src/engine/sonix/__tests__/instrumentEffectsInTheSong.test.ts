/**
 * Owner 2026-12-23: an instrument's effects were heard from the keyboard and not in the song. The Sonix engine tells
 * which instrument slot is behind every frame of a channel, so those stretches move to the isolation slot of the chain.
 * Real engine class, worklet and WASM on real SMUS, SNX and TINY songs.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TrackerSong } from '@engine/TrackerReplayer';
import { isReplacedInstrument } from '@engine/replayer/hybridInstruments';
import { parseSonixFile } from '@lib/import/formats/SonixMusicDriverParser';
import { loadSharedWorkletScripts, ROOT, songBuffer, startWorklet, stereoOutputs } from '../../__tests__/workletHarness';
import { SonixEngine } from '../SonixEngine';
import { sonixGlobalRowToPosition, SNX_TICKS_PER_ROW } from '../sonixPosition';

const DIR = 'public/data/songs/';
const SONGS: [format: string, folder: string, file: string][] = [
  ['SMUS', `${DIR}iff-smus/- unknown/yessonix`, 'yessonix.smus'],
  ['SNX', `${DIR}sonix/snx/Stellar 7`, 'level1.snx'],
  ['TINY', `${DIR}sonix/tiny/Where in Europe is Carmen Sandiego`, 'tiny.ingame 17'],
];
const QUANTA = 11250; // 30 s
const MOST_QUANTA = 4 * QUANTA; // a slow SMUS song needs longer to play enough notes
const CHANNELS = 4;

type Message = Record<string, unknown>;
interface Module { HEAPU8: Uint8Array; _sonix_get_channel_instruments(ch: number, out: number, count: number): void }

beforeAll(() => { loadSharedWorkletScripts(); });

async function parse(folder: string, file: string): Promise<TrackerSong> {
  const sub = readdirSync(join(ROOT, folder), { withFileTypes: true }).filter((e) => e.isDirectory() && /^instruments$/i.test(e.name));
  const companions = new Map<string, ArrayBuffer>();
  for (const { name } of sub) for (const f of readdirSync(join(ROOT, folder, name))) {
    const b = readFileSync(join(ROOT, folder, name, f));
    companions.set(`Instruments/${f}`, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
  }
  return parseSonixFile(songBuffer(`${folder}/${file}`), file, companions);
}

async function open(song: TrackerSong) {
  const w = await startWorklet('sonix', 'Sonix');
  await w.send({ type: 'loadModule', moduleData: song.sonixFileData!.slice(0), sidecarFiles: song.sonixSidecarFiles ?? [], songPath: 'sonix/song' });
  expect(w.posted.filter((m) => m.type === 'error')).toEqual([]);
  await w.send({ type: 'setStereoMix', mix: 0 });
  const engine = Object.assign(Object.create(SonixEngine.prototype) as SonixEngine, {
    _nodeReady: true, _slotMasks: [0, 0, 0, 0], _slotInstruments: [],
    workletNode: { port: { postMessage: (m: Message) => { void w.send(m); } } },
  } as object);
  return { ...w, engine };
}

describe.each(SONGS)('an instrument with effects in a Sonix %s song', (_format, folder, file) => {
  it('is the one the grid names, and leaves the mix for its slot frame by frame', async () => {
    const song = await parse(folder, file);
    const played = await open(song), plain = await open(song);
    const meta = (played.posted.find((m) => m.type === 'moduleLoaded') as unknown as { meta: { format: string } }).meta;
    const ticksPerRow = meta.format === 'SNX' ? SNX_TICKS_PER_ROW : 1;
    // The instrument with the most notes in the grid.
    const uses = new Map<number, number>();
    for (const p of song.patterns) for (const ch of p.channels) for (const c of ch.rows) if (c.note >= 1 && c.note <= 96 && c.instrument) uses.set(c.instrument, (uses.get(c.instrument) ?? 0) + 1);
    const lead = [...uses].sort((a, b) => b[1] - a[1])[0]![0];
    for (const id of uses.keys()) expect(isReplacedInstrument(song.instruments.find((i) => i.id === id)!, false), `instrument ${id}`).toBe(false);
    played.engine.addIsolation(0, -1, { only: [lead] });

    const proc = played.proc as unknown as { module: Module; scopePtr: number };
    let shown = -1, seen = 0, notes = 0, matches = 0, worst = 0, carried = 0, left = 0;
    const heard = new Set<number>();
    for (let q = 0; q < QUANTA || (notes <= 50 && q < MOST_QUANTA); q++) {
      const got = stereoOutputs(5), want = stereoOutputs(5);
      played.proc.process([], got);
      plain.proc.process([], want);
      for (let side = 0; side < 2; side++) for (let i = 0; i < 128; i++) {
        worst = Math.max(worst, Math.abs(got[0]![side]![i]! + got[1]![side]![i]! - want[0]![side]![i]!));
        carried = Math.max(carried, Math.abs(got[1]![side]![i]!));
        left = Math.max(left, Math.abs(got[0]![side]![i]!));
      }
      // The player posts a row blocks ahead of its notes, and a late note of the row before may start in the very block
      // that posts the next row: this block's instruments still belong to the row shown.
      const sounding = Array.from({ length: CHANNELS }, (_, c) => {
        proc.module._sonix_get_channel_instruments(c, proc.scopePtr, 128);
        return proc.module.HEAPU8[proc.scopePtr + 127]!;
      });
      for (; seen < played.posted.length; seen++) {
        const m = played.posted[seen] as unknown as { type: string; row: number };
        if (m.type !== 'position') continue;
        const row = Math.floor(m.row / ticksPerRow);
        if (row !== shown && shown >= 0) {
          const at = sonixGlobalRowToPosition(shown, 1);
          song.patterns[song.songPositions[at.songPos] ?? -1]?.channels.forEach((ch, c) => {
            const cell = ch.rows[at.row];
            if (!cell || cell.note < 1 || cell.note > 96 || !cell.instrument) return;
            notes++;
            heard.add(cell.instrument);
            if (sounding[c] === cell.instrument - 1) matches++;
          });
        }
        shown = row;
      }
    }
    expect(notes).toBeGreaterThan(50);
    expect(heard.size).toBeGreaterThan(1);
    expect(matches / notes).toBeGreaterThan(0.98);
    expect(carried).toBeGreaterThan(0.01);
    expect(left, 'the other instruments stay in the main mix').toBeGreaterThan(0.01);
    expect(worst).toBeLessThan(CHANNELS / 32767);
  }, 120000);

  it('is not asked for while no instrument has a slot, and the song is as it was', async () => {
    const song = await parse(folder, file);
    const a = await open(song), b = await open(song);
    a.engine.addIsolation(1, 0b0010); // the channel's own slot, as before
    a.engine.removeIsolation(1);
    const module = (a.proc as unknown as { module: Module }).module;
    let asked = 0;
    const ask = module._sonix_get_channel_instruments;
    module._sonix_get_channel_instruments = (...args) => { asked++; ask(...args); };
    for (let q = 0; q < 1500; q++) {
      const got = stereoOutputs(5), want = stereoOutputs(5);
      a.proc.process([], got);
      b.proc.process([], want);
      expect(got[0]).toEqual(want[0]);
    }
    expect(asked).toBe(0);
  }, 120000);
});
