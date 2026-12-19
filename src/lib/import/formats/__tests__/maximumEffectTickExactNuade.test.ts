/**
 * Maximum Effect grid vs the real replayer, tick by tick: every song in public/data/songs/maximum-effect is played by
 * the nuade C port (Nuade.wasm, maximumeffect.c) from its first row to its last, then on from the loop row.
 *
 * The replayer opens a song only with a sample file that holds every instrument the song names. The corpus SMP.set has
 * 4; eight songs name more and their own SMP.<name> is not in the corpus. The notes do not depend on the samples, so the
 * test plays every song with a generated sample file: 128 instruments, each a short click and then silence. A voice
 * therefore sounds exactly on the ticks where the replayer starts a note, the same note again included.
 *
 * On each tick and voice: the replayer starts a note if, and only if, that tick is a grid row whose cell holds one, and
 * it is the cell's note and instrument. A volume command (3) in the cell sets the volume the replayer reports.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { noteToPeriod } from '@/lib/amiga/periodNotes';
import { parseMaximumEffectFile } from '../MaximumEffectParser';

const DIR = resolve(__dirname, '../../../../../public/data/songs/maximum-effect');
const RATE = 48000;
/** The first output frame of a tick: MXE_TICK_LENGTH / MXE_TIMEBASE_HZ (nuade/players/maximumeffect.h), just under 1/50 s. */
const tickFrame = (tick: number): number => Math.floor((tick * 14187 * RATE) / 709379);
const LOOP_TICKS = 1500;
const CLICK = 0.001;
/** Their header is damaged (0xD4 bytes): the replayer cannot open them. */
const DAMAGED = ['MAX.DinosaurDetective complete', 'MAX.DinosaurDetective intro'];
/** Their voices loop separately with unequal lengths, so the grid holds the first pass only. */
const UNEQUAL_LOOPS = ['MAX.DinosaurDetective level1', 'MAX.DinosaurDetective music2'];
const playerNote = (period: number): number => 12 + Math.round(12 * Math.log2(856 / period)); // nuade_tracker.c nuade_period_to_note

function clickSamples(): Uint8Array {
  const count = 128;
  const data = 2 + 16 * count;
  const file = new Uint8Array(data + 256);
  const view = new DataView(file.buffer);
  view.setUint16(0, count - 1);
  for (let i = 0; i < count; i++) {
    const at = 2 + 16 * i;
    view.setUint32(at, data);
    view.setUint16(at + 4, 64);
    view.setUint16(at + 6, 64);
    view.setUint32(at + 8, data + 128);
    view.setUint16(at + 12, 64);
  }
  file.fill(127, data, data + 8);
  return file;
}

interface Verdict { song: string; notice: string | null; opened: boolean; ticks: number; notes: number; volumes: number; mismatches: string[] }

function checkSong(h: NuadeHeadless, name: string): Verdict {
  const bytes = new Uint8Array(readFileSync(resolve(DIR, name)));
  const song = parseMaximumEffectFile(bytes.slice().buffer, name);
  const v: Verdict = { song: name, notice: song.gridUnmatchedReason ?? null, opened: false, ticks: 0, notes: 0, volumes: 0, mismatches: [] };
  h.clearFiles();
  h.addFile('SMP.set', clickSamples());
  try { h.open(bytes, name, 'maximumeffect'); v.opened = h.start(0); } catch { return v; }
  if (!v.opened) return v;

  const flat = (from: number) => song.patterns.slice(from).flatMap((p) => p.channels[0].rows.map((_, r) => p.channels.map((c) => c.rows[r])));
  const first = flat(0);
  const loop = UNEQUAL_LOOPS.includes(name) ? [] : flat(song.restartPosition);
  const total = first.length * song.initialSpeed + (loop.length ? LOOP_TICKS : 0);
  for (let t = 0; t < total; t++) {
    const { voices } = h.render(tickFrame(t + 1) - tickFrame(t), true);
    const state = h.snapshot(tickFrame(t + 1))!;
    const row = t / song.initialSpeed;
    const cells = !Number.isInteger(row) ? null : row < first.length ? first[row] : loop[(row - first.length) % loop.length];
    v.ticks++;
    for (let ch = 0; ch < 4; ch++) {
      const cell = cells?.[ch];
      const now = state.voices[ch];
      const started = voices[ch].some((s) => Math.abs(s) > CLICK);
      if (cell?.effTyp === 3) {
        v.volumes++;
        if (Math.round(now.volume * 64) !== cell.eff) v.mismatches.push(`tick ${t} ch${ch} volume ${cell.eff}, player ${now.volume * 64}`);
      }
      if (cell?.note) {
        v.notes++;
        if (!started && now.volume > 0) v.mismatches.push(`tick ${t} ch${ch} grid note ${cell.note}, player started none`);
        if (now.note !== playerNote(noteToPeriod(cell.note)) || now.instrument + 1 !== cell.instrument) {
          v.mismatches.push(`tick ${t} ch${ch} grid ${cell.note}/${cell.instrument}, player ${now.note}/${now.instrument + 1}`);
        }
      } else if (started) v.mismatches.push(`tick ${t} ch${ch} player started ${now.note}/${now.instrument + 1}, grid empty`);
    }
  }
  h.close();
  return v;
}

describe('Maximum Effect grid matches the nuade replayer per tick', () => {
  const songs = readdirSync(DIR).filter((f) => f.startsWith('MAX.')).sort();
  it('finds the corpus', () => expect(songs.length).toBe(14));

  it('all songs', async () => {
    const h = await NuadeHeadless.create(RATE);
    const verdicts = songs.map((name) => checkSong(h, name));
    if (process.env.MXE_VERDICTS) {
      writeFileSync(process.env.MXE_VERDICTS, JSON.stringify(verdicts.map((v) => ({ ...v, bad: v.mismatches.length, mismatches: v.mismatches.slice(0, 8) })), null, 1));
    }
    for (const v of verdicts) {
      const damaged = DAMAGED.includes(v.song);
      expect(v.opened, v.song).toBe(!damaged);
      expect(Boolean(v.notice), v.song).toBe(damaged);
      expect(v.mismatches.slice(0, 8), v.song).toEqual([]);
      if (!damaged) expect(v.notes, v.song).toBeGreaterThan(50);
    }
  }, 300_000);
});
