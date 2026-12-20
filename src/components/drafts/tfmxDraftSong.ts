/** The real song behind the two TFMX display drafts, and a clock from its real tick timing. No audio. */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { parseTFMXFile } from '@/lib/import/formats/TFMXParser';
import { tfmxNoteToString, tfmxPatternCommandText } from '@components/tfmx/tfmxAdapter';
import type { TFMXNativeData, TFMXPatternCommand } from '@/types/tfmxNative';
import { tfmxSecondsPerTick, walkTfmxSong, type TfmxWalk, type TfmxWalkEvent } from '@/lib/tfmx/tfmxSongWalk';
import { tfmxRulerUnit } from '@/lib/tfmx/tfmxTimeAxis';

export const TFMX_DRAFT_SONGS = [
  { id: 'monkey', label: 'Monkey Island', file: 'mdat.monkey island' },
  { id: 'hbtitle', label: 'hbtitle', file: 'mdat.hbtitle' },
] as const;
export type TfmxDraftSongId = (typeof TFMX_DRAFT_SONGS)[number]['id'];

/** The pattern-data font the other Amiga formats use (font face in styles/pt23-look.css). */
export const PT_FONT: CSSProperties = { fontFamily: "'PT2', monospace" };
export const hex2 = (n: number): string => (n & 0xff).toString(16).toUpperCase().padStart(2, '0');

/** All commands one track reads on one tick, as one text line. */
export interface TfmxDraftLine { track: number; tick: number; text: string }
export interface TfmxDraftSong {
  native: TFMXNativeData;
  walk: TfmxWalk;
  /** Ticks of the most used wait of the song: one row of the time ruler. */
  unit: number;
  tracks: number[];
  lines: TfmxDraftLine[];
  /** Where each of `lines` is drawn in the drafts whose text is never squeezed (placeTfmxDraftLines). */
  places: TfmxDraftPlace[];
  /** Text columns the widest track needs in each of those drafts, and the characters of the longest line. */
  textColumns: { lanes: number; rows: number };
  lineChars: number;
  eventsByTrack: Map<number, TfmxWalkEvent[]>;
  commandAt: Map<number, TFMXPatternCommand>;
}

/** Where a line is drawn at full row height with no text on another. `lane` (draft tfmx-c): the text stays on its
 *  own tick and takes the first text lane of its track that the lines before it have left, one row after their
 *  tick. `rowTick`, `slot` (draft tfmx-d): the text stands in the ruler row its tick is in, the lines of one row
 *  side by side in play order. */
export interface TfmxDraftPlace { lane: number; rowTick: number; slot: number }

export function placeTfmxDraftLines(lines: readonly TfmxDraftLine[], visits: readonly { tick: number }[], unit: number): TfmxDraftPlace[] {
  const free = new Map<number, number[]>(); // track -> the tick each of its text lanes is free from
  const rows = new Map<number, { tick: number; used: number }>(); // track -> its last ruler row with text
  return lines.map((l) => {
    const ends = free.get(l.track) ?? free.set(l.track, []).get(l.track)!;
    let lane = ends.findIndex((end) => end <= l.tick);
    if (lane < 0) lane = ends.length;
    ends[lane] = l.tick + unit;
    const start = visits[lastAtTick(visits, l.tick)]?.tick ?? 0; // ruler rows count from the trackstep line's start
    const rowTick = start + Math.floor((l.tick - start) / unit) * unit;
    const row = rows.get(l.track);
    if (row?.tick === rowTick) return { lane, rowTick, slot: ++row.used };
    rows.set(l.track, { tick: rowTick, used: 0 });
    return { lane, rowTick, slot: 0 };
  });
}

/** Text of one command without its wait: in a time view the wait is the room below the command. */
const commandLabel = (cmd: TFMXPatternCommand): string => {
  if (cmd.byte0 === 0xf3) return '';
  if (cmd.byte0 >= 0xf0) return tfmxPatternCommandText(cmd);
  return `${tfmxNoteToString(cmd.note ?? -1)} ${hex2(cmd.byte1)} ${hex2(cmd.byte2)}`;
};

export function loadTfmxDraftSong(buffer: ArrayBuffer, file: string): TfmxDraftSong {
  const native = parseTFMXFile(buffer, file).tfmxNative;
  if (!native) throw new Error(`${file} is not a TFMX song`);
  const walk = walkTfmxSong(new Uint8Array(buffer), native);
  const commandAt = new Map(native.patterns.flat().map((c) => [c.fileOffset, c]));
  const eventsByTrack = new Map<number, TfmxWalkEvent[]>();
  const lines: TfmxDraftLine[] = [];
  const last = new Map<number, TfmxDraftLine>();
  for (const e of walk.events) {
    (eventsByTrack.get(e.track) ?? eventsByTrack.set(e.track, []).get(e.track)!).push(e);
    const cmd = commandAt.get(e.offset);
    const text = cmd ? commandLabel(cmd) : `${hex2(e.aa)}${hex2(e.bb)}${hex2(e.cd)}${hex2(e.ee)}`;
    if (!text) continue;
    const line = last.get(e.track);
    if (line && line.tick === e.tick) line.text += `  ${text}`;
    else { const made = { track: e.track, tick: e.tick, text }; lines.push(made); last.set(e.track, made); }
  }
  const unit = tfmxRulerUnit(walk);
  const places = placeTfmxDraftLines(lines, walk.visits, unit);
  const textColumns = { lanes: 1 + Math.max(0, ...places.map((p) => p.lane)), rows: 1 + Math.max(0, ...places.map((p) => p.slot)) };
  return { native, walk, unit, tracks: [...eventsByTrack.keys()].sort((a, b) => a - b), lines, places, textColumns, lineChars: Math.max(0, ...lines.map((l) => l.text.length)), eventsByTrack, commandAt };
}

export function useTfmxDraftSong(id: TfmxDraftSongId): { song: TfmxDraftSong | null; error: string | null } {
  const [state, setState] = useState<{ id: string; song: TfmxDraftSong | null; error: string | null }>({ id: '', song: null, error: null });
  useEffect(() => {
    let live = true;
    const file = TFMX_DRAFT_SONGS.find((s) => s.id === id)!.file;
    fetch(`/data/songs/tfmx/${encodeURIComponent(file)}`)
      .then((r) => { if (!r.ok) throw new Error(`${file}: ${r.status}`); return r.arrayBuffer(); })
      .then((buf) => { if (live) setState({ id, song: loadTfmxDraftSong(buf, file), error: null }); })
      .catch((e: unknown) => { if (live) setState({ id, song: null, error: e instanceof Error ? e.message : String(e) }); });
    return () => { live = false; };
  }, [id]);
  return state.id === id ? state : { song: null, error: null };
}

/** The song's tick position, moved by the real seconds per tick while playing. No audio. */
export function useTfmxDraftClock(walk: TfmxWalk | undefined): { tick: number; playing: boolean; setPlaying: (p: boolean) => void; seek: (tick: number) => void } {
  const [tick, setTick] = useState(0);
  const [playing, setPlaying] = useState(false);
  const pos = useRef(0);
  useEffect(() => {
    if (!playing || !walk || walk.ticks <= 0) return;
    let frame = 0, before = performance.now();
    const step = (now: number) => {
      pos.current = (pos.current + (now - before) / 1000 / tfmxSecondsPerTick(walk, pos.current)) % walk.ticks;
      before = now;
      setTick(pos.current);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [playing, walk]);
  const seek = (to: number) => { pos.current = Math.max(0, Math.min((walk?.ticks ?? 1) - 1, to)); setTick(pos.current); };
  return { tick, playing, setPlaying, seek };
}

/** Index of the last item whose tick is at or before `tick`, -1 when none. Items are in tick order. */
export function lastAtTick<T extends { tick: number }>(items: readonly T[], tick: number): number {
  let lo = 0, hi = items.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (items[mid].tick <= tick) lo = mid + 1; else hi = mid; }
  return lo - 1;
}
