import { beforeAll, describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseDesireFile } from '@/lib/import/formats/DesireParser';

// editedModuleForPlay exports from the stores (exportNativeSong(null)) and reloads through parseModuleToSong, as the
// app does: the audio side (ToneEngine, replayer, notifications, Modland lookup) is stubbed, as in the Oktalyzer sibling.
const live: { song: unknown } = { song: null };
vi.mock('../ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => undefined });
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })) }));
vi.mock('@engine/TrackerReplayer', async (orig) => {
  const replayer: object = new Proxy({}, { get: (_t, k) => (k === 'getSong' ? () => live.song : () => undefined) });
  return { ...(await orig<object>()), getTrackerReplayer: () => replayer, peekTrackerReplayer: () => replayer };
});

const path = 'public/data/songs/desire/batmanreturns.dsr';
const load = () => { const b = readFileSync(path); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };

const run = async (edit: boolean) => {
  const { exportDesire } = await import('@/lib/export/DesireExporter');
  const song = parseDesireFile(load(), 'batmanreturns.dsr');
  const g = await import('@/lib/song/gridBaseline');
  g.setGridBaseline(g.baselineOf(song.patterns), g.extraBaselineOf(song.patterns));
  let off = -1;
  let note = 0;
  if (edit) {
    outer: for (let p = 0; p < song.patterns.length; p++) for (let c = 0; c < 4; c++) {
      const r = song.patterns[p].channels[c].rows.findIndex((x) => x.note > 0);
      if (r >= 0) {
        off = song.uadePatternLayout!.getCellFileOffset!(p, r, c);
        note = song.patterns[p].channels[c].rows[r].note + 1;
        song.patterns[p].channels[c].rows[r] = { ...song.patterns[p].channels[c].rows[r], note };
        break outer;
      }
    }
  }
  return { out: (await exportDesire(song)).data, off, note };
};

describe('Desire editable grid', () => {
  it('decodes the four voices of the first audible song into notes', () => {
    const song = parseDesireFile(load(), 'batmanreturns.dsr');
    expect(song.uadePatternLayout!.getCellFileOffset).toBeDefined();
    const notes = song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows.filter((r) => r.note > 0)));
    expect(notes.length).toBeGreaterThan(20);
    // Voices 2 and 3 open with looped rests (0x81 n ... 0x82), so their first notes land past pattern 0, as the player plays them.
    expect([0, 1, 2, 3].every((ch) => song.patterns.some((p) => p.channels[ch].rows.some((r) => r.note > 0)))).toBe(true);
  });

  it('unedited export equals the original bytes', async () => {
    const { out } = await run(false);
    expect(Buffer.from(out).equals(Buffer.from(load()))).toBe(true);
  });

  it('a note edit changes exactly that byte and re-parses to the new note', async () => {
    const { out, off, note } = await run(true);
    const orig = new Uint8Array(load());
    const diff = [...out].map((v, i) => (v !== orig[i] ? i : -1)).filter((i) => i >= 0);
    expect(diff).toEqual([off]);
    const again = parseDesireFile(out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer, 'batmanreturns.dsr');
    const all = again.patterns.flatMap((p, pi) => p.channels.flatMap((c, ci) => c.rows.map((r, ri) => ({ r, o: again.uadePatternLayout!.getCellFileOffset!(pi, ri, ci) }))));
    expect(all.find((x) => x.o === off)!.r.note).toBe(note);
  });

  it('grid note is the sounding pitch: stored byte + transpose - 24, i.e. note 22 (A-1, period 512) at pitch sum 46', async () => {
    const { periodToNote } = await import('@/lib/amiga/periodNotes');
    // player (asm 0x71e-0x76c): index = byte + 0x84 + instrument transpose + 2; period = table[index % 12 * 8] >> (index / 12) >> 1 = 8192 / 2^(index / 12)
    const periodOf = (sum: number) => Math.round(8192 / 2 ** ((sum + 2) / 12));
    expect(periodToNote(periodOf(46))).toBe(22) // period 512 -> nearest 508 = A-1;
    const song = parseDesireFile(load(), 'batmanreturns.dsr');
    const layout = song.uadePatternLayout!;
    let checked = 0;
    song.patterns.forEach((p, pi) => p.channels.forEach((c, ci) => c.rows.forEach((r, ri) => {
      if (r.note === 0) return;
      const stored = layout.decodeCell!(new Uint8Array([load().byteLength ? new Uint8Array(load())[layout.getCellFileOffset!(pi, ri, ci)] : 0])).note;
      const sum = stored + layout.noteOffset!(pi, ri, ci)! + 24;
      expect(r.note).toBe(periodToNote(periodOf(sum)));
      checked++;
    })));
    expect(checked).toBeGreaterThan(20);
  });

  // The edit-to-play path itself runs in about 3 s; the cold Vite transform of the store graph it reads (useTrackerStore,
  // the '@stores' barrel, the export router, parseModuleToSong) took 140-275 s under nice 19, so it warms up here.
  beforeAll(async () => {
    await import('@/stores/useTrackerStore');
    await import('@stores');
    await import('@/lib/export/nativeExportRouter');
    await import('@/lib/import/parseModuleToSong');
    await import('@engine/replayer/editedModuleForPlay');
  }, 600_000);

  it('a grid note edit reaches the module UADE is loaded with (editedModuleForPlay); unedited returns null', { timeout: 60000 }, async () => {
    const song = parseDesireFile(load(), 'batmanreturns.dsr');
    const g = await import('@/lib/song/gridBaseline');
    g.setGridBaseline(g.baselineOf(song.patterns), g.extraBaselineOf(song.patterns));
    const { editedModuleForPlay } = await import('@engine/replayer/editedModuleForPlay');
    const { WASM_ENGINES } = await import('@engine/replayer/wasmEngineRegistry');
    // The stores hold the song as the loader leaves them: the next-play export reads them, not the argument.
    (await import('@/stores/useFormatStore')).useFormatStore.getState().applyEditorMode(song);
    (await import('@/stores/useTrackerStore')).useTrackerStore.setState({ patterns: song.patterns, currentPatternIndex: 0 });
    live.song = song;
    const desc = WASM_ENGINES.find((d) => d.key === 'UADEEditable')!;
    expect(await editedModuleForPlay(song, desc)).toBeNull();
    const row = song.patterns[0].channels[0].rows.findIndex((x) => x.note > 0);
    const off = song.uadePatternLayout!.getCellFileOffset!(0, row, 0);
    song.patterns[0].channels[0].rows[row].note += 2;
    const played = new Uint8Array((await editedModuleForPlay(song, desc)) as ArrayBuffer);
    const orig = new Uint8Array(load());
    const diff = [...played].map((v, i) => (v !== orig[i] ? i : -1)).filter((i) => i >= 0);
    expect(diff).toEqual([off]);
    expect(played[off]).toBe(orig[off] + 2);
  });
});
