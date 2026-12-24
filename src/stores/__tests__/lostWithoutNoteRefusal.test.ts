/** An instrument or effect typed on a row without a note that the format cannot hold vanished on export; the grid now says so. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});

import type { TrackerCell } from '@/types';
import { importSong } from '@/engine/__tests__/helpers/liveSwapCheck';
import { LAYOUT_FIXTURES } from '@/lib/export/__tests__/exporterFixtures.map';
import { patchModuleByLayout } from '@/lib/export/layoutPatch';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { fieldStoreRefusal } from '@/lib/import/emptyRowRefusal';
import { mapMLEffect } from '@/lib/import/formats/MusicLineParser';
import { unmapMLEffect } from '@/lib/export/MusicLineExporter';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { notify } from '@/stores/useNotificationStore';

const FIELDS = ['note', 'instrument', 'volume', 'effTyp', 'eff', 'effTyp2', 'eff2'] as const;

/** Types `patch` on the first wholly empty cell; the cell afterwards and the warnings shown. */
async function typeOnEmptyRow(id: string, patch: Partial<TrackerCell>): Promise<{ cell: TrackerCell; warnings: string[] }> {
  await importSong(LAYOUT_FIXTURES[id]);
  const warn = vi.spyOn(notify, 'warning');
  const { patterns, setCell } = useTrackerStore.getState();
  for (const [p, pattern] of patterns.entries()) for (const [c, ch] of pattern.channels.entries()) {
    const r = ch.rows.findIndex((x) => FIELDS.every((f) => !x[f]));
    if (r < 0) continue;
    setCell(c, r, patch, p);
    return { cell: useTrackerStore.getState().patterns[p].channels[c].rows[r], warnings: warn.mock.calls.map((x) => String(x[0])) };
  }
  throw new Error(`${id}: no empty cell`);
}

describe('an instrument or effect on a row without a note', () => {
  beforeEach(() => vi.restoreAllMocks());

  it.each<[string, 'instrument' | 'effect']>([
    ['format669', 'instrument'], ['format669', 'effect'], ['far', 'instrument'],
    ['coreDesign', 'instrument'], ['coreDesign', 'effect'], ['musicAssembler', 'instrument'],
    ['jankoMrsicFlogel', 'effect'], ['tonyWilliams', 'instrument'], ['soundControl', 'instrument'], ['c67', 'effect'],
  ])('%s: a lone %s the file cannot hold is refused with a warning', async (id, field) => {
    const { cell, warnings } = await typeOnEmptyRow(id, field === 'instrument' ? { instrument: 1 } : { effTyp: 12, eff: 32 });
    expect(FIELDS.map((f) => cell[f] ?? 0)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(warnings.at(-1)).toMatch(/the edit was not written\.$/);
  });

  it.each(['mtm', 'ptm', 'stm'])('%s: a lone instrument the file holds is still taken', async (id) => {
    expect((await typeOnEmptyRow(id, { instrument: 1 })).cell.instrument).toBe(1);
  });

  it('an effect on a row the module has no bytes for is counted as left out of the export', async () => {
    await importSong(LAYOUT_FIXTURES.mtm);
    const patterns = structuredClone(useTrackerStore.getState().patterns);
    setGridBaseline(baselineOf(patterns));
    patterns[0].channels[0].rows[1] = { ...patterns[0].channels[0].rows[1], note: 0, effTyp: 12, eff: 33 };
    const layout: UADEPatternLayout = { ...({} as UADEPatternLayout), formatId: 'test', bytesPerCell: 3, rowsPerPattern: 64, numChannels: 1, getCellFileOffset: () => -1, encodeCell: () => new Uint8Array(3) };
    expect(patchModuleByLayout(new Uint8Array(64), layout, patterns).unplaced).toEqual([{ pattern: 0, row: 1, channel: 0 }]);
  });

  it('the format decides, and a typed note may bring its instrument', () => {
    const cell = (c: Partial<TrackerCell>): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0, ...c });
    const none = cell({});
    expect(fieldStoreRefusal('dss', cell({ note: 49 }), cell({ note: 48 }))).toMatch(/no such note/);
    expect(fieldStoreRefusal('dss', cell({ note: 48 }), none)).toBeNull();
    expect(fieldStoreRefusal('organya', cell({ note: 40, instrument: 2 }), none)).toBeNull();
    expect(fieldStoreRefusal('organya', cell({ note: 40, instrument: 2 }), cell({ note: 40, instrument: 1 }))).toMatch(/instrument/);
    expect(fieldStoreRefusal('piyoPiyo', cell({ effTyp2: 8, eff2: 9 }), none)).toBeNull();
    expect(fieldStoreRefusal('pumaTracker', cell({ effTyp: 15, eff: 5 }), none)).toMatch(/no such effect/);
    expect(fieldStoreRefusal('digiBooster', cell({ instrument: 3 }), none)).toBeNull();
    expect(fieldStoreRefusal('robHubbard', none, cell({ note: 40, instrument: 1, effTyp: 1, eff: 2 }))).toBeNull();
  });

  it.each([[1, 5], [2, 5], [3, 5], [12, 64], [10, 0x40], [10, 4], [15, 6]])('MusicLine effect %i/%i reads back as typed', (effTyp, eff) => {
    const { effectNum, effectPar } = unmapMLEffect(effTyp, eff);
    expect(mapMLEffect(effectNum, effectPar)).toEqual({ effTyp, eff });
  });
});
