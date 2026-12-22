/**
 * Clip launcher (GF-8): which cell each channel plays on a launcher row.
 *
 * A clip is one channel of an existing pattern: it refers to the pattern by index and copies nothing.
 * A scene is a row of clips, one slot per channel. This file is data only: the song's own scheduler
 * (TrackerReplayer.processRowForSynths) asks it for the row's cells and voices them as it voices
 * the song's.
 */
import type { TrackerCell } from '@typedefs/tracker';

export const ROWS_PER_BEAT = 4;
export const ROWS_PER_BAR = 16;
/** A fade runs this long, then the column stops. */
export const FADE_ROWS = 4 * ROWS_PER_BAR;

/** `bars` absent: the clip loops at the pattern's own length. */
export interface LauncherClip { pattern: number; bars?: number }
export interface LauncherScene { name: string; clips: (LauncherClip | null)[] }
export type LaunchQuantise = 'bar' | 'beat' | 'clip' | 'now';
export const LAUNCH_QUANTISES: readonly LaunchQuantise[] = ['bar', 'beat', 'clip', 'now'];
export type ColumnAction = 'stutter' | 'roll' | 'fade' | 'kill';

/** Per channel: the scene playing, what is queued, the launcher row the clip started on, and the held action. */
export interface LauncherColumn {
  playing: number | null;
  queued: number | 'stop' | null;
  since: number;
  action: ColumnAction | null;
  actionSince: number;
}

export const idleColumn = (): LauncherColumn => ({ playing: null, queued: null, since: 0, action: null, actionSince: 0 });

/** The patterns as the launcher reads them (the tracker store's, never a copy). */
export type LauncherPatterns = ReadonlyArray<{ name?: string; length?: number; channels: ReadonlyArray<{ rows: ReadonlyArray<TrackerCell> }> }>;

/** A song with no stored scenes: one scene per pattern, every channel's clip from that pattern. */
export function defaultScenes(patterns: LauncherPatterns): LauncherScene[] {
  return patterns.map((p, i) => ({
    name: p.name || `Pattern ${String(i).padStart(2, '0')}`,
    clips: p.channels.map(() => ({ pattern: i })),
  }));
}

/** Loop length of a clip in rows. */
export function clipRows(clip: LauncherClip, patterns: LauncherPatterns): number {
  if (clip.bars) return clip.bars * ROWS_PER_BAR;
  const p = patterns[clip.pattern];
  return Math.max(1, p?.length ?? p?.channels[0]?.rows.length ?? ROWS_PER_BAR);
}

const clipOf = (scenes: readonly LauncherScene[], scene: number | null, ch: number): LauncherClip | null =>
  scene === null ? null : scenes[scene]?.clips[ch] ?? null;

/** Queue a clip, or a stop (only a playing or queued column can stop; an empty slot queues nothing). */
export function queueColumn(col: LauncherColumn, target: number | 'stop', hasClip: boolean): LauncherColumn {
  if (target === 'stop') return col.playing === null ? (col.queued === null ? col : { ...col, queued: null }) : { ...col, queued: 'stop' };
  return hasClip ? { ...col, queued: target } : col;
}

/** A scene start: every channel with a clip in the row queues it, the others queue a stop. */
export function queueScene(cols: readonly LauncherColumn[], scenes: readonly LauncherScene[], scene: number): LauncherColumn[] {
  return cols.map((c, ch) => (clipOf(scenes, scene, ch) ? queueColumn(c, scene, true) : queueColumn(c, 'stop', false)));
}

/** Whether a queued change is due on this launcher row. */
function due(col: LauncherColumn, ch: number, row: number, quantise: LaunchQuantise, scenes: readonly LauncherScene[], patterns: LauncherPatterns): boolean {
  if (quantise === 'now') return true;
  if (quantise === 'beat') return row % ROWS_PER_BEAT === 0;
  const playing = clipOf(scenes, col.playing, ch);
  if (quantise === 'clip' && playing) return (row - col.since) % clipRows(playing, patterns) === 0;
  return row % ROWS_PER_BAR === 0;
}

/** The columns as they stand on launcher row `row`: queued changes that are due take effect, a finished fade stops. */
export function stepColumns(
  cols: readonly LauncherColumn[], scenes: readonly LauncherScene[], row: number, quantise: LaunchQuantise, patterns: LauncherPatterns,
): LauncherColumn[] {
  return cols.map((c, ch) => {
    if (c.action === 'fade' && c.playing !== null && row - c.actionSince >= FADE_ROWS) return idleColumn();
    if (c.queued === null || !due(c, ch, row, quantise, scenes, patterns)) return c;
    if (c.queued === 'stop' || !clipOf(scenes, c.queued, ch)) return idleColumn();
    return { playing: c.queued, queued: null, since: row, action: null, actionSince: 0 };
  });
}

const FLOW = new Set([0xB, 0xD, 0xF]);
/** E6x pattern loop and EEx pattern delay move the song, as Bxx, Dxx and Fxx do. */
const isFlow = (typ: number | undefined, val: number | undefined) =>
  typ !== undefined && (FLOW.has(typ) || (typ === 0xE && (((val ?? 0) >> 4) === 0x6 || ((val ?? 0) >> 4) === 0xE)));

/** The cell without the commands that move the song position or its speed: a clip loops at its own length. */
export function withoutFlowEffects(cell: TrackerCell): TrackerCell {
  const out: TrackerCell = { ...cell };
  const o = out as unknown as Record<string, number | string | undefined>;
  for (const n of ['', '2', '3', '4', '5', '6', '7', '8']) {
    if (isFlow(o[`effTyp${n}`] as number | undefined, o[`eff${n}`] as number | undefined)) { o[`effTyp${n}`] = 0; o[`eff${n}`] = 0; }
  }
  if (typeof out.effect === 'string' && /^[BDFbdf]|^E[6Ee]/.test(out.effect)) out.effect = undefined;
  if (typeof out.effect2 === 'string' && /^[BDFbdf]|^E[6Ee]/.test(out.effect2)) out.effect2 = undefined;
  return out;
}

export const NOTE_OFF = 97;
const blank = (note: number): TrackerCell => ({ note, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
export const noteOffCell = (): TrackerCell => blank(NOTE_OFF);
const pitched = (c: TrackerCell | undefined): c is TrackerCell => !!c && c.note > 0 && c.note < NOTE_OFF;

/**
 * The cell channel `ch` plays on launcher row `row`: undefined when the column plays no clip (the song's
 * own cell stands), null for a silent row.
 *  - kill: a note-off, then silence while held; the clip keeps its place.
 *  - stutter: the beat the action started in repeats.
 *  - roll: the last note before the action sounds again every `rollRows` rows.
 *  - fade: note volumes fall to nothing over FADE_ROWS (stepColumns then stops the column).
 */
export function columnCell(
  col: LauncherColumn, ch: number, scenes: readonly LauncherScene[], row: number, patterns: LauncherPatterns, rollRows = 1,
): TrackerCell | null | undefined {
  const clip = clipOf(scenes, col.playing, ch);
  if (!clip) return undefined;
  const rows = patterns[clip.pattern]?.channels[ch]?.rows;
  if (!rows) return null;
  const len = clipRows(clip, patterns);
  const at = (r: number) => (((r - col.since) % len) + len) % len;
  const since = row - col.actionSince;

  if (col.action === 'kill') return since === 0 ? noteOffCell() : null;
  if (col.action === 'roll') {
    if (since % Math.max(1, rollRows) !== 0) return null;
    for (let back = 0, p = at(col.actionSince); back < len; back++, p = (p - 1 + len) % len) {
      if (pitched(rows[p])) return withoutFlowEffects(rows[p]);
    }
    return null;
  }
  const pos = col.action === 'stutter'
    ? Math.floor(at(col.actionSince) / ROWS_PER_BEAT) * ROWS_PER_BEAT + (since % ROWS_PER_BEAT)
    : at(row);
  const cell = rows[pos];
  if (!cell) return null;
  const out = withoutFlowEffects(cell);
  if (col.action === 'fade' && pitched(out)) {
    // XM volume column: 0x10-0x50 sets volume 0-64; anything else leaves the note at full level.
    const base = out.volume >= 0x10 && out.volume <= 0x50 ? out.volume - 0x10 : 64;
    out.volume = 0x10 + Math.round(base * Math.max(0, 1 - since / FADE_ROWS));
  }
  return out;
}

/** Keep stored scenes inside the song: slots trimmed or padded to the channel count, clips of missing patterns dropped. */
export function fitScenes(scenes: unknown, patternCount: number, channelCount: number): LauncherScene[] | null {
  if (!Array.isArray(scenes)) return null;
  return scenes.filter((s): s is LauncherScene => !!s && typeof s === 'object' && Array.isArray((s as LauncherScene).clips)).map((s, i) => ({
    name: typeof s.name === 'string' && s.name ? s.name : `Scene ${i + 1}`,
    clips: Array.from({ length: channelCount }, (_, ch) => {
      const c = s.clips[ch];
      if (!c || !Number.isInteger(c.pattern) || c.pattern < 0 || c.pattern >= patternCount) return null;
      return Number.isInteger(c.bars) && (c.bars as number) > 0 ? { pattern: c.pattern, bars: c.bars } : { pattern: c.pattern };
    }),
  }));
}

/** The song fields that decide whether the launcher can run (a subset of TrackerSong). */
export interface LauncherSongFacts {
  /** A whole-song engine holds the module (libopenmpt, a WASM replayer, a native sequencer). */
  wholeSongEngine: boolean;
  /** The engine is voicing the notes right now (TrackerReplayer.engineVoicesNotes). */
  engineVoicesNotes?: boolean;
  formatName?: string | null;
}

/** Why this song cannot use the launcher, or null when it can. */
export function launcherRefusal(facts: LauncherSongFacts): string | null {
  if (!facts.wholeSongEngine && !facts.engineVoicesNotes) return null;
  return `${facts.formatName ? `${facts.formatName} songs are` : 'This song is'} played by a whole-song engine, which plays every channel from the same pattern. `
    + 'The clip launcher needs a song whose channels are played one by one: a project made of DEViLBOX instruments.';
}
