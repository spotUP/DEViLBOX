import type { MaxTraxScore, MaxTraxEvent } from '@/lib/import/formats/maxtrax/maxtraxFormat';
import type { GridColumn, GridNoteCell, GridEffectCell, MaxTraxGrid } from './maxtraxGrid.types';

export type { GridColumn, GridNoteCell, GridEffectCell, MaxTraxGrid } from './maxtraxGrid.types';

const NOTE_MAX = 0x7f;
const CMD_END = 0xff;
const channelOf = (command: number, data: number): number | 'global' => {
  if (command <= NOTE_MAX) return data & 0x0f;         // note: channel in data lo-nibble
  if (command >= 0xb0 && command < 0xf0) return data & 0x0f; // CC/prog/bend carry channel in data
  return 'global';                                     // tempo(0x80)/special(0xA0)/end(0xFF)
};

/** Accumulate startTime deltas into an absolute tick per event (max.asm:1343-1348). */
function absoluteTicks(score: MaxTraxScore): number[] {
  const t = new Array<number>(score.events.length);
  let cur = 0;
  for (let i = 0; i < score.events.length; i++) { cur += score.events[i].startTime; t[i] = cur; }
  return t;
}

export function deriveGrid(score: MaxTraxScore, ticksPerRow: number): MaxTraxGrid {
  const TPR = Math.max(1, ticksPerRow);
  const abs = absoluteTicks(score);

  // Greedy voice allocation: per channel, a list of columns each tracking the
  // absolute tick at which its current note ends. A note reuses the lowest column
  // whose previous note has ended (endTick <= this note's start).
  const columns: GridColumn[] = [];
  const colEnd: number[] = [];                 // parallel to columns: end tick of the last note placed
  const colByChannel = new Map<number, number[]>(); // channel -> column indices, in voice order
  const noteCells: GridNoteCell[] = [];
  const effectCells: GridEffectCell[] = [];
  let maxRow = 0;

  for (let i = 0; i < score.events.length; i++) {
    const ev = score.events[i];
    if (ev.command === CMD_END) { effectCells.push({ eventIndex: i, channel: 'global', row: Math.floor(abs[i]/TPR), offset: abs[i]%TPR, command: ev.command, data: ev.data, stopTime: ev.stopTime }); maxRow = Math.max(maxRow, Math.floor(abs[i]/TPR)); continue; }
    const ch = channelOf(ev.command, ev.data);

    if (ev.command <= NOTE_MAX) {
      const channel = ch as number;
      const start = abs[i];
      const end = start + ev.stopTime;
      let cols = colByChannel.get(channel);
      if (!cols) { cols = []; colByChannel.set(channel, cols); }
      let colIdx = cols.find((c) => colEnd[c] <= start);
      if (colIdx === undefined) {
        colIdx = columns.length;
        columns.push({ channel, voice: cols.length });
        colEnd.push(-1);
        cols.push(colIdx);
      }
      colEnd[colIdx] = end;
      const velocity = (ev.data >> 4) & 0x0f;
      const onRow = Math.floor(start / TPR), offRow = Math.floor(end / TPR);
      noteCells.push({ kind: 'noteOn',  eventIndex: i, column: colIdx, row: onRow,  offset: start % TPR, pitch: ev.command, velocity, channel, duration: ev.stopTime });
      noteCells.push({ kind: 'noteOff', eventIndex: i, column: colIdx, row: offRow, offset: end % TPR,   pitch: ev.command, velocity, channel, duration: ev.stopTime });
      maxRow = Math.max(maxRow, offRow);
    } else {
      const row = Math.floor(abs[i] / TPR);
      effectCells.push({ eventIndex: i, channel: ch, row, offset: abs[i] % TPR, command: ev.command, data: ev.data, stopTime: ev.stopTime });
      maxRow = Math.max(maxRow, row);
    }
  }

  // Paula has 4 voices: a score with fewer columns (the New Song blank, before and after typing) is padded with
  // the lowest unused MIDI channels, so the empty voices stay put whatever has been typed.
  for (let ch = 0; columns.length < 4 && ch <= 0x0f; ch++) if (!colByChannel.has(ch)) columns.push({ channel: ch, voice: 0 });

  // Sort columns for stable display: by channel, then voice.
  const order = columns.map((_, i) => i).sort((a, b) => columns[a].channel - columns[b].channel || columns[a].voice - columns[b].voice);
  const remap = new Map(order.map((oldIdx, newIdx) => [oldIdx, newIdx]));
  const sortedColumns = order.map((i) => columns[i]);
  for (const c of noteCells) c.column = remap.get(c.column)!;

  return { ticksPerRow: TPR, rowCount: maxRow + 1, columns: sortedColumns, noteCells, effectCells };
}

/**
 * What each cell of the grid shows, keyed `column:row`: the first note-on of the row (the one typeNoteAt edits), or a
 * note-off when no note starts there. A note that ends on the row where the next one starts does not hide it.
 */
export function shownNoteCells(noteCells: readonly GridNoteCell[]): Map<string, GridNoteCell> {
  const shown = new Map<string, GridNoteCell>();
  for (const c of noteCells) {
    const key = `${c.column}:${c.row}`;
    const there = shown.get(key);
    if (!there || (there.kind === 'noteOff' && c.kind === 'noteOn')) shown.set(key, c);
  }
  return shown;
}

// ---------------------------------------------------------------------------
// Edit ops — all pure: take a MaxTraxScore, return a NEW MaxTraxScore, never mutate input.
// ---------------------------------------------------------------------------

const clampU16 = (n: number) => Math.max(0, Math.min(0xffff, Math.round(n)));
const cloneEvents = (score: MaxTraxScore): MaxTraxEvent[] => score.events.map((e) => ({ ...e }));

/** Exported helper: accumulate startTime deltas into absolute ticks. */
export function absoluteTicksOf(score: MaxTraxScore): number[] {
  const t = new Array<number>(score.events.length);
  let cur = 0;
  for (let i = 0; i < score.events.length; i++) { cur += score.events[i].startTime; t[i] = cur; }
  return t;
}

export function setNoteField(score: MaxTraxScore, eventIndex: number, patch: { pitch?: number; velocity?: number; channel?: number }): MaxTraxScore {
  const events = cloneEvents(score);
  const e = events[eventIndex];
  if (patch.pitch !== undefined) e.command = patch.pitch & 0x7f;
  const vel = patch.velocity ?? ((e.data >> 4) & 0x0f);
  const ch = patch.channel ?? (e.data & 0x0f);
  e.data = ((vel & 0x0f) << 4) | (ch & 0x0f);
  return { events };
}

export function setNoteDuration(score: MaxTraxScore, eventIndex: number, durationTicks: number): MaxTraxScore {
  const events = cloneEvents(score);
  events[eventIndex].stopTime = Math.max(1, clampU16(durationTicks));
  return { events };
}

export function setEffectField(score: MaxTraxScore, eventIndex: number, patch: { data?: number; stopTime?: number }): MaxTraxScore {
  const events = cloneEvents(score);
  const e = events[eventIndex];
  if (patch.data !== undefined) e.data = patch.data & 0xff;
  if (patch.stopTime !== undefined) e.stopTime = clampU16(patch.stopTime);
  return { events };
}

/**
 * Move one event to newAbsTick. Since startTime is a delta, changing event i's
 * delta shifts every later event; to keep all OTHER absolute ticks fixed we also
 * adjust event i+1's delta by the opposite amount. Deltas are clamped to [0, 0xffff];
 * the moved event cannot precede the previous event.
 */
export function moveNote(score: MaxTraxScore, eventIndex: number, newAbsTick: number): MaxTraxScore {
  const abs = absoluteTicksOf(score);
  const events = cloneEvents(score);
  const prevAbs = eventIndex > 0 ? abs[eventIndex - 1] : 0;
  const target = Math.max(prevAbs, newAbsTick); // cannot precede the previous event
  const delta = target - abs[eventIndex];
  events[eventIndex].startTime = clampU16(events[eventIndex].startTime + delta);
  if (eventIndex + 1 < events.length) {
    events[eventIndex + 1].startTime = clampU16(events[eventIndex + 1].startTime - delta);
  }
  return { events };
}

/**
 * Insert a new note event at newAbsTick. startTime is a delta, so the new event takes the gap to its predecessor
 * and the event after it gives up the same amount: every other absolute tick stays where it was. The new event goes
 * after every event at or before newAbsTick but never after the end marker (an end marker at or before the tick
 * pulls the new note in front of it).
 */
export function insertNote(
  score: MaxTraxScore,
  note: { absTick: number; pitch: number; velocity: number; channel: number; duration: number },
): MaxTraxScore {
  const abs = absoluteTicksOf(score);
  const events = cloneEvents(score);
  let at = 0;
  while (at < events.length && abs[at] <= note.absTick && events[at].command !== CMD_END) at++;
  const prevAbs = at > 0 ? abs[at - 1] : 0;
  const delta = clampU16(Math.max(prevAbs, note.absTick) - prevAbs);
  const created: MaxTraxEvent = {
    command: note.pitch & NOTE_MAX,
    data: ((note.velocity & 0x0f) << 4) | (note.channel & 0x0f),
    startTime: delta,
    stopTime: Math.max(1, clampU16(note.duration)),
  };
  if (at < events.length) events[at].startTime = clampU16(events[at].startTime - delta);
  events.splice(at, 0, created);
  return { events };
}

/** Velocity a keyboard-entered note starts with (the format's maximum, 4 bits). */
export const TYPED_NOTE_VELOCITY = 0x0f;

/**
 * Type a note at a grid cell: on an existing note-on the pitch changes (the same setNoteField the field editor
 * uses), on an empty cell a note of one row length is inserted in that column's channel. Returns the new score, or
 * null when the cell is not a place a note can go (inside a note-off marker, or no MIDI channel left).
 */
export function typeNoteAt(score: MaxTraxScore, grid: MaxTraxGrid, columnIndex: number, row: number, pitch: number): MaxTraxScore | null {
  // A column past the derived ones (a blank score has none) takes the next unused MIDI channel, so typing can start a voice.
  const nextChannel = Math.max(-1, ...grid.columns.map((c) => c.channel)) + 1 + (columnIndex - grid.columns.length);
  const column = grid.columns[columnIndex] ?? (columnIndex >= 0 && nextChannel <= 0x0f ? { channel: nextChannel, voice: 0 } : null);
  if (!column) return null;
  const cells = grid.noteCells.filter((c) => c.column === columnIndex && c.row === row);
  const on = cells.find((c) => c.kind === 'noteOn');
  if (on) return setNoteField(score, on.eventIndex, { pitch });
  if (cells.length > 0) return null;
  return insertNote(score, { absTick: row * grid.ticksPerRow, pitch, velocity: TYPED_NOTE_VELOCITY, channel: column.channel, duration: grid.ticksPerRow });
}

const CMD_PROGRAM = 0xc0;

/** The patch each event's channel has when the event plays: a program change (0xC0, patch in stopTime's low byte,
 * max.asm:1476-1487) sets it for its channel from that event on; channel n starts on patch n (InitMusic, max.asm:461-465). */
export function patchAtEvents(score: MaxTraxScore): number[] {
  const channelPatch = Array.from({ length: 16 }, (_, ch) => ch);
  return score.events.map((ev) => {
    const ch = ev.data & 0x0f;
    if (ev.command === CMD_PROGRAM) channelPatch[ch] = ev.stopTime & 0xff;
    return channelPatch[ch];
  });
}

/**
 * Make the note at eventIndex play `patch`: a program change goes in front of it at the same tick, and when a later
 * note on that channel played the old patch, a program change back to it goes in front of that note, so no other
 * note changes sound.
 */
export function setNotePatch(score: MaxTraxScore, eventIndex: number, patch: number): MaxTraxScore {
  const before = patchAtEvents(score);
  const old = before[eventIndex];
  if (old === patch) return score;
  const ch = score.events[eventIndex].data & 0x0f;
  const nextNote = score.events.findIndex((e, i) => i > eventIndex && e.command <= NOTE_MAX && (e.data & 0x0f) === ch);
  const progAt = (events: MaxTraxEvent[], at: number, p: number) => {
    events.splice(at, 0, { command: CMD_PROGRAM, data: ch, startTime: events[at].startTime, stopTime: p & 0xff });
    events[at + 1].startTime = 0;
  };
  const events = cloneEvents(score);
  if (nextNote >= 0 && before[nextNote] === old) progAt(events, nextNote, old);
  progAt(events, eventIndex, patch);
  return { events };
}
