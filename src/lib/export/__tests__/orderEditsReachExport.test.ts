/**
 * An edited song order was lost without a word: the exporters patched the cells of the loaded module and left its order
 * list as it was. Each format of ORDER_TABLES is saved and opened again with a position swapped, removed and repeated.
 */
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi } from 'vitest';
import { importSong } from '@/engine/__tests__/helpers/liveSwapCheck';
import { ORDER_TABLES, writeOrder } from '../orderTables';
import type { TrackerSong } from '@engine/TrackerReplayer';
import type { Pattern } from '@/types/tracker';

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
  const replayer: object = new Proxy({}, { get: (_t, k) => (k === 'getSong' ? () => (globalThis as { __liveSong?: () => unknown }).__liveSong?.() ?? null : () => undefined) });
  return { ...(await orig<object>()), getTrackerReplayer: () => replayer, peekTrackerReplayer: () => replayer };
});
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));

const S = 'public/data/songs/';
const SONGS: Record<string, string> = {
  synthesis: `${S}synthesis/space sound.syn`,
  inStereo1: `${S}instereo!/fantasi8.is`,
  inStereo2: `${S}instereo!-2.0/spaceflight.is20`,
  sonicArranger: `${S}sonic-arranger/almighty.sa`,
  soundMon: `${S}bp-soundmon-2/nicktune1.bp`,
  futureComposer: `${S}future-composer-1.4/anthrox.fc`,
  pumaTracker: `${S}pumatracker/liquid kids - lv1a.puma`,
  kris: `${S}chiptracker/chuck rock - chuckrock.mod`,
  soundControl: `${S}soundcontrol/north sea inferno ongame1.sc`,
  zoundMonitor: `${S}zoundmonitor/sonjavanveen.sng`,
  hivelyAHX: `${S}ahx/amanda.ahx`,
  hivelyHVL: `${S}hivelytracker/hexplosion.hvl`,
  oktalyzer: `${S}oktalyzer/les granges brulees.okta`,
  med_mmd0: `${S}octamed-mmd0/universal monsters - title.mmd0`,
  med_mmd1: `${S}octamed-mmd1/funky nightmare.mmd1`,
  tomyTracker: `${S}tomy-tracker/irrepressible intro.sg`,
  ems: `${S}ems/je taime.ems`,
  multiMediaSound: `${S}multimedia-sound/bottle popper.mms`,
  artOfNoise: `${S}art-of-noise/inside.blipp.aon`,
  pt41: `${S}mod/libpt4-pt4x_40.mod`,
};

const cells = (patterns: readonly Pattern[], order: readonly number[]) => order.map((p) => patterns[p].channels.map((c) =>
  c.rows.map((r) => `${r.note ?? 0}.${r.instrument ?? 0}.${r.volume ?? 0}.${r.effTyp ?? 0}.${r.eff ?? 0}`).join(' ')));
/** FCParser runs the replayer's macros in playing order, so its effect cells depend on the positions before: notes only. */
const notes = (patterns: readonly Pattern[], order: readonly number[]) => order.map((p) => patterns[p].channels.map((c) => c.rows.map((r) => r.note ?? 0).join(' ')));
const records = (b: Uint8Array, id: string) => {
  const t = ORDER_TABLES[id](b)!;
  return t.loaded.map((_, i) => [...b.subarray(t.at + i * t.stride, t.at + (i + 1) * t.stride)].join());
};
const sounds = (s: { instruments: readonly { sample?: { audioBuffer?: ArrayBuffer } }[] }) =>
  s.instruments.map((i) => i.sample?.audioBuffer?.byteLength ?? 0);

describe('an edited song order is in the saved file', { timeout: 120_000 }, () => {
  for (const [id, file] of Object.entries(SONGS)) it(id, async () => {
    await importSong(file);
    const { useTrackerStore } = await import('@/stores/useTrackerStore');
    const { exportNativeSong } = await import('@/lib/export/nativeExportRouter');
    const { parseModuleToSong } = await import('@/lib/import/parseModuleToSong');
    const { patterns, patternOrder } = useTrackerStore.getState();
    const loaded = [...patternOrder];
    const save = async () => {
      const out = (await exportNativeSong(null, {}))!;
      const bytes = new Uint8Array(out.data);
      return { bytes, warnings: (out.warnings ?? []).join(), song: await parseModuleToSong(new File([bytes], file.split('/').pop()!), 0) };
    };
    const plain = await save();
    expect(Buffer.compare(plain.bytes, readFileSync(file)), 'the unedited song saves as the file').toBe(0);

    const edits: Record<string, number[]> = { repeated: [...loaded, loaded[0]] };
    if (loaded.length > 1) Object.assign(edits, {
      swapped: [loaded[1], loaded[0], ...loaded.slice(2)],
      'without the first': loaded.slice(1),
      'only the first': loaded.slice(0, 1),
    });
    for (const [name, order] of Object.entries(edits)) {
      useTrackerStore.getState().setPatternOrder(order);
      const { bytes, song, warnings } = await save();
      expect(warnings, name).not.toMatch(/song order/);
      const played = id === 'futureComposer' ? notes : cells;
      expect(played(song.patterns, song.songPositions), name).toEqual(played(patterns, order));
      if (id === 'futureComposer') {
        const was = records(plain.bytes, id);
        expect(records(bytes, id), `${name}: the sequence records`).toEqual(order.map((p) => was[p]));
      }
      // FCParser lists the macro instruments a song plays, so a shorter FutureComposer song may list fewer behind the same ones.
      const listed = id === 'futureComposer' ? song.instruments.length : plain.song.instruments.length;
      expect(sounds(song), `${name}: the samples`).toEqual(sounds(plain.song).slice(0, listed));
    }
    useTrackerStore.getState().setPatternOrder(loaded);
    expect(Buffer.compare((await save()).bytes, plain.bytes), 'an order set back is the file again').toBe(0);
  });

  it('refuses an order the file has no room for and names the limit', () => {
    const b = new Uint8Array(readFileSync(SONGS.ems));
    const loaded = ORDER_TABLES.ems(b)!;
    const song = { patterns: Array(loaded.patterns).fill({}), songPositions: Array(129).fill(0) } as unknown as TrackerSong;
    const { bytes, refused } = writeOrder(b, b, 'ems', song);
    expect(bytes).toBe(b);
    expect(refused).toMatch(/at most 128 positions, the order has 129/);
  });

  it('refuses a pattern the file does not have', () => {
    const b = new Uint8Array(readFileSync(SONGS.synthesis));
    const n = ORDER_TABLES.synthesis(b)!.patterns;
    const song = { patterns: Array(n + 1).fill({}), songPositions: [0, n] } as unknown as TrackerSong;
    expect(writeOrder(b, b, 'synthesis', song).refused).toMatch(new RegExp(`no pattern ${n}`));
  });
});
