/** CheeseCutter writer: unedited export is the loaded .ct; sequence edits made in the editor store reparse to the edit, every other sequence as loaded. */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseCheeseCutterFile } from '@/lib/import/formats/CheeseCutterParser';
import { useCheeseCutterStore } from '@/stores/useCheeseCutterStore';
import { exportCheeseCutter } from '../CheeseCutterExporter';
import { selectNativeExporter } from '../nativeExportRouter';

const FILE = join(process.cwd(), 'public/data/songs/cheesecutter/abaddon-trouble.ct');
const ab = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

async function load() {
  const b = readFileSync(FILE);
  const song = await parseCheeseCutterFile(ab(b), 'abaddon-trouble.ct');
  useCheeseCutterStore.getState().loadData(song.cheeseCutterStoreData!);
  return { b, song };
}

describe('CheeseCutterExporter', () => {
  beforeEach(() => useCheeseCutterStore.getState().reset());

  it('routes a .ct song to its own writer', async () => {
    const { song } = await load();
    expect(selectNativeExporter(song)?.id).toBe('cheeseCutter');
  });

  it('unedited export is the loaded file', async () => {
    const { b, song } = await load();
    const out = await exportCheeseCutter(song, 'x');
    expect(Buffer.from(out!.data).equals(b)).toBe(true);
    expect(out!.warnings).toEqual([]);
  });

  it('edited sequence rows reparse to the edit', async () => {
    const { b, song } = await load();
    const st = useCheeseCutterStore.getState();
    const seqIdx = st.sequences.findIndex((q) => q.rows.length > 2);
    st.setSequenceCell(seqIdx, 1, 'note', 40);
    st.setSequenceCell(seqIdx, 1, 'instrument', 5);
    st.setSequenceCell(seqIdx, 2, 'command', 0x12);
    st.setSequenceCell(seqIdx, 2, 'tied', true);
    const want = useCheeseCutterStore.getState().sequences;
    const out = await exportCheeseCutter(song, 'x');
    expect(out!.warnings).toEqual([]);
    expect(Buffer.from(out!.data).equals(b)).toBe(false);
    const back = await parseCheeseCutterFile(ab(out!.data), 'x.ct');
    expect(back.cheeseCutterStoreData!.sequences).toEqual(want);
    expect(back.cheeseCutterStoreData!.trackLists).toEqual(song.cheeseCutterStoreData!.trackLists);
  });
});
