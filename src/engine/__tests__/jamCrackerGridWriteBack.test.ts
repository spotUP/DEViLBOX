/**
 * Owner 2026-12-13: a grid / piano roll / matrix edit (useTrackerStore.setCell) of a JamCracker song took the
 * 'chip-ram' route (the song keeps a UADE layout for its byte encoding) and wrote UADE chip RAM, while the song
 * plays in the JamCracker WASM: not heard. The edit now goes to the module bytes and JamCrackerEngine.setPatternCell.
 * Real song: public/data/songs/jamcracker/analogue_vibes.jam.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import type { TrackerSong } from '@/engine/TrackerReplayer';

let playing: TrackerSong | null = null;
vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@/engine/TrackerReplayer', () => {
  const replayer = new Proxy({}, { get: (_t, k) => (k === 'getSong' ? () => playing : k === 'isPlaying' ? () => false : () => undefined) });
  return { getTrackerReplayer: () => replayer, peekTrackerReplayer: () => replayer };
});
const setPatternCell = vi.fn();
vi.mock('@/engine/jamcracker/JamCrackerEngine', () => ({
  JamCrackerEngine: { hasInstance: () => true, getInstance: () => ({ setPatternCell }) },
}));

import { parseJamCrackerFile } from '@/lib/import/formats/JamCrackerParser';
import { useTrackerStore } from '@stores/useTrackerStore';
import { liveEditRoute } from '@/engine/replayer/liveCellEdits';
import { getCellFileOffset } from '@/engine/uade/UADEPatternEncoder';
import '@/engine/jamcracker/jamCrackerModuleEdits'; // warm the module the edit route imports lazily

describe('JamCracker: a grid setCell edit reaches the module bytes and the engine', () => {
  it('writes jamCrackerFileData and calls JamCrackerEngine.setPatternCell', async () => {
    const file = readFileSync('public/data/songs/jamcracker/analogue_vibes.jam');
    const song = await parseJamCrackerFile(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, 'analogue_vibes.jam');
    playing = song;
    expect(liveEditRoute(song).route).toBe('jamcracker-module');
    useTrackerStore.setState({ patterns: song.patterns, currentPatternIndex: 0 });

    const row = 3, ch = 1;
    const off = getCellFileOffset(song.uadePatternLayout!, 0, row, ch);
    const periodBefore = new Uint8Array(song.jamCrackerFileData!)[off];
    const before = song.patterns[0].channels[ch].rows[row].note;
    const note = before === 25 ? 27 : 25; // grid 13-48 is JamCracker note 1-36
    useTrackerStore.getState().setCell(ch, row, { note }, 0);

    await vi.waitFor(() => expect(setPatternCell).toHaveBeenCalled(), { timeout: 5000 });
    const periodAfter = new Uint8Array(song.jamCrackerFileData!)[off];
    expect(periodBefore).not.toBe(note - 12);
    expect(periodAfter).toBe(note - 12);
    expect(setPatternCell).toHaveBeenCalledWith(0, row, ch, 0, periodAfter);
  });
});
