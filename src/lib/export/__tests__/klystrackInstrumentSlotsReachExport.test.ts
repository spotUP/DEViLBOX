/**
 * Klystrack song instrument slots added, duplicated, deleted or loaded from a .ki file reach the exported .kt.
 *
 * Route driven: klysInstrumentEdit (add/duplicate/delete slot, save/load .ki) -> KlysEngine requests -> the real
 * Klystrack worklet + WASM (klys_set_num_instruments / klys_save_instrument_file / klys_load_instrument_file) ->
 * exportAsKlystrack -> the file is loaded by a SECOND real worklet.
 * Sentinel: the engine received setNumInstruments, saveInstrumentFile and loadInstrumentFile.
 */
import { describe, it, expect, vi } from 'vitest';
import { startWorklet, songBuffer } from '@/engine/__tests__/workletHarness';

const seen = vi.hoisted(() => ({ w: null as null | { send(m: object): Promise<void>; posted: unknown[] }, sent: [] as Array<Record<string, unknown>> }));

vi.mock('@stores/useNotificationStore', () => ({
  notify: { success: vi.fn(), warning: vi.fn(), info: vi.fn(), error: vi.fn() },
}));
// Adding an instrument list entry readies its synth in ToneEngine; jsdom has no AudioContext.
vi.mock('@/engine/ToneEngine', () => import('@/test/mocks/silentToneEngine'));
vi.mock('@/engine/klystrack/KlysEngine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/engine/klystrack/KlysEngine')>();
  const engine = Object.create(actual.KlysEngine.prototype) as Record<string, unknown>;
  engine._requests = new Map();
  engine._nextRequestId = 1;
  // Hand each worklet reply to the engine the way its port handler does: serialize results and request replies.
  engine.sendMessage = (msg: Record<string, unknown>) => {
    seen.sent.push(msg);
    const w = seen.w!;
    const before = w.posted.length;
    void w.send(msg).then(() => {
      const e = engine as unknown as {
        _resolveSerialize: (b: ArrayBuffer) => void; _rejectSerialize: (e: Error) => void;
        settleRequest: (d: Record<string, unknown>) => void;
      };
      for (const r of w.posted.slice(before) as Array<Record<string, unknown>>) {
        if (r.type === 'serializeSongResult') {
          if (r.error) e._rejectSerialize(new Error(r.error as string));
          else e._resolveSerialize(r.data as ArrayBuffer);
        } else if (r.type === 'instrumentTableResult' || r.type === 'instrumentFileResult') {
          e.settleRequest(r);
        }
      }
    });
  };
  const K = actual.KlysEngine as unknown as { getInstance: () => unknown; hasInstance: () => boolean };
  K.getInstance = () => engine;
  K.hasInstance = () => true;
  return actual;
});

import { klysTransform, type KlysSongData } from '@/engine/klystrack/KlysEngine';
import { applyKlysSongData, klysInstrumentFromEngine } from '@/engine/klystrack/klysSongData';
import { KLYS_FIELDS, KLYS_FIELD_KEYS, klysInstrumentId } from '@/engine/klystrack/klysInstrumentFields';
import { parseKlystrack } from '@/lib/import/formats/KlysParser';
import {
  addKlysInstrumentSlot,
  duplicateKlysInstrumentSlot,
  deleteKlysInstrumentSlot,
  saveKlysInstrumentFile,
  loadKlysInstrumentFile,
} from '@components/klystrack/klysInstrumentEdit';
import { exportAsKlystrack } from '../KlysExporter';
import { useFormatStore } from '@stores/useFormatStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const SONG = 'public/data/songs/klystrack/Ocean Loader III.kt';
interface Msg { type?: string }
type W = Awaited<ReturnType<typeof startWorklet>>;

const songData = (w: W): KlysSongData => (w.posted as unknown as Array<Msg & KlysSongData>).filter((m) => m.type === 'songData').pop()!;
async function exportAndReload(): Promise<KlysSongData> {
  const result = await exportAsKlystrack({ name: 'Slots' } as TrackerSong);
  const w = await startWorklet('klystrack', 'Klystrack', klysTransform);
  await w.send({ type: 'loadSong', buffer: await result.data.arrayBuffer() });
  return songData(w);
}
// A loaded .ki brings its own wave, which klystrack places in a free wavetable slot: compare every field but those.
const SOUND_KEYS = KLYS_FIELD_KEYS.filter((k) => !/wave/i.test(k));
const fields = (d: KlysSongData, i: number) => SOUND_KEYS.map((k) => KLYS_FIELDS[k].get(klysInstrumentFromEngine(d.instruments[i]!)));

describe('klystrack instrument slots reach the exported .kt', () => {
  it('add, duplicate, delete and a .ki save -> load round trip all land in the exported song', { timeout: 240_000 }, async () => {
    const w = await startWorklet('klystrack', 'Klystrack', klysTransform);
    seen.w = w as never;
    await w.send({ type: 'loadSong', buffer: songBuffer(SONG) });
    const parsed = parseKlystrack(songBuffer(SONG));
    useFormatStore.setState({ klysNative: parsed.klysNative!, klysInstrumentUndoStack: [], klysInstrumentRedoStack: [] });
    useInstrumentStore.setState({ instruments: parsed.instruments });
    const original = songData(w);
    applyKlysSongData(original);
    const count = useFormatStore.getState().klysNative!.instruments.length;

    // Add: a new default slot at the end of the table, with an instrument list entry.
    seen.sent.length = 0;
    expect(await addKlysInstrumentSlot()).toBe(count);
    expect(seen.sent.map((m) => m.type), 'sentinel: the engine resized its table').toContain('setNumInstruments');
    expect(useFormatStore.getState().klysNative!.instruments.length).toBe(count + 1);
    expect(useInstrumentStore.getState().instruments.some((c) => c.id === klysInstrumentId(count))).toBe(true);

    // Duplicate: slot 0 copied into a further new slot.
    expect(await duplicateKlysInstrumentSlot(0)).toBe(count + 1);
    let exported = await exportAndReload();
    expect(exported.instruments.length).toBe(count + 2);
    expect(fields(exported, count + 1)).toEqual(fields(original, 0));
    expect(exported.instruments[count + 1]!.name).toBe(original.instruments[0]!.name);
    expect(exported.instruments.slice(0, count)).toEqual(original.instruments);

    // Delete the last slot: the table shrinks.
    expect(await deleteKlysInstrumentSlot(count + 1)).toBe(true);
    expect(useFormatStore.getState().klysNative!.instruments.length).toBe(count + 1);
    exported = await exportAndReload();
    expect(exported.instruments.length).toBe(count + 1);

    // .ki round trip: slot 0 saved by klystrack's own writer, loaded into the added slot by its own loader.
    seen.sent.length = 0;
    const ki = await saveKlysInstrumentFile(0);
    expect(ki, 'the engine wrote a .ki file').not.toBeNull();
    expect(ki!.length).toBeGreaterThan(0);
    expect(await loadKlysInstrumentFile(count, ki!.slice().buffer)).toBe(true);
    expect(seen.sent.map((m) => m.type), 'sentinel: save and load went to the engine').toEqual(expect.arrayContaining(['saveInstrumentFile', 'loadInstrumentFile']));
    exported = await exportAndReload();
    expect(exported.instruments.length).toBe(count + 1);
    expect(fields(exported, count)).toEqual(fields(original, 0));
    expect(exported.instruments[count]!.name).toBe(original.instruments[0]!.name);
  });
});
