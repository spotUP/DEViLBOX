/**
 * KIE-5 (klystrack instrument editor): a project saved after instrument edits and reopened loads the ORIGINAL file
 * into the engine, and the engine's songData used to overwrite the edited instruments in the store (and the engine
 * kept the original ones, so the next .kt save lost the edit too).
 *
 * Real worklet + WASM on the real song. The KlysEngine singleton is replaced by one that forwards setInstrumentData
 * to the harness worklet, so applyKlysSongData's engine writes are the real messages.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { startWorklet, songBuffer } from './workletHarness';
import { klysTransform, packKlysInstrument, type KlysSongData } from '@/engine/klystrack/KlysEngine';

type Worklet = Awaited<ReturnType<typeof startWorklet>>;
interface Msg { type?: string; data?: ArrayBuffer }
const SONG = 'public/data/songs/klystrack/Ocean Loader III.kt';

const bridge = vi.hoisted(() => ({ sent: [] as Array<{ idx: number; data: ArrayBuffer }>, types: [] as string[], pending: [] as Promise<unknown>[], w: null as null | { send(m: object): Promise<void> } }));
vi.mock('@/engine/klystrack/KlysEngine', async (importActual) => {
  const actual = await importActual<typeof import('@/engine/klystrack/KlysEngine')>();
  // The real methods, their messages sent to the harness worklet.
  const engine = Object.assign(Object.create(actual.KlysEngine.prototype) as object, {
    sendMessage(m: { type: string; idx: number; data: ArrayBuffer }) {
      if (m.type === 'setInstrumentData') bridge.sent.push({ idx: m.idx, data: m.data });
      bridge.types.push(m.type);
      bridge.pending.push(bridge.w!.send(m));
    },
  });
  // On the real class: of two import() calls in one tick vitest hands the second the real module, whose engine never started.
  Object.assign(actual.KlysEngine, { getInstance: () => engine, hasInstance: () => true });
  return { ...actual };
});

import { applyKlysSongData } from '@/engine/klystrack/klysSongData';
import { klysFileIsEdited, klysSequenceChange, pushKlysSequences } from '@/components/klystrack/klysEdit';
import { editKlysWavetable } from '@/components/klystrack/klysInstrumentEdit';
import { restoreFromStoredBytes } from '@/lib/song/restoreFromStoredBytes';
import { parseKlystrack } from '@/lib/import/formats/KlysParser';
import { useFormatStore } from '@stores/useFormatStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';

async function loaded(buffer: ArrayBuffer): Promise<{ w: Worklet; data: KlysSongData }> {
  const w = await startWorklet('klystrack', 'Klystrack', klysTransform);
  await w.send({ type: 'loadSong', buffer });
  return { w, data: (w.posted as unknown as Msg[]).find((m) => m.type === 'songData') as unknown as KlysSongData };
}

function storeFor(): void {
  const song = parseKlystrack(songBuffer(SONG));
  useFormatStore.setState({ klysNative: song.klysNative!, klysInstrumentUndoStack: [], klysInstrumentRedoStack: [] });
  useInstrumentStore.setState({ instruments: song.instruments });
}

describe('klystrack reopened project', () => {
  beforeEach(() => { bridge.sent.length = 0; bridge.types.length = 0; bridge.pending.length = 0; });

  it('keeps edited instruments over the engine copy of the original file and sends them to the engine', { timeout: 120000 }, async () => {
    const first = await loaded(songBuffer(SONG));
    // The session that saved the project: engine data applied, then one edit through the one store action.
    storeFor();
    applyKlysSongData(first.data);
    const original = useFormatStore.getState().klysNative!.instruments[1];
    expect(useFormatStore.getState().klysNative!.instrumentsFrom).toBe('engine');
    useFormatStore.getState().setKlysInstrument(1, { cutoff: original.cutoff === 777 ? 778 : 777, name: 'Edited' });
    const saved = structuredClone(useFormatStore.getState().klysNative!);
    expect(saved.instrumentsFrom).toBe('edited');

    // Reopen: the saved native model is back in the store, the original file is loaded into a fresh worklet.
    const second = await loaded(songBuffer(SONG));
    bridge.w = second.w;
    useFormatStore.setState({ klysNative: saved });
    applyKlysSongData(second.data);
    await Promise.all(bridge.pending);

    const after = useFormatStore.getState().klysNative!;
    expect(after.instrumentsFrom).toBe('edited');
    expect(after.instruments[1].cutoff).toBe(saved.instruments[1].cutoff);
    expect(after.instruments[1].name).toBe('Edited');
    expect(bridge.sent.length, 'one setInstrumentData per instrument').toBe(saved.instruments.length);

    // The engine holds the edit: its saved song reads back the edited instrument.
    (second.w.posted as unknown as Msg[]).splice(0);
    await second.w.send({ type: 'serializeSong' });
    const bytes = (second.w.posted as unknown as Msg[]).find((m) => m.type === 'serializeSongResult')!.data!;
    const reread = (await loaded(bytes)).data.instruments[1]!;
    expect(reread.cutoff).toBe(saved.instruments[1].cutoff);
    expect(reread.name).toBe('Edited');
    expect(packKlysInstrument(reread).length).toBe(147);
  });

  it('keeps edited cells, sequences and wavetables, in the store and in the engine that saves the .kt', { timeout: 120000 }, async () => {
    const file = songBuffer(SONG);
    const first = await loaded(file.slice(0));
    bridge.w = first.w;
    storeFor();
    useFormatStore.setState({ klysFileData: file });
    applyKlysSongData(first.data);
    expect(klysFileIsEdited(file), 'opening is no edit').toBe(false);
    expect(useFormatStore.getState().klysNative!.songEdited).toBeFalsy();
    const { setKlysPatternStep, klysNative } = useFormatStore.getState();
    const entry = klysNative!.sequences[0].entries[1];
    setKlysPatternStep(0, 1, 'note', 61);
    setKlysPatternStep(0, 1, 'command', 0x1234);
    klysSequenceChange(0, entry.position, 'noteOffset', 5);
    pushKlysSequences();
    editKlysWavetable(0, { data: [1, 2, 3, 4], loopBegin: 1, loopEnd: 3 });
    await vi.waitFor(() => expect(bridge.types).toContain('setSequences'));
    const saved = JSON.parse(JSON.stringify(useFormatStore.getState().klysNative!)) as NonNullable<ReturnType<typeof useFormatStore.getState>['klysNative']>;

    // Reopen: the original file in a fresh worklet, the saved model in the store.
    const again = songBuffer(SONG);
    const second = await loaded(again.slice(0));
    bridge.w = second.w;
    bridge.pending.length = 0;
    bridge.types.length = 0;
    useFormatStore.setState({ klysNative: saved, klysFileData: again });
    applyKlysSongData(second.data);
    await Promise.all(bridge.pending);
    const after = useFormatStore.getState().klysNative!;
    expect(after.patterns[0].steps[1]).toMatchObject({ note: 61, command: 0x1234 });
    expect(after.sequences).toEqual(saved.sequences);
    expect(after.wavetables![0].data).toEqual([1, 2, 3, 4]);
    expect(klysFileIsEdited(again), 'Play and the exporter take the song from the engine').toBe(true);
    expect(bridge.types.filter((t) => t === 'setPatternStep'), 'only the edited step is sent').toHaveLength(1);

    (second.w.posted as unknown as Msg[]).splice(0);
    await second.w.send({ type: 'serializeSong' });
    const bytes = (second.w.posted as unknown as Msg[]).find((m) => m.type === 'serializeSongResult')!.data!;
    const reread = (await loaded(bytes)).data;
    expect(reread.patterns[0].steps[1]).toMatchObject({ note: 61, command: 0x1234 });
    expect(reread.sequences[0].entries[1]).toEqual({ ...entry, noteOffset: 5 });
    expect(reread.wavetables[0].data).toEqual([1, 2, 3, 4]);
  });

  it('a project saved before the edit flag takes the file\'s song, as it always did', { timeout: 120000 }, async () => {
    const { data } = await loaded(songBuffer(SONG));
    storeFor();
    applyKlysSongData(data);
    useFormatStore.getState().setKlysPatternStep(0, 1, 'note', 61);
    applyKlysSongData(data);
    expect(useFormatStore.getState().klysNative!.patterns[0].steps[1]).toEqual(data.patterns[0].steps[1]);
  });

  it('the restore never replaces the saved song by the parser\'s placeholders', async () => {
    const { klysNative, instruments, patterns } = parseKlystrack(songBuffer(SONG));
    const parse = vi.fn();
    const out = await restoreFromStoredBytes({ patterns, instruments, engine: { klysNative, klysFileData: songBuffer(SONG), sourceFileName: 'Ocean Loader III.kt' } } as never,
      patterns.map((p) => p.channels.flatMap((c) => c.rows.map(() => 1))), parse as never);
    expect(out.redecoded).toBe(false);
    expect(parse).not.toHaveBeenCalled();
  });

  it('a song whose instruments were never edited still takes the engine copy', { timeout: 120000 }, async () => {
    const { data } = await loaded(songBuffer(SONG));
    storeFor();
    applyKlysSongData(data);
    const native = useFormatStore.getState().klysNative!;
    expect(native.instrumentsFrom).toBe('engine');
    expect(native.instruments[1].cutoff).toBe(data.instruments[1]!.cutoff);
    expect(bridge.sent).toEqual([]);
  });
});
