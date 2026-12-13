/**
 * SID-Wizard (.swm) export: the song's .swm with every grid cell written back by the SID-Wizard wasm (editSwm:
 * swm_set_cell + swm_encode). Live edits already land in sidWizardFileData; passing the whole grid again makes the
 * export match the grid even for an edit that skipped the live path. Cells that equal the file are skipped by
 * editSwm, so an unedited song exports byte-identical. This file only copies grid numbers in.
 */
import type { TrackerSong } from '@engine/TrackerReplayer';
import { editSwm, getSIDWizardModule, type SIDWizardWasmModule, type SwmGridEdit } from '@/lib/import/formats/SIDWizardParser';

export async function exportSidWizard(song: TrackerSong, baseName: string, m?: SIDWizardWasmModule) {
  const swm = new Uint8Array(song.sidWizardFileData!);
  const edits: SwmGridEdit[] = [];
  let dropped = 0;
  song.patterns.forEach((p, pattern) => p.channels.forEach((ch, channel) => ch.rows.forEach((c, row) => {
    edits.push({ pattern, row, channel, note: c.note, instrument: c.instrument });
    if (c.volume || c.effTyp || c.eff || c.effTyp2 || c.eff2) dropped++;
  })));
  const out = editSwm(m ?? await getSIDWizardModule(), swm, edits);
  return {
    data: out ? out.slice() : swm.slice(),
    filename: `${baseName}.swm`,
    warnings: dropped ? [`${dropped} volume/effect value(s) were not saved (the SID-Wizard grid edits notes and instruments only)`] : [],
  };
}
