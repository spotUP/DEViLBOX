/**
 * AProSys instruments could be looked at but not changed (owner report 2026-12-20: "pass but read only"). Every
 * instrument of every song on disk is compared with its file bytes, and an edit is followed from the store to the module
 * the playing nuade gets, to the key voice, and into the saved file and back.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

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
  const replayer: object = new Proxy({}, { get: (_t, k) => (k === 'getSong' ? () => (globalThis as { __liveSong?: () => unknown }).__liveSong?.() : () => undefined) });
  return { ...(await orig<object>()), getTrackerReplayer: () => replayer, peekTrackerReplayer: () => replayer };
});
const swapped = vi.hoisted(() => [] as Uint8Array[]);
vi.mock('@/engine/nuade/NuadeEngine', () => ({
  NuadeEngine: { hasInstance: () => true, getInstance: () => ({ swapModule: (b: ArrayBuffer) => { swapped.push(new Uint8Array(b)); } }) },
}));

// First, so the store binds the replayer stand-in above: reached through the replayer's own import cycle it binds the real one.
import '@/stores/useTrackerStore';
import { parseAProSysFile } from '@/lib/import/formats/AProSysParser';
import { exportAProSys } from '@/lib/export/AProSysExporter';
import { INSTRUMENT_SIZE } from '@/lib/import/formats/aProSysInstrument';
import { getEditorMode } from '@/components/instruments/editors/UnifiedInstrumentEditor';
import { cstr, heapBytes } from '../nuade/nuadeModule';

const DIR = join(process.cwd(), 'public/data/songs/aprosys');
const SONGS = (readdirSync(DIR, { recursive: true }) as string[]).filter((f) => f.endsWith('.aps')).sort();
const read = (f: string) => new Uint8Array(readFileSync(join(DIR, f)));
const load = (raw: Uint8Array, f: string) => parseAProSysFile(raw.slice().buffer, f.split('/').pop()!);
const diffAt = (a: Uint8Array, b: Uint8Array) => a.reduce<number[]>((l, v, k) => (v !== b[k] ? [...l, k] : l), []);
/** The sections follow the 8-byte header, each with its length in front: 4 instruments, 5 envelopes, 6 sample records. */
const section = (raw: Uint8Array, n: number) => {
  const view = new DataView(raw.buffer, raw.byteOffset);
  let at = 8;
  for (let i = 0; i < n; i++) at += 4 + view.getUint32(at);
  return { at: at + 4, len: view.getUint32(at) };
};

describe('AProSys instruments', () => {
  it.each(SONGS)('%s: every instrument holds its file bytes and opens the AProSys editor', async (f) => {
    const raw = read(f);
    const song = load(raw, f);
    const part = (n: number) => { const s = section(raw, n); return [...raw.slice(s.at, s.at + s.len)]; };
    const [records, envelopes, samples] = [part(4), part(5), part(6)];
    for (const inst of song.instruments) {
      const p = inst.aProSys!;
      expect(p.record, `instrument ${inst.id}`).toEqual(records.slice((inst.id - 1) * INSTRUMENT_SIZE, inst.id * INSTRUMENT_SIZE));
      expect(p.envelopes).toEqual(envelopes);
      expect(p.samples).toEqual(samples);
      expect(getEditorMode(inst), `instrument ${inst.id}`).toBe('aprosys');
    }
    const saved = (await exportAProSys(song)).data;
    expect(diffAt(saved, raw), 'an unedited song exports byte-identical').toEqual([]);
    expect(saved.length).toBe(raw.length);
  });

  it('an edit reaches the playing nuade and the keys, changes their sound, and is in the saved file', async () => {
    const path = 'Petter A. Urkedal/cliffs.aps';
    const f = 'cliffs.aps';
    const raw = read(path);
    const { NuadeHeadless } = await import('@/engine/nuade/nuadeHeadless');
    const { setNuadeProbe } = await import('@/engine/nuade/nuadeProbe');
    const nu = await NuadeHeadless.create();
    setNuadeProbe(async (id, bytes, name) => nu.probeWith(id, bytes, name));
    const { importSong } = await import('./helpers/liveSwapCheck');
    const { useSettingsStore } = await import('@/stores/useSettingsStore');
    useSettingsStore.getState().setFormatEngine('aProSys', 'nuade');
    await importSong(`public/data/songs/aprosys/${path}`);

    const { useInstrumentStore } = await import('@/stores/useInstrumentStore');
    const { useTransportStore } = await import('@/stores/useTransportStore');
    const { liveTrackerSong } = await import('@/lib/song/liveSong');
    const { playingDescriptor } = await import('@/engine/replayer/liveCellEdits');
    (globalThis as { __liveSong?: () => unknown }).__liveSong = () => liveTrackerSong();
    expect(playingDescriptor(liveTrackerSong())?.key).toBe('Nuade');

    const play = (bytes: Uint8Array) => {
      nu.open(bytes.slice(), f, 'aprosys');
      nu.start(0);
      return Array.from({ length: 40 }, () => nu.render(12_000).stereo.slice()).flatMap((s) => [...s]);
    };
    const key = (bytes: Uint8Array, instrument: number) => {
      const m = nu.m;
      m._nw_key_open(heapBytes(m, bytes), bytes.length, cstr(m, f), cstr(m, 'aprosys'), 0);
      m._nw_key_on(instrument - 1, 24);
      const ptr = m._malloc(24_000 * 8);
      const n = m._nw_key_render(ptr, 24_000);
      const out = [...m.HEAPF32.slice(ptr >> 2, (ptr >> 2) + n * 2)];
      m._free(ptr);
      m._nw_key_off();
      return out;
    };
    const song = liveTrackerSong();
    const first = song.songPositions[0]!;
    // The instrument the player starts: the grid's number plus the track's instrument transpose.
    const used = song.patterns[first]!.channels.flatMap((c, ch) => c.rows.map((r, row) => (r.note > 0 ? r.instrument + song.uadePatternLayout!.playInstrumentTranspose!(first, row, ch) : 0)));
    const instruments = () => useInstrumentStore.getState().instruments;
    const inst = instruments().find((i) => i.synthType === 'AProSysSynth' && used.includes(i.id))!;
    const loaded = inst.aProSys!;

    useTransportStore.setState({ isPlaying: true });
    const sent = async (n: number) => { await vi.waitFor(() => expect(swapped.length).toBe(n), 10_000); return swapped[n - 1]!; };

    // Record byte 0x15 is the base volume.
    const record = loaded.record.map((b, n) => (n === 0x15 ? b ^ 0x10 : b));
    useInstrumentStore.getState().updateInstrument(inst.id, { aProSys: { ...loaded, record } });
    const live = await sent(1);
    expect(diffAt(live, raw), 'only the edited byte').toEqual([section(raw, 4).at + (inst.id - 1) * INSTRUMENT_SIZE + 0x15]);
    const before = play(raw);
    expect(before.some((v) => v !== 0)).toBe(true);
    expect(play(raw), 'the render repeats').toEqual(before);
    expect(play(live).some((v, i) => v !== before[i]), 'the edit is heard in the song').toBe(true);
    const keyBefore = key(raw, inst.id);
    expect(keyBefore.some((v) => v !== 0)).toBe(true);
    expect(key(live, inst.id).some((v, i) => v !== keyBefore[i]), 'the edit is heard on a key').toBe(true);

    const { AProSysSynth } = await import('@/engine/aprosys/AProSysSynth');
    const keyBytes = (AProSysSynth.prototype as unknown as { keyBytes(m: ArrayBuffer): ArrayBuffer }).keyBytes(raw.slice().buffer);
    expect(diffAt(new Uint8Array(keyBytes), live), 'a key plays the edited module').toEqual([]);

    const { exportNativeSong } = await import('@/lib/export/nativeExportRouter');
    const saved = new Uint8Array((await exportNativeSong(liveTrackerSong()))!.data as Uint8Array);
    expect(diffAt(saved, live)).toEqual([]);
    expect(load(saved, f).instruments.find((i) => i.id === inst.id)!.aProSys!.record).toEqual(record);

    useInstrumentStore.getState().updateInstrument(inst.id, { aProSys: loaded });
    expect(diffAt(await sent(2), raw), 'setting the value back sends the loaded module').toEqual([]);

    // The envelope points and sample records belong to the song: every instrument shows the edit.
    const envelopes = loaded.envelopes.map((b, n) => (n === 1 ? b ^ 1 : b));
    useInstrumentStore.getState().updateInstrument(inst.id, { aProSys: { ...loaded, envelopes } });
    expect(diffAt(await sent(3), raw)).toEqual([section(raw, 5).at + 1]);
    expect(instruments().filter((i) => i.aProSys).every((i) => i.aProSys!.envelopes[1] === envelopes[1])).toBe(true);
    useTransportStore.setState({ isPlaying: false });
  }, 240_000);
});
