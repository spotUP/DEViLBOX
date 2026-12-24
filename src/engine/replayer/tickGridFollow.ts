/**
 * Grid follow for engines that run a format's own player (EaglePlayer, nuade): the player reports where it is - a tick
 * count, or an order and row - and the song's grid is a view a parser drew. One place turns the report into the
 * `{ songPos, row }` the tracker follows, so no engine carries its own copy of the mapping.
 */
import { tickGridPosition, gridRowSpan, type TickGrid, type GridPosition, type PlayedRows } from '@/lib/tracker/tickGridPosition';
import { playedRowsOf } from '@/lib/tracker/orderWalk';
import { patchModuleByLayout } from '@/lib/export/layoutPatch';
import { decodeActionamicsModule } from '@/lib/import/formats/ActionamicsModule';
import type { RowTarget } from '@engine/rowPreview/rowTarget';
import type { PlayingRow } from '@engine/uade/UADEPatternEncoder';
import type { TrackerSong } from '@engine/TrackerReplayer';

/** What a position listener gets: the grid row, plus the player tick it came from (0 when the player reported rows). */
export interface GridFollowPosition extends GridPosition { ticks: number }

export type TickGridSong = Pick<TrackerSong, 'initialSpeed' | 'songPositions' | 'patterns' | 'restartPosition'>
  & Partial<Pick<TrackerSong, 'format' | 'songLength' | 'initialBPM' | 'instruments' | 'uadePatternLayout' | 'uadeVariableLayout' | 'uadePlayerFirstTick' | 'uadeEditableFileData' | 'nuadeFileData' | 'actionamicsFileData'>>;

/** The played rows of a song whose layout carries each row's own length. */
function timedRows(rowTicks: readonly (readonly number[])[], loopFrom: number): PlayedRows {
  const out: PlayedRows = { songPos: [], row: [], tick: [], endTick: 0, loopIndex: -1 };
  rowTicks.forEach((rows, pos) => {
    if (pos === loopFrom) out.loopIndex = out.tick.length;
    rows.forEach((ticks, row) => {
      out.songPos.push(pos);
      out.row.push(row);
      out.tick.push(out.endTick);
      out.endTick += ticks;
    });
  });
  return out;
}

/**
 * Actionamics numbers the positions of the whole file; the grid holds sub-song 0 from its start position on
 * (walkActionamicsSong). Every other grid starts at the player's order 0.
 */
function firstOrderOf(song: TickGridSong): number | undefined {
  const bytes = (song.format as string) === 'AST' ? song.nuadeFileData ?? song.actionamicsFileData : undefined;
  return bytes && decodeActionamicsModule(new Uint8Array(bytes))?.songs[0]?.start;
}

/** The row lengths of the song as it is now: a layout that can read them from an edited module gets the edited grid. */
export function songRowTicks(song: TickGridSong, playing?: PlayingRow, layout = song.uadePatternLayout): readonly (readonly number[])[] | undefined {
  const module = song.uadeEditableFileData ?? song.nuadeFileData;
  if (!layout?.rowTicksOf || !song.uadePatternLayout || !module) return layout?.rowTicks ?? song.uadeVariableLayout?.rowTicks;
  return layout.rowTicksOf(patchModuleByLayout(module, song.uadePatternLayout, song.patterns).bytes, playing);
}

/** The grid geometry a player tick count maps onto: the song as loaded (speed ticks per row, patterns in order). */
export function songTickGrid(song: TickGridSong, measured?: { firstTick?: number; passTicks?: number }): TickGrid {
  const rowTicks = songRowTicks(song);
  // A MusicMaker row is two player ticks; its initialSpeed only makes the row's length a legal BPM (tempoForRowMs).
  const speed = song.format === 'MusicMaker' ? 2 : song.initialSpeed;
  return {
    // The player counts from its first tick; the ticks it runs before it reads row 0 are not the grid's.
    firstTick: song.uadePlayerFirstTick,
    firstOrder: firstOrderOf(song),
    // Where the parser measured it: the tick of row 0 and the pass length.
    ...measured,
    speed: speed || 6,
    songPositions: song.songPositions,
    patternLengths: song.patterns.map((p) => p.length),
    // The player loops its song; the grid goes round with it.
    loopFrom: song.restartPosition ?? 0,
    // Fxx / Dxx / Bxx in the grid move the played rows off speed-ticks-per-row (Fred Gray: a row per step, Fxx where
    // a step is 9 ticks, not 8), so the follow and the seek read the walked rows.
    played: rowTicks ? timedRows(rowTicks, song.restartPosition ?? 0) : playedRowsOf({
      format: song.format ?? 'MOD',
      patterns: song.patterns,
      songPositions: song.songPositions,
      songLength: song.songLength ?? song.songPositions.length,
      initialSpeed: speed,
      initialBPM: song.initialBPM ?? 125,
      uadePatternLayout: song.uadePatternLayout, // the format's own flow rules (flowRules)
    }, {
      // Audio Sculpture's E starts a macro, not ProTracker's extended set (ASREPLAY.S mt_com2).
      noExtended: song.instruments?.some((i) => i.startrekkerAM?.variant === 'audioSculpture'),
      loopFrom: song.restartPosition ?? 0,
    }) ?? undefined,
  };
}

export class GridFollow {
  private grid: TickGrid | null = null;
  private readonly callbacks = new Set<(p: GridFollowPosition) => void>();

  setGrid(grid: TickGrid | null): void { this.grid = grid; }
  get hasGrid(): boolean { return this.grid !== null; }
  /**
   * The inverse of the follow: grid row (`songPos`, `row`) as the player reports it. 'orderRow' players report the
   * grid's own order and row; 'tick' players report a tick count, the row is `speed` ticks of it.
   */
  targetOf(songPos: number, row: number, followBy: 'orderRow' | 'tick'): RowTarget {
    if (followBy === 'orderRow' || !this.grid) return { kind: 'orderRow', order: songPos + (this.grid?.firstOrder ?? 0), row };
    return { kind: 'ticks', ...gridRowSpan(this.grid, songPos, row) };
  }

  get listenerCount(): number { return this.callbacks.size; }

  onPosition(cb: (p: GridFollowPosition) => void): () => void {
    this.callbacks.add(cb);
    return () => this.callbacks.delete(cb);
  }

  /** The player ran `ticks` ticks: the grid row they map to. No grid or no listener: nothing happens. */
  followTicks(ticks: number): void {
    if (!this.grid || this.callbacks.size === 0) return;
    const at = { ...tickGridPosition(ticks, this.grid), ticks };
    for (const cb of this.callbacks) cb(at);
  }

  /**
   * The player reported its order position and row: they are the grid's, clamped to it (a position past the grid
   * holds its last row, like tickGridPosition does).
   */
  followOrderRow(order: number, row: number): void {
    if (!this.grid || this.callbacks.size === 0) return;
    const { songPositions, patternLengths, firstOrder = 0 } = this.grid;
    if (songPositions.length === 0) return;
    const songPos = Math.min(Math.max(0, order - firstOrder), songPositions.length - 1);
    const len = Math.max(1, patternLengths[songPositions[songPos]!] ?? 64);
    const at = { songPos, row: Math.min(Math.max(0, row), len - 1), ticks: 0 };
    for (const cb of this.callbacks) cb(at);
  }
}
