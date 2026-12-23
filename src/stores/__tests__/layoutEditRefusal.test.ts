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

  it('refuses an edit on a read-only STRC song with a notice', () => {
    const ayFileData = new TextEncoder().encode('ZXAYSTRC').buffer as ArrayBuffer;
    useFormatStore.setState({ uadePatternLayout: null, ayFileData });
    const before = { ...useTrackerStore.getState().patterns[0].channels[0].rows[0] };
    const warn = vi.spyOn(notify, 'warning').mockClear();
    useTrackerStore.getState().setCell(0, 0, { note: before.note === 30 ? 31 : 30 }, 0);
    expect(warn).toHaveBeenCalledWith('This song format is read-only: the edit was not written.');
    expect(useTrackerStore.getState().patterns[0].channels[0].rows[0]).toEqual(before);
    useFormatStore.setState({ ayFileData: null });
  });
});
