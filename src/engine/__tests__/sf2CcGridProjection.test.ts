/**
 * SID Factory II and CheeseCutter songs show real notes in Grid / Piano Roll / Matrix (projection of
 * the format store), and a grid edit lands in the format store sequence. Real songs from public/data/songs.
 */
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';
import { parseSIDFactory2File } from '@/lib/import/formats/SIDFactory2Parser';
import { parseCheeseCutterFile } from '@/lib/import/formats/CheeseCutterParser';
import { useSF2Store } from '@/stores/useSF2Store';
import { useCheeseCutterStore } from '@/stores/useCheeseCutterStore';
import { projectSF2Song, sendSF2GridEdit } from '@/engine/sf2/sf2TrackerProjection';
import { projectCCSong, sendCCGridEdit } from '@/engine/cheesecut/ccTrackerProjection';
import { NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';

const SONGS = resolve(__dirname, '../../../public/data/songs');
const ab = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer;
const notesOf = (cells: { note: number }[]) => cells.map((c) => c.note).filter((n) => n > 0);

describe('SID Factory II grid projection', () => {
  it('projects real notes and writes a grid edit into the sequence', async () => {
    const song = await parseSIDFactory2File(ab(readFileSync(`${SONGS}/sid-factory-2/Driver 11 Test - Filter.sf2`)), 'filter.sf2');
    useSF2Store.getState().loadSF2Data(song.sf2StoreData!);
    const s = useSF2Store.getState();
    const patterns = projectSF2Song(s.orderLists, s.sequences);
    expect(patterns.length).toBeGreaterThan(0);
    const all = patterns.flatMap((p) => p.channels.flatMap((c) => c.rows));
    const notes = notesOf(all);
    expect(notes.length).toBeGreaterThan(0);
    // Every drawn note is a real pitch or key-off: no raw hold byte (0x7E = 126) leaks into the grid.
    expect(notes.every((n) => (n >= 1 && n <= 95) || n === NOTE_OFF_VALUE)).toBe(true);

    const seqIdx = s.orderLists[0].entries[0].seqIdx;
    sendSF2GridEdit(0, 0, 0, { note: 37, instrument: 2 }); // C#-3
    const ev = useSF2Store.getState().sequences.get(seqIdx)![0];
    expect(ev.note).toBe(37);
    expect(ev.instrument).toBe(2);
    const again = useSF2Store.getState();
    expect(projectSF2Song(again.orderLists, again.sequences)[0].channels[0].rows[0].note).toBe(37);
  });
});

describe('CheeseCutter grid projection', () => {
  it('projects real notes and writes a grid edit into the sequence', async () => {
    const song = await parseCheeseCutterFile(ab(readFileSync(`${SONGS}/cheesecutter/abaddon-trouble.ct`)), 'abaddon-trouble.ct');
    useCheeseCutterStore.getState().loadData(song.cheeseCutterStoreData!);
    const s = useCheeseCutterStore.getState();
    const patterns = projectCCSong(s.trackLists, s.sequences);
    expect(patterns.length).toBeGreaterThan(1);
    const notes = notesOf(patterns.flatMap((p) => p.channels.flatMap((c) => c.rows)));
    expect(notes.length).toBeGreaterThan(0);
    expect(notes.every((n) => (n >= 1 && n <= 96) || n === NOTE_OFF_VALUE)).toBe(true);

    const seqIdx = s.trackLists[0][0].sequence;
    sendCCGridEdit(0, 0, 0, { note: 25, instrument: 3 }); // C-2, instrument 3
    const row = useCheeseCutterStore.getState().sequences[seqIdx].rows[0];
    expect(row.note).toBe(27); // CC 3 = C-0
    expect(row.instrument).toBe(2); // CC instruments are 0-based
    sendCCGridEdit(0, 0, 0, { note: NOTE_OFF_VALUE });
    expect(useCheeseCutterStore.getState().sequences[seqIdx].rows[0].note).toBe(1);
  });
});
