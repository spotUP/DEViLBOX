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
 * lead voices which strike together across channels are one chord part (chordVoices)
 * and a channel that repeats another's line some rows later is that part's echo (echoChannels).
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
  /** Set on a note of an echo channel: the channel whose line this one repeats some rows later (see echoChannels). */
  echoOf?: number;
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

/**
 * Echo channels: a melodic part that repeats another channel's line of the
 * same instrument a fixed number of rows later (airwolf 11:9 = 11:8 six rows
 * late, 8:4 = 8:3 three rows late). Alone it reads as a second lead, or as a
 * skank or chord where the source is a lead. A part is its source's echo when,
 * at one delay of 1..32 rows, at least 8 and 70 % of its notes land on the
 * source's note of the same pitch class - over at least 3 pitch classes, so a
 * one-note rhythm that only shares its period is not an echo. The copy is
 * looked up inside the position only. Owner labels are kept.
 * Thresholds measured on the classifier corpus (2026-12-05).
 * Returns echo part -> source part (the root of a chain of echoes).
 */
function echoChannels(analysis: SongAnalysis): Map<string, string> {
  const lines = new Map<string, { instrument: number; channel: number; n: number; at: Map<string, number> }>();
  for (const o of analysis.onsets) {
    const verdict = analysis.parts.get(o.part);
    if (!verdict || !MELODIC.includes(partKindOf(verdict))) continue;
    const line = lines.get(o.part) ?? lines.set(o.part, { instrument: o.instrument, channel: o.channel, n: 0, at: new Map() }).get(o.part)!;
    line.n++;
    line.at.set(`${o.position}:${o.row}`, o.pitch);
  }
  const sourceOf = new Map<string, string>();
  for (const [echo, b] of lines) {
    if (b.n < 8 || analysis.parts.get(echo)!.evidence.some((e) => e.source === 'explicit')) continue;
    let best = 0;
    for (const [source, a] of lines) {
      if (source === echo || a.instrument !== b.instrument || a.channel === b.channel) continue;
      for (let delay = 1; delay <= 32; delay++) {
        let hits = 0;
        const classes = new Set<number>();
        for (const [at, pitch] of b.at) {
          const [position, row] = at.split(':');
          const from = a.at.get(`${position}:${+row - delay}`);
          if (from === undefined || (from - pitch) % 12 !== 0) continue;
          hits++;
          classes.add(((pitch % 12) + 12) % 12);
        }
        if (hits > best && hits >= 8 && hits >= 0.7 * b.n && classes.size >= 3) { best = hits; sourceOf.set(echo, source); }
      }
    }
  }
  const roots = new Map<string, string>();
  for (const echo of sourceOf.keys()) {
    let root = sourceOf.get(echo)!;
    const seen = new Set([echo]);
    while (sourceOf.has(root) && !seen.has(root)) { seen.add(root); root = sourceOf.get(root)!; }
    if (root !== echo && !sourceOf.has(root)) roots.set(echo, root); // two lines that echo each other have no source
  }
  return roots;
}

const _built = new WeakMap<SongAnalysis, SongParts>();

/** Regroup an analysis by part: its notes are the analysis' own walk, each under its part's verdict. */
export function buildSongParts(analysis: SongAnalysis): SongParts {
  const cached = _built.get(analysis);
  if (cached) return cached;
  const parts = new Map<PartKind, SongPart>();
  const tally = new Map<PartKind, { inst: Map<number, number>; chan: Map<number, number> }>();
  const voices = chordVoices(analysis);
  const echoes = echoChannels(analysis);
  const channelOf = new Map<string, number>();
  for (const o of analysis.onsets) if (!channelOf.has(o.part)) channelOf.set(o.part, o.channel);
  // An E6x loop replays its rows as further walked positions of the same order
  // index; the parts are keyed by order index, so each cell counts once.
  const seen = new Set<string>();
  for (const o of analysis.onsets) {
    const cellKey = `${o.orderIndex}:${o.row}:${o.channel}`;
    if (seen.has(cellKey)) continue;
    seen.add(cellKey);
    const source = echoes.get(o.part);
    // An echo is the same part as its source: it takes the source's kind.
    const verdict = analysis.parts.get(source ?? o.part);
    if (!verdict) continue;
    const kind = voices.get(source ?? o.part) ?? partKindOf(verdict);
    let part = parts.get(kind);
    if (!part) {
      part = { kind, instruments: [], channels: [], notes: [], byPosition: new Map() };
      parts.set(kind, part);
      tally.set(kind, { inst: new Map(), chan: new Map() });
    }
    const note: PartNote = { position: o.orderIndex, row: o.row, channel: o.channel, instrument: o.instrument, lengthRows: o.lengthRows };
    if (source !== undefined) note.echoOf = channelOf.get(source);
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

/**
 * Which notes of `want` in a position a dub move may aim at. A note on a lane that echoes
 * another lane of the part (echoOf) is left out while its source plays the part here and is
 * not `silenced`: the throw belongs on the source (the skank), the composer's echo lane already
 * is the echo. A silenced source gives its place to its echo lane.
 */
function aimable(song: SongParts, want: PartTarget, position: number, silenced?: (channel: number) => boolean) {
  const sources = new Set<number>();
  const echoed = new Set<number>();
  for (const kind of kindsFor(want)) {
    for (const n of song.parts.get(kind)?.byPosition.get(position) ?? []) {
      if (n.echoOf === undefined) sources.add(n.channel);
      else echoed.add(n.echoOf);
    }
  }
  const standsIn = (source: number) => !sources.has(source) || !!silenced?.(source);
  return {
    keep: (n: PartNote) => n.echoOf === undefined || standsIn(n.echoOf),
    /** A silenced source whose echo lane stands in for it: nothing to throw there. */
    replaced: (channel: number) => echoed.has(channel) && sources.has(channel) && !!silenced?.(channel),
  };
}

/** Channels on which `want` plays in a song position, most aimable notes first (see aimable). Empty when the part rests there. */
export function partChannelsAt(song: SongParts, want: PartTarget, position: number, silenced?: (channel: number) => boolean): number[] {
  const { keep, replaced } = aimable(song, want, position, silenced);
  const counts = new Map<number, number>();
  for (const kind of kindsFor(want)) {
    for (const n of song.parts.get(kind)?.byPosition.get(position) ?? []) {
      if (keep(n) && !replaced(n.channel)) counts.set(n.channel, (counts.get(n.channel) ?? 0) + 1);
    }
  }
  return byCount(counts);
}

/**
 * The next note of `want` in a position, at or after `fromRow` (fractional
 * rows are fine) and within `maxRows`; on `channel` only when given. Echo notes as in partChannelsAt.
 * shortcut: does not look past the position's end, like msToNextChannelOnset;
 * upgrade when throws near a pattern end miss.
 */
export function nextPartNote(song: SongParts, want: PartTarget, position: number, fromRow: number, maxRows: number, channel?: number, silenced?: (channel: number) => boolean): PartNote | null {
  const { keep } = aimable(song, want, position, silenced);
  let best: PartNote | null = null;
  for (const kind of kindsFor(want)) {
    for (const n of song.parts.get(kind)?.byPosition.get(position) ?? []) {
      if (n.row < fromRow || n.row > fromRow + maxRows) continue;
      if (channel !== undefined && n.channel !== channel) continue;
      if (!keep(n)) continue;
      if (!best || n.row < best.row) best = n;
      break; // sorted by row: the first hit is this kind's earliest
    }
  }
  return best;
}
