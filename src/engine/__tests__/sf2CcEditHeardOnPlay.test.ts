/**
 * SF2-CC-EDIT-NOT-HEARD: a note typed in the grid shows but is not heard on the next play start.
 * The play start loaded the song's as-loaded image; the edit lives in the format store. These tests read the
 * bytes the 6502 driver reads (sequence data in the image the engine loads). Real songs from public/data/songs.
 */
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';
import { parseSIDFactory2File } from '@/lib/import/formats/SIDFactory2Parser';
import { parseCheeseCutterFile, encodeCCSequenceRow } from '@/lib/import/formats/CheeseCutterParser';
import { useSF2Store } from '@/stores/useSF2Store';
import { useCheeseCutterStore } from '@/stores/useCheeseCutterStore';
import { sendSF2GridEdit, sf2PlaybackImage } from '@/engine/sf2/sf2TrackerProjection';
import { sendCCGridEdit, ccPlaybackImage } from '@/engine/cheesecut/ccTrackerProjection';
import { unpackSequence } from '@/engine/sf2/SF2Engine';

const SONGS = resolve(__dirname, '../../../public/data/songs');
const ab = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer;

describe('a grid edit is in the image the next play start loads', () => {
  it('CheeseCutter: the edited row bytes are at the sequence address the player reads', async () => {
    const song = await parseCheeseCutterFile(ab(readFileSync(`${SONGS}/cheesecutter/abaddon-trouble.ct`)), 'abaddon-trouble.ct');
    const file = song.cheeseCutterFileData!;
    useCheeseCutterStore.getState().loadData(song.cheeseCutterStoreData!);
    // Unedited: the engine gets the file's own bytes.
    expect(new Uint8Array(ccPlaybackImage(file))).toEqual(new Uint8Array(file));

    const s = useCheeseCutterStore.getState();
    const seqIdx = s.trackLists[0][0].sequence;
    const addr = s.sequenceAddrs[seqIdx] + 1 * 4;
    sendCCGridEdit(0, 0, 1, { note: 25, instrument: 3 });
    const row = useCheeseCutterStore.getState().sequences[seqIdx].rows[1];
    const mem = new Uint8Array(ccPlaybackImage(file));
    expect([...mem.subarray(addr, addr + 4)]).toEqual(encodeCCSequenceRow(row));
    expect([...mem.subarray(addr, addr + 4)]).not.toEqual([...new Uint8Array(file).subarray(addr, addr + 4)]);
    expect(new Uint8Array(file).byteLength).toBe(mem.byteLength);
  });

  it('SID Factory II: the edited note is in the packed sequence the driver reads', async () => {
    const song = await parseSIDFactory2File(ab(readFileSync(`${SONGS}/sid-factory-2/Driver 11 Test - Filter.sf2`)), 'filter.sf2');
    const psid = song.c64SidFileData!;
    useSF2Store.getState().loadSF2Data(song.sf2StoreData!);
    // Unedited: the engine gets the file's own PSID.
    expect(sf2PlaybackImage(psid)).toEqual(psid);

    const s = useSF2Store.getState();
    const seqIdx = s.orderLists[0].entries[0].seqIdx;
    const row = s.sequences.get(seqIdx)!.findIndex((e, r) => r > 0 && e.note >= 1 && e.note <= 0x5f);
    sendSF2GridEdit(0, 0, row, { note: 42 });
    expect(useSF2Store.getState().sequences.get(seqIdx)![row].note).toBe(42);

    // The C64 memory the PSID loads: PRG body (after the 2-byte load address) at loadAddress.
    const out = sf2PlaybackImage(psid);
    const prgLen = s.rawFileData!.length;
    const mem = new Uint8Array(0x10000);
    mem.set(out.subarray(out.length - prgLen + 2), s.loadAddress);
    const md = s.musicData!;
    const seqAddr = mem[md.sequencePtrsLo + seqIdx] | (mem[md.sequencePtrsHi + seqIdx] << 8);
    expect(unpackSequence(mem, seqAddr)[row].note).toBe(42);
    expect(out.subarray(0, out.length - prgLen)).toEqual(psid.subarray(0, psid.length - prgLen));
  });
});
