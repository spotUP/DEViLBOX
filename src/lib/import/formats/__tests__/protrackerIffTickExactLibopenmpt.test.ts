/** The songs of the protracker-iff folder (one PolyTracker, one ProTracker 3.6 file), row by row against the libopenmpt that plays them. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compareGridWithLibopenmpt, effectDiffers, type PlayerCell } from '@/engine/libopenmpt/__tests__/libopenmptOracle';
import { decodePTM } from '../PTMParser';
import { parsePT36File } from '../PT36Parser';
import type { TrackerCell } from '@/types';

const load = (name: string): Uint8Array => new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/protracker-iff', name)));

/** `shift`: libopenmpt's note number above the grid's; ProTracker names period 428 C-2 (25), libopenmpt 61. */
const cell = (shift: number) => (p: PlayerCell, g: TrackerCell): string | null => {
  const note = p.note === 0 ? 0 : p.note >= 253 ? 97 : p.note - shift;
  const volume = p.volcmd === 1 ? 0x10 + p.volume : 0;
  if (note !== g.note || p.instrument !== g.instrument || volume !== g.volume) {
    return `player ${note} ${p.instrument} ${volume}, grid ${g.note} ${g.instrument} ${g.volume}`;
  }
  return effectDiffers(p, g);
};

describe('protracker-iff grids against the player', () => {
  it('rew_vibr.ptm: positions, ticks, notes, instruments, volumes and commands', async () => {
    const bytes = load('rew_vibr.ptm');
    const r = await compareGridWithLibopenmpt(bytes, decodePTM(bytes.slice().buffer, 'rew_vibr.ptm'), cell(12));
    expect(r.wrong).toEqual([]);
    expect(r.rows).toBeGreaterThan(1000);
    expect(r.volumes).toBeGreaterThan(100);
  }, 120_000);

  it('the drainer.ptm: positions, ticks, notes, instruments and commands', async () => {
    const bytes = load('the drainer.ptm');
    const r = await compareGridWithLibopenmpt(bytes, await parsePT36File(bytes.slice().buffer, 'the drainer.ptm'), cell(36));
    expect(r.wrong).toEqual([]);
    expect(r.notes).toBeGreaterThan(100);
  }, 120_000);
});
