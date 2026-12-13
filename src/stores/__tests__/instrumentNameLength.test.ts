import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});

import { useInstrumentStore } from '../useInstrumentStore';
import { useFormatStore } from '../useFormatStore';
import { applyInstrumentChanges } from '../useTrackerStore';
import { parseMODFile } from '@/lib/import/formats/MODParser';
import { exportSongToMOD } from '@/lib/export/modExport';
import { exportAsXM } from '@/lib/export/XMExporter';
import { exportPatternToMIDI } from '@/lib/export/midiExport';
import type { InstrumentConfig } from '@typedefs/instrument';

const LONG = 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

const setFormat = (songFormat: string | null, activeFormatId: string | null = null): void => {
  useFormatStore.setState({ songFormat, songSourceFormat: songFormat, activeFormatId, editorMode: 'classic' } as never);
};
/** loadInstruments stores the song in a microtask. */
const load = async (name: string): Promise<void> => {
  useInstrumentStore.getState().loadInstruments([
    { id: 1, name, type: 'sample', synthType: 'Sampler', effects: [], volume: -6, pan: 0 } as InstrumentConfig,
  ]);
  await Promise.resolve();
};
const nameOf = (id = 1): string | undefined => useInstrumentStore.getState().getInstrument(id)?.name;
const fixture = async () => {
  const bytes = readFileSync(resolve(process.cwd(), 'src/__tests__/fixtures/micro15-goto80.mod'));
  return parseMODFile(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, 'micro15-goto80.mod');
};

describe('instrument name length per song format', () => {
  beforeEach(() => setFormat(null));

  it.each([['MOD', null, 22], ['XM', null, 22], ['IT', null, 25], ['S3M', null, 27], ['MOD', 'digitalMugician', 12]] as const)(
    'renaming in a %s song (format id %s) keeps %i characters', async (song, id, length) => {
      setFormat(song, id);
      await load('kick');
      useInstrumentStore.getState().updateInstrument(1, { name: LONG });
      expect(nameOf()).toBe(LONG.slice(0, length));
      useInstrumentStore.getState().updateInstrumentRealtime(1, { name: `x${LONG}` });
      // The realtime path writes the store on the next animation frame.
      await vi.waitFor(() => expect(nameOf()).toBe(`x${LONG}`.slice(0, length)));
    });

  it('limits the name of a copy', async () => {
    setFormat('MOD');
    await load('abcdefghijklmnopqrstuv');
    const id = useInstrumentStore.getState().cloneInstrument(1);
    expect(nameOf(id)).toHaveLength(22);
  });

  it('does not limit a song with no known format', async () => {
    await load('kick');
    useInstrumentStore.getState().updateInstrument(1, { name: LONG });
    expect(nameOf()).toBe(LONG);
  });

  it('keeps a long loaded name on load, on an unrelated edit and after undo', async () => {
    setFormat('MOD');
    await load(LONG);
    expect(nameOf()).toBe(LONG);
    const before = structuredClone(useInstrumentStore.getState().getInstrument(1)!);
    useInstrumentStore.getState().updateInstrument(1, { volume: -3, name: LONG });
    expect(nameOf()).toBe(LONG);
    useInstrumentStore.getState().updateInstrument(1, { name: 'kick' });
    const after = structuredClone(useInstrumentStore.getState().getInstrument(1)!);
    applyInstrumentChanges([{ id: 1, before, after }], 'undo');
    expect(nameOf()).toBe(LONG);
  });

  it('replaces a character that does not fit the byte field, once per character', async () => {
    setFormat('XM');
    await load('kick');
    useInstrumentStore.getState().updateInstrument(1, { name: 'bås Ā\u{1F941}!' });
    expect(nameOf()).toBe('bås ??!');
  });
});

describe('an over-long name leaves the bytes after the name field unchanged', () => {
  it('MOD', async () => {
    const write = async (name: string) => {
      const song = await fixture();
      song.instruments[0].name = name;
      return new Uint8Array(await (await exportSongToMOD(song)).blob.arrayBuffer());
    };
    const long = await write(LONG);
    const short = await write('kick');
    expect(long.length).toBe(short.length);
    expect(String.fromCharCode(...long.subarray(20, 42))).toBe(LONG.slice(0, 22));
    expect(Buffer.from(long.subarray(42)).equals(Buffer.from(short.subarray(42)))).toBe(true);
  });

  it('XM', async () => {
    const write = async (name: string) => {
      const song = await fixture();
      const instruments = song.instruments.slice(0, 1).map((i) => ({ ...i, name }));
      const { data } = await exportAsXM(song.patterns.slice(0, 1), instruments, { channelLimit: 4 });
      return Buffer.from(await data.arrayBuffer());
    };
    const long = await write(LONG);
    const short = await write('kick');
    expect(long.length).toBe(short.length);
    // The instrument and the sample header each hold a 22-byte name; no other byte may differ.
    const fields: number[] = [];
    for (let at = long.indexOf(LONG.slice(0, 22)); at >= 0; at = long.indexOf(LONG.slice(0, 22), at + 1)) fields.push(at);
    expect(fields.length).toBeGreaterThan(0);
    const outside = [...long.keys()].filter((i) => long[i] !== short[i] && !fields.some((f) => i >= f && i < f + 22));
    expect(outside).toEqual([]);
  });

  it('MIDI: a track name above 127 bytes keeps its length readable', async () => {
    const song = await fixture();
    const pattern = structuredClone(song.patterns[0]);
    const name = 'n'.repeat(200);
    pattern.name = name;
    pattern.channels.forEach((c) => { c.name = name; });
    const midi = Buffer.from(exportPatternToMIDI(pattern, 125, [4, 4]));
    const at = midi.indexOf(name);
    expect(at).toBeGreaterThan(0);
    // 200 as a variable-length quantity is 0x81 0x48, after the FF 03 track name event.
    expect([...midi.subarray(at - 4, at)]).toEqual([0xff, 0x03, 0x81, 0x48]);
  });
});
