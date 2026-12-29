/**
 * tingProjectSong.ts - the patterns and scenes of an EP-40 project as cells of our song: one pattern for each scene, in the order of
 * its song. The box counts 96 ticks to a quarter note, a row at speed 6 is 24 of them and a tracker tick is 4. What cannot be
 * held exactly is counted and stands in `told`; nothing is filled in. The bytes are read in up-rough-ting/core/ur_pack.c.
 * Proof of each field: thoughts/shared/research/ep40-project-format-2026-12-27.md
 */
import { MAX_PATTERN_LENGTH } from '@/constants/trackerConstants';
import { TING_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';
import { midiToNoteValue } from '@/lib/tracker/noteValue';
import type { TrackerCell } from '@typedefs';
import { TING_GROUP_PADS, tingFilePad, tingValue } from './upRoughTingKit';
import type { TingPackNote, TingPackProject } from './upRoughTingPacks';
import { UP_ROUGH_TING_FIRST_NOTE, type UpRoughTingConfig } from './upRoughTingParams';

export const TING_SONG_SPEED = 6;
const BOX_TICKS = 4, ROW = BOX_TICKS * TING_SONG_SPEED, BAR_ROWS = 16;
/** The key byte of a note that plays as recorded. */
const AS_RECORDED = 60;
const NOTE_OFF = 97, KEY = 1, LEGATO = 2, LOOP = 3;

export interface TingSongPattern { name: string; length: number; cells: { channel: number; row: number; cell: Partial<TrackerCell> }[] }
export interface TingSong { patterns: TingSongPattern[]; /** Indexes into `patterns`. */ order: number[]; channels: number; starts: number; notes: number; told: string[] }

/** `pad` as in the file, 0 to 47. A start loop has no velocity. */
type Played = Omit<TingPackNote, 'velocity'> & { velocity?: number };
interface Placed { note: Played; row: number; delay: number; /** Row of its note off; none: the pad does not hear it. */ off?: number }
interface Lane { pad: number; voice: number; notes: Placed[] }

const times = (n: number, one: string, more = `${one}s`): string => `${n} ${n === 1 ? one : more}`;

export function tingProjectSong(project: TingPackProject, config: UpRoughTingConfig, instrument: number, maxChannels: number): TingSong {
  const none: TingSong = { patterns: [], order: [], channels: 0, starts: 0, notes: 0, told: [] };
  const { patterns = [], scenes = [], song = [], scene: selected, starts = [] } = project;
  if (!patterns.length) return none;
  const count = { moved: 0, ends: 0, unheard: 0, rooted: 0, dropped: 0, short: 0 };
  const mode = (pad: number): number => tingValue(config, 'pad', tingFilePad(pad), 'playMode');

  const parts = scenes.map(({ number, patterns: named }) => ({
    number, used: named.flatMap((n, group) => patterns.filter((p) => p.group === group && p.number === n)),
  })).filter((s) => s.used.length);
  if (!parts.length) return { ...none, told: ['No scene that was read names a pattern, so the patterns are not written'] };
  const wanted = song.length ? song : selected ? [selected] : [];
  const places = wanted.map((n) => parts.findIndex((s) => s.number === n)), found = places.filter((i) => i >= 0);
  const order = found.length ? found : [0];

  const read = parts.map(({ number, used }, index) => {
    const bars = Math.max(...used.map((p) => p.bars)), rows = bars * BAR_ROWS;
    count.short += used.filter((p) => p.bars < bars).length;
    const notes: Played[] = used.flatMap((p) => p.notes.map((n) => ({ ...n, pad: p.group * TING_GROUP_PADS + n.pad })));
    if (index === order[0]) for (const pad of starts) if (!notes.some((n) => n.pad === pad && n.tick < ROW)) notes.push({ tick: 0, pad, key: AS_RECORDED, length: 0 });
    const lanes: Lane[] = [];
    for (const note of notes.sort((a, b) => a.pad - b.pad || a.tick - b.tick || a.key - b.key)) {
      const at = Math.min(Math.round(note.tick / BOX_TICKS), rows * TING_SONG_SPEED - 1), row = Math.floor(at / TING_SONG_SPEED);
      const plays = mode(note.pad), gated = plays === KEY || plays === LEGATO;
      const placed: Placed = { note, row, delay: at % TING_SONG_SPEED, off: gated ? Math.max(row + 1, Math.ceil((note.tick + note.length) / ROW)) : undefined };
      const own = lanes.filter((l) => l.pad === note.pad);
      // Legato glides from a note that is still held, so it stays in the channel; Key sounds both
      let lane = own.find(({ notes: before }) => { const last = before[before.length - 1]; return last.row < row && (plays !== KEY || (last.off ?? 0) <= row); });
      if (!lane) lanes.push(lane = { pad: note.pad, voice: own.length, notes: [] });
      lane.notes.push(placed);
    }
    return { number, rows, lanes };
  });

  // A pad keeps its channel through the song when they all fit; else each scene fills the channels from the left.
  const keyOf = (l: Lane): number => l.pad * 1000 + l.voice;
  const all = [...new Set(read.flatMap((s) => s.lanes.map(keyOf)))].sort((a, b) => a - b), fits = all.length <= maxChannels;
  const grids = read.map(() => new Map<string, Partial<TrackerCell>>());
  let channels = 0, written = 0, begun = 0;
  const ends: { scene: number; channel: number; off: number; end: number; next?: Placed }[] = [];
  read.forEach(({ lanes }, scene) => {
    [...lanes].sort((a, b) => keyOf(a) - keyOf(b)).forEach((lane, i) => {
      const channel = fits ? all.indexOf(keyOf(lane)) : i;
      if (channel >= maxChannels) { count.dropped += lane.notes.length; return; }
      channels = Math.max(channels, channel + 1);
      lane.notes.forEach(({ note, row, delay, off }, n) => {
        const key: [number, number] | null = note.key === AS_RECORDED ? null : [TING_FX.key, note.key];
        const [first, second] = delay ? [[0xe, 0xd0 | delay], key] : [key, null]; // the replayer obeys a delay in the first column only
        grids[scene].set(`${channel}:${row}`, {
          note: midiToNoteValue(UP_ROUGH_TING_FIRST_NOTE + tingFilePad(note.pad)), instrument,
          ...(note.velocity ? { volume: 0x10 + Math.max(1, Math.round(note.velocity * 64 / 127)) } : {}),
          ...(first ? { effTyp: first[0], eff: first[1] } : {}), ...(second ? { effTyp2: second[0], eff2: second[1] } : {}),
        });
        if (note.velocity) written++; else begun++;
        if ((row * TING_SONG_SPEED + delay) * BOX_TICKS !== note.tick) count.moved++;
        if (key && tingValue(config, 'pad', tingFilePad(note.pad), 'rootNote') !== AS_RECORDED) count.rooted++;
        if (off !== undefined) ends.push({ scene, channel, off, end: note.tick + note.length, next: lane.notes[n + 1] });
        else if (note.velocity) count.unheard++;
      });
    });
  });
  // The note offs last: they take only free cells. One behind the scene goes to row 0 of what plays next.
  for (const { scene, channel, off, end, next } of ends) {
    if (next && next.row <= off) { // the next note ends it; one that starts inside it is the glide of Legato
      if (next.note.tick > end) count.ends++;
      continue;
    }
    const { rows } = read[scene];
    if (off * ROW !== end || off > rows) count.ends++;
    if (off < rows) { grids[scene].set(`${channel}:${off}`, { note: NOTE_OFF }); continue; }
    const after = order.flatMap((s, i) => (s === scene ? [order[(i + 1) % order.length]] : []));
    for (const s of after.length ? after : [scene]) {
      const at = `${channel}:0`;
      if (!grids[s].has(at)) grids[s].set(at, { note: NOTE_OFF });
    }
  }

  const songPatterns: TingSongPattern[] = [], pieces = read.map(({ number, rows }, scene) => {
    const own: number[] = [];
    for (let from = 0; from < rows; from += MAX_PATTERN_LENGTH) {
      own.push(songPatterns.length);
      songPatterns.push({
        name: `${project.name} scene ${number}${rows > MAX_PATTERN_LENGTH ? ` part ${own.length}` : ''}`, length: Math.min(MAX_PATTERN_LENGTH, rows - from),
        cells: [...grids[scene]].map(([at, cell]) => { const [channel, row] = at.split(':').map(Number); return { channel, row: row - from, cell }; })
          .filter(({ row }) => row >= 0 && row < MAX_PATTERN_LENGTH),
      });
    }
    return own;
  });

  const unused = patterns.filter((p) => !parts.some((s) => s.used.includes(p))).length;
  const loops = patterns.some((p) => p.notes.some((n) => mode(p.group * TING_GROUP_PADS + n.pad) === LOOP));
  const told = [
    `${times(parts.length, 'scene')} as patterns with ${times(written, 'note')}`,
    ...(written ? ['velocity in the 64 steps of the volume column'] : []),
    ...(count.moved ? [`${times(count.moved, 'note')} moved to the nearest tick, at most 2 of the 96 ticks of a beat`] : []),
    ...(count.ends ? [`${times(count.ends, 'note end')} moved to a row`] : []),
    ...(count.unheard ? [`length of ${times(count.unheard, 'note')} on ${loops ? 'Oneshot and Loop' : 'Oneshot'} pads not written`] : []),
    ...(count.rooted ? [`${times(count.rooted, 'note')} with a key of their own played against the root note of our pad, not confirmed on the box`] : []),
    ...(count.dropped ? [`${times(count.dropped, 'note')} left out: no free channel`] : []),
    ...(count.short ? [`${times(count.short, 'pattern')} shorter than the scene written once, a repeat is not confirmed`] : []),
    ...(unused ? [`${times(unused, 'pattern')} in no scene that was read, left out`] : []),
    ...(found.length < wanted.length ? [`${times(wanted.length - found.length, 'song position')} left out: the scene is empty or was not read`] : []),
    ...(found.length ? [] : ['no song and no selected scene that can be used: the song plays the first scene']),
    'tempo not read',
  ];
  return { patterns: songPatterns, order: order.flatMap((s) => pieces[s]), channels, starts: begun, notes: written, told };
}
