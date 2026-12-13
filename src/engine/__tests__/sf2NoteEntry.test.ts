/**
 * SF2-NOTE-ENTRY: typing a note into a SID Factory II song lands in the store, the tracker grid and the engine.
 * Real song from public/data/songs. Grid path = useTrackerStore.setCell (what Grid / Piano Roll write);
 * SF2View path = useSF2Store.setSequenceCell (what SF2KeyboardHandler and the format canvas write).
 */
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it, vi } from 'vitest';
import type { SF2SeqEvent } from '@/stores/useSF2Store';

const writes: { seqIdx: number; events: SF2SeqEvent[] }[] = [];
const fakeEngine = { canEdit: true, writeSequence: (seqIdx: number, events: SF2SeqEvent[]) => { writes.push({ seqIdx, events }); return true; } };
vi.mock('@/engine/TrackerReplayer', async (orig) => ({
  ...(await orig<typeof import('@/engine/TrackerReplayer')>()),
  peekTrackerReplayer: () => new Proxy({}, { get: (_t, k) => (k === "getSF2Engine" ? () => fakeEngine : () => undefined) }),
}));

import { parseSIDFactory2File } from '@/lib/import/formats/SIDFactory2Parser';
import { useSF2Store } from '@/stores/useSF2Store';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useFormatStore } from '@/stores/useFormatStore';
import { installSF2TrackerProjection } from '@/engine/sf2/sf2TrackerProjection';

const SONGS = resolve(__dirname, '../../../public/data/songs');
const ab = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer;
const settle = () => new Promise((r) => setTimeout(r, 80));

async function load() {
  const song = await parseSIDFactory2File(ab(readFileSync(`${SONGS}/sid-factory-2/Driver 11 Test - Filter.sf2`)), 'filter.sf2');
  useFormatStore.setState({ editorMode: 'sidfactory2' });
  useSF2Store.getState().loadSF2Data(song.sf2StoreData!);
  installSF2TrackerProjection();
  await settle();
  const s = useSF2Store.getState();
  const seqIdx = s.orderLists[0].entries[0].seqIdx;
  return { seqIdx, seq: s.sequences.get(seqIdx)! };
}

describe('SID Factory II note entry', () => {
  it('Grid: setCell on an empty (hold) row and a note row reaches store, grid and engine', async () => {
    const { seqIdx, seq } = await load();
    const emptyRow = seq.findIndex((e, r) => r > 0 && e.note === 0x7e);
    const noteRow = seq.findIndex((e, r) => r > 0 && e.note >= 1 && e.note <= 0x5f);
    expect(emptyRow).toBeGreaterThan(0);
    expect(noteRow).toBeGreaterThan(0);
    for (const [row, note] of [[emptyRow, 40], [noteRow, 42]] as const) {
      writes.length = 0;
      useTrackerStore.getState().setCell(0, row, { note, instrument: 1 }, 0);
      await settle();
      expect(useSF2Store.getState().sequences.get(seqIdx)![row].note).toBe(note);
      expect(useTrackerStore.getState().patterns[0].channels[0].rows[row].note).toBe(note);
      const w = writes.find((x) => x.seqIdx === seqIdx);
      expect(w?.events[row].note).toBe(note);
    }
  });

  it('SF2View: setSequenceCell on an empty row and a note row reaches store, grid and engine', async () => {
    const { seqIdx, seq } = await load();
    const emptyRow = seq.findIndex((e, r) => r > 0 && e.note === 0x7e);
    const noteRow = seq.findIndex((e, r) => r > 0 && e.note >= 1 && e.note <= 0x5f);
    for (const [row, note] of [[emptyRow, 30], [noteRow, 32]] as const) {
      writes.length = 0;
      useSF2Store.getState().setSequenceCell(seqIdx, row, 'note', note);
      await settle();
      expect(useSF2Store.getState().sequences.get(seqIdx)![row].note).toBe(note);
      expect(useTrackerStore.getState().patterns[0].channels[0].rows[row].note).toBe(note);
      expect(writes.find((x) => x.seqIdx === seqIdx)?.events[row].note).toBe(note);
    }
  });
});
