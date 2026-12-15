import { packRunnerPrg, type RunnerScreenMeta } from './sndhPrg';
import { quartetSongBases } from '@/lib/import/formats/quartetPsgGrid';

/**
 * Quartet PSG (.sqt): the song file is the original Atari ST 68000 driver with its song data (Rob Povey / Kevin
 * Cowtan's Quartet, PSG version), entered at +0 (init, d0 = song), +4 (play, 50 Hz) and +8 (stop); it writes the
 * YM2149 at $ffff8800 itself. Three bra.w put those entries where the SNDH runner calls them (init +0, exit +4,
 * play +8), so the file runs untouched on sndhPrg.ts's runner. Entry rate from the EaglePlayer port (Quartet PSG.asm
 * calls +4 from its default 50 Hz interrupt).
 */
const PSG_ENTRIES = Uint8Array.of(0x60, 0x00, 0x00, 0x0a, 0x60, 0x00, 0x00, 0x0e, 0x60, 0x00, 0x00, 0x06);
export const QUARTET_PSG_RATE_HZ = 50;

/** `sqt` with grid edits applied; `subsong` 0-based in quartetSongBases order, which is the driver's own d0 index. */
export function packQuartetPsgPrg(sqt: Uint8Array, subsong: number, meta: RunnerScreenMeta = {}): Uint8Array {
  if (sqt.length < 0x40 || [0, 4, 8].some((o) => ((sqt[o] << 8) | sqt[o + 1]) !== 0x6000)) {
    throw new Error('Not a Quartet PSG driver (no bra.w entry table at +0/+4/+8).');
  }
  const songs = quartetSongBases(sqt).length;
  if (subsong < 0 || subsong >= Math.max(1, songs)) throw new Error(`Song ${subsong + 1} is outside 1 to ${songs}.`);
  const driver = new Uint8Array(PSG_ENTRIES.length + sqt.length);
  driver.set(PSG_ENTRIES);
  driver.set(sqt, PSG_ENTRIES.length);
  return packRunnerPrg(driver, QUARTET_PSG_RATE_HZ, subsong, { ...meta, song: subsong + 1, songs: Math.max(1, songs) });
}

/** The loaded Quartet PSG song (current song of the file), with the grid's note edits, as an Atari ST program. */
export async function exportQuartetPsgPrg(): Promise<{ prg: Uint8Array }> {
  const { liveTrackerSong } = await import('@/lib/song/liveSong');
  const { exportQuartet } = await import('@/lib/export/QuartetExporter');
  const song = liveTrackerSong();
  const { data } = await exportQuartet(song);
  const { useProjectStore } = await import('@/stores/useProjectStore');
  const { name, author } = useProjectStore.getState().metadata;
  return { prg: packQuartetPsgPrg(data, song.fileSubsongs?.current ?? 0, { title: name, author: author === 'Unknown' ? '' : author }) };
}
