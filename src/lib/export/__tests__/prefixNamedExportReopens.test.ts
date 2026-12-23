/**
 * An unedited song exported and opened again under the exported name is the same song. A format known by its file name
 * alone (`dns.ptc`, `smp.timelock title`, `boulderdash.spl`) is lost when the export changes that name.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })) }));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

import '@/stores/useTrackerStore';
import type { TrackerSong } from '@engine/TrackerReplayer';
import { importSong } from '@/engine/__tests__/helpers/liveSwapCheck';

const SONGS: Array<[file: string, companions?: string[]]> = [
  ['sound-programming-language/boulderdash.spl'],
  ['quartet/qpa.DemoMusic', ['quartet/SMP.DemoMusic']],
  ['maniacs-of-noise/gyroscope.mon'],
  ['paul-shields/airball-gameover.ps'],
  ['dynamic-synthesizer/dns.ptc', ['dynamic-synthesizer/smp.ptc']],
  ['jason-brooke/pacland.jb'],
  ['mark-ii/astarrsonix.mk2'],
  ['mark-cooksey/mighty bombjack.mc'],
  ['dirk-bialluch/tpu.timelock title', ['dirk-bialluch/smp.timelock title']],
  ['synth-dream/sdr.nobuddiesland jigsaw', ['synth-dream/smp.nobuddiesland jigsaw']],
  ['riff-raff/bombfusion.riff'],
];

const shape = (s: Pick<TrackerSong, 'patterns' | 'instruments'>) => ({
  source: s.patterns[0]?.importMetadata?.sourceFormat,
  instruments: s.instruments.map((i) => i.synthType),
  notes: s.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => `${r.note ?? 0}/${r.instrument ?? 0}`).join(' '))),
});

describe('an exported song opens again under its exported name', () => {
  it.each(SONGS)('%s', async (file, companions = []) => {
    const at = (f: string) => `public/data/songs/${f}`;
    await importSong(at(file), companions.map(at));
    const { liveTrackerSong } = await import('@/lib/song/liveSong');
    const { exportNativeSong } = await import('../nativeExportRouter');
    const { parseModuleToSong } = await import('@/lib/import/parseModuleToSong');
    const song = liveTrackerSong();
    const before = shape(song);
    expect(before.notes.flat().join(''), 'the song has notes').toMatch(/[1-9]\d*\//);
    const out = (await exportNativeSong(song))!;
    console.log(`[name] ${file} -> ${out.filename} ${out.data.length} + ${(out.companions ?? []).map((c) => c.name).join(',')}`);
    const bytes = (d: Uint8Array) => new Uint8Array(d).buffer as ArrayBuffer;
    const reopened = await parseModuleToSong(new File([bytes(out.data as Uint8Array)], out.filename), 0, undefined, undefined,
      new Map((out.companions ?? []).map((c) => [c.name, bytes(c.data)])));
    expect(shape(reopened)).toEqual(before);
  }, 60_000);
});
