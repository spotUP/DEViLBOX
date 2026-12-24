/**
 * Tronic and ProTracker 3.6 songs opened with an empty grid. Both went to UADE, whose players for them report no
 * format name ("Unknown"), so UADEParser never reached the parser and dropped its own scanned cells.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import type { FormatEnginePreferences } from '@/types/formatEngine';
import { countNotes } from '../parsers/withFallback';
import { tryRouteFormat } from '../parsers/AmigaFormatParsers';

// The answer UADE gives for these files: a song without a name for its format and without notes.
vi.mock('../formats/UADEParser', () => ({
  parseUADEFile: async (_b: ArrayBuffer, name: string) => ({
    name, format: 'UADE', patterns: [], instruments: [], songPositions: [], songLength: 0, restartPosition: 0, numChannels: 4, initialSpeed: 1, initialBPM: 125,
  }),
}));

const route = (path: string) => {
  const raw = new Uint8Array(readFileSync(`public/data/songs/${path}`));
  const name = path.split('/').pop()!;
  return tryRouteFormat(raw.buffer, name, name, { uade: 'enhanced', tronic: 'uade', pt36: 'uade' } as FormatEnginePreferences, 0);
};

describe('formats UADE plays without naming them', () => {
  it.each([
    ['tronic/crystal.dp', 6],
    ['tronic/locomotion.dp', 6], // tronic_internal.h: default speed 5, a row lasts speed + 1 ticks
    ['protracker-iff/the drainer.ptm', 6],
  ])('%s opens with its notes, and UADE keeps playing it', async (path, speed) => {
    const song = (await route(path))!;
    expect(countNotes(song)).toBeGreaterThan(0);
    expect(song.initialSpeed).toBe(speed);
    expect(song.uadeEditableFileData?.byteLength).toBeGreaterThan(0);
    expect(song.instruments.filter((i) => i.synthType === 'Synth')).toEqual([]);
  });
});
