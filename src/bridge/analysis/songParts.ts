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
 * No verdicts are made here; this only regroups analyzeSong's - except that
 * lead voices which strike together across channels are one chord part (chordVoices).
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

const MELODIC: readonly PartKind[] = ['lead', 'chord', 'skank', 'pad', 'arpeggio'];

/**
 * Chord voices: melodic parts on different channels that strike together.
 * A tracker chord is one note per channel, so each voice alone reads as a
 * 'lead' to the analyzer (1 for me: instrument 8 on channels 6/7/8). Two parts
 * are chord partners when they share at least 8 rows, 60 % of both parts'
 * notes, and sound a different pitch class on at least half of those rows (an
 * octave or unison double is an echo, not a chord; a two-voice chord may meet
 * in octaves now and then: dirty walk 47:17/47:19 on 3 of 12). A 'lead' with a partner becomes the
 * partner's harmony kind (else 'chord') when it sits in a triangle of partners
 * or hardly ever moves by step (under 25 % of its notes) - a twin lead in
 * thirds moves by step and stays a lead (aces high). Owner labels are kept.
 * Thresholds measured on the classifier corpus (2026-12-05).
 */
function chordVoices(analysis: SongAnalysis): Map<string, PartKind> {
  const kinds = new Map<string, PartKind>();
  for (const [key, verdict] of analysis.parts) kinds.set(key, partKindOf(verdict));
  const notes = new Map<string, number[]>(); // part -> pitches in song order
  const rows = new Map<string, { part: string; channel: number; pitch: number }[]>();
  for (const o of analysis.onsets) {
    const kind = kinds.get(o.part);
    if (!kind || !MELODIC.includes(kind)) continue;
    (notes.get(o.part) ?? notes.set(o.part, []).get(o.part)!).push(o.pitch);
    const rowKey = `${o.position}:${o.row}`;
    (rows.get(rowKey) ?? rows.set(rowKey, []).get(rowKey)!).push(o);
  }
  const together = new Map<string, { n: number; differ: number }>();
  for (const row of rows.values()) for (const a of row) for (const b of row) {
    if (a.part >= b.part || a.channel === b.channel) continue;
    const pair = together.get(`${a.part}|${b.part}`) ?? together.set(`${a.part}|${b.part}`, { n: 0, differ: 0 }).get(`${a.part}|${b.part}`)!;
    pair.n++;
    if ((a.pitch - b.pitch) % 12 !== 0) pair.differ++;
  }
  const partners = new Map<string, Set<string>>();
  for (const [pair, { n, differ }] of together) {
    const [a, b] = pair.split('|');
    if (n < 8 || n < 0.6 * notes.get(a)!.length || n < 0.6 * notes.get(b)!.length || differ < 0.5 * n) continue;
    (partners.get(a) ?? partners.set(a, new Set()).get(a)!).add(b);
    (partners.get(b) ?? partners.set(b, new Set()).get(b)!).add(a);
  }
  const voices = new Map<string, PartKind>();
  for (const [part, mates] of partners) {
    if (kinds.get(part) !== 'lead') continue;
    if (analysis.parts.get(part)!.evidence.some((e) => e.source === 'explicit')) continue;
    const pitches = notes.get(part)!;
    let steps = 0;
    for (let i = 1; i < pitches.length; i++) { const d = Math.abs(pitches[i] - pitches[i - 1]); if (d === 1 || d === 2) steps++; }
    const triangle = [...mates].some((m) => [...mates].some((n) => m !== n && partners.get(m)!.has(n)));
    if (!triangle && steps >= 0.25 * pitches.length) continue;
    const harmony = [...mates].map((m) => kinds.get(m)!).find((k) => k === 'chord' || k === 'skank' || k === 'pad');
    voices.set(part, harmony ?? 'chord');
  }
  return voices;
}

const _built = new WeakMap<SongAnalysis, SongParts>();

/** Regroup an analysis by part: its notes are the analysis' own walk, each under its part's verdict. */
export function buildSongParts(analysis: SongAnalysis): SongParts {
  const cached = _built.get(analysis);
  if (cached) return cached;
  const parts = new Map<PartKind, SongPart>();
  const tally = new Map<PartKind, { inst: Map<number, number>; chan: Map<number, number> }>();
  const voices = chordVoices(analysis);
  for (const o of analysis.onsets) {
    const verdict = analysis.parts.get(o.part);
    if (!verdict) continue;
    const kind = voices.get(o.part) ?? partKindOf(verdict);
    let part = parts.get(kind);
    if (!part) {
      part = { kind, instruments: [], channels: [], notes: [], byPosition: new Map() };
      parts.set(kind, part);
      tally.set(kind, { inst: new Map(), chan: new Map() });
    }
    const note: PartNote = { position: o.orderIndex, row: o.row, channel: o.channel, instrument: o.instrument, lengthRows: o.lengthRows };
    part.notes.push(note);
    (part.byPosition.get(note.position) ?? part.byPosition.set(note.position, []).get(note.position)!).push(note);
    const t = tally.get(kind)!;
    t.inst.set(o.instrument, (t.inst.get(o.instrument) ?? 0) + 1);
    t.chan.set(o.channel, (t.chan.get(o.channel) ?? 0) + 1);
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
  return buildSongParts(analyzeSong(patterns, order, instruments, ownerLabelsFor(instruments)));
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
