/**
 * Compares the instruments an importer makes with what the format's real player plays.
 * The expected rows are the output of the player's own sample export (third-party/nuade/players, compiled natively) for
 * the song, not of the importer.
 */
import { expect } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { samplePcm8 } from '@/lib/export/chipRamSamplePatch';
import { noteToPeriod } from '@/lib/amiga/periodNotes';
import type { TrackerSong } from '@/engine/TrackerReplayer';

/** Instrument number, bytes, loop start, loop bytes (0 = plays once), md5 of the PCM from byte `from` on, file's name. */
export type PlayerRow = [id: number, bytes: number, loopStart: number, loopBytes: number, md5: string, name: string, from?: number];

export const songFile = (path: string) => new Uint8Array(readFileSync(resolve(process.cwd(), 'public/data/songs', path)));

export const samplers = (song: TrackerSong) => song.instruments.filter((i) => i.synthType === 'Sampler');

export function expectPlayerSample(song: TrackerSong, [id, bytes, loopStart, loopBytes, md5, name, from = 0]: PlayerRow): void {
  const inst = samplers(song).find((i) => i.id === id)!;
  expect(inst.name).toBe(name);
  const sample = inst.sample!;
  // pcm8ToWAV puts frames in between for a rate below 8000 Hz; every step-th frame is the file's own.
  const step = Math.max(1, Math.ceil(8000 / sample.sampleRate!));
  const pcm = samplePcm8(sample)!.filter((_, i) => i % step === 0);
  expect(createHash('md5').update(new Uint8Array(pcm.buffer, pcm.byteOffset + from, bytes - from)).digest('hex')).toBe(md5);
  expect(sample.loop).toBe(loopBytes > 0);
  if (loopBytes > 0) expect([sample.loopStart, sample.loopEnd]).toEqual([loopStart, loopStart + loopBytes]);
  // createSamplerInstrument makes a short sample longer: a looped one from its start again, or silence after a one-shot.
  // Nothing behind a loop's end is ever heard.
  for (let i = bytes; i < pcm.length; i++) {
    if (pcm[i] !== (loopBytes > 0 ? pcm[i % bytes] : 0)) expect.fail(`instrument ${id}: byte ${i} after the sample's end`);
  }
  // Period 428 (grid note 25, C-2) plays the sample at its own rate, or the one period of a fixed-pitch drum.
  expect(sample.baseNote).toBe('C3');
  // One Hz of slack: a tuned instrument rounds its rate from the already rounded 8287.
  const play = inst.metadata!.modPlayback!;
  expect(Math.abs(play.periodMultiplier / (play.fixedPeriod ?? noteToPeriod(25)) - sample.sampleRate!)).toBeLessThanOrEqual(1);
}

/** The instrument numbers on the note rows of the grid that have no instrument. */
export function gridInstrumentsMissing(song: TrackerSong): number[] {
  const used = new Set(song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows.filter((r) => r.note > 0 && r.instrument > 0).map((r) => r.instrument))));
  expect(used.size).toBeGreaterThan(0);
  return [...used].filter((id) => !song.instruments.some((i) => i.id === id));
}
