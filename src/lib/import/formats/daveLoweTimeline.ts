/**
 * daveLoweTimeline.ts - the Dave Lowe / Dave Lowe New display grid on one shared tick timeline
 * (docs/FORMAT_COMMAND_STREAM_GRID.md section 4, the Rob Hubbard recipe).
 *
 * The replayer walks each channel's position list on its own (New_v2.asm lbC00A460: next entry; lbC00A586: a 0 entry
 * wraps the channel to its list start), so grid row = song step for all four channels at once: each channel's sections
 * are laid end to end, the timeline is the longest channel's single pass, shorter channels loop to fill it, and a
 * section ending in 0 / 36 / 40 (lbC00A4C4: DMA off, the channel stops) ends its channel. The timeline is cut into
 * 64-row patterns that straddle sections; `layout.sectionTimeline` maps a grid cell back to the section play it shows,
 * so an edit re-encodes that section (layoutPatch.ts). The section's zero-time tail row (commands after its last note)
 * is not drawn and is kept in `tails` for the encoder.
 */
import type { Pattern, ChannelData, TrackerCell } from '@/types';
import type { DaveLoweSectionTimeline } from '@/engine/uade/UADEPatternEncoder';
import { DL_SONG_END_DURATION } from './DaveLoweParser';

export const DL_SLICE_ROWS = 64;
/** Section end words that stop the channel (New_v2.asm lbC00A4C4). */
const STOP_WORDS = new Set([0, 36, 40]);
/** Ceiling against a pathological list (every section zero-length is handled separately). */
const MAX_ROWS = 1 << 20;

/**
 * Whether a section ends its channel: its terminator is a stop word (not SEQ_ADVANCE or a jump), or it holds a song-end
 * duration (bit 15 set, Dave Lowe_v3.asm PatchC -> SongEndTest): the channel then counts that word down (~65000 ticks)
 * and plays nothing more in the song.
 */
export const dlSectionStops = (events: ReadonlyArray<{ type: string; word?: number; duration?: number }>): boolean => {
  const last = events[events.length - 1];
  if (last?.type === 'seqAdvance' && last.word !== undefined && STOP_WORDS.has(last.word)) return true;
  return events.some((e) => (e.type === 'note' || e.type === 'rest') && (e.duration ?? 0) >= DL_SONG_END_DURATION);
};

/** Rows of a section that take time: all but the zero-time tail row eventsToGridRows appends (dlPadding). */
const timedRows = (rows: ReadonlyArray<{ dlPadding?: boolean }>): number => rows.length - (rows[rows.length - 1]?.dlPadding ? 1 : 0);

export function buildDaveLoweTimeline(
  /** Per channel, the file pattern (section) index of each position-list entry. */
  lists: number[][],
  /** Per file pattern, the section's grid rows (eventsToGridRows). */
  sectionRows: ReadonlyArray<ReadonlyArray<Omit<TrackerCell, 'effTyp2' | 'eff2'> & { effTyp2?: number; eff2?: number }>>,
  /** Per file pattern, whether the section stops its channel. */
  stops: boolean[],
  importMetadata: Pattern['importMetadata'],
): { patterns: Pattern[]; trackMap: number[][]; timeline: DaveLoweSectionTimeline } {
  const plays: DaveLoweSectionTimeline['plays'] = lists.map(() => []);
  const single = lists.map((list, ch) => {
    let at = 0;
    for (const fp of list) {
      plays[ch].push({ fp, start: at, rows: timedRows(sectionRows[fp]) });
      at += timedRows(sectionRows[fp]);
      if (stops[fp]) return { at, stopped: true };
    }
    return { at, stopped: false };
  });
  const length = Math.min(MAX_ROWS, Math.max(1, ...single.map((s) => s.at)));
  // shorter channels loop (lbC00A586 wraps to the list start) until the longest single pass ends
  lists.forEach((list, ch) => {
    if (single[ch].stopped || single[ch].at === 0) return;
    let at = single[ch].at;
    for (let i = 0; at < length; i = (i + 1) % list.length) {
      const fp = list[i];
      plays[ch].push({ fp, start: at, rows: timedRows(sectionRows[fp]) });
      at += timedRows(sectionRows[fp]);
    }
  });
  const tails: TrackerCell[][] = sectionRows.map((rows) => rows.slice(timedRows(rows)).map((c) => ({ ...c, effTyp2: c.effTyp2 ?? 0, eff2: c.eff2 ?? 0 })));

  const patterns: Pattern[] = [];
  const trackMap: number[][] = [];
  const numSlices = Math.ceil(length / DL_SLICE_ROWS);
  const cursor = lists.map(() => 0);
  for (let p = 0; p < numSlices; p++) {
    const base = p * DL_SLICE_ROWS;
    const len = Math.min(DL_SLICE_ROWS, length - base);
    const channels: ChannelData[] = [];
    const map: number[] = [];
    for (let ch = 0; ch < lists.length; ch++) {
      const rows: TrackerCell[] = [];
      for (let r = 0; r < len; r++) {
        const g = base + r;
        const list = plays[ch];
        while (cursor[ch] < list.length && list[cursor[ch]].start + list[cursor[ch]].rows <= g) cursor[ch]++;
        const play = list[cursor[ch]];
        if (r === 0) map.push(play && play.start <= g ? play.fp : -1);
        const src = play && play.start <= g ? sectionRows[play.fp][g - play.start] : undefined;
        rows.push(src ? { ...src, effTyp2: src.effTyp2 ?? 0, eff2: src.eff2 ?? 0 } : { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
      }
      channels.push({
        id: `channel-${ch}`, name: `Channel ${ch + 1}`, muted: false, solo: false, collapsed: false,
        volume: 100, pan: (ch === 0 || ch === 3) ? -50 : 50, instrumentId: null, color: null, rows,
      });
    }
    trackMap.push(map);
    patterns.push({
      id: `pattern-${p}`, name: `Pattern ${p}`, length: len, channels,
      ...(importMetadata ? { importMetadata: { ...importMetadata, originalPatternCount: numSlices } } : {}),
    });
  }
  return { patterns, trackMap, timeline: { sliceRows: DL_SLICE_ROWS, plays, tails } };
}

/** The index in `timeline.plays[ch]` of the section play that grid cell (pattern, row) shows, or -1. */
export function dlPlayAt(timeline: DaveLoweSectionTimeline, pattern: number, row: number, ch: number): number {
  const g = pattern * timeline.sliceRows + row;
  return timeline.plays[ch]?.findIndex((pl) => pl.start <= g && g < pl.start + pl.rows) ?? -1;
}

/** A section play's rows as the grid shows them now, plus its tail: the rows the encoder re-encodes the section from. */
export function dlPlayRows(timeline: DaveLoweSectionTimeline, patterns: readonly Pattern[], ch: number, playIdx: number): TrackerCell[] {
  const pl = timeline.plays[ch][playIdx];
  const out: TrackerCell[] = [];
  for (let g = pl.start; g < pl.start + pl.rows; g++) {
    const cell = patterns[Math.floor(g / timeline.sliceRows)]?.channels[ch]?.rows[g % timeline.sliceRows];
    if (cell) out.push(cell);
  }
  return out.concat(timeline.tails[pl.fp] ?? []);
}
