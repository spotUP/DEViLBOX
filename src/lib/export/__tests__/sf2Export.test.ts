/** SID Factory II writer: unedited export is the loaded .sf2; edited sequence rows and instrument bytes reparse to the edit. */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseSIDFactory2File } from '@/lib/import/formats/SIDFactory2Parser';
import { useSF2Store } from '@/stores/useSF2Store';
import { exportSF2 } from '../SF2Exporter';
import { selectNativeExporter } from '../nativeExportRouter';

const FILE = join(process.cwd(), 'public/data/songs/sid-factory-2/Driver 11 Test - Filter.sf2');
const ab = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

async function load() {
  const b = readFileSync(FILE);
  const song = await parseSIDFactory2File(ab(b), 'filter.sf2');
  useSF2Store.getState().loadSF2Data(song.sf2StoreData!);
  return { b, song };
}

describe('SF2Exporter', () => {
  beforeEach(() => useSF2Store.getState().reset());

  it('routes a .sf2 song to its own writer', async () => {
    const { song } = await load();
    expect(selectNativeExporter(song)?.id).toBe('sidFactory2');
  });

  it('unedited export is the loaded file', async () => {
    const { b, song } = await load();
    const out = await exportSF2(song, 'x');
    expect(out!.filename).toBe('x.sf2');
    expect(Buffer.from(out!.data).equals(b)).toBe(true);
    expect(out!.warnings).toEqual([]);
  });

  it('edited sequence rows and instrument bytes reparse to the edit', async () => {
    const { b, song } = await load();
    const st = useSF2Store.getState();
    const [seqIdx, events] = [...st.sequences].find(([, ev]) => ev.length > 0 && ev[0].note > 0 && ev[0].note < 0x70)!;
    st.setSequenceCell(seqIdx, 0, 'note', events[0].note + 1);
    useSF2Store.getState().setInstrumentByte(0, 1, (st.instruments[0].rawBytes[1] + 1) & 0xFF);
    const want = useSF2Store.getState();
    const out = await exportSF2(song, 'x');
    expect(out!.warnings).toEqual([]);
    expect(Buffer.from(out!.data).equals(b)).toBe(false);
    const back = (await parseSIDFactory2File(ab(out!.data), 'x.sf2')).sf2StoreData!;
    expect(back.sequences.get(seqIdx)).toEqual(want.sequences.get(seqIdx));
    expect(back.instruments[0].rawBytes).toEqual(want.instruments[0].rawBytes);
    for (const [i, ev] of song.sf2StoreData!.sequences) if (i !== seqIdx) expect(back.sequences.get(i)).toEqual(ev);
    expect(back.orderLists).toEqual(song.sf2StoreData!.orderLists);
  });
});
