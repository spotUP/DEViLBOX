/**
 * A CheeseCutter sequence edit must land in the C64 RAM the CheeseCutterEngine plays
 * (the 64KB image it loads), as the raw 4-byte editor rows the player reads.
 */
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';
import { parseCheeseCutterFile } from '@/lib/import/formats/CheeseCutterParser';
import { useCheeseCutterStore } from '@/stores/useCheeseCutterStore';
import { ccSequenceWrites } from '@/hooks/useCheeseCutterEngine';

async function loadSong() {
  const buf = readFileSync(resolve(__dirname, '../../../public/data/songs/cheesecutter/abaddon-trouble.ct'));
  const song = await parseCheeseCutterFile(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) as ArrayBuffer, 'abaddon-trouble.ct');
  useCheeseCutterStore.getState().loadData(song.cheeseCutterStoreData!);
  return new Uint8Array(song.cheeseCutterFileData!.slice(0)); // the RAM the engine loads
}

function applyEdit(ram: Uint8Array, edit: () => void) {
  const prev = useCheeseCutterStore.getState();
  edit();
  const next = useCheeseCutterStore.getState();
  const { addrs, values } = ccSequenceWrites(prev.sequences, next.sequences, next.sequenceAddrs);
  addrs.forEach((a, i) => { ram[a] = values[i]; });
  return addrs.length;
}

describe('CheeseCutter sequence edit reaches engine RAM', () => {
  it('a note, instrument and command edit rewrite that row in RAM', async () => {
    const ram = await loadSong();
    const s = useCheeseCutterStore.getState();
    const seqIdx = s.sequences.findIndex((q) => q.rows.length > 1);
    const base = s.sequenceAddrs[seqIdx];
    expect(base).toBeGreaterThan(0);
    const before = Array.from(ram.slice(base + 4, base + 8));

    const n = applyEdit(ram, () => {
      const st = useCheeseCutterStore.getState();
      st.setSequenceCell(seqIdx, 1, 'note', 40);
      st.setSequenceCell(seqIdx, 1, 'instrument', 5);
      st.setSequenceCell(seqIdx, 1, 'command', 0x12);
    });
    expect(n).toBe(4); // one row, nothing else touched
    expect(Array.from(ram.slice(base + 4, base + 8))).toEqual([0xC0 + 5, before[1], 0x60 + 40, 0x12]);
  });

  it('erase writes an empty row with no instrument ($F0), not instrument 0', async () => {
    const ram = await loadSong();
    const seqIdx = useCheeseCutterStore.getState().sequences.findIndex((q) => q.rows.length > 0);
    const base = useCheeseCutterStore.getState().sequenceAddrs[seqIdx];
    applyEdit(ram, () => useCheeseCutterStore.getState().eraseEvent(seqIdx, 0));
    expect(Array.from(ram.slice(base, base + 4))).toEqual([0xF0, 0xF0, 0x60, 0x00]);
  });

  it('delete row moves the end marker in RAM', async () => {
    const ram = await loadSong();
    const s = useCheeseCutterStore.getState();
    const seqIdx = s.sequences.findIndex((q) => q.rows.length > 2);
    const len = s.sequences[seqIdx].rows.length;
    const base = s.sequenceAddrs[seqIdx];
    expect(ram[base + len * 4]).toBe(0xBF);
    applyEdit(ram, () => useCheeseCutterStore.getState().deleteRow(seqIdx, 0));
    expect(ram[base + (len - 1) * 4]).toBe(0xBF);
  });
});
