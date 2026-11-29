/**
 * Where in the grid a song is, from the player's own tick count.
 *
 * An engine that runs a format's real player (UADE, the eagleplayer runner)
 * knows how many player ticks it has run, not which grid row that is: the
 * grid is a view a parser or UADE's scan drew, `speed` ticks per row
 * (song.initialSpeed), patterns in song order. One mapping for every such
 * engine, so the grid follows what comes out of the speakers.
 */

export interface TickGrid {
  /** Player ticks per grid row (song.initialSpeed). */
  speed: number;
  /** Pattern index per order position (song.songPositions). */
  songPositions: readonly number[];
  /** Rows per pattern, by pattern index. */
  patternLengths: readonly number[];
  /**
   * Past the last order position: undefined holds the last row (UADE's
   * scan grid ends where its scan ended); a position number goes on from
   * there, as the player loops its song (song.restartPosition).
   */
  loopFrom?: number;
  /**
   * Rows of the loop a UADE scan stopped on (song.uadeLoopRows): the engine
   * plays on past the scanned grid, repeating its last loopRows rows.
   */
  loopRows?: number;
  /** The tick count at which row 0 plays (default 0). */
  firstTick?: number;
  /**
   * Ticks of one pass, when the player restarts its song after exactly that
   * many: the count wraps on it (and rows past the pass hold its last row),
   * so a pass that is not a whole number of rows does not drift.
   */
  passTicks?: number;
}

export interface GridPosition { songPos: number; row: number }

export function tickGridPosition(ticks: number, grid: TickGrid): GridPosition {
  const order = grid.songPositions;
  if (order.length === 0 || !Number.isFinite(ticks)) return { songPos: 0, row: 0 };
  const lenAt = (pos: number) => Math.max(1, grid.patternLengths[order[pos]] ?? 64);
  let t = Math.max(0, ticks - (grid.firstTick ?? 0));
  if (grid.passTicks && grid.passTicks > 0) t %= grid.passTicks;
  let remaining = Math.floor(t / Math.max(1, grid.speed || 1));
  const loopRows = grid.loopRows ?? 0;
  if (loopRows > 0) {
    let total = 0;
    for (let pos = 0; pos < order.length; pos++) total += lenAt(pos);
    if (loopRows <= total && remaining >= total) remaining = total - loopRows + (remaining - total) % loopRows;
  }
  for (let pos = 0; pos < order.length; pos++) {
    const len = lenAt(pos);
    if (remaining < len) return { songPos: pos, row: remaining };
    remaining -= len;
  }
  const last = order.length - 1;
  const loopFrom = grid.loopFrom;
  if (loopFrom === undefined || loopFrom < 0 || loopFrom > last) {
    return { songPos: last, row: lenAt(last) - 1 };
  }
  let passRows = 0;
  for (let pos = loopFrom; pos <= last; pos++) passRows += lenAt(pos);
  remaining %= passRows;
  for (let pos = loopFrom; pos <= last; pos++) {
    const len = lenAt(pos);
    if (remaining < len) return { songPos: pos, row: remaining };
    remaining -= len;
  }
  return { songPos: last, row: lenAt(last) - 1 };
}

/**
 * Where in the grid a song is, from the count of player interrupts UADE has
 * run (uade_wasm_get_player_tick_count): tick 1 is the player's first
 * interrupt, which plays row 0, so row r of the song sounds on tick
 * 1 + r * speed. For grids a parser decoded from the module (rows of `speed`
 * player ticks from the first interrupt); 0 ticks = nothing has run yet.
 */
export function playerTickGridPosition(playerTicks: number, grid: TickGrid): GridPosition {
  return tickGridPosition(Math.max(0, playerTicks - 1), grid);
}

/**
 * The tick at which grid row (`songPos`, `row`) starts: the inverse of
 * tickGridPosition for a row inside the song's first pass. An engine that
 * can only run forward from its first tick seeks a row by running to it.
 */
export function gridRowStartTick(grid: TickGrid, songPos: number, row: number): number {
  const order = grid.songPositions;
  const lenAt = (pos: number) => Math.max(1, grid.patternLengths[order[pos]] ?? 64);
  const last = Math.max(0, order.length - 1);
  const pos = Math.max(0, Math.min(songPos, last));
  let rows = 0;
  for (let p = 0; p < pos; p++) rows += lenAt(p);
  rows += Math.max(0, Math.min(row, lenAt(pos) - 1));
  return (grid.firstTick ?? 0) + rows * Math.max(1, grid.speed || 1);
}
