/**
 * The steps, tracks, arpeggios and sample data of an AProSys song are edited in the instrument editor. Each write must
 * change only its own bytes, reach the playing engine (nuade's module swap, UADE's chip RAM), keep the edits already in
 * the grid, and be what the real player then plays.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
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

const { PATH, raw } = await vi.hoisted(async () => {
  const { readFileSync } = await import('node:fs');
  const path = 'public/data/songs/aprosys/Petter A. Urkedal/cliffs.aps';
  return { PATH: path, raw: new Uint8Array(readFileSync(path)) };
});
const ram = vi.hoisted(() => new Uint8Array(0x200000));
const rowLengthsChanged = vi.hoisted(() => vi.fn());
vi.mock('@/engine/uade/UADEEngine', () => ({
  UADEEngine: {
    hasInstance: () => true,
    getInstance: () => ({
      loadedModule: raw, // as the engine keeps it: the file it was given, not the edited song
      readMemory: async (a: number, n: number) => ram.slice(a, a + n),
      writeMemory: async (a: number, d: Uint8Array) => { ram.set(d, a); },
      rowLengthsChanged,
    }),
  },
}));

// First, so the store binds the replayer stand-in above.
import '@/stores/useTrackerStore';
import { parseAProSysFile, readSections } from '@/lib/import/formats/AProSysParser';
import { STEP_FIELDS, STEP_SIZE, STEP_VOICE_FIELDS, TRACK_ENTRY_SIZE } from '@/lib/import/formats/aProSysInstrument';
import { aProSysTable, currentAProSysBytes, setAProSysField, writeAProSysTable } from '@/lib/song/aProSysTables';
import { exportNativeSong } from '@/lib/export/nativeExportRouter';
import { liveTrackerSong } from '@/lib/song/liveSong';
import { playingDescriptor } from '@/engine/replayer/liveCellEdits';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { setNuadeProbe } from '@/engine/nuade/nuadeProbe';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useTransportStore } from '@/stores/useTransportStore';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { importSong } from './helpers/liveSwapCheck';

/** Its first notes play the arpeggio table; no note at the start of cliffs.aps does. */
const ARPEGGIO_PATH = 'public/data/songs/aprosys/Petter A. Urkedal/mercenary.aps';
const diffAt = (a: Uint8Array, b: Uint8Array) => a.reduce<number[]>((l, v, k) => (v !== b[k] ? [...l, k] : l), []);
const sectionAt = (n: number, bytes = raw) => readSections(bytes)![n]!.at;
/** The file the Export button writes. */
const savedFile = async () => new Uint8Array((await exportNativeSong(null, {}))!.data);
const plain = (bytes: Uint8Array) => parseAProSysFile(bytes.slice().buffer as ArrayBuffer, 'cliffs.aps', false);

let nu: NuadeHeadless;
beforeAll(async () => {
  nu = await NuadeHeadless.create();
  setNuadeProbe(async (id, bytes, name) => nu.probeWith(id, bytes, name));
});

const sound = (bytes: Uint8Array): number[] => {
  nu.open(bytes.slice(), 'cliffs.aps', 'aprosys');
  nu.start(0);
  return Array.from({ length: 80 }, () => [...nu.render(12_000).stereo.slice()]).flat();
};
const differs = (a: number[], b: number[]) => a.some((v, i) => v !== b[i]);

/** Every row the real player reaches in the first minute: the notes it starts are the ones the module's grid holds. */
function playerPlaysTheGrid(bytes: Uint8Array): { wrong: string[]; notes: number } {
  const song = plain(bytes);
  nu.open(bytes.slice(), 'cliffs.aps', 'aprosys');
  nu.start(0);
  const wrong: string[] = [];
  let [notes, before] = [0, ''];
  for (let frame = 0; frame < 48000 * 60;) {
    const r = nu.render(960, true);
    frame += r.frames;
    if ((r.flags & 1) !== 0 || r.frames === 0) break;
    const s = nu.snapshot(frame);
    if (!s || `${s.order}:${s.row}` === before) continue;
    before = `${s.order}:${s.row}`;
    const pattern = song.songPositions[s.order]!;
    song.patterns[pattern]!.channels.forEach((channel, c) => {
      const cell = channel.rows[s.row];
      if (!cell) { wrong.push(`${before} is not in the grid`); return; }
      if (cell.note < 1 || cell.note > 48) return;
      notes++;
      if (s.voices[c]!.note !== cell.note - 1) wrong.push(`${before} channel ${c + 1}: player ${s.voices[c]!.note}, grid ${cell.note - 1}`);
    });
  }
  return { wrong: wrong.slice(0, 5), notes };
}

const load = async (engine: 'nuade' | 'uade', path = PATH) => {
  useTransportStore.setState({ isPlaying: false });
  useSettingsStore.getState().setFormatEngine('aProSys', engine);
  await importSong(path);
  swapped.length = 0;
  rowLengthsChanged.mockClear();
  useTransportStore.setState({ isPlaying: true });
};
/** The newest bytes sent, once they are the current module. A busy machine sends one edit in more than one step. */
const sent = () => vi.waitFor(() => {
  const last = swapped[swapped.length - 1];
  expect(last, 'nothing was sent').toBeDefined();
  expect(diffAt(last!, currentAProSysBytes()!)).toEqual([]);
  return last!;
}, 10_000);

describe('AProSys song tables on nuade', () => {
  beforeEach(async () => { await load('nuade'); expect(playingDescriptor(liveTrackerSong())?.key).toBe('Nuade'); });

  it('a step edit changes its byte, the grid and what the player plays, and keeps a note typed before', async () => {
    useTransportStore.setState({ isPlaying: false });
    const typed = useTrackerStore.getState();
    const [ch, row] = typed.patterns[0]!.channels.flatMap((c, n) => c.rows.flatMap((r, k) => (r.note > 1 && r.note < 40 ? [[n, k] as const] : [])))[0]!;
    const note = typed.patterns[0]!.channels[ch]!.rows[row]!.note + 1;
    useTrackerStore.getState().setCurrentPattern(0);
    useTrackerStore.getState().setCell(ch, row, { note });
    const withNote = currentAProSysBytes()!.slice();
    expect(diffAt(withNote, raw).length).toBeGreaterThan(0);
    // The note goes to the engine by itself. On a slow machine that send ends before the step edit, on a fast one the two join.
    expect(diffAt(await sent(), withNote)).toEqual([]);
    swapped.length = 0;
    useTransportStore.setState({ isPlaying: true });

    const rows = raw[sectionAt(1) + STEP_SIZE + 1]!;
    setAProSysField('steps', STEP_SIZE, STEP_FIELDS[1]!, rows - 2);
    const live = await sent();
    expect(diffAt(live, withNote)).toEqual([sectionAt(1) + STEP_SIZE + 1]);
    const patterns = useTrackerStore.getState().patterns;
    expect(patterns[liveTrackerSong().songPositions[1]!]!.length).toBe(rows - 2);
    expect(patterns[0]!.channels[ch]!.rows[row]!.note).toBe(note);
    const played = playerPlaysTheGrid(live);
    expect(played.wrong).toEqual([]);
    expect(played.notes).toBeGreaterThan(20);
    expect(diffAt(await savedFile(), live), 'the saved file').toEqual([]);
  });

  it('every value of a step voice and a track entry is what the player then plays', async () => {
    useTransportStore.setState({ isPlaying: false }); // nothing is sent, so no send of this test ends in the next one
    for (const field of STEP_VOICE_FIELDS[0]!) {
      const at = STEP_SIZE + Math.floor(field.bit / 8);
      const old = raw[sectionAt(1) + at]!;
      setAProSysField('steps', STEP_SIZE, field, 1);
      const played = playerPlaysTheGrid(currentAProSysBytes()!);
      expect(played.wrong, field.label).toEqual([]);
      writeAProSysTable('steps', 0, raw.subarray(sectionAt(1), sectionAt(1) + 2 * STEP_SIZE));
      expect(raw[sectionAt(1) + at], field.label).toBe(old);
    }
    expect(diffAt(currentAProSysBytes()!, raw), 'the first bytes written back give the loaded module').toEqual([]);
    const entry = Array.from({ length: 64 }, (_, n) => n).find((n) => { const b = raw[sectionAt(2) + n * TRACK_ENTRY_SIZE]! & 0x3f; return b > 0 && b < 30; })!;
    writeAProSysTable('tracks', entry * TRACK_ENTRY_SIZE, [raw[sectionAt(2) + entry * TRACK_ENTRY_SIZE]! + 1]);
    const bytes = currentAProSysBytes()!;
    expect(diffAt(bytes, raw)).toEqual([sectionAt(2) + entry * TRACK_ENTRY_SIZE]);
    expect(playerPlaysTheGrid(bytes).wrong).toEqual([]);
  });

  it.each(['arpeggios', 'sampleData'] as const)('%s: an edit changes only its bytes, and the player sounds different', async (table) => {
    const path = table === 'arpeggios' ? ARPEGGIO_PATH : PATH;
    const raw = new Uint8Array(readFileSync(join(process.cwd(), path)));
    if (path !== PATH) await load('nuade', path);
    const original = sound(raw);
    const size = aProSysTable(raw, table).length;
    const at = sectionAt(table === 'arpeggios' ? 3 : 7, raw);
    const run = table === 'arpeggios' ? 1 : 32;
    // The first place of the table that the start of the song plays.
    const change = (offset: number) => [...raw.subarray(at + offset, at + offset + run)].map((v) => (table === 'arpeggios' ? v ^ 2 : v ^ 0x40));
    const offsets = Array.from({ length: 40 }, (_, n) => (table === 'arpeggios' ? n : Math.floor((n * size) / 40))).filter((o) => o + run <= size);
    const heard = offsets.find((offset) => { const b = raw.slice(); b.set(change(offset), at + offset); return differs(sound(b), original); });
    expect(heard).toBeDefined();
    writeAProSysTable(table, heard!, change(heard!));
    const live = await sent();
    expect(diffAt(live, raw)).toEqual(Array.from({ length: run }, (_, n) => at + heard! + n));
    expect(differs(sound(live), original)).toBe(true);
    expect(diffAt(await savedFile(), live), 'the saved file').toEqual([]);
  }, 120_000);
});

describe('AProSys song tables on UADE', () => {
  it('an edit reaches chip RAM and gives the playhead the new row lengths', async () => {
    await load('uade');
    expect(playingDescriptor(liveTrackerSong())?.key).not.toBe('Nuade');
    const BASE = 0x30000;
    ram.set([0, BASE >> 16, 0, 0], 0x100); // where UADE records the module's load address
    ram.set(raw, BASE);
    const length = raw[sectionAt(1) + STEP_SIZE]!;
    setAProSysField('steps', STEP_SIZE, STEP_FIELDS[0]!, length + 1);
    await vi.waitFor(() => expect(rowLengthsChanged).toHaveBeenCalled(), 10_000);
    expect(diffAt(ram.slice(BASE, BASE + raw.length), raw)).toEqual([sectionAt(1) + STEP_SIZE]);
    writeAProSysTable('sampleData', 0, [raw[sectionAt(7)]! ^ 1]);
    await vi.waitFor(() => expect(diffAt(ram.slice(BASE, BASE + raw.length), raw)).toEqual([sectionAt(1) + STEP_SIZE, sectionAt(7)]), 10_000);
  });
});
