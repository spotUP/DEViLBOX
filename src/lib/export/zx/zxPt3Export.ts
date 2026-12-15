/**
 * ProTracker 3 song -> ZX Spectrum 128 tape. The song data is the .pt3 module itself (grid edits written in by
 * exportPt3), played by S.V.Bulba's PT3 player (public/zx/pt3player.bin), the Vortex Tracker II Z80 driver the
 * format was written for. No conversion and no register capture: the player reads the module's own version byte,
 * tone table, samples, ornaments and effects.
 */
import { isPt3 } from '@/engine/pt3/pt3EditWasm';
import { buildZxPt3Tap, furnaceToPt3, playerHzFor, type Pt3Player } from './pt3Song';

/** The player loads the module into one 16 KB bank at 49152. */
const BANK_BYTES = 0x4000;

/** A .pt3 module is loaded (not a PT3 inside a .ay, not another ZXTune format). */
export function zxPt3TapAvailable(zxtuneFileData: ArrayBuffer | null | undefined): boolean {
  return !!zxtuneFileData && isPt3(new Uint8Array(zxtuneFileData));
}

/** Tape from a PT3 module; refuses what the single-chip player cannot play. */
export function packPt3Tap(module: Uint8Array, player: Pt3Player, title: string, playerHz = 50): Uint8Array {
  if (!isPt3(module)) throw new Error('Not a ProTracker 3 module.');
  // Vortex TurboSound: two modules for two AY chips, with a "02TS" footer; the player drives one chip.
  if (String.fromCharCode(...module.subarray(module.length - 4)) === '02TS') {
    throw new Error('TurboSound (two AY chips) PT3 songs need a TurboSound player; the ZX Spectrum 128 tape plays one AY.');
  }
  if (module.length > BANK_BYTES) throw new Error(`The PT3 module is ${module.length} bytes; one 16 KB bank holds ${BANK_BYTES}.`);
  return buildZxPt3Tap(module, player, title, playerHz);
}

export async function fetchPt3Player(): Promise<Pt3Player> {
  const base = import.meta.env.BASE_URL;
  const [bin, meta] = await Promise.all([
    fetch(`${base}zx/pt3player.bin`).then((r) => r.arrayBuffer()),
    fetch(`${base}zx/pt3player.json`).then((r) => r.json() as Promise<Omit<Pt3Player, 'bytes'>>),
  ]);
  return { ...meta, bytes: new Uint8Array(bin) };
}

/** The live PT3 song (edits included) as a ZX Spectrum 128 tape. */
export async function exportZxPt3Tap(title: string): Promise<{ tap: Uint8Array; moduleBytes: number; warnings: string[] }> {
  const { liveTrackerSong } = await import('@/lib/song/liveSong');
  const { exportPt3 } = await import('../Pt3Exporter');
  const { data, warnings } = await exportPt3(liveTrackerSong());
  return { tap: packPt3Tap(data, await fetchPt3Player(), title), moduleBytes: data.length, warnings };
}

/**
 * A song with AY-3-8910 instruments (Furnace, VGM, PMD, Quartet or built here) as a ZX Spectrum 128 tape: the grid
 * converted to PT3 song data (furnaceToPt3) on the same PT3 player, the route the Vectrex cartridge takes. Replaces the
 * register recording (zxTapCapture.ts): a native export is song data for a real driver. One subsong per tape.
 */
export async function exportZxFurnaceAyTap(title: string, author = ''): Promise<{ tap: Uint8Array; moduleBytes: number; frames: number; warnings: string[] }> {
  const { exportFurnaceAyScrambleFile } = await import('../moduleExportService');
  const { parseFurnaceSong } = await import('@lib/import/formats/FurnaceSongParser');
  const fur = exportFurnaceAyScrambleFile('zx128');
  const m = await parseFurnaceSong(fur.bytes.slice().buffer), hz = playerHzFor(m);
  const song = furnaceToPt3(m, 0, title, author, undefined, hz);
  const tap = packPt3Tap(song.module, await fetchPt3Player(), title, hz);
  return { tap, moduleBytes: song.module.length, frames: song.frames, warnings: [...fur.warnings, ...song.lossy] };
}
