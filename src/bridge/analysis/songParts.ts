/**
 * Song parts - what a dub move aims at.
 *
 * A tracker channel is a lane, not an instrument: rumors riddim.mod channel 1
 * carries the snare AND the skank chops, a chord is three samples on three
 * channels, a part moves lanes between patterns. `analyzeSong` already judges
 * every instrument per channel it plays on (`SongAnalysis.parts`,
 * "instrument:channel"), but everything downstream folds that to ONE role per
 * channel by majority, so the minority part on a shared lane has no target.
 *
 * This is the same verdicts folded the other way: by part. A part is a kind
 * (kick, snare, skank, bass, ...) with its notes over the whole song on
 * whatever channel they play - each note with its channel and how long it
 * holds the lane. A tracker channel is monophonic, so "open the send from
 * this note's row until the lane's next note" isolates one instrument on a
 * shared channel without a per-instrument audio tap.
 *
 * No verdicts are made here; this only regroups analyzeSong's.
 * Plan: thoughts/shared/plans/2026-12-05_part-detection-for-dub.md
 */
import type { Pattern } from '@typedefs/tracker';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { ChannelRole } from './MusicAnalysis';
import { analyzeSong, type InstrumentVerdict, type SongAnalysis } from './songAnalyzer';
import { ownerLabelsFor } from './ChannelNaming';

export type PartKind = 'kick' | 'snare' | 'hat' | 'perc' | 'bass' | 'skank' | 'chord' | 'pad' | 'arpeggio' | 'lead' | 'fx';

/** What a rule asks for: one part, or a legacy channel role ('percussion' = every drum part). */
export type PartTarget = PartKind | ChannelRole;

export interface PartNote {
  /** Index into the song order (the real one: unplayable entries keep their slot). */
  position: number;
  row: number;
  channel: number;
  instrument: number;
  /** Rows until the channel's next note or note-off (or the pattern end): how long this note owns the lane. */
  lengthRows: number;
}

export interface SongPart {
  kind: PartKind;
  /** Instruments playing the part, most notes first (a MOD skank is one sample per chord). */
  instruments: number[];
  /** Channels the part plays on, most notes first. */
  channels: number[];
  /** Every note, in song order. */
  notes: PartNote[];
  byPosition: Map<number, PartNote[]>;
}

export interface SongParts {
  parts: Map<PartKind, SongPart>;
}

const DRUM_KINDS: readonly PartKind[] = ['kick', 'snare', 'hat', 'perc'];

/** The part a per-channel instrument verdict belongs to. */
export function partKindOf(v: InstrumentVerdict): PartKind {
  if (v.role === 'drums') return v.drumPart === 'kick' || v.drumPart === 'snare' || v.drumPart === 'hat' ? v.drumPart : 'perc';
  if (v.role === 'harmony') return v.harmonyKind ?? 'chord';
  return v.role;
}

/** The legacy channel role a part reads as. */
export function channelRoleOfPart(kind: PartKind): ChannelRole {
  return DRUM_KINDS.includes(kind) ? 'percussion' : (kind as ChannelRole);
}

function kindsFor(want: PartTarget): readonly PartKind[] {
  if (want === 'percussion') return DRUM_KINDS;
  return want === 'empty' ? [] : [want];
}

const byCount = (m: Map<number, number>) => [...m.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([k]) => k);

const _built = new WeakMap<SongAnalysis, SongParts>();

/** Regroup an analysis by part. `patterns` and `order` are the ones the analysis was made from. */
export function buildSongParts(patterns: Pattern[], order: number[], analysis: SongAnalysis): SongParts {
  const cached = _built.get(analysis);
  if (cached) return cached;
  const parts = new Map<PartKind, SongPart>();
  const tally = new Map<PartKind, { inst: Map<number, number>; chan: Map<number, number> }>();
  const channelCount = patterns[0]?.channels?.length ?? 0;
  // The instrument-carry rule is walkSong's: a note without an instrument
  // number plays the channel's last one, across pattern boundaries.
  // shortcut: second walk of the cells, because songAnalyzer keeps its walk
  // private; fold into one exported walk when note lengths move into Onset (plan phase 4).
  const valid = order.some((p) => p >= 0 && p < patterns.length);
  const walked = valid ? order : patterns.map((_, i) => i);
  const current: number[] = new Array(channelCount).fill(0);
  for (let position = 0; position < walked.length; position++) {
    const pattern = patterns[walked[position]];
    if (!pattern) continue;
    for (let ch = 0; ch < channelCount; ch++) {
      const rows = pattern.channels?.[ch]?.rows ?? [];
      let open: PartNote | null = null;
      for (let row = 0; row < rows.length; row++) {
        const cell = rows[row];
        if (!cell) continue;
        if (cell.instrument >= 1 && cell.instrument <= 128) current[ch] = cell.instrument;
        if (!(cell.note >= 1)) continue;
        if (open) { open.lengthRows = row - open.row; open = null; }
        const inst = current[ch];
        const verdict = cell.note <= 96 && inst > 0 ? analysis.parts.get(`${inst}:${ch}`) : undefined;
        if (!verdict) continue;
        const kind = partKindOf(verdict);
        let part = parts.get(kind);
        if (!part) {
          part = { kind, instruments: [], channels: [], notes: [], byPosition: new Map() };
          parts.set(kind, part);
          tally.set(kind, { inst: new Map(), chan: new Map() });
        }
        open = { position, row, channel: ch, instrument: inst, lengthRows: rows.length - row };
        part.notes.push(open);
        (part.byPosition.get(position) ?? part.byPosition.set(position, []).get(position)!).push(open);
        const t = tally.get(kind)!;
        t.inst.set(inst, (t.inst.get(inst) ?? 0) + 1);
        t.chan.set(ch, (t.chan.get(ch) ?? 0) + 1);
      }
    }
  }
  for (const [kind, part] of parts) {
    part.instruments = byCount(tally.get(kind)!.inst);
    part.channels = byCount(tally.get(kind)!.chan);
    for (const notes of part.byPosition.values()) notes.sort((a, b) => a.row - b.row || a.channel - b.channel);
  }
  const built = { parts };
  _built.set(analysis, built);
  return built;
}

/** The parts of a song, analysed the way every other role reader analyses it (owner labels included). */
export function songPartsOf(patterns: Pattern[], order: number[], instruments: Map<number, InstrumentConfig>): SongParts {
  // Same arguments as classifySongChannels, so both share analyzeSong's one cached analysis.
  return buildSongParts(patterns, order, analyzeSong(patterns, order, instruments, ownerLabelsFor(instruments)));
}

/** Does the song have `want` anywhere? False sends a rule to its "song lacks the role" fallback; true with no channel here means the part rests. */
export function songHasPart(song: SongParts, want: PartTarget): boolean {
  return kindsFor(want).some(kind => (song.parts.get(kind)?.notes.length ?? 0) > 0);
}

/** Channels on which `want` plays in a song position, most notes first. Empty when the part rests there. */
export function partChannelsAt(song: SongParts, want: PartTarget, position: number): number[] {
  const counts = new Map<number, number>();
  for (const kind of kindsFor(want)) {
    for (const n of song.parts.get(kind)?.byPosition.get(position) ?? []) counts.set(n.channel, (counts.get(n.channel) ?? 0) + 1);
  }
  return byCount(counts);
}

/**
 * The next note of `want` in a position, at or after `fromRow` (fractional
 * rows are fine) and within `maxRows`; on `channel` only when given.
 * shortcut: does not look past the position's end, like msToNextChannelOnset;
 * upgrade when throws near a pattern end miss.
 */
export function nextPartNote(song: SongParts, want: PartTarget, position: number, fromRow: number, maxRows: number, channel?: number): PartNote | null {
  let best: PartNote | null = null;
  for (const kind of kindsFor(want)) {
    for (const n of song.parts.get(kind)?.byPosition.get(position) ?? []) {
      if (n.row < fromRow || n.row > fromRow + maxRows) continue;
      if (channel !== undefined && n.channel !== channel) continue;
      if (!best || n.row < best.row) best = n;
      break; // sorted by row: the first hit is this kind's earliest
    }
  }
  return best;
}
