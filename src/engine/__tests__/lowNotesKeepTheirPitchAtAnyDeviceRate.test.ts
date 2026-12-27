/**
 * Music Assembler and SidMON 2 notes sound at their Paula pitch whatever rate the audio device runs at.
 *
 * Both players kept the sample position with 11 fraction bits and cut the note's rate to whole Hz first. The step came
 * out too small, so low notes were flat: up to 57 cents at 48000 Hz and 122 cents at 96000 Hz (SidMON 2, period 5424).
 *
 * The players are compiled from their C source; see fixtures/voicePositionPitchProbe.c.
 */
import { afterAll, describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { ROOT } from './workletHarness';

const bin = mkdtempSync(join(tmpdir(), 'low-notes-'));
afterAll(() => rmSync(bin, { recursive: true, force: true }));

// name, source, notes in the period table, extra flags
const PLAYERS: [string, string, number, ...string[]][] = [
  ['Music Assembler', 'ma-wasm/src/ma/music_assembler.c', 48, '-DMA'],
  ['SidMON 2', 'sidmon2-wasm/src/sd2/sidmon2.c', 72],
];

describe('notes over the whole period table, looped and one-shot', () => {
  it.each(PLAYERS)('%s plays each within 1 cent of its Paula pitch at 44100 to 192000 Hz', (name, source, notes, ...flags) => {
    const exe = join(bin, name.replace(/ /g, ''));
    const src = resolve(ROOT, source);
    execFileSync('cc', ['-std=gnu2x', '-O1', '-w', ...flags, `-DSRC="${src}"`, `-I${dirname(src)}`,
      resolve(ROOT, 'src/engine/__tests__/fixtures/voicePositionPitchProbe.c'), '-lm', '-o', exe]);
    const rows = execFileSync(exe, { encoding: 'utf8' }).trim().split('\n');
    expect(rows).toHaveLength(4 * 2 * notes);
    const off = rows.filter((row) => !(Math.abs(Number(row.split(' ')[3])) < 1));
    expect(off, 'rate, looped, period, cents').toEqual([]);
  }, 120_000);
});
