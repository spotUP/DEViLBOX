/**
 * Grid edits for a SID-Wizard (.swm) song.
 *
 * The edit is written into the .swm by the SID-Wizard wasm (editSwm), and
 * SID-Maker exports that file again. The new .swm and PSID become the song's
 * data, so the next load, save and export carry the edit. When the C64 engine
 * is running, the bytes the new PSID changed are poked into its RAM; bytes the
 * export did not change (player state included) stay as they are.
 */
import type { TrackerSong } from '../TrackerReplayer';
import type { LiveCellEdit } from '../replayer/liveCellEdits';

/** C64 load address and payload start of a PSID file. */
function psidPayload(psid: Uint8Array): { load: number; data: Uint8Array } {
  const offset = (psid[6] << 8) | psid[7];
  const load = (psid[8] << 8) | psid[9];
  return load ? { load, data: psid.subarray(offset) } : { load: psid[offset] | (psid[offset + 1] << 8), data: psid.subarray(offset + 2) };
}

export async function applySidWizardModuleEdits(song: TrackerSong, edits: readonly LiveCellEdit[]): Promise<ArrayBuffer | null> {
  if (!song.sidWizardFileData) return null;
  const { getSIDWizardModule, editSwm, psidOfSwm } = await import('@/lib/import/formats/SIDWizardParser');
  const m = await getSIDWizardModule();
  const next = editSwm(m, new Uint8Array(song.sidWizardFileData), edits.map((e) => ({
    pattern: e.pattern, row: e.row, channel: e.channel, note: e.cell.note, instrument: e.cell.instrument,
  })));
  if (!next) return null;
  const swm = next.slice().buffer as ArrayBuffer; // psidOfSwm reuses the wasm result buffer
  const psid = psidOfSwm(m, next);
  const old = song.c64SidFileData;
  song.sidWizardFileData = swm;
  song.c64SidFileData = psid;
  const { useFormatStore } = await import('@stores/useFormatStore');
  useFormatStore.setState({ sidWizardFileData: swm, c64SidFileData: psid });

  const { getActiveC64SidEngine } = await import('../replayer/NativeEngineRouting');
  const engine = getActiveC64SidEngine();
  if (engine && old) {
    const a = psidPayload(old);
    const b = psidPayload(psid);
    if (a.load === b.load) {
      // shortcut: one write per changed run; a different-length export pokes its new tail too
      for (let i = 0; i < b.data.length; i++) {
        if (i < a.data.length && a.data[i] === b.data[i]) continue;
        let j = i;
        while (j < b.data.length && !(j < a.data.length && a.data[j] === b.data[j])) j++;
        engine.writeRAMBlock(b.load + i, b.data.slice(i, j));
        i = j;
      }
    }
  }
  return swm;
}
