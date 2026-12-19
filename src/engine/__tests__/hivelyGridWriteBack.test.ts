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
    useTrackerStore.getState().setCell(0, row, { note: note + 12 }, 0); // grid C-3 / C#3 = HVL 25 / 26

    await vi.waitFor(() => expect(setTrackStep).toHaveBeenCalled(), { timeout: 5000 });
    expect(useFormatStore.getState().hivelyNative!.tracks[trackIdx].steps[row].note).toBe(note);
    expect(setTrackStep.mock.calls[0][0]).toBe(trackIdx);
    expect(setTrackStep.mock.calls[0][1]).toBe(row);
    expect(setTrackStep.mock.calls[0][2]).toBe(note);
  });

  it('writes both effect columns back as HVL effects (inverse of mapHvlEffect)', async () => {
    setTrackStep.mockClear();
    const row = 9;
    const trackIdx = useFormatStore.getState().hivelyNative!.positions[0].track[1];
    useTrackerStore.getState().setCell(1, row, { effTyp: 0x0A, eff: 0x21 }, 0); // volume slide -> HVL A21
    useTrackerStore.getState().setCell(1, row, { effTyp2: 0x08, eff2: 0x80 }, 0); // panning -> HVL 780

    await vi.waitFor(() => expect(useFormatStore.getState().hivelyNative!.tracks[trackIdx].steps[row].fxb).toBe(0x7), { timeout: 5000 });
    const st = useFormatStore.getState().hivelyNative!.tracks[trackIdx].steps[row];
    expect([st.fx, st.fxParam, st.fxb, st.fxbParam]).toEqual([0xA, 0x21, 0x7, 0x80]);
    await vi.waitFor(() => expect(setTrackStep).toHaveBeenCalledWith(trackIdx, row, 0, 0, 0xA, 0x21, 0, 0), { timeout: 5000 });
    // The grid reads back the projection of the native step.
    const cell = useTrackerStore.getState().patterns[0].channels[1].rows[row];
    expect([cell.effTyp, cell.eff, cell.effTyp2, cell.eff2]).toEqual([0x0A, 0x21, 0x08, 0x80]);
  });

  it('writes the volume column and flag1 / flag2 back as HVL C / 4 / 9 in a free fx slot', async () => {
    setTrackStep.mockClear();
    const row = 11;
    const trackIdx = useFormatStore.getState().hivelyNative!.positions[0].track[2];
    useFormatStore.getState().setHivelyTrackStep(trackIdx, row, { fx: 0, fxParam: 0, fxb: 0, fxbParam: 0 });
    useTrackerStore.getState().setCell(2, row, { volume: 0x30 }, 0); // HVL C30 -> slot 1
    const st0 = () => useFormatStore.getState().hivelyNative!.tracks[trackIdx].steps[row];
    await vi.waitFor(() => expect([st0().fx, st0().fxParam]).toEqual([0xC, 0x30]), { timeout: 5000 });
    useTrackerStore.getState().setCell(2, row, { flag2: 0x20 }, 0); // HVL 920 -> slot 2
    await vi.waitFor(() => expect([st0().fxb, st0().fxbParam]).toEqual([0x9, 0x20]), { timeout: 5000 });
    useTrackerStore.getState().setCell(2, row, { volume: 0x40 }, 0); // the C slot is rewritten in place
    await vi.waitFor(() => expect(st0().fxParam).toBe(0x40), { timeout: 5000 });
    useTrackerStore.getState().setCell(2, row, { flag1: 0x10 }, 0); // both slots taken: not written
    await vi.waitFor(() => expect(setTrackStep).toHaveBeenCalledTimes(3), { timeout: 5000 });
    await new Promise((r) => setTimeout(r, 50));
    const st = st0();
    expect([st.fx, st.fxParam, st.fxb, st.fxbParam]).toEqual([0xC, 0x40, 0x9, 0x20]);
    expect(setTrackStep).toHaveBeenCalledTimes(3);
    expect(setTrackStep.mock.calls[2].slice(4)).toEqual([0xC, 0x40, 0x9, 0x20]);
    const cell = useTrackerStore.getState().patterns[0].channels[2].rows[row];
    expect([cell.volume, cell.flag2]).toEqual([0x40, 0x20]);
  });
});
