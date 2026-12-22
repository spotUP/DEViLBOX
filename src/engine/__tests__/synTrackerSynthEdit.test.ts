/**
 * SynTracker synths opened the sample editor (owner report 2026-12-19, storm.synmod): the importer kept a synth slot as
 * a sampler of its start wave and never decoded the record the player reads. Here every synth of every song in the
 * folder is compared with its file bytes, and an edit is followed from the store to nuade's output and back into the file.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { InstrumentConfig } from '@/types/instrument';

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
import { parseSynTrackerFile, synTrackerEnvelopeLevels, synTrackerNoteByte } from '@/lib/import/formats/SynTrackerParser';
import { pitchToNoteValue } from '@/lib/tracker/noteValue';
import { exportSynTrackerFile } from '@/lib/export/SynTrackerExporter';
import { getEditorMode } from '@/components/instruments/editors/UnifiedInstrumentEditor';
import { toSynTrackerWave } from '@/components/instruments/controls/SynTrackerControls';

const DIR = join(process.cwd(), 'public/data/songs/syntracker');
const SONGS = readdirSync(DIR).filter((f) => f.endsWith('.synmod'));
const read = (f: string) => new Uint8Array(readFileSync(join(DIR, f)));
const load = (raw: Uint8Array, f: string) => parseSynTrackerFile(raw.slice().buffer as ArrayBuffer, f);
const mode = (i: InstrumentConfig) => getEditorMode(i);
const diffAt = (a: Uint8Array, b: Uint8Array) => a.reduce<number[]>((l, v, k) => (v !== b[k] ? [...l, k] : l), []);
/** syntracker.c stk_init: patterns at 0x0a14 of 128 bytes, then the instrument data; 16-byte records at 0x414. */
const blockAt = (raw: Uint8Array, id: number) => {
  const b = Buffer.from(raw);
  return 0x0a14 + (b.readUInt16BE(0x12) + 1) * 128 + b.readUInt32BE(0x414 + (id - 1) * 16);
};

describe('SynTracker synth slots', () => {
  it.each(SONGS)('%s: every synth shows its file bytes in the synth editor, every sample keeps the sample editor', (f) => {
    const raw = read(f);
    const song = load(raw, f);
    let synths = 0;
    for (const inst of song.instruments) {
      const rec = 0x414 + (inst.id - 1) * 16;
      const b = Buffer.from(raw);
      if (inst.id > 16 || b.readUInt16BE(rec + 4) === 0) {
        expect(inst.synTracker, `slot ${inst.id}`).toBeUndefined();
        // A record whose data runs past the end of the file (stormy days, slot 32) has no sample to show.
        if (inst.sample) expect(mode(inst), `slot ${inst.id}`).toBe('sample');
        continue;
      }
      synths++;
      expect(mode(inst), `slot ${inst.id}`).toBe('syntracker');
      const s = inst.synTracker!;
      const at = blockAt(raw, inst.id);
      expect(s.volume).toBe(b.readUInt16BE(rec + 6));
      expect(s.wave).toEqual([...new Int8Array(raw.slice(at, at + 32).buffer)]);
      expect([...s.envelope, ...s.filter].flatMap((p) => [p.duration, p.amount])).toEqual([...raw.slice(at + 32, at + 48)]);
      expect([s.vibratoSpeed * 16 + s.vibratoDepth, s.morphSpeed, s.vibratoWave]).toEqual([...raw.slice(at + 48, at + 51)]);
      expect([s.morphStart, s.morphEnd, s.morphJump & 0xff]).toEqual([...raw.slice(at + 52, at + 55)]);
      expect(s.morphWave).toBe(raw[at + 56]);
      expect(s.unread).toEqual([51, 55, 57, 58, 59, 60, 61, 62, 63].map((n) => raw[at + n]));
    }
    expect(synths).toBeGreaterThan(0);
    expect(diffAt(exportSynTrackerFile(song), raw), 'an unedited song exports byte-identical').toEqual([]);
  });

  it('the envelope levels follow the player: rise capped at 63, fall floored at 0', () => {
    const p = (duration: number, amount: number) => ({ duration, amount });
    expect(synTrackerEnvelopeLevels([p(3, 30), p(2, 40), p(1, 10), p(0, 5)])).toEqual([30, 60, 63, 23, 0, 10]);
  });

  it('the writer holds the whole octave below C-0, so such a song is not refused at save', () => {
    // Pitches -11..0 are c_1..b_1; the player's table holds them at note bytes 13..24 (periods 3416..1808).
    expect(Array.from({ length: 12 }, (_, i) => synTrackerNoteByte(pitchToNoteValue(i - 11)))).toEqual(Array.from({ length: 12 }, (_, i) => 13 + i));
  });

  it('a wave drawn at another size comes back as 32 signed steps', () => {
    const ramp = Array.from({ length: 64 }, (_, i) => Math.floor(i / 2) % 16);
    const wave = toSynTrackerWave({ data: ramp, max: 15 });
    expect(wave).toHaveLength(32);
    expect([wave[0], wave[15]]).toEqual([-128, 127]);
  });

  it('an edit in the store reaches the playing nuade, changes its sound, and is in the saved file', async () => {
    const f = 'autumn melodies.synmod'; // storm's own song plays no synth slot; this one also has notes below C-0
    const raw = read(f);
    const { NuadeHeadless } = await import('@/engine/nuade/nuadeHeadless');
    const { setNuadeProbe } = await import('@/engine/nuade/nuadeProbe');
    const nu = await NuadeHeadless.create();
    setNuadeProbe(async (id, bytes, name) => nu.probeWith(id, bytes, name));
    const { importSong } = await import('./helpers/liveSwapCheck');
    await importSong(`public/data/songs/syntracker/${f}`);

    const { useInstrumentStore } = await import('@/stores/useInstrumentStore');
    const { useTransportStore } = await import('@/stores/useTransportStore');
    const { liveTrackerSong } = await import('@/lib/song/liveSong');
    const { playingDescriptor } = await import('@/engine/replayer/liveCellEdits');
    (globalThis as { __liveSong?: () => unknown }).__liveSong = () => liveTrackerSong();
    expect(playingDescriptor(liveTrackerSong())?.key).toBe('Nuade');

    const play = (bytes: Uint8Array) => {
      nu.open(bytes, f, 'syntracker');
      nu.start(0);
      return Array.from({ length: 40 }, () => nu.render(12_000).stereo.slice()).flatMap((s) => [...s]);
    };
    // The slot the song's first notes use, so the edit is inside the rendered ten seconds.
    const used = liveTrackerSong().patterns[0].channels.flatMap((c) => c.rows).map((r) => r.instrument);
    const inst = useInstrumentStore.getState().instruments.find((i) => i.synTracker && used.includes(i.id))!;
    const s = inst.synTracker!;
    const envelope = s.envelope.map((p, i) => (i === 0 ? { ...p, amount: p.amount === 1 ? 2 : 1 } : p));

    useTransportStore.setState({ isPlaying: true });
    const sent = async (n: number) => { await vi.waitFor(() => expect(swapped.length).toBe(n), 10_000); return swapped[n - 1]; };
    useInstrumentStore.getState().updateInstrument(inst.id, { synTracker: { ...s, envelope } });
    const live = await sent(1);
    expect(diffAt(live, raw), 'only the edited byte').toEqual([blockAt(raw, inst.id) + 33]);
    const before = play(raw);
    expect(before.some((v) => v !== 0)).toBe(true);
    expect(play(raw), 'the render repeats').toEqual(before);
    expect(play(live).some((v, i) => v !== before[i]), 'the edit is heard').toBe(true);

    const { exportNativeSong } = await import('@/lib/export/nativeExportRouter');
    const saved = new Uint8Array((await exportNativeSong(liveTrackerSong()))!.data as Uint8Array);
    expect(load(saved, f).instruments.find((i) => i.id === inst.id)!.synTracker!.envelope).toEqual(envelope);

    useInstrumentStore.getState().updateInstrument(inst.id, { synTracker: s });
    expect(diffAt(await sent(2), raw), 'setting the value back sends the loaded module').toEqual([]);
    useTransportStore.setState({ isPlaying: false });
  }, 120_000);
});

describe('the sibling formats named in the report', () => {
  it('InStereo! 2.0 and SunTronic synths open their own editors', async () => {
    const root = join(process.cwd(), 'public/data/songs');
    const { parseInStereo2File } = await import('@/lib/import/formats/InStereo2Parser');
    const is20 = parseInStereo2File(new Uint8Array(readFileSync(join(root, 'instereo!-2.0/spaceflight.is20'))), 'spaceflight.is20')!;
    expect(is20.instruments.filter((i) => i.synthType === 'InStereo2Synth').map(mode)).toContain('instereo2');
    expect(is20.instruments.filter((i) => mode(i) === 'sample').every((i) => i.synthType === 'Sampler')).toBe(true);
    expect(getEditorMode({ synthType: 'SunTronicSynth' })).not.toBe('sample');
  });
});
