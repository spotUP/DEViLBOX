/**
 * The played rows of a song that is edited while it plays, for a player whose rows have lengths of their own (AProSys).
 * An edit moves every later row, so the rows already played keep their ticks and the new lengths start after the row
 * that is playing: the player read that row's length when it began.
 * shortcut: the row playing is the one last reported, so an edit written within an audio block of a row change can
 * count one row wrong; report the tick of the write when that shows.
 */
import { playedRowIndex, type GridPosition, type PlayedRows } from '@/lib/tracker/tickGridPosition';
import { songRowTicks, songTickGrid, type TickGridSong } from './tickGridFollow';

const NO_ROWS: PlayedRows = { songPos: [], row: [], tick: [], endTick: 0, loopIndex: -1 };

export class PlayedRowsClock {
  private song: TickGridSong;
  private rows: PlayedRows;
  private last = 0;
  /** The layout the playing step began with (its track positions stay for the step), and the tick the step ends. */
  private step: { layout: TickGridSong['uadePatternLayout']; until: number } | null = null;

  constructor(song: TickGridSong) {
    this.song = song;
    this.rows = songTickGrid(song).played ?? NO_ROWS;
  }

  /** The grid row at a tick counted from row 0. A count that goes back is a song started again. */
  at(tick: number): GridPosition {
    if (tick < this.last) {
      this.rows = songTickGrid(this.song).played ?? NO_ROWS;
      this.step = null;
    }
    this.last = tick;
    const { index } = playedRowIndex(tick, this.rows);
    return index < 0 ? { songPos: 0, row: 0 } : { songPos: this.rows.songPos[index]!, row: this.rows.row[index]! };
  }

  /** The song was edited: rows after the playing one get their new lengths. */
  change(song: TickGridSong): void {
    const before = this.song;
    this.song = song;
    const old = this.rows;
    const { index, start } = playedRowIndex(this.last, old);
    if (index < 0 || (this.last >= old.endTick && old.loopIndex < 0)) return; // the player holds its last row
    if (!this.step || this.last >= this.step.until) this.step = { layout: before.uadePatternLayout, until: 0 };
    const playing = { songPos: old.songPos[index]!, row: old.row[index]!, ticks: (old.tick[index + 1] ?? old.endTick) - old.tick[index]! };
    const now = songRowTicks(song, playing, this.step.layout);
    const later = songRowTicks(song);
    if (!now || !later) return;
    const out: PlayedRows = { songPos: [], row: [], tick: [], endTick: start, loopIndex: -1 };
    const add = (songPos: number, lengths: readonly number[], from = 0) => {
      for (let row = from; row < lengths.length; row++) {
        out.songPos.push(songPos);
        out.row.push(row);
        out.tick.push(out.endTick);
        out.endTick += lengths[row]!;
      }
    };
    add(playing.songPos, now[playing.songPos]!, playing.row);
    this.step.until = out.endTick;
    for (let p = playing.songPos + 1; p < later.length; p++) add(p, later[p]!);
    const loopFrom = song.restartPosition ?? 0;
    if (loopFrom >= 0 && loopFrom < later.length) {
      out.loopIndex = out.tick.length;
      for (let p = loopFrom; p < later.length; p++) add(p, later[p]!);
    }
    this.rows = out;
  }
}
