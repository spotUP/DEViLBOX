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

type Song = ReturnType<typeof parseDesireFile>;
const byteAt = (song: Song, pattern: number, row: number, channel: number) =>
  song.uadeVariableLayout!.noteBytes!.find((b) => b.pattern === pattern && b.row === row && b.channel === channel);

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
        off = byteAt(song, p, r, c)!.offset;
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
    expect(song.uadeVariableLayout!.noteBytes!.length).toBeGreaterThan(20);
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
    const cells = again.uadeVariableLayout!.noteBytes!.filter((b) => b.offset === off);
    expect(cells.length).toBeGreaterThan(0);
    for (const b of cells) expect(again.patterns[b.pattern].channels[b.channel].rows[b.row].note).toBe(note);
  });

  it('grid note is the sounding pitch: stored byte + transpose - 24, i.e. note 22 (A-1, period 512) at pitch sum 46', async () => {
    const { periodToNote } = await import('@/lib/amiga/periodNotes');
    // player (asm 0x71e-0x76c): index = byte + 0x84 + instrument transpose + 2; period = table[index % 12 * 8] >> (index / 12) >> 1 = 8192 / 2^(index / 12)
    const periodOf = (sum: number) => Math.round(8192 / 2 ** ((sum + 2) / 12));
    expect(periodToNote(periodOf(46))).toBe(22) // period 512 -> nearest 508 = A-1;
    const song = parseDesireFile(load(), 'batmanreturns.dsr');
    const bytes = new Uint8Array(load());
    let checked = 0;
    for (const b of song.uadeVariableLayout!.noteBytes!) {
      if (bytes[b.offset] === 0) continue;
      expect(b.note).toBe(periodToNote(periodOf(bytes[b.offset] + b.transpose! + 24)));
      checked++;
    }
    expect(checked).toBeGreaterThan(20);
  });

  it('writes a note into a rest, an instrument and an effect value, and refuses what no byte holds', async () => {
    const { applyDesireGridEdits, buildDesireGrid } = await import('@/lib/import/formats/desireGrid');
    const src = new Uint8Array(load());
    const grid = buildDesireGrid(src, '', 1)!;
    const edit = (row: number, voice: number, change: object) => {
      const patterns = structuredClone(grid.patterns);
      Object.assign(patterns[Math.floor(row / 64)].channels[voice].rows[row % 64], change);
      return applyDesireGridEdits(src, patterns, 1);
    };
    const rest = grid.placements.find((p) => p.gridNote === 0 && p.inst >= 0)!;
    const typed = edit(rest.row, rest.voice, { note: 40, instrument: rest.inst + 1 });
    expect([typed.warnings, typed.data[rest.off]]).toEqual([[], 40 - rest.shift]);
    const other = buildDesireGrid(src, '', 2)!;
    const fx = other.effects.find((f) => f.slot === 0 && f.value !== 5)!;
    const patterns = structuredClone(other.patterns);
    patterns[Math.floor(fx.row / 64)].channels[fx.voice].rows[fx.row % 64].eff = 5;
    const changed = applyDesireGridEdits(src, patterns, 2);
    expect([changed.warnings, changed.data[fx.offset] & 0xf]).toEqual([[], 5]);
    const taken = new Set(grid.placements.map((p) => `${p.voice}:${p.row}`));
    const wait = Array.from({ length: grid.rows }, (_, r) => r).find((r) => !taken.has(`0:${r}`))!;
    for (const refused of [edit(wait, 0, { note: 40, instrument: 1 }), edit(rest.row, rest.voice, { volume: 0x20 }), edit(rest.row, rest.voice, { note: 97 })]) {
      expect(refused.warnings).toHaveLength(1);
      expect(refused.data).toEqual(src);
    }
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
    const off = byteAt(song, 0, row, 0)!.offset;
    song.patterns[0].channels[0].rows[row].note += 2;
    const played = new Uint8Array((await editedModuleForPlay(song, desc)) as ArrayBuffer);
    const orig = new Uint8Array(load());
    const diff = [...played].map((v, i) => (v !== orig[i] ? i : -1)).filter((i) => i >= 0);
    expect(diff).toEqual([off]);
    expect(played[off]).toBe(orig[off] + 2);
  });
});
