/**
 * AProSys native export through the function the menu calls (owner 2026-12-20, cliffs.aps instrument 4: "the exported
 * song does not have my value"). Every byte of an instrument the editor can change is edited, exported, opened again
 * and compared.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })) }));
vi.mock('@engine/TrackerReplayer', async (orig) => {
  const replayer: object = new Proxy({}, { get: () => () => undefined });
  return { ...(await orig<object>()), getTrackerReplayer: () => replayer, peekTrackerReplayer: () => replayer };
});

import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { exportNativeFile } from '@/lib/export/moduleExportService';
import { decodeAProSysInstrument } from '@/lib/import/formats/AProSysParser';
import { UNREAD_BYTES } from '@/lib/import/formats/aProSysInstrument';
import { keyVoiceConfig } from '@/engine/keyVoiceConfig';
import type { AProSysConfig } from '@/types/instrument';
import { importSong } from './helpers/liveSwapCheck';

const SONG = 'public/data/songs/aprosys/Petter A. Urkedal/cliffs.aps';
const inst = (id = 4) => useInstrumentStore.getState().instruments.find((i) => i.id === id)!;
// The route of the instrument editor: the changed table only.
const edit = (p: Partial<AProSysConfig>) => useInstrumentStore.getState().updateInstrumentRealtime(4, { aProSys: p as AProSysConfig });

describe('AProSys native export', () => {
  it('holds every edited byte, one edit at a time, under a name that opens again', { timeout: 120_000 }, async () => {
    useSettingsStore.getState().setFormatEngine('aProSys', 'uade');
    await importSong(SONG);
    for (const table of ['record', 'envelopes', 'samples'] as const) {
      for (let at = 0; at < inst().aProSys![table].length; at++) {
        if (table === 'record' && UNREAD_BYTES.includes(at)) continue;
        edit({ [table]: inst().aProSys![table].map((b, n) => (n === at ? b ^ 0x01 : b)) });
      }
    }
    const edited = structuredClone(inst().aProSys!);
    const out = (await exportNativeFile())!;
    expect(out.warnings).toEqual([]);
    expect(out.filename).toBe('cliffs.aps');
    expect(decodeAProSysInstrument(new Uint8Array(out.data), 3)).toEqual(edited);

    const { importTrackerModule } = await import('@/lib/song/songBranches');
    const file = new File([out.data.slice()], out.filename);
    await importTrackerModule({
      metadata: { title: out.filename, type: 'MOD', channels: -1, patterns: -1, orders: -1, instruments: -1, samples: -1, duration: 0 },
      arrayBuffer: await file.arrayBuffer(), file,
    }, { useLibopenmpt: true });
    expect(inst().aProSys).toEqual(edited);
  });

  it('an instrument saved silent gets its key voice back when it is given a sound again', { timeout: 60_000 }, async () => {
    await importSong(SONG);
    edit({ record: inst().aProSys!.record.map((b, n) => (n < 2 ? 255 : b)) });
    const out = (await exportNativeFile())!;
    const { parseAProSysFile } = await import('@/lib/import/formats/AProSysParser');
    const { retagInstrumentsForUadeAudio } = await import('@/lib/import/parsers/withFallback');
    const bytes = out.data.slice().buffer as ArrayBuffer;
    const song = parseAProSysFile(bytes, out.filename);
    retagInstrumentsForUadeAudio(song, bytes, out.filename);
    expect(keyVoiceConfig(song.instruments[3]!).synthType).toBe('AProSysSynth');
  });
});
