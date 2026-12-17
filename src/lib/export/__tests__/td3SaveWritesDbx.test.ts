/**
 * Save of a song opened from a TD-3 .seq writes the .dbx project, never the .seq: the .seq holds one 303 line,
 * so a TR-909 and its notes added after the import were dropped. Owner report 2026-12-17: "i saved a dbx of my
 * 303 and 909 now it was an imported seq, it saved as a seq again, so all my edits was dropped".
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const saved = vi.hoisted(() => ({ files: [] as Array<{ name: string; bytes: Uint8Array }> }));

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
vi.mock('file-saver', () => ({
  saveAs: async (blob: Blob, name: string) => { saved.files.push({ name, bytes: new Uint8Array(await blob.arrayBuffer()) }); },
}));
vi.mock('../Cinter4ModSave', () => ({
  downloadBytes: (bytes: Uint8Array, name: string) => { saved.files.push({ name, bytes }); },
}));

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const SEQ = 'public/data/songs/behringer-td-3/Acid Pattern 8.seq';

describe('TD-3 .seq song + TR-909 -> Save', () => {
  it('writes a .dbx that loads back with the 909 and its note', async () => {
    const { openSong } = await import('@/lib/song/openSong');
    const { writeSongFile } = await import('../songSave');
    const { useTrackerStore } = await import('@/stores/useTrackerStore');
    const { useInstrumentStore } = await import('@/stores/useInstrumentStore');
    const { useFormatStore } = await import('@/stores/useFormatStore');

    const opened = await openSong({ kind: 'bytes', name: 'Acid Pattern 8.seq', bytes: new Uint8Array(readFileSync(resolve(ROOT, SEQ))).buffer }, { origin: 'mcp', td3: { replacePatterns: true } });
    expect(opened.ok, JSON.stringify(opened)).toBe(true);
    expect(useFormatStore.getState().td3FileData).not.toBeNull();

    // The edit: a TR-909 on a new channel with one note.
    const id909 = useInstrumentStore.getState().createInstrument({ synthType: 'TR909', name: 'Roland TR-909' });
    useTrackerStore.getState().addChannel();
    const ch = useTrackerStore.getState().patterns[0].channels.length - 1;
    useTrackerStore.getState().setCell(ch, 0, { note: 49, instrument: id909 });

    saved.files.length = 0;
    await writeSongFile();
    await vi.waitFor(() => expect(saved.files.length).toBeGreaterThan(0));
    expect(saved.files.map((f) => f.name)).toEqual(['acid_pattern_8.dbx']);

    const dbx = saved.files[0];
    const back = await openSong({ kind: 'file', file: new File([dbx.bytes as BlobPart], dbx.name) }, { origin: 'drop', askForChoices: false, start: false });
    expect(back.ok, JSON.stringify(back)).toBe(true);
    expect(useInstrumentStore.getState().instruments.map((i) => i.synthType)).toEqual(['TB303', 'TR909']);
    const cell = useTrackerStore.getState().patterns[0].channels[ch]?.rows[0];
    expect(cell?.note).toBe(49);
    expect(cell?.instrument).toBe(id909);
  }, 60000);
});
