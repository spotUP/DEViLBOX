/**
 * The rows cpsycle plays of a Psycle song, in play order, with the time of each: the sequencer's own rules
 * (cpsycle-wasm/cpsycle-lib/audio/src/sequencer.c, execute_global_commands), shared by orderWalk and timeToPosition.
 *
 * FF nn tempo, FE 0n lines per beat, FE Dn / FE Fn row delay, FE Bn loop (one loop for the whole song, it crosses
 * patterns), F3 nn jump to an order, F2 nn break to a line of the next order. A tweak or MIDI row (its note byte is
 * shown in the second effect column) holds a parameter value, never a command.
 *
 * The sequencer takes a jump, and ends a row delay, on its own newline clock, not at the end of the row: a newline comes
 * every 1 / (lines per beat in force) beats, counted from the last jump. FE 0n makes that a different distance than a row,
 * so after FE 03 in a song of 8 lines a jump waits up to 2.7 rows. A tempo command moves the clock against the rows by the
 * part of the audio block it was read in, so after a slower tempo the newline falls just behind the row and a jump cuts it.
 * Extra ticks per beat of the song slow every tempo by one share (tickShare) and set the newlines that much further apart.
 *
 * shortcut: that part of a block is taken as half a block; when several tempo changes cancel out, a later jump may be one
 * row off. Follow the blocks frame by frame if that ever shows.
 * shortcut: sequence track 1 only (the grid shows no other), and FE commands that add ticks to a beat are left out.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { ImportMetadata } from '@/types/tracker';
import { psycleTransportTempo } from '@/lib/import/formats/CpsycleParser';

export type PsycleWalkSong = Pick<TrackerSong, 'patterns' | 'songPositions' | 'songLength' | 'initialSpeed' | 'initialBPM'>;

export interface PsycleRow {
  pos: number;
  row: number;
  /** The tempo in force on the row, as the transport shows it. */
  speed: number;
  bpm: number;
  /** How many rows of that tempo it lasts (row delay, a jump that cuts it). */
  stretch: number;
  seconds: number;
  /** FF / FE 0n commands on the row. */
  tempoCommands: number;
}

/** Half of the 128 frames the worklet renders at a time, and the frame a newline comes early (player.c psy_audio_player_work). */
const HALF_BLOCK_SECONDS = 64 / 44100;
const NEWLINE_EARLY_SECONDS = 1.5 / 44100;

export function isPsycleSong(song: Pick<TrackerSong, 'patterns'>): boolean {
  return song.patterns[0]?.importMetadata?.sourceFormat === 'Psycle';
}

/** Yields each played row; returns where the song goes back to a row already played, undefined when it ends. */
export function* psycleRows(song: PsycleWalkSong, startPos = 0): Generator<PsycleRow, { pos: number; row: number } | undefined> {
  const length = Math.min(song.songLength || song.songPositions.length, song.songPositions.length);
  // Psycle counts in song offsets: one line number through all orders, so a loop or a break may cross a pattern.
  const orderLine: number[] = [];
  const place: Array<{ pos: number; row: number }> = [];
  for (let pos = 0; pos < length; pos++) {
    orderLine.push(place.length);
    const rows = song.patterns[song.songPositions[pos]]?.length ?? 0;
    for (let row = 0; row < rows; row++) place.push({ pos, row });
  }

  // A project saved before the importer kept the start tempo: the transport's own, exact while 24 / lines is whole.
  const start: NonNullable<ImportMetadata['psycleTempo']> = song.patterns[0]?.importMetadata?.psycleTempo ?? { bpm: song.initialBPM, linesPerBeat: 24 / song.initialSpeed };
  let { bpm, linesPerBeat } = start;
  const tickShare = start.tickShare ?? 1;
  const newlineRows = () => start.linesPerBeat / (linesPerBeat * tickShare);
  const loop = { active: false, count: 0, line: 0 };
  /** While a loop command plays its lines again: the line of that command. */
  let loopEnd = -1;
  const visited = new Set<number>();
  /** Lines played inside a loop with the loop's own state: the same again means the loop never ends. */
  const looped = new Set<string>();

  // taken at the next newline; the last one before it counts
  let jump: { to: number; byLoop: boolean } | undefined;
  /** The share of the speed a row delay leaves, until the next newline. */
  let delay = 1;
  let line = orderLine[startPos] ?? place.length;
  let newline = line + newlineRows();

  while (line < place.length) {
    if (line > loopEnd) loopEnd = -1;
    if (loopEnd < 0 && visited.has(line)) return place[line];
    visited.add(line);
    if (loopEnd >= 0) {
      const state = [line, loop.active, loop.count, loop.line, jump?.to, bpm, linesPerBeat].join();
      if (looped.has(state)) return place[line];
      looped.add(state);
    }
    const { pos, row } = place[line];
    let tempoCommands = 0;
    const rowsPerSecond = () => (bpm * linesPerBeat * delay) / 60;
    const before = rowsPerSecond();

    for (const channel of song.patterns[song.songPositions[pos]].channels) {
      const cell = channel.rows[row];
      if (!cell || cell.effTyp2) continue;
      const v = cell.eff ?? 0;
      const n = v & 0x0f;
      if (cell.effTyp === 0xff) { bpm = v * tickShare; tempoCommands++; }
      else if (cell.effTyp === 0xf3) { if (orderLine[v] !== undefined) jump = { to: orderLine[v], byLoop: false }; }
      else if (cell.effTyp === 0xf2) { if (pos + 1 < length) jump = { to: orderLine[pos + 1] + v, byLoop: false }; }
      else if (cell.effTyp !== 0xfe) continue;
      else if ((v & 0xf0) === 0xd0) delay = 1 / (n || 1);
      else if ((v & 0xf0) === 0xf0) delay = (30 - n) / 30;
      else if ((v & 0xf0) === 0xb0) {
        if (!loop.active) {
          loop.count = n;
          if (n > 0) { loop.active = true; jump = { to: loop.line, byLoop: true }; }
          else loop.line = line;
        } else if (loop.count > 0 && line !== loop.line) {
          if (--loop.count > 0) jump = { to: loop.line, byLoop: true };
          else { loop.active = false; loop.line = line + 1; }
        } else if (loop.count === 0) { loop.active = false; loop.line = line; }
      } else if (v > 0 && v < 0x10) { linesPerBeat = v; tempoCommands++; }
    }
    if (!(bpm > 0)) return undefined; // FF 00: the sequencer stands still

    // Play to the next row, or to the newline that takes the jump.
    newline += HALF_BLOCK_SECONDS * (before - rowsPerSecond());
    let at = line;
    let seconds = 0;
    let jumped: typeof jump;
    while (!jumped && newline <= line + 1 + NEWLINE_EARLY_SECONDS * rowsPerSecond()) {
      const to = Math.max(at, Math.min(newline, line + 1));
      seconds += (to - at) / rowsPerSecond();
      at = to;
      delay = 1;
      jumped = jump;
      jump = undefined;
      newline = (jumped?.to ?? newline) + newlineRows();
    }
    if (!jumped) seconds += (line + 1 - at) / rowsPerSecond();
    yield { pos, row, ...psycleTransportTempo(bpm, linesPerBeat), stretch: (seconds * bpm * linesPerBeat) / 60, seconds, tempoCommands };

    if (jumped?.byLoop) loopEnd = line;
    else if (jumped && jumped.to <= line) loopEnd = -1;
    line = jumped?.to ?? line + 1;
  }
  return undefined;
}
