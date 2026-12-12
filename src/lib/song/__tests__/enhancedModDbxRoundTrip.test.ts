/**
 * A MOD saved as .dbx loads back as the same song: patterns, order, sample
 * pitch and loops, and a 16-bit (enhanced) sample instead of the original.
 * Owner report 2026-12-12: the exported .dbx of an enhanced MOD loaded empty.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })) }));
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const MOD = 'public/data/songs/mod/a sleep so deep.mod';

describe('MOD -> .dbx -> load', () => {
  it('keeps the song and a 16-bit sample', async () => {
    const { importTrackerModule } = await import('@/lib/song/songBranches');
    const { songDbxBytes } = await import('@/lib/export/exporters');
    const { useTrackerStore } = await import('@/stores/useTrackerStore');
    const { useInstrumentStore } = await import('@/stores/useInstrumentStore');

    const file = new File([readFileSync(resolve(ROOT, MOD))], 'a sleep so deep.mod');
    await importTrackerModule({
      metadata: { title: file.name, type: 'MOD', channels: -1, patterns: -1, orders: -1, instruments: -1, samples: -1, duration: 0 },
      arrayBuffer: await file.arrayBuffer(), file,
    } as never, { useLibopenmpt: true } as never);

    // A 16-bit sample the way persistSampleBuffer writes it: new WAV data url, audioBuffer cleared.
    const inst = useInstrumentStore.getState().instruments.find((i) => i.sample?.url)!;
    const frames = 64, wav = new DataView(new ArrayBuffer(44 + frames * 2));
    const str = (o: number, s: string) => [...s].forEach((c, i) => wav.setUint8(o + i, c.charCodeAt(0)));
    str(0, 'RIFF'); wav.setUint32(4, 36 + frames * 2, true); str(8, 'WAVEfmt ');
    wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true);
    wav.setUint32(24, 48000, true); wav.setUint32(28, 96000, true); wav.setUint16(32, 2, true); wav.setUint16(34, 16, true);
    str(36, 'data'); wav.setUint32(40, frames * 2, true);
    for (let i = 0; i < frames; i++) wav.setInt16(44 + i * 2, (i * 257) - 8000, true);
    const enhancedUrl = `data:audio/wav;base64,${Buffer.from(wav.buffer).toString('base64')}`;
    useInstrumentStore.getState().updateInstrument(inst.id, { sample: { ...inst.sample!, url: enhancedUrl, audioBuffer: undefined } });

    const before = useTrackerStore.getState();
    const notes = (p: typeof before.patterns) => p.reduce((n, pat) => n + pat.channels.reduce((m, ch) => m + ch.rows.filter((r) => r.note > 0).length, 0), 0);
    const want = {
      patterns: before.patterns.length, order: [...before.patternOrder], notes: notes(before.patterns),
      samples: useInstrumentStore.getState().instruments.map((i) => ({ id: i.id, rate: i.sample?.sampleRate, loop: i.sample?.loop, ls: i.sample?.loopStart, le: i.sample?.loopEnd })),
    };
    expect(want.notes).toBeGreaterThan(0);

    const { bytes } = songDbxBytes();
    const { openSong } = await import('@/lib/song/openSong');
    const opened = await openSong({ kind: 'file', file: new File([bytes as BlobPart], 'a sleep so deep.dbx') }, { origin: 'drop', askForChoices: false, start: false });
    expect(opened.ok).toBe(true);

    const after = useTrackerStore.getState();
    expect(after.patterns.length).toBe(want.patterns);
    expect(after.patternOrder).toEqual(want.order);
    expect(notes(after.patterns)).toBe(want.notes);
    const instruments = useInstrumentStore.getState().instruments;
    expect(instruments.map((i) => ({ id: i.id, rate: i.sample?.sampleRate, loop: i.sample?.loop, ls: i.sample?.loopStart, le: i.sample?.loopEnd }))).toEqual(want.samples);
    expect(instruments.find((i) => i.id === inst.id)!.sample!.url).toBe(enhancedUrl);
  }, 60000);
});
