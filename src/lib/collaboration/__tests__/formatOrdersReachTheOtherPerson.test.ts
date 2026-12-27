/**
 * A shared song: the klystrack sequences, the Furnace order matrix and the ProTrekkr track state of one person never
 * reached the other one, and an undo of a klystrack order edit wrote its recorded sequences over what the other had
 * changed since. Two whole copies of the stores and the sync layer, joined by a wire (see twoPeersShareOneSong.test.ts).
 */
import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startWorklet } from '@/engine/__tests__/workletHarness';
import type { KlysSongData } from '@/engine/klystrack/KlysEngine';
import type { KlysNativeData } from '@/types/tracker';
import type { Pattern } from '@typedefs';
import type { CollaborationClient } from '../CollaborationClient';
import type { DataChannelMsg } from '../types';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@/engine/ChannelEffectsManager', () => {
  const manager = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getChannelEffectsManager: () => manager };
});
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/hooks/useKlysSongData', () => ({ loadKlysSongData: async () => {} })); // the test reads the song itself

async function browser(klys: KlysNativeData) {
  vi.resetModules();
  const { useTrackerStore } = await import('@/stores/useTrackerStore');
  const { useSongLoadStore } = await import('@/stores/useSongLoadStore');
  const { useHistoryStore } = await import('@/stores/useHistoryStore');
  const { useFormatStore } = await import('@/stores/useFormatStore');
  const { installKlysTrackerProjection } = await import('@/engine/klystrack/klysTrackerProjection');
  const { klysSequenceChange } = await import('@/components/klystrack/klysEdit');
  const { toggleProTrekkrTrackState } = await import('@/engine/protrekkr/protrekkrLiveEdits');
  const sync = await import('../SongSyncLayer');
  // A dynamic import after the next resetModules gets the other person's stores: the projection finds its own one now.
  useFormatStore.setState({ klysNative: klys, editorMode: 'klystrack' });
  installKlysTrackerProjection();
  await vi.waitFor(() => expect(useTrackerStore.getState().patterns[0]?.id).toBe('klys-step-0'), { timeout: 20_000 });
  const inbox: DataChannelMsg[] = [];
  return {
    sync, inbox, installKlysTrackerProjection, klysSequenceChange, toggleProTrekkrTrackState,
    history: useHistoryStore, formatStore: useFormatStore,
    tracker: () => useTrackerStore.getState(),
    format: () => useFormatStore.getState(),
    loading: () => useSongLoadStore.getState().depth,
  };
}
type Browser = Awaited<ReturnType<typeof browser>>;
let creator: Browser;
let joiner: Browser;

const wireTo = (b: Browser): CollaborationClient =>
  ({ send: (m: DataChannelMsg) => { b.inbox.push(JSON.parse(JSON.stringify(m)) as DataChannelMsg); } }) as unknown as CollaborationClient;
const deliver = (b: Browser) => { for (const m of b.inbox.splice(0)) b.sync.applyRemotePatch(m); };
/** Until nothing is on the wire any more, and no timer puts something on it. */
async function settle(): Promise<void> {
  for (let i = 0, still = 0; still < 2; i++) {
    expect(i, 'the two sides come to rest').toBeLessThan(12);
    still = joiner.inbox.length + creator.inbox.length === 0 ? still + 1 : 0;
    deliver(joiner); deliver(creator);
    await new Promise((r) => setTimeout(r, 130));
  }
}

const pattern = (n: number): Pattern => ({
  id: `p${n}`, name: `Pattern ${n}`, length: 4,
  channels: [{
    id: `c${n}`, name: 'Lead', muted: false, solo: false, collapsed: false, volume: 80, pan: 0, instrumentId: null, color: null,
    rows: Array.from({ length: 4 }, () => ({ note: 10 + n, instrument: 1, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 })),
  }],
});
const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const NO_FORMAT = { klysNative: null, klysFileData: null, furnaceNative: null, protrekkrFileData: null, positionTable: null, editorMode: 'classic' };

async function join(format: object, patterns = [0, 1, 2].map(pattern)): Promise<void> {
  creator.tracker().loadPatterns(patterns, patterns.map((_, i) => i));
  joiner.tracker().loadPatterns([{ ...pattern(7), id: 'own' }], [0]);
  await new Promise((r) => setTimeout(r, 30));
  creator.sync.startSongSync(wireTo(joiner), true);
  joiner.sync.startSongSync(wireTo(creator), true);
  creator.sync.sendFullSync(wireTo(joiner));
  deliver(joiner);
  await vi.waitFor(() => expect(joiner.tracker().patterns[0].id).toBe(patterns[0].id), { timeout: 20_000 });
  await vi.waitFor(() => expect(joiner.loading()).toBe(0), { timeout: 20_000 });
  await new Promise((r) => setTimeout(r, 30));
  for (const b of [creator, joiner]) b.formatStore.setState(structuredClone(format) as never);
  await settle();
  for (const b of [creator, joiner]) b.history.getState().clearHistory();
}
/** The first places where two songs differ. A whole klystrack song in a failure message takes all of the memory. */
function differences(a: unknown, b: unknown, at = ''): string[] {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return [`${at}: ${JSON.stringify(a)?.slice(0, 80)} / ${JSON.stringify(b)?.slice(0, 80)}`];
  const [x, y] = [a, b] as Array<Record<string, unknown>>;
  const out: string[] = [];
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) if (out.length < 6) out.push(...differences(x[k], y[k], `${at}.${k}`));
  return out.slice(0, 6);
}
const PAIRS = [['creator', 'joiner'], ['joiner', 'creator']] as const;
const sides = (a: 'creator' | 'joiner') => (a === 'creator' ? [creator, joiner] : [joiner, creator]);

describe('the order data of a format in a shared song', { timeout: 60_000 }, () => {
  let klys: KlysNativeData;
  beforeAll(async () => {
    const file = new Uint8Array(readFileSync('public/data/songs/klystrack/Ocean Loader III.kt')).slice().buffer;
    const { klysTransform } = await import('@/engine/klystrack/KlysEngine');
    const { klysNativeWithSongData } = await import('@/engine/klystrack/klysSongData');
    const { parseKlystrack } = await import('@/lib/import/formats/KlysParser');
    const w = await startWorklet('klystrack', 'Klystrack', klysTransform);
    await w.send({ type: 'loadSong', buffer: file.slice(0) });
    const data = (w.posted as unknown as Array<{ type?: string }>).find((m) => m.type === 'songData') as unknown as KlysSongData;
    klys = plain(klysNativeWithSongData(parseKlystrack(file).klysNative!, data));
    creator = await browser(klys);
    joiner = await browser(klys);
  }, 120_000);

  beforeEach(() => {
    for (const b of [creator, joiner]) {
      b.sync.stopSongSync();
      b.inbox.length = 0;
      b.formatStore.setState(NO_FORMAT as never);
    }
  });

  describe('klystrack', () => {
    const song = (b: Browser) => {
      const { sequences, songLength, loopPoint, patterns } = b.format().klysNative!;
      return plain({ sequences, songLength, loopPoint, patterns });
    };
    const grid = (b: Browser) => plain({ order: b.tracker().patternOrder, rows: b.tracker().patterns.map((p) => [p.id, p.channels.map((c) => c.rows)]) });
    const alike = () => {
      expect(differences(song(joiner), song(creator)), 'song of the joiner / creator').toEqual([]);
      expect(differences(grid(joiner), grid(creator)), 'grid of the joiner / creator').toEqual([]);
    };
    const joinKlys = async () => {
      await join({ klysNative: klys, klysFileData: new ArrayBuffer(8), editorMode: 'klystrack' });
      for (const b of [creator, joiner]) b.installKlysTrackerProjection();
      await settle();
      for (const b of [creator, joiner]) b.history.getState().clearHistory();
      alike();
    };
    /** Run an order edit on the first position (from `at` on) where klystrack can hold it; refused ones change nothing. */
    const orderEdit = (b: Browser, edit: 'duplicatePosition' | 'removeFromOrder', at = 0) => {
      const was = song(b).songLength;
      for (let i = at, n = b.tracker().patternOrder.length; i < n; i++) {
        b.tracker()[edit](i);
        if (song(b).songLength !== was) return;
      }
      expect.fail(`${edit}: every position refused`);
    };
    /** The transpose of the entry of channel `ch` that is `fromEnd` places from the last one. */
    const entry = (b: Browser, ch: number, i: number) => b.format().klysNative!.sequences[ch].entries.at(i)!;
    const transpose = (b: Browser, ch: number, i: number, v: number) => b.klysSequenceChange(ch, entry(b, ch, i).position, 'noteOffset', v);

    for (const [a, b] of PAIRS) {
      it(`a matrix edit by the ${a} is in the ${b}'s song`, async () => {
        await joinKlys();
        const [one, other] = sides(a);
        transpose(one, 0, 1, 7);
        await settle();
        expect(entry(other, 0, 1).noteOffset).toBe(7);
        alike();
      });

      it(`undo of an order edit by the ${a} keeps the matrix edit the ${b} made since`, async () => {
        await joinKlys();
        const [one, other] = sides(a);
        const before = song(creator);
        orderEdit(one, 'duplicatePosition');
        await settle();
        expect(song(one).songLength).toBeGreaterThan(before.songLength);
        alike();
        transpose(other, 0, -1, 9);
        await settle();
        one.tracker().undoEdit();
        await settle();
        const want = plain(before);
        want.sequences[0].entries.at(-1)!.noteOffset = 9;
        expect(differences(song(one), want), 'after the undo / wanted').toEqual([]);
        alike();
        one.tracker().redoEdit();
        await settle();
        expect(song(one).songLength).toBeGreaterThan(before.songLength);
        expect(entry(one, 0, -1).noteOffset).toBe(9);
        alike();
      });
    }

    it('undo that would take away an entry the other person changed since is refused', async () => {
      await joinKlys();
      orderEdit(creator, 'duplicatePosition');
      await settle();
      const length = song(creator).songLength;
      song(joiner).sequences.forEach((q, ch) => q.entries.forEach((e) => joiner.klysSequenceChange(ch, e.position, 'noteOffset', 5)));
      await settle();
      const now = song(creator);
      creator.tracker().undoEdit();
      await settle();
      expect(differences(song(creator), now), 'after the refused undo / before it').toEqual([]);
      expect(song(creator).songLength).toBe(length);
      alike();
    });

    it('a note is in both songs, also after an order edit draws the grid again', async () => {
      await joinKlys();
      creator.tracker().setCell(0, 0, { note: 40 });
      await settle();
      orderEdit(joiner, 'duplicatePosition', 1);
      await settle();
      expect(creator.tracker().patterns[0].channels[0].rows[0].note).toBe(40);
      alike();
    });

    it('matrix edits of both at the same moment', async () => {
      await joinKlys();
      transpose(creator, 0, 1, 7);
      transpose(joiner, 1, 1, 8);
      transpose(creator, 0, 2, 3);
      transpose(joiner, 0, 2, 4);
      await settle();
      expect([entry(creator, 0, 1).noteOffset, entry(creator, 1, 1).noteOffset]).toEqual([7, 8]);
      expect([3, 4]).toContain(entry(creator, 0, 2).noteOffset);
      alike();
    });

    it('order edits of both at the same moment leave the same song', async () => {
      await joinKlys();
      orderEdit(creator, 'duplicatePosition');
      orderEdit(joiner, 'removeFromOrder', 3);
      await settle();
      alike();
    });
  });

  describe('Furnace', () => {
    const ORDERS = [[0, 1, 2], [0, 1, 1]];
    const matrix = (b: Browser) => { const s = b.format().furnaceNative!.subsongs[0]; return plain({ orders: s.orders, len: s.ordersLen }); };
    const joinFurnace = () => join({
      editorMode: 'furnace',
      furnaceNative: { activeSubsong: 0, chipIds: [], subsongs: [{ orders: ORDERS, ordersLen: 3, channels: [] }, { orders: [[5], [6]], ordersLen: 1, channels: [] }] },
    });
    const alike = () => {
      expect(matrix(joiner)).toEqual(matrix(creator));
      expect(joiner.tracker().patternOrder).toEqual(creator.tracker().patternOrder);
      expect(creator.tracker().patternOrder).toHaveLength(matrix(creator).len);
    };

    for (const [a, b] of PAIRS) {
      it(`a matrix entry and a row by the ${a} are in the ${b}'s song, and undo keeps the ${b}'s later entry`, async () => {
        await joinFurnace();
        const [one, other] = sides(a);
        one.format().setFurnaceOrderEntry(1, 0, 9);
        await settle();
        expect(matrix(other).orders).toEqual([[0, 1, 2], [9, 1, 1]]);
        one.format().insertFurnaceOrderRow(0);
        await settle();
        expect(matrix(other)).toEqual({ orders: [[0, 0, 1, 2], [9, 9, 1, 1]], len: 4 });
        alike();
        other.format().setFurnaceOrderEntry(0, 3, 7);
        await settle();
        one.tracker().undoEdit();
        await settle();
        expect(matrix(one)).toEqual({ orders: [[0, 1, 7], [9, 1, 1]], len: 3 });
        alike();
      });
    }

    it('undo does not take away a row the other person has changed since', async () => {
      await joinFurnace();
      creator.format().insertFurnaceOrderRow(0);
      await settle();
      joiner.format().setFurnaceOrderEntry(0, 1, 8);
      await settle();
      creator.tracker().undoEdit();
      await settle();
      expect(matrix(creator)).toEqual({ orders: [[0, 8, 1, 2], [0, 0, 1, 1]], len: 4 });
      alike();
    });

    it('a row by one and an entry by the other at the same moment are both in the song', async () => {
      await joinFurnace();
      creator.format().deleteFurnaceOrderRow(0);
      joiner.format().setFurnaceOrderEntry(0, 2, 7);
      await settle();
      expect(matrix(creator)).toEqual({ orders: [[1, 7], [1, 1]], len: 2 });
      alike();
    });

    it('another subsong on one screen is no edit', async () => {
      await joinFurnace();
      joiner.formatStore.setState((s) => { s.furnaceNative!.activeSubsong = 1; });
      await settle();
      joiner.format().setFurnaceOrderEntry(0, 0, 4);
      await settle();
      expect(creator.format().furnaceNative!.activeSubsong).toBe(0);
      expect(creator.format().furnaceNative!.subsongs.map((s) => s.orders)).toEqual([ORDERS, [[4], [6]]]);
    });
  });

  describe('ProTrekkr', () => {
    const table = (b: Browser) => b.format().positionTable!.voices.map((v) => v.rows.map((r) => r[0]));
    const joinPtk = () => join({
      protrekkrFileData: new ArrayBuffer(8),
      positionTable: { columns: ['State'], voices: [0, 1].map(() => ({ rows: [['On'], ['On'], ['On']] })) },
    });

    for (const [a, b] of PAIRS) {
      it(`a track switched off by the ${a} is off for the ${b}, and undo keeps the ${b}'s later switch`, async () => {
        await joinPtk();
        const [one, other] = sides(a);
        one.toggleProTrekkrTrackState(1, 0);
        await settle();
        expect(table(other)).toEqual([['On', 'Off', 'On'], ['On', 'On', 'On']]);
        other.toggleProTrekkrTrackState(1, 1);
        await settle();
        one.tracker().undoEdit();
        await settle();
        expect(table(one)).toEqual([['On', 'On', 'On'], ['On', 'Off', 'On']]);
        expect(table(other)).toEqual(table(one));
      });
    }
  });
});
