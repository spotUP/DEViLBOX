/**
 * Owner bug 2026-12-17: "dragging and dropping doesnt load the companion file". A dropped TD-3 X.seq must open
 * with its X.dbi sidecar (303 sound + instrument effects) the same way the file browser does.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/engine/ToneEngine', () => {
  const engine = {
    releaseAll: vi.fn(), disposeAllInstruments: vi.fn(), preloadInstruments: vi.fn(async () => {}),
    invalidateInstrument: vi.fn(), setBPM: vi.fn(), ensureInstrumentReady: vi.fn(),
  };
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/lib/import/companionFetch', async (orig) => ({
  ...(await orig<typeof import('@/lib/import/companionFetch')>()),
  bundledSongDir: vi.fn(async () => null),
  gatherCompanions: vi.fn(async () => new Map<string, ArrayBuffer>()),
}));

import { notify } from '@stores/useNotificationStore';
import { useFormatStore } from '@stores/useFormatStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { createDefaultTB303Instrument } from '@/lib/instrumentFactory';
import { instrumentToDbiJson } from '@/lib/export/exporters';
import { bundledSongDir, gatherCompanions } from '@/lib/import/companionFetch';
import { pickCompanionsFromDrop } from '@/lib/import/companionDrop';
import { applyDbiToLoadedTd3, isTd3Drop, td3DropCompanions } from '@/lib/import/td3SidecarDrop';
import type { EffectConfig } from '@/types/instrument/effects';

const file = (name: string, text = ''): File => new File([text], name);

beforeEach(() => {
  vi.mocked(notify.warning).mockClear();
  vi.mocked(bundledSongDir).mockResolvedValue(null);
  vi.mocked(gatherCompanions).mockResolvedValue(new Map());
  useFormatStore.setState({ td3FileData: null });
});

describe('TD-3 sidecar on drag and drop', () => {
  it('a .seq dropped with its .dbi pairs them by base name, case-insensitive, no warning', async () => {
    const seq = file('Acid Line.seq');
    const dropped = [seq, file('ACID LINE.DBI'), file('other.dbi')];
    expect(pickCompanionsFromDrop(seq, dropped).files.map((f) => f.key)).toContain('ACID LINE.DBI');
    const out = await td3DropCompanions(seq, dropped);
    expect(out.map((f) => f.name)).toContain('ACID LINE.DBI');
    expect(notify.warning).not.toHaveBeenCalled();
  });

  it('a lone .seq takes the bundled .dbi of the same name', async () => {
    vi.mocked(bundledSongDir).mockResolvedValue('songs/behringer-td-3/');
    vi.mocked(gatherCompanions).mockResolvedValue(new Map([['Turkish Bazar.dbi', new ArrayBuffer(4)]]));
    const out = await td3DropCompanions(file('Turkish Bazar.seq'), []);
    expect(out.map((f) => f.name)).toEqual(['Turkish Bazar.dbi']);
    expect(notify.warning).not.toHaveBeenCalled();
  });

  it('a lone .seq with no sidecar anywhere opens on the default sound and warns to drop the .dbi', async () => {
    const out = await td3DropCompanions(file('Nowhere.seq'), []);
    expect(out).toEqual([]);
    expect(notify.warning).toHaveBeenCalledWith(expect.stringContaining('Drop Nowhere.dbi together with it'));
  });

  it('a lone .dbi applies to the loaded TD-3 pattern\'s TB-303 instead of adding an instrument', async () => {
    const tb = createDefaultTB303Instrument();
    useInstrumentStore.setState({ instruments: [tb] });
    const sound = { ...tb, name: 'Squelch', tb303: { ...tb.tb303!, filter: { ...tb.tb303!.filter, cutoff: 1234 } },
      effects: [{ id: 'fx-dist', category: 'tonejs', type: 'Distortion', enabled: true, wet: 63, parameters: { drive: 71 } }] as EffectConfig[] };
    const dbi = file('Squelch.dbi', instrumentToDbiJson(sound));

    expect(await applyDbiToLoadedTd3(dbi)).toBeNull(); // no TD-3 song open: caller adds a new instrument

    useFormatStore.setState({ td3FileData: new ArrayBuffer(8) });
    expect(await applyDbiToLoadedTd3(dbi)).toMatch(/Applied Squelch\.dbi/);
    const after = useInstrumentStore.getState().instruments;
    expect(after).toHaveLength(1);
    expect(after[0].id).toBe(tb.id);
    expect(after[0].name).toBe('Squelch');
    expect(after[0].tb303?.filter.cutoff).toBe(1234);
    expect(after[0].effects.map((e) => e.type)).toEqual(['Distortion']);
  });
});

it('an Atari sequencer .seq is not for the TD-3 dialog, a TD-3 one is', async () => {
  const atari = new Uint8Array(45 + 6 * 3);
  atari.set([0, 2, 0, 0, 0, 3]);
  expect(await isTd3Drop(new File([atari], 'GHSC1.SEQ'))).toBe(false);
  expect(await isTd3Drop(new File([new Uint8Array([0x23, 0x98, 0x54, 0x76])], 'Acid Pattern 1.seq'))).toBe(true);
});
