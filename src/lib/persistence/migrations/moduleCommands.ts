/**
 * Grids saved before 2026-12-23 that show something else than their module plays:
 *  - KDM: the instrument number read from the wrong byte.
 *  - S3M / IT: Sxy under the wrong Exy, a set speed of 20h and above as a tempo (Fxx).
 *  - MED: hold (8) shown as panning, waveform jump (E) as ProTracker's Exx, FFF (note off) not shown.
 * A saved song keeps its module bytes, so every cell is compared with today's decode of the module. The grid is an old
 * one only when more cells agree with the old decode than with today's, which makes the step idempotent. Without the
 * module bytes, or where a value may be the user's own, the cell stays as saved.
 */
import { PSA_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';
import { parseITFile } from '@/lib/import/formats/ITParser';
import { parseKdmFile } from '@/lib/import/formats/KdmParser';
import { decodeKdmModule, kdmArrayOffset } from '@/lib/import/formats/kdmGrid';
import { parseMEDFile } from '@/lib/import/formats/MEDParser';
import { parseS3MFile } from '@/lib/import/formats/S3MParser';
import { extendedGridToS3M } from '@/lib/import/formats/s3mExtendedEffect';
import { hashCell } from '@/lib/song/gridBaseline';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { Pattern, TrackerCell } from '@/types/tracker';

export interface ModuleCommandBytes {
  libopenmptFileData?: ArrayBuffer;
  uadeEditableFileData?: ArrayBuffer;
  kdmFileData?: ArrayBuffer;
}

type Fields = Partial<Pick<TrackerCell, 'instrument' | 'effTyp' | 'eff'>>;
/** What earlier decoders showed for a cell, where that differs from today; [] when they agreed. */
type OldDecode = (fresh: TrackerCell, p: number, c: number, r: number) => Fields[];

const NOTHING: Fields = { effTyp: 0, eff: 0 };
const shows = (cell: TrackerCell, f: Fields): boolean =>
  (Object.keys(f) as Array<keyof Fields>).every((k) => (cell[k] ?? 0) === f[k]);

function oldS3M(fresh: TrackerCell): Fields[] {
  if (fresh.effTyp === PSA_FX.speed) return [{ effTyp: 0x0F, eff: fresh.eff }];
  if (fresh.effTyp !== 0x0E) return [];
  const s = extendedGridToS3M(fresh.eff);
  if (s === null || s === fresh.eff) return []; // E1x, E2x and E9x are fine slides and Qxy, not Sxy
  // The soundlib import showed every Sxy as Exy; the native parser did so for S3x and S4x and dropped S1x, S2x and SBx.
  return s >> 4 === 3 || s >> 4 === 4 ? [{ effTyp: 0x0E, eff: s }] : [NOTHING, { effTyp: 0x0E, eff: s }];
}

function oldMED(bytes: Uint8Array, song: TrackerSong): OldDecode {
  const layout = song.uadePatternLayout as { bytesPerCell?: number; getCellFileOffset?: (p: number, r: number, c: number) => number } | undefined;
  return (fresh, p, c, r) => {
    const at = layout?.getCellFileOffset?.(p, r, c) ?? 0;
    if (!at) return [];
    const wide = layout?.bytesPerCell === 4;
    const cmd = wide ? bytes[at + 2] : bytes[at + 1] & 0x0F, param = bytes[at + (wide ? 3 : 2)];
    const empty = fresh.effTyp === 0 && fresh.eff === 0;
    if ((cmd === 0x8 || cmd === 0xE) && empty) return [{ effTyp: cmd, eff: param }];
    if (cmd === 0xF && param === 0xFF && fresh.effTyp === 0x0E && fresh.eff === 0xC0) return [NOTHING];
    return [];
  };
}

function oldKDM(bytes: Uint8Array): OldDecode {
  const m = decodeKdmModule(bytes)!;
  const track = new Map(m.place.map((at, i) => [`${at.pattern}:${at.channel}:${at.row}`, m.image[kdmArrayOffset(m, 0) + i]]));
  return (fresh, p, c, r) => {
    const t = track.get(`${p}:${c}:${r}`);
    if (t === undefined) return [];
    const instrument = m.image[12 + 4 * t] + 1;
    return instrument === fresh.instrument ? [] : [{ instrument }];
  };
}

function decode(engine: ModuleCommandBytes): { fresh: Pattern[]; old: OldDecode; dropped?: boolean } | null {
  if (engine.kdmFileData) {
    const bytes = new Uint8Array(engine.kdmFileData);
    const song = parseKdmFile(bytes, 'saved.kdm');
    return song && { fresh: song.patterns, old: oldKDM(bytes) };
  }
  const file = engine.uadeEditableFileData ?? engine.libopenmptFileData;
  if (!file) return null;
  const buffer = new Uint8Array(file).slice().buffer;
  const bytes = new Uint8Array(buffer);
  const magic = (at: number, s: string): boolean => [...s].every((ch, i) => bytes[at + i] === ch.charCodeAt(0));
  if (magic(0x2C, 'SCRM')) return { fresh: parseS3MFile(buffer, 'saved.s3m').patterns, old: oldS3M, dropped: true };
  if (magic(0, 'IMPM')) return { fresh: parseITFile(buffer, 'saved.it').patterns, old: oldS3M, dropped: true };
  if (magic(0, 'MMD')) {
    const song = parseMEDFile(buffer, 'saved.med');
    return { fresh: song.patterns, old: oldMED(bytes, song) };
  }
  return null;
}

/** Mutates its arguments. `baseline` (hashes of the unedited cells) moves along, or every cell would count as an edit. */
export function migrateModuleCommands(patterns: Pattern[], engine: ModuleCommandBytes, baseline?: number[][] | null): void {
  let module: ReturnType<typeof decode>;
  try {
    module = decode(engine);
  } catch (e) {
    console.warn('[migration] saved module not readable, commands kept as saved', e);
    return;
  }
  if (!module) return;
  const { fresh: decoded, old: oldDecode, dropped } = module;
  // Another pattern layout (a pattern added or resized): cells cannot be paired with the module's.
  if (decoded.length !== patterns.length) return;

  const cells: Array<{ cell: TrackerCell; fresh: TrackerCell; was: Fields[]; unedited: boolean; p: number; i: number }> = [];
  patterns.forEach((pat, p) => {
    let i = 0;
    pat.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
      const fresh = decoded[p].channels[c]?.rows[r];
      if (fresh && decoded[p].length === pat.length) {
        cells.push({ cell, fresh, was: oldDecode(fresh, p, c, r), unedited: baseline?.[p]?.[i] === hashCell(cell), p, i });
      }
      i++;
    }));
  });

  // An Exy the module has no command for: an Sxy without a grid command, shown as it was in the file.
  const shownDropped = (cell: TrackerCell, fresh: TrackerCell): boolean =>
    dropped === true && fresh.effTyp === 0 && fresh.eff === 0 && cell.effTyp === 0x0E && [0x5, 0x6, 0x7, 0x9, 0xA, 0xF].includes(cell.eff >> 4);

  let old = 0, now = 0;
  for (const { cell, fresh, was, unedited } of cells) {
    if (baseline && !unedited) continue;
    if (was.some((f) => shows(cell, f))) old++;
    else if (was.length > 0 && Object.keys(was[0]).every((k) => cell[k as keyof Fields] === fresh[k as keyof Fields])) now++;
    else if (unedited && shownDropped(cell, fresh)) old++;
  }
  if (old <= now) return;

  for (const { cell, fresh, was, unedited, p, i } of cells) {
    // An empty command may be one the user cleared: only the baseline tells.
    const match = was.some((f) => shows(cell, f) && (f !== NOTHING || unedited)) || (unedited && shownDropped(cell, fresh));
    if (!match) continue;
    if (was[0]?.instrument !== undefined) cell.instrument = fresh.instrument;
    else Object.assign(cell, { effTyp: fresh.effTyp, eff: fresh.eff });
    if (unedited && baseline) baseline[p][i] = hashCell(cell);
  }
}
