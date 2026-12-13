/**
 * withEaglePlayer - a format whose sound comes from its own eagleplayer on
 * the Musashi host (EaglePlayerEngine; formats in
 * src/engine/eagleplayer/eaglePlayerFormats.ts).
 *
 * The grid comes from the format's native parser; a parser that finds no
 * notes (or refuses the file) leaves the grid to UADE's scan, as
 * withNativeThenUADE does (a placeholder grid must not pre-empt it, ledger
 * F6). Either way the song carries the module as `eaglePlayerFileData`, so
 * the EaglePlayer descriptor plays it - UADE builds a grid at most, it never
 * plays these formats.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { EAGLE_PLAYER_FORMATS } from '@/engine/eagleplayer/eaglePlayerFormats';
import { callUADE, isStubGrid, type FallbackContext } from './withFallback';

type NativeParse = (buffer: ArrayBuffer, name: string) => Promise<TrackerSong | null> | TrackerSong | null;

const UADE_SYNTHS = new Set(['UADESynth', 'UADEEditableSynth']);

/**
 * Hand `song` to EaglePlayerEngine: the module bytes and the player id ride
 * on it, UADE's playback fields come off, and instruments that would start
 * UADE (classic UADESynth / UADEEditableSynth) become plain samplers.
 */
export function playOnEaglePlayer(song: TrackerSong, formatId: string, module: ArrayBuffer, fileName: string, companions?: Map<string, ArrayBuffer>): TrackerSong {
  if (!EAGLE_PLAYER_FORMATS[formatId]) throw new Error(`withEaglePlayer: unknown format ${formatId}`);
  song.eaglePlayerFileData = module.slice(0);
  song.eaglePlayerId = formatId;
  // The player opens the module (and its companions) by file name: the real
  // one, not the song's display name ('primemover 07 [Anders 0land]' left
  // suffix-named songs silent in the app, 2026-10-06).
  song.eaglePlayerFileName = fileName;
  // Files the player opens beside the module (smp.<tune>, SMPL.<tune>): the
  // song's companion files, one field for every engine that loads them
  // (saved with the project, exporters.ts).
  if (companions && companions.size > 0) song.uadeCompanionFiles = companions;
  delete song.uadeEditableFileData;
  delete song.uadeEditableFileName;
  // Subsongs are the engine's (it reports them on load, nativeSubsongs); the
  // UADE list would send the subsong switch to UADE's engine.
  delete (song as { uadeEditableSubsongs?: unknown }).uadeEditableSubsongs;
  for (const inst of song.instruments) {
    if (UADE_SYNTHS.has(inst.synthType)) {
      inst.synthType = 'Sampler';
      delete inst.uade;
    }
  }
  // A grid from UADE's scan is tagged 'UADE', and playback treats a 'UADE'
  // song as UADE's opaque player: it looks for the UADESynth and never starts
  // the song's engine - suffix-named Core Design / Anders 0land songs (the
  // ones whose grid UADE draws) were silent in the app, 2026-10-06. The grid
  // is an Amiga period grid like the native parsers' ('MOD').
  if (song.format === 'UADE') song.format = 'MOD';
  for (const p of song.patterns) {
    if (p.importMetadata?.sourceFormat === 'UADE') p.importMetadata.sourceFormat = 'MOD';
  }
  return song;
}

/**
 * `nativeParse` null: no native parser, the grid is UADE's scan.
 * `uadeFileName`: the name UADE's scan needs to pick the player (the Amiga
 * `<prefix>.<tune>` form, toUADEPrefixName); the native parser gets the file's
 * own name.
 */
export async function withEaglePlayer(
  formatId: string,
  ctx: FallbackContext,
  nativeParse: NativeParse | null,
  uadeFileName: string = ctx.originalFileName,
): Promise<TrackerSong> {
  let song: TrackerSong | null = null;
  let refusal: Error | null = null;
  try {
    song = nativeParse ? await nativeParse(ctx.buffer, ctx.originalFileName) : null;
  } catch (e) {
    refusal = e as Error;
    console.warn(`[withEaglePlayer] ${formatId} parser refused ${ctx.originalFileName}: ${refusal.message}`);
  }
  if (!song || isStubGrid(song)) {
    try {
      song = await callUADE({ ...ctx, originalFileName: uadeFileName });
    } catch (e) {
      // No UADE scan (headless, or UADE refused): an empty grid still plays.
      // The parser's reason names the cause (MIDI.Entity L0: no SMPL bank); UADE's only echoes it.
      if (!song) throw refusal ?? e;
      console.warn(`[withEaglePlayer] ${formatId}: no UADE grid for ${ctx.originalFileName}: ${(e as Error).message}`);
    }
  }
  return playOnEaglePlayer(song, formatId, ctx.buffer, ctx.originalFileName, ctx.companionFiles);
}
