/**
 * CheeseCutter undo, redo and paste replace `sequences`, so the live sync diff
 * (ccSequenceWrites) must carry them into engine RAM like a direct edit.
 * Mute/solo flags must map to the voice mask the engine applies.
 */
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';
import { parseCheeseCutterFile } from '@/lib/import/formats/CheeseCutterParser';
import { useCheeseCutterStore } from '@/stores/useCheeseCutterStore';
import { ccMuteMask, ccSequenceWrites } from '@/hooks/useCheeseCutterEngine';

async function loadSong() {
  const buf = readFileSync(resolve(__dirname, '../../../public/data/songs/cheesecutter/abaddon-trouble.ct'));
  const song = await parseCheeseCutterFile(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) as ArrayBuffer, 'abaddon-trouble.ct');
  useCheeseCutterStore.getState().loadData(song.cheeseCutterStoreData!);
  return new Uint8Array(song.cheeseCutterFileData!.slice(0));
}

function applyEdit(ram: Uint8Array, edit: () => void) {
  const prev = useCheeseCutterStore.getState();
  edit();
  const next = useCheeseCutterStore.getState();
  const { addrs, values } = ccSequenceWrites(prev.sequences, next.sequences, next.sequenceAddrs);
  addrs.forEach((a, i) => { ram[a] = values[i]; });
  return addrs.length;
}

describe('CheeseCutter undo / clipboard / mute', () => {
  it('undo restores the original bytes in RAM, redo writes the edit again', async () => {
    const ram = await loadSong();
    const seqIdx = useCheeseCutterStore.getState().sequences.findIndex((q) => q.rows.length > 1);
    const base = useCheeseCutterStore.getState().sequenceAddrs[seqIdx];
    const original = Array.from(ram.slice(base + 4, base + 8));

    applyEdit(ram, () => useCheeseCutterStore.getState().setSequenceCell(seqIdx, 1, 'note', 40));
    const edited = Array.from(ram.slice(base + 4, base + 8));
    expect(edited).not.toEqual(original);

    expect(applyEdit(ram, () => useCheeseCutterStore.getState().undo())).toBeGreaterThan(0);
    expect(Array.from(ram.slice(base + 4, base + 8))).toEqual(original);

    applyEdit(ram, () => useCheeseCutterStore.getState().redo());
    expect(Array.from(ram.slice(base + 4, base + 8))).toEqual(edited);
  });

  it('a new edit clears redo; loadData clears both stacks', async () => {
    await loadSong();
    const st = useCheeseCutterStore.getState();
    const seqIdx = st.sequences.findIndex((q) => q.rows.length > 1);
    st.setSequenceCell(seqIdx, 0, 'note', 30);
    useCheeseCutterStore.getState().undo();
    expect(useCheeseCutterStore.getState().redoStack).toHaveLength(1);
    useCheeseCutterStore.getState().setSequenceCell(seqIdx, 0, 'note', 31);
    expect(useCheeseCutterStore.getState().redoStack).toHaveLength(0);
    await loadSong();
    expect(useCheeseCutterStore.getState().undoStack).toHaveLength(0);
  });

  it('copy + paste writes the source rows into the target sequence in RAM, clipped at its end', async () => {
    const ram = await loadSong();
    const s = useCheeseCutterStore.getState();
    const src = s.sequences.findIndex((q) => q.rows.length > 2);
    const dst = s.sequences.findIndex((q, i) => i !== src && q.rows.length > 1
      && q.rows.some((r, j) => JSON.stringify(r) !== JSON.stringify(s.sequences[src].rows[j])));
    const dstLen = s.sequences[dst].rows.length;
    const srcBase = s.sequenceAddrs[src];
    const dstBase = s.sequenceAddrs[dst];

    s.copyBlock(src, 0, s.sequences[src].rows.length - 1);
    expect(applyEdit(ram, () => useCheeseCutterStore.getState().pasteBlock(dst, 0))).toBeGreaterThan(0);
    expect(useCheeseCutterStore.getState().sequences[dst].rows).toHaveLength(dstLen); // never grows
    const n = Math.min(dstLen, s.sequences[src].rows.length) * 4;
    expect(Array.from(ram.slice(dstBase, dstBase + n))).toEqual(Array.from(ram.slice(srcBase, srcBase + n)));

    applyEdit(ram, () => useCheeseCutterStore.getState().undo()); // paste is undoable
    expect(useCheeseCutterStore.getState().sequences[dst]).toBe(s.sequences[dst]);
  });

  it('mute and solo set the voice mask sent to the engine', async () => {
    await loadSong();
    const st = useCheeseCutterStore.getState();
    st.toggleChannelMute(0);
    expect(ccMuteMask(useCheeseCutterStore.getState().channelMutes)).toBe(0b001);
    st.soloChannel(1);
    expect(ccMuteMask(useCheeseCutterStore.getState().channelMutes)).toBe(0b101);
    st.soloChannel(1); // solo again = unmute all
    expect(ccMuteMask(useCheeseCutterStore.getState().channelMutes)).toBe(0);
  });
});
