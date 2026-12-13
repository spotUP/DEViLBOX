/**
 * Owner 2026-12-13: grid / piano roll / matrix views edit through useTrackerStore.setCell, which never reached
 * hivelyNative or HivelyEngine, so the edit was not heard. setCell now routes note/instrument edits through
 * editHivelyCell. Real song: public/data/songs/ahx/amanda.ahx.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@/engine/TrackerReplayer', () => {
  const replayer = new Proxy({}, { get: (_t, k) => (k === 'isPlaying' ? () => false : () => undefined) });
  return { getTrackerReplayer: () => replayer, peekTrackerReplayer: () => null };
});
const setTrackStep = vi.fn();
vi.mock('@/engine/hively/HivelyEngine', () => ({
  HivelyEngine: { hasInstance: () => true, getInstance: () => ({ setTrackStep }) },
}));

import { parseHivelyFile } from '@/lib/import/formats/HivelyParser';
import { useFormatStore } from '@stores/useFormatStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import '@/components/hively/hivelyEdit'; // warm the module setCell imports lazily

describe('Hively: a grid setCell edit reaches the native track and the engine', () => {
  it('writes hivelyNative and calls HivelyEngine.setTrackStep', async () => {
    const bytes = readFileSync('public/data/songs/ahx/amanda.ahx');
    const song = parseHivelyFile(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, 'amanda.ahx');
    useFormatStore.setState({ hivelyNative: structuredClone(song.hivelyNative!) });
    useTrackerStore.setState({ patterns: structuredClone(song.patterns), currentPatternIndex: 0 });

    const row = 7;
    const trackIdx = useFormatStore.getState().hivelyNative!.positions[0].track[0];
    const before = useFormatStore.getState().hivelyNative!.tracks[trackIdx].steps[row].note;
    const note = before === 25 ? 26 : 25;
    useTrackerStore.getState().setCell(0, row, { note }, 0);

    await vi.waitFor(() => expect(setTrackStep).toHaveBeenCalled(), { timeout: 5000 });
    expect(useFormatStore.getState().hivelyNative!.tracks[trackIdx].steps[row].note).toBe(note);
    expect(setTrackStep.mock.calls[0][0]).toBe(trackIdx);
    expect(setTrackStep.mock.calls[0][1]).toBe(row);
    expect(setTrackStep.mock.calls[0][2]).toBe(note);
  });
});
