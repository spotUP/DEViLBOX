/**
 * A byte-exact grid edit with no backing byte (cm.viking_child voice 0 row 2: no `82` instrument command) is refused in the
 * shared store path: the reason is shown once (notify.warning) and the cell keeps its old value.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCustomMadeFile } from '@lib/import/formats/CustomMadeParser';
import { useTrackerStore, layoutEditRefusal } from '../useTrackerStore';
import { useFormatStore } from '../useFormatStore';
import { notify } from '../useNotificationStore';

const FILE = join(__dirname, '../../../public/data/songs/custommade/cm.viking_child');

describe('byte-exact edit refusal reaches the owner', () => {
  it('shows the reason and keeps the old cell', async () => {
    const raw = readFileSync(FILE);
    const song = await parseCustomMadeFile(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, 'cm.viking_child');
    useFormatStore.setState({ uadePatternLayout: song.uadePatternLayout! });
    useTrackerStore.setState({ patterns: song.patterns, currentPatternIndex: 0 });
    const before = { ...useTrackerStore.getState().patterns[0].channels[0].rows[2] };
    expect(layoutEditRefusal(0, 0, 2, { ...before, instrument: 0x0a })).toMatch(/stream length/);
    const warn = vi.spyOn(notify, 'warning');
    useTrackerStore.getState().setCell(0, 2, { instrument: 0x0a }, 0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatch(/^An instrument command cannot be added .*the edit was not written\.$/);
    expect(useTrackerStore.getState().patterns[0].channels[0].rows[2]).toEqual(before);
    // An edit with a backing byte (row 0 carries `82 05`) is written.
    useTrackerStore.getState().setCell(0, 0, { instrument: 0x0a }, 0);
    expect(useTrackerStore.getState().patterns[0].channels[0].rows[0].instrument).toBe(0x0a);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('writes a STRC edit the file can hold and refuses one it cannot, with a notice', () => {
    const file = readFileSync(join(process.cwd(), 'public/data/songs/ay-strc/mega mix 1.strc'));
    const ayFileData = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
    useFormatStore.setState({ uadePatternLayout: null, ayFileData });
    const warn = vi.spyOn(notify, 'warning').mockClear();
    const cell = () => useTrackerStore.getState().patterns[0].channels[0].rows[0];
    const edit = (change: object) => useTrackerStore.getState().setCell(0, 0, { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0, ornament: undefined, ...change }, 0);
    edit({ note: 30, instrument: 2 });
    expect(warn).not.toHaveBeenCalled();
    expect(cell()).toMatchObject({ note: 30, instrument: 2 });
    edit({ note: 5, instrument: 2 });
    expect(warn).toHaveBeenCalledWith('The lowest STRC note is A#0: the edit was not written.');
    expect(cell()).toMatchObject({ note: 30, instrument: 2 });
    useFormatStore.setState({ ayFileData: null });
  });
});
