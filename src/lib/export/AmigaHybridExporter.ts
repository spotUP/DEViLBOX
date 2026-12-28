/**
 * AmigaHybridExporter.ts - save an Amiga Hybrid song (.hyb): the file it was loaded from with every edited cell written
 * in its bytes, every edited patch in its 48 and the names in the text block (the effects, song settings and samples are edited in the file itself).
 * A song of another format goes through the MOD writer and the converter of the wasm (exportSongAsHybrid).
 * Other tracks, orders or patterns, or more commands in a cell than the file has room for: the wasm lays the file out anew. What the file cannot take is named in the warnings, never dropped silently.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import {
  describeAmigaHybrid, encodeHybridCell, getAmigaHybridWasm, hybridFromMod, hybridModWarnings, HYBRID_MAX_EXTRAS, hybridCellSize, readHybridNames, withDoubledSamples, withHybridNames, withHybridPatches, withHybridShape,
  type AmigaHybridSong, type AmigaHybridWasmModule, type HybridShape,
} from '@/lib/import/formats/amigaHybridWasm';
import { HYBRID_EXTRA_FIELDS, hybridAcidOfCell, hybridCommandsOfCell, hybridExtrasOfCell, hybridFittingCommands } from '@/engine/amigahybrid/amigaHybridCommands';
import { hybridFileTitle } from '@/lib/import/formats/AmigaHybridParser';
import { patchModuleByLayout } from './layoutPatch';
import { exportSongToMOD } from './modExport';

const FIELDS = ['note', 'instrument', 'volume', 'effTyp', 'eff', 'effTyp2', 'eff2', ...HYBRID_EXTRA_FIELDS.flat(), 'effTyp4', 'effTyp6', 'effTyp8'] as const;

const MAX_ROWS = 256, MAX_TRACKS = 255;

/** For each track the one of the file it was; a track added in the app has no index of the file. */
function trackOrigins(song: TrackerSong, tracks: number): number[] {
  // A pattern added in the app may stand first and knows no origins.
  const known = song.patterns.find((p) => p.channels.some((c) => c.channelMeta?.originalIndex !== undefined));
  const channels = (known ?? song.patterns[0])?.channels ?? [];
  const seen = new Set<number>();
  return channels.slice(0, MAX_TRACKS).map(({ channelMeta }) => {
    const was = channelMeta?.originalIndex ?? -1;
    if (was < 0 || was >= tracks || seen.has(was)) return -1;
    seen.add(was);
    return was;
  });
}

/** The tracks, orders, patterns and extra commands of the song when the file has others, else null; `refused`: cells not saved in full. */
function changedShape(m: AmigaHybridWasmModule, song: TrackerSong, file: AmigaHybridSong): { shape: HybridShape; refused: number } | null {
  const tracks = trackOrigins(song, file.tracks);
  const orders = song.songPositions.length ? song.songPositions : song.patterns.map((_, i) => i);
  const rows = song.patterns.map((p) => Math.min(MAX_ROWS, p.length));
  let extras = 0;
  for (const { channels } of song.patterns) for (const channel of channels) for (const cell of channel.rows) extras = Math.max(extras, hybridExtrasOfCell(cell));
  if (tracks.length === file.tracks && tracks.every((was, i) => was === i) && orders.join() === file.orders.join()
    && song.patterns.map((p) => p.length).join() === file.patterns.map((p) => p.rows).join()
    // Room that is left over stays, so a file nobody edited stays the same; without any extra command it goes, and every player reads the file.
    && (extras ? extras <= file.extraCommands : !file.extraCommands)) return null;
  const size = hybridCellSize(extras);
  const cells = new Uint8Array(rows.reduce((n, r) => n + r, 0) * tracks.length * size);
  let at = 0, refused = 0;
  song.patterns.forEach((pattern, p) => {
    for (let r = 0; r < rows[p]; r++) for (let c = 0; c < tracks.length; c++, at += size) {
      const cell = pattern.channels[c]?.rows[r];
      if (!cell) continue;
      const encoded = (commands: number[]): Uint8Array | null => {
        const grid = new Uint8Array(size);
        grid.set([cell.note, cell.instrument, cell.volume, ...commands]);
        return encodeHybridCell(m, grid, file.instruments, orders.length);
      };
      const commands = hybridCommandsOfCell(cell, extras);
      const whole = commands && encoded(commands);
      if (!whole) refused++;
      // A jump behind the end of a shorter order list, or more commands than a cell has: the others, the marks and the note stay.
      const saved = whole ?? encoded(hybridFittingCommands(cell, extras, (fitting) => encoded(fitting) !== null));
      if (saved) cells.set(saved, at);
    }
  });
  return { shape: { tracks, orders, rows, cells, extras }, refused };
}

export async function exportAmigaHybrid(song: TrackerSong): Promise<{ data: Uint8Array; filename: string; warnings: string[] }> {
  const src = song.uadeEditableFileData;
  const layout = song.uadePatternLayout;
  if (!src || !layout?.getCellFileOffset || !layout.decodeCell) throw new Error('Amiga Hybrid export needs the file the song was loaded from');
  const m = await getAmigaHybridWasm();
  const loaded = new Uint8Array(src);
  const changedTo = changedShape(m, song, describeAmigaHybrid(m, loaded));
  const { bytes: patched, refused: patches } = withHybridPatches(
    m, changedTo ? withHybridShape(m, loaded, changedTo.shape) : patchModuleByLayout(src, layout, song.patterns).bytes, song.instruments);
  const file = describeAmigaHybrid(m, patched);
  // The shown title of a song without one is its file name: that is no edit.
  const stored = readHybridNames(m, patched) ?? new Array<string>(file.instruments + 1).fill('');
  const names = stored.map((old, i) => (i ? song.instruments.find(({ id }) => id === i)?.name ?? old : !old && song.name === hybridFileTitle(song.uadeEditableFileName ?? '') ? old : song.name));
  const { bytes, changed } = names.some((n, i) => n.trim() !== stored[i]) ? withHybridNames(m, patched, names) : { bytes: patched, changed: [] };

  const warnings: string[] = [];
  let refused = changedTo?.refused ?? 0;
  if (!changedTo) song.patterns.forEach((pattern, p) => pattern.channels.forEach((channel, c) => channel.rows.forEach((cell, r) => {
    const at = layout.getCellFileOffset!(p, r, c);
    const saved = at < 0 ? null : layout.decodeCell!(bytes.slice(at, at + layout.bytesPerCell));
    // The marks are compared as what they say: accent typed in the second flag column is saved, and read back in the first.
    if (FIELDS.some((f) => (cell[f] ?? 0) !== (saved?.[f] ?? 0)) || hybridAcidOfCell(cell) !== hybridAcidOfCell(saved ?? {})) refused++;
  })));
  if (refused) warnings.push(`${refused} cell(s) were not saved in full: the player has no such command, instrument or row, or the cell has more than ${HYBRID_MAX_EXTRAS + 1} commands (accent and slide marks count as one)`);
  if (patches.length) warnings.push(`the sound of instrument ${patches.join(', ')} was not saved: the player has no such patch`);
  for (const n of changed) warnings.push(`the name "${n}" was not saved in full: a title has 32 and an instrument 24 letters`);
  if (song.patterns.some((p) => p.length > MAX_ROWS)) warnings.push(`a pattern has at most ${MAX_ROWS} rows: the rows behind them were not saved`);
  if ((song.patterns[0]?.channels.length ?? 0) > MAX_TRACKS) warnings.push(`a song has at most ${MAX_TRACKS} tracks: the others were not saved`);

  const name = (song.uadeEditableFileName ?? 'song.hyb').split('/').pop() ?? 'song.hyb';
  return { data: bytes, filename: name, warnings };
}

/** An exported .hyb with its samples at twice their rate; as it was, with a warning, when that cannot be. */
export async function doubleHybridSamples<T extends { data: Uint8Array; warnings: string[] }>(exported: T): Promise<T> {
  const doubled = withDoubledSamples(await getAmigaHybridWasm(), exported.data);
  if (doubled && doubled.length > exported.data.length) return { ...exported, data: doubled };
  return { ...exported, warnings: [...exported.warnings, 'the sample rate was not doubled: no sample is at 32767 Hz or below, samples overlap, or the song has sample offsets beside a sample above 32767 Hz'] };
}

/** A song of up to four sample channels that is no .hyb yet: as a ProTracker module, which the wasm turns into a song file. */
export async function exportSongAsHybrid(song: TrackerSong): Promise<{ data: Uint8Array; filename: string; warnings: string[] }> {
  const { blob, filename, warnings } = await exportSongToMOD(song, { bakeSynths: true, channelCount: 4 });
  const m = await getAmigaHybridWasm();
  const converted = hybridFromMod(m, new Uint8Array(await blob.arrayBuffer()));
  if (!converted) throw new Error('Amiga Hybrid: the song does not fit a module of 4 channels and 31 samples');
  describeAmigaHybrid(m, converted.bytes); // throws when the player would refuse it
  return { data: converted.bytes, filename: filename.replace(/\.mod$/i, '') + '.hyb', warnings: [...warnings, ...hybridModWarnings(converted.reports)] };
}
