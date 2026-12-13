/**
 * ProTrekkr switches tracks off per song position (Chan_Active_State), not per pattern. The parser puts that
 * state in the song's position table, so the order view can show which tracks are off at each position.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseProTrekkrFile } from '@/lib/import/formats/ProTrekkrParser';
import { buildProTrekkrFile } from '@/lib/export/ProTrekkrExporter';
import { openProTrekkrSong } from '@/engine/protrekkr/protrekkrGridWasm';
import { toggleProTrekkrTrackState } from '@/engine/protrekkr/protrekkrLiveEdits';
import { useFormatStore } from '@/stores/useFormatStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useHistoryStore } from '@/stores/useHistoryStore';

const setActive = vi.fn();
vi.mock('@/engine/protrekkr/ProTrekkrEngine', () => ({
  ProTrekkrEngine: { hasInstance: () => true, getInstance: () => ({ setActive }) },
}));

const load = async () => {
  const b = readFileSync(join(process.cwd(), 'public/data/songs/protrekkr/devenirunpoulet.ptk'));
  return parseProTrekkrFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, 'devenirunpoulet.ptk');
};

describe('ProTrekkr per-position track state', () => {
  it('devenirunpoulet.ptk has tracks that are off at some positions and on at others', async () => {
    const b = readFileSync(join(process.cwd(), 'public/data/songs/protrekkr/devenirunpoulet.ptk'));
    const song = await parseProTrekkrFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, 'devenirunpoulet.ptk');
    const table = song.positionTable;
    expect(table?.followsSongPosition).toBe(true);
    expect(table?.voices).toHaveLength(song.numChannels);
    for (const voice of table?.voices ?? []) expect(voice.rows).toHaveLength(song.songPositions.length);
    const states = (table?.voices ?? []).map((v) => v.rows.map((r) => r[0]));
    expect(states.flat()).toContain('Off');
    // the same track changes state between positions: the state is per position
    expect(states.some((s) => s.includes('Off') && s.includes('On'))).toBe(true);
  });

  it('a press toggles the track in the store, the running replayer and the saved file', async () => {
    const song = await load();
    const stateAt = (pos: number, t: number) => song.positionTable?.voices[t]?.rows[pos]?.[0];
    const before = stateAt(1, 0);
    useFormatStore.setState({ positionTable: song.positionTable ?? null, protrekkrFileData: song.protrekkrFileData ?? null });
    setActive.mockClear();
    toggleProTrekkrTrackState(1, 0);
    const after = useFormatStore.getState().positionTable?.voices[0]?.rows[1]?.[0];
    expect(after).toBe(before === 'On' ? 'Off' : 'On');
    await vi.waitFor(() => expect(setActive).toHaveBeenCalledWith(1, 0, after === 'On'));
    // save with the edited table, reload: the state reads back changed, every other cell as loaded
    const edited = { ...song, positionTable: useFormatStore.getState().positionTable ?? undefined };
    const bytes = await buildProTrekkrFile(edited);
    const reloaded = await parseProTrekkrFile(bytes.slice().buffer as ArrayBuffer, 'edited.ptk');
    const states = (t: { positionTable?: typeof song.positionTable }) => t.positionTable?.voices.map((v) => v.rows.map((r) => r[0]));
    const want = states(song)!.map((rows, t) => rows.map((v, pos) => (pos === 1 && t === 0 ? after : v)));
    expect(states(reloaded)).toEqual(want);
  });

  it('undo and redo of a press restore the table and resend the state to the replayer', async () => {
    const song = await load();
    useFormatStore.setState({ positionTable: song.positionTable ?? null, protrekkrFileData: song.protrekkrFileData ?? null });
    useHistoryStore.getState().clearHistory();
    const state = () => useFormatStore.getState().positionTable?.voices[2]?.rows[3]?.[0];
    const before = state();
    toggleProTrekkrTrackState(3, 2);
    expect(useHistoryStore.getState().getLastAction()?.type).toBe('TRACK_STATE');
    setActive.mockClear();
    useTrackerStore.getState().undoEdit();
    await vi.waitFor(() => expect(state()).toBe(before));
    await vi.waitFor(() => expect(setActive).toHaveBeenCalledWith(3, 2, before === 'On'));
    setActive.mockClear();
    useTrackerStore.getState().redoEdit();
    await vi.waitFor(() => expect(state()).toBe(before === 'On' ? 'Off' : 'On'));
    await vi.waitFor(() => expect(setActive).toHaveBeenCalledWith(3, 2, before !== 'On'));
  });

  it('keeps a track switched off through ptk_set_active across the restart at song end', async () => {
    const b = readFileSync(join(process.cwd(), 'public/data/songs/protrekkr/devenirunpoulet.ptk'));
    const m = await openProTrekkrSong(new Uint8Array(b));
    const was = m._ptk_active(0, 1);
    m._ptk_set_active(0, 1, was ? 0 : 1);
    expect(m._ptk_active(0, 1)).toBe(was ? 0 : 1);
    m._ptk_restart();
    expect(m._ptk_active(0, 1)).toBe(was ? 0 : 1);
  });
});
