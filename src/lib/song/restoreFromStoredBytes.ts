/**
 * A restored song is decoded again from its stored module bytes.
 *
 * Autosave / crash recovery used to bring the song back exactly as it was
 * saved: the grid the decoder of that day produced (Sound Master cells with the
 * retired effect 0x76 showing as '?00') and the engine fields of that day (an
 * MMD3 song carrying uadeEditableFileData that UADE cannot play). A decoder fix
 * never reached a restored song (2026-10-06).
 *
 * For a song that carries the bytes the decoder read (uadeEditableFileData and
 * its name - every UADE byte-exact codec, MED, Sound Master, Jesper Olsen ...;
 * nuadeFileData / eaglePlayerFileData and their names for a song those engines
 * play; any other WASM whole-song engine (JayTrax, hively, ...) keeps its bytes
 * under the fileDataKey of its wasmEngineRegistry entry and the name it was
 * opened under in sourceFileName, storedModuleOf)
 * the restore runs the same parse a fresh load runs (parseModuleToSong, with
 * the stored companion files) and takes the grid and the engine fields from it.
 * The user's work is kept: a cell whose hash differs from the load-time
 * baseline (gridBaseline.ts) is an edit and wins; instruments, order, tempo,
 * channel and pattern names, mixer and the rest of the project come from the
 * save.
 *
 * Kept as saved, with the reason logged, when re-decoding is not safe:
 *  - no bytes or no file name (TS-replayer songs and saves from before
 *    sourceFileName existed: their edits live in the stored patterns and there
 *    is nothing to re-read). A libopenmpt song (MOD/XM/IT/S3M) is re-decoded
 *    from its originalModuleData: the parser's layout (MODParser's 'mod') holds
 *    functions, is never saved, and a song kept as saved came back without it,
 *    so share / native export called it "not loaded from a ProTracker module";
 *  - no baseline (saved before baselines existed: every edit would be
 *    indistinguishable from the old decoder's output);
 *  - several UADE subsongs (the played subsong is not saved; the engines that do save it - nuade, the
 *    EaglePlayer runner - are re-decoded and handed their saved subsong back, see CARRIED_START_FIELDS);
 *  - the grid no longer lines up with the baseline or the fresh decode
 *    (patterns added, resized, or the new decoder reads another shape);
 *  - the parse fails.
 */
import type { Pattern } from '@/types/tracker';
import type { SongToApply } from './applySong';
import { migrateFredGrayNoteNames } from '@/lib/persistence/migrations/moduleNoteNames';
import { cellIsEdited, extraBaselineOf, hashCell, type GridBaseline } from './gridBaseline';
import { FILE_DATA_FIELDS } from '@/engine/formatFileDataFields';
import { WASM_ENGINES } from '@/engine/replayer/wasmEngineRegistry';
import { base64ToBuffer } from '@/lib/export/exporters';
import { hasExactAdPlugGrid } from '@/lib/import/formats/lucasStream';
import { isRadFile } from '@/lib/import/formats/radFormat';

type Parse = typeof import('@/lib/import/parseModuleToSong').parseModuleToSong;

export interface RestoreOutcome {
  song: SongToApply;
  /** The baseline the applied grid is measured against (the fresh decode's, when re-decoded). */
  baseline: GridBaseline | null;
  /** The further note columns' hashes of the same grid (null: the save predates them). */
  baselineExtra: GridBaseline | null;
  redecoded: boolean;
  reason?: string;
}

function lineUp(stored: readonly Pattern[], other: readonly Pattern[]): boolean {
  return stored.length === other.length && stored.every((p, i) => {
    const o = other[i];
    return p.channels.length === o.channels.length
      && p.channels.every((ch, c) => ch.rows.length === o.channels[c].rows.length);
  });
}

const COMPANION_KEYS = ['uadeCompanionFiles', 'sonixSidecarFiles', 'sunTronicCompanionPcm'] as const;
const MODULE_PAIR_KEYS: ReadonlySet<string> = new Set(['uadeEditableFileData', 'nuadeFileData', 'eaglePlayerFileData']);

/**
 * The module the decoder read and its file name. A UADE-routed song keeps it in uadeEditableFileData; a song nuade or
 * the EaglePlayer runner plays keeps it in that engine's field (playOnNuade / playOnEaglePlayer take the UADE field
 * off). Read from one field family, so bytes and name always belong together.
 */
export function storedModuleOf(eng: Record<string, unknown>): { bytes?: ArrayBuffer; name?: string } {
  const pairs: [string, string][] = [
    ['uadeEditableFileData', 'uadeEditableFileName'],
    ['nuadeFileData', 'nuadeFileName'],
    ['eaglePlayerFileData', 'eaglePlayerFileName'],
  ];
  for (const [data, fileName] of pairs) {
    const bytes = eng[data] as ArrayBuffer | undefined;
    if (bytes && bytes.byteLength > 0) return { bytes, name: eng[fileName] as string | undefined };
  }
  // An AdPlug song: only a Creative Music File, a LucasArts or an HSC-Tracker song, whose grid is decoded from the file; the other types' grids are captures.
  const adplug = eng.adplugFileData;
  // A .rad saved without radFileData holds a captured grid too, with its own instrument numbers: kept as saved.
  if (adplug instanceof ArrayBuffer && (eng.radFileData || !isRadFile(new Uint8Array(adplug))) && hasExactAdPlugGrid(new Uint8Array(adplug), (eng.adplugFileName as string | undefined) ?? '')) return { bytes: adplug, name: eng.adplugFileName as string | undefined };
  // Any other whole-song engine: its module bytes sit under the registry's fileDataKey, the name is the one the song was opened under.
  for (const desc of WASM_ENGINES) {
    const bytes = eng[desc.fileDataKey as string];
    if (bytes instanceof ArrayBuffer && bytes.byteLength > 0) return { bytes, name: eng.sourceFileName as string | undefined };
    if (ArrayBuffer.isView(bytes) && bytes.byteLength > 0) {
      const v = bytes as Uint8Array;
      return { bytes: v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) as ArrayBuffer, name: eng.sourceFileName as string | undefined };
    }
  }
  return {};
}

/**
 * The subsong a whole-song engine was playing (the format store's start field, liveSong saves it). A fresh decode starts
 * the player's default subsong, so the saved one is put back on the fresh song when the same player plays it.
 */
const CARRIED_START_FIELDS: [start: string, player: string][] = [
  ['nuadeSubsong', 'nuadePlayerId'],
  ['eaglePlayerSubsong', 'eaglePlayerId'],
];

function carryStartSubsong(saved: Record<string, unknown>, fresh: Record<string, unknown>): void {
  for (const [start, player] of CARRIED_START_FIELDS) {
    if (typeof saved[start] === 'number' && fresh[player] && fresh[player] === saved[player]) fresh[start] = saved[start];
  }
}

export async function restoreFromStoredBytes(
  song: SongToApply,
  baseline: GridBaseline | null | undefined,
  parse?: Parse,
  baselineExtra?: GridBaseline | null,
): Promise<RestoreOutcome> {
  const kept = (reason: string): RestoreOutcome => ({ song, baseline: baseline ?? null, baselineExtra: baselineExtra ?? null, redecoded: false, reason });
  const eng = song.engine as Record<string, unknown>;
  // Before the re-decode: the user's edited cells are kept, so they need today's names first.
  await migrateFredGrayNoteNames(song.patterns, song.instruments, song.engine, baseline);
  const own = storedModuleOf(eng);
  const omd = song.originalModuleData;
  const { bytes, name } = own.bytes ? own : omd?.base64 ? {
    bytes: base64ToBuffer(omd.base64),
    name: (eng.sourceFileName as string | undefined) ?? song.patterns[0]?.importMetadata?.sourceFile ?? omd.sourceFile,
  } : own;
  if (!bytes || bytes.byteLength === 0 || !name) return kept('no stored module bytes');
  if (!baseline) return kept('saved without a grid baseline');
  if ((eng.uadeEditableSubsongs as { count?: number } | null | undefined)?.count && (eng.uadeEditableSubsongs as { count: number }).count > 1) {
    return kept('several subsongs: the played one is not saved');
  }
  const storedFlat = song.patterns.map((p) => p.channels.reduce((n, ch) => n + ch.rows.length, 0));
  if (baseline.length !== song.patterns.length || baseline.some((b, i) => b.length !== storedFlat[i])) {
    return kept('the grid no longer lines up with its baseline');
  }

  let fresh;
  try {
    const parseFn = parse ?? (await import('@/lib/import/parseModuleToSong')).parseModuleToSong;
    const companions = eng.uadeCompanionFiles as Map<string, ArrayBuffer> | undefined;
    // The tune the saved grid shows (a command-stream file with several, lib/import/fileSubsongs).
    const tune = (eng.fileSubsongs as { current?: number } | null | undefined)?.current ?? 0;
    fresh = await parseFn(new File([bytes], name), tune, undefined, undefined, companions);
  } catch (err) {
    console.warn('[restore] re-decoding the stored module failed, keeping the saved song:', err);
    return kept('the parse failed');
  }
  if (!fresh.patterns.length || !lineUp(song.patterns, fresh.patterns)) {
    return kept('the decoder now reads another grid shape');
  }

  // Fresh cells, except those the user edited.
  const patterns: Pattern[] = song.patterns.map((p, pi) => {
    const fp = fresh.patterns[pi];
    let flat = 0;
    return {
      ...p,
      importMetadata: fp.importMetadata,
      channels: p.channels.map((ch, c) => ({
        ...ch,
        rows: ch.rows.map((cell, r) => {
          const i = flat++;
          const edited = cellIsEdited(cell, baseline[pi][i], baselineExtra?.[pi]?.[i], !!baselineExtra);
          return edited ? cell : fp.channels[c].rows[r];
        }),
      })),
    };
  });

  carryStartSubsong(eng, fresh as unknown as Record<string, unknown>);
  // Companion binaries (TFMX smpl.*, bank files) are inputs the re-decode was not given; keep the saved ones.
  // The three module pairs stay out: a decoder that does not produce them must not get stale ones back.
  const freshRec = fresh as unknown as Record<string, unknown>;
  // The companion collections (kept out of FILE_DATA_FIELDS, exporters.ts serializes them) are inputs too: without them
  // the next save drops the Sonix .instr/.ss files and the restore after it plays silence.
  for (const key of [...FILE_DATA_FIELDS, ...COMPANION_KEYS]) {
    if (MODULE_PAIR_KEYS.has(key)) continue;
    if (freshRec[key] == null && eng[key] != null) freshRec[key] = eng[key];
  }
  // The fresh decode does not know the name it was opened under; the next save needs it again.
  if (eng.sourceFileName) (fresh as unknown as Record<string, unknown>).sourceFileName = eng.sourceFileName;
  const freshBaseline: GridBaseline = fresh.patterns.map((p) => p.channels.flatMap((ch) => ch.rows.map(hashCell)));
  const freshBaselineExtra = extraBaselineOf(fresh.patterns);
  const useStoredInstruments = song.instruments.length === fresh.instruments.length;
  return {
    baseline: freshBaseline,
    baselineExtra: freshBaselineExtra,
    redecoded: true,
    song: {
      ...song,
      patterns,
      instruments: useStoredInstruments ? song.instruments : fresh.instruments,
      originalModuleData: fresh.originalModuleData ?? song.originalModuleData,
      engine: fresh as unknown as SongToApply['engine'],
    },
  };
}
