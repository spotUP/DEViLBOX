/**
 * AmigaHybridExporter.ts - save an Amiga Hybrid song (.hyb): the file it was loaded from with every edited cell written
 * in its six bytes and every edited patch in its 48. What the file cannot take yet is named in the warnings, never dropped silently.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { describeAmigaHybrid, getAmigaHybridWasm, withHybridPatches } from '@/lib/import/formats/amigaHybridWasm';
import { patchModuleByLayout } from './layoutPatch';

const FIELDS = ['note', 'instrument', 'volume', 'effTyp', 'eff', 'effTyp2', 'eff2'] as const;

export async function exportAmigaHybrid(song: TrackerSong): Promise<{ data: Uint8Array; filename: string; warnings: string[] }> {
  const src = song.uadeEditableFileData;
  const layout = song.uadePatternLayout;
  if (!src || !layout?.getCellFileOffset || !layout.decodeCell) throw new Error('Amiga Hybrid export needs the file the song was loaded from');
  const m = await getAmigaHybridWasm();
  const { bytes, refused: patches } = withHybridPatches(m, patchModuleByLayout(src, layout, song.patterns).bytes, song.instruments);
  const file = describeAmigaHybrid(m, bytes);

  const warnings: string[] = [];
  let refused = 0;
  song.patterns.forEach((pattern, p) => pattern.channels.forEach((channel, c) => channel.rows.forEach((cell, r) => {
    const at = layout.getCellFileOffset!(p, r, c);
    const saved = at < 0 ? null : layout.decodeCell!(bytes.slice(at, at + layout.bytesPerCell));
    if (FIELDS.some((f) => (cell[f] ?? 0) !== (saved?.[f] ?? 0))) refused++;
  })));
  if (refused) warnings.push(`${refused} cell(s) the player has no command, instrument or row for were not saved`);
  if (patches.length) warnings.push(`the sound of instrument ${patches.join(', ')} was not saved: the player has no such patch`);
  if (song.songPositions.join() !== file.orders.join()) warnings.push('the changed order list was not saved');

  const name = (song.uadeEditableFileName ?? 'song.hyb').split('/').pop() ?? 'song.hyb';
  return { data: bytes, filename: name, warnings };
}
