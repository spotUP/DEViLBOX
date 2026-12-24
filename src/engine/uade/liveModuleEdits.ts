/**
 * The 'uade-module' live-edit route (G24): export the stores' module, diff it into the chip RAM UADE plays
 * from (liveModuleWrite). Edits are applied one at a time, in order; the export is the whole module, so a
 * burst of cells costs the last export's diff only.
 */
import type { TrackerSong } from '../TrackerReplayer';
import { UADEEngine } from './UADEEngine';
import { notify } from '@/stores/useNotificationStore';
import { writeEditedModuleLive, type LiveModuleResult } from './liveModuleWrite';

let chain: Promise<unknown> = Promise.resolve();
// The previous export's refusals: a refusal still standing at the next edit is not shown again.
let lastRefusals = new Set<string>();

export function applyEditedModuleToChipRam(song: TrackerSong): Promise<LiveModuleResult | null> {
  const run = async (): Promise<LiveModuleResult | null> => {
    if (!UADEEngine.hasInstance()) return null;
    const { exportNativeSong } = await import('@/lib/export/nativeExportRouter');
    const out = await exportNativeSong(null, {});
    let edited: Uint8Array | null = out?.data ?? null;
    // Edits the exporter could not write (Riff Raff, Howie Davies, Sound Programming Language, Beathoven: no byte, stream length) tell the owner once.
    const refusals = new Set((out?.warnings ?? []).filter((w) => /not written/.test(w)));
    // No exporter for this format: a variable-length layout still places each edited block in the loaded module (G6).
    if (!edited && song.uadeVariableLayout && song.uadeEditableFileData) {
      const { patchModuleByVariableLayout } = await import('@/lib/export/layoutPatch');
      const patch = patchModuleByVariableLayout(song.uadeEditableFileData, song.uadeVariableLayout, song.patterns);
      for (const r of patch.refused) {
        refusals.add(`Pattern ${r.pattern}, voice ${r.channel + 1}: the edited block (${r.encoded} bytes) does not fit its ${r.slot} bytes in the file and was not written.`);
      }
      edited = patch.bytes;
    }
    for (const w of refusals) if (!lastRefusals.has(w)) notify.warning(w);
    lastRefusals = refusals;
    if (!edited) return null;
    if (!UADEEngine.hasInstance()) return null; // stopped during the export: getInstance would start a new engine
    const result = await writeEditedModuleLive(song, edited, UADEEngine.getInstance());
    if (result.status === 'next-play' || result.status === 'unplaced') {
      console.warn(`[liveModuleEdits] ${result.status}: ${result.why}; the next play carries the edit`);
    }
    return result;
  };
  const next = chain.then(run, run);
  chain = next.catch(() => undefined);
  return next;
}
