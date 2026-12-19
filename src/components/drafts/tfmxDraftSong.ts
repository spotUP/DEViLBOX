/** The real song behind the two TFMX display drafts, and a clock from its real tick timing. No audio. */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { parseTFMXFile } from '@/lib/import/formats/TFMXParser';
import { tfmxNoteToString, tfmxPatternCommandText } from '@components/tfmx/tfmxAdapter';
import type { TFMXNativeData, TFMXPatternCommand } from '@/types/tfmxNative';
import { tfmxSecondsPerTick, walkTfmxSong, type TfmxWalk, type TfmxWalkEvent } from './tfmxSongWalk';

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
  eventsByTrack: Map<number, TfmxWalkEvent[]>;
  commandAt: Map<number, TFMXPatternCommand>;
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
  const waits = new Map<number, number>();
  const eventsByTrack = new Map<number, TfmxWalkEvent[]>();
  const lines: TfmxDraftLine[] = [];
  const last = new Map<number, TfmxDraftLine>();
  for (const e of walk.events) {
    const ticks = e.aa >= 0x7f && e.aa < 0xc0 ? e.ee + 1 : e.aa === 0xf3 ? e.bb + 1 : 0;
    if (ticks) waits.set(ticks, (waits.get(ticks) ?? 0) + 1);
    (eventsByTrack.get(e.track) ?? eventsByTrack.set(e.track, []).get(e.track)!).push(e);
    const cmd = commandAt.get(e.offset);
    const text = cmd ? commandLabel(cmd) : `${hex2(e.aa)}${hex2(e.bb)}${hex2(e.cd)}${hex2(e.ee)}`;
    if (!text) continue;
    const line = last.get(e.track);
    if (line && line.tick === e.tick) line.text += `  ${text}`;
    else { const made = { track: e.track, tick: e.tick, text }; lines.push(made); last.set(e.track, made); }
  }
  const unit = [...waits].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 1;
  return { native, walk, unit, tracks: [...eventsByTrack.keys()].sort((a, b) => a - b), lines, eventsByTrack, commandAt };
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
