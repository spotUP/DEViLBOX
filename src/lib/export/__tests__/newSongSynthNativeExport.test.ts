/**
 * Native export of a new song that uses a synth: the tracker modules (XM, MOD) hold samples only, so the file is the
 * project (.dbx). Owner report 2026-12-19: a new song with one SunVox instrument came out as an .xm without the synth.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })), markKnownSource: vi.fn(), isKnownSource: () => true }));
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));

import '@stores/useCursorStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useAutomationStore } from '@/stores/useAutomationStore';
import { startNewSong } from '@/lib/song/startNewSong';
import { openSong } from '@/lib/song/openSong';
import { DEFAULT_SUNVOX } from '@/types/instrument/defaults';
import { exportNativeFile, nativeExporterLabelForLiveSong } from '../moduleExportService';
import { resolveNativeExportSong, selectNativeExporter } from '../nativeExportRouter';
import type { InstrumentConfig } from '@/types';
import type { AutomationCurve } from '@/types/automation';

const sunvox = { ...DEFAULT_SUNVOX, patchName: 'Analog generator', controlValues: { '0': 77, '3': 12 } };
const synth = { id: 1, name: 'SunVox', type: 'synth', synthType: 'SunVoxSynth', sunvox, effects: [], volume: -6, pan: 0 } as unknown as InstrumentConfig;
const sampler = { id: 2, name: 'Kick', type: 'sample', synthType: 'Sampler', effects: [], volume: -6, pan: 0 } as unknown as InstrumentConfig;

const open = (data: Uint8Array, name: string) =>
  openSong({ kind: 'file', file: new File([data as BlobPart], name) }, { origin: 'drop', askForChoices: false, start: false });
const exporterId = async () => selectNativeExporter((await resolveNativeExportSong(null)) as never)?.id;

describe('native export of a new song', () => {
  beforeEach(async () => { await startNewSong({ kind: 'empty' }); });

  it('with a synth gives a .dbx that reloads with the synth and its settings', async () => {
    useInstrumentStore.getState().loadInstruments([synth]);
    useTrackerStore.getState().setCell(0, 0, { note: 49, instrument: 1 });
    // Two things a module refuses or drops and the project holds: a note below C-0 and an automation lane.
    useTrackerStore.getState().setCell(0, 1, { note: -5, instrument: 1 });
    const patternId = useTrackerStore.getState().patterns[0].id;
    const lane = { id: 'lane', patternId, channelIndex: 0, parameter: 'cutoff', mode: 'curve', interpolation: 'linear', enabled: true, points: [{ row: 0, value: 0.2 }, { row: 8, value: 0.9 }] };
    useAutomationStore.getState().loadCurves([lane as unknown as AutomationCurve]);
    const out = (await exportNativeFile())!;
    expect(out.filename).toMatch(/\.dbx$/);
    expect(out.warnings).toEqual([]);
    expect(await nativeExporterLabelForLiveSong()).toBe('DEViLBOX project (.dbx)');

    await startNewSong({ kind: 'empty' });
    expect((await open(out.data, out.filename)).ok).toBe(true);
    const back = useInstrumentStore.getState().instruments.find((i) => i.id === 1)!;
    expect(back.synthType).toBe('SunVoxSynth');
    expect(back.sunvox).toEqual(sunvox);
    expect(useTrackerStore.getState().patterns[0].channels[0].rows[0]).toMatchObject({ note: 49, instrument: 1 });
    expect(useTrackerStore.getState().patterns[0].channels[0].rows[1].note).toBe(-5);
    expect(useAutomationStore.getState().curves).toHaveLength(1);
    // The reopened project still has no module to go back to.
    expect(await exporterId()).toBe('dbx');
  }, 60000);

  it('with samples and a synth gives .dbx', async () => {
    useInstrumentStore.getState().loadInstruments([sampler, synth]);
    expect((await exportNativeFile())!.filename).toMatch(/\.dbx$/);
  }, 60000);

  it('with samples only keeps the tracker format', async () => {
    useInstrumentStore.getState().loadInstruments([sampler]);
    expect(await exporterId()).toBe('openMpt');
  }, 60000);

  it('a loaded module keeps its own format, also with a synth added', async () => {
    const mod = readFileSync(resolve(process.cwd(), 'public/data/songs/mod/a sleep so deep.mod'));
    expect((await open(new Uint8Array(mod), 'a sleep so deep.mod')).ok).toBe(true);
    const before = await exporterId();
    expect(before).not.toBe('dbx');
    useInstrumentStore.getState().addInstrument({ ...synth, id: 100 });
    expect(await exporterId()).toBe(before);
  }, 60000);
});
