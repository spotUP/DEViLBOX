/**
 * songAnalyzer - what each INSTRUMENT of a song is, and from that what each
 * channel is doing at every point of the song.
 *
 * A tracker's roles belong to its instruments: a kick sample is drums
 * wherever it plays, a bass sample is bass. The old classifier judged
 * channels one pattern at a time from a first-hit chain of instrument
 * heuristics and scored 9 of 28 channels right on the labelled corpus
 * (thoughts/shared/research/2026-09-29_channel-classifier.md). It never used
 * the strongest evidence a tracker has: HOW an instrument is played across
 * the whole song.
 *
 *   1. Usage walk over the PLAY ORDER: every onset -> (position, channel,
 *      instrument, sounding pitch, row).
 *   2. Playing evidence per instrument: distinct sounding pitches (a drum is
 *      triggered at one or two, a pitched part at many), register relative
 *      to the song's lowest instrument, stepwise motion, density, beat-grid
 *      position, polyphony (the same instrument on several channels in one
 *      row is a chord), sparseness (one-shots are effects).
 *   3. Timbre evidence: spectrum of the sounding pcm (with harmonicity, so a
 *      distorted guitar is not a snare), synth parameters, explicit drum
 *      types. Name evidence, gated per song: names count only when the
 *      song's names look like instrument names, never greetings.
 *   4. Fusion: a weighted sum over {drums, bass, lead, harmony, fx}.
 *   5. Channel timeline: per position the dominant instrument's role, merged
 *      into sections; the song-level channel role is the time-weighted
 *      majority.
 *
 * Plan: thoughts/shared/plans/2026-09-29-channel-classifier.md ("Redesign").
 */
import type { Pattern, ChannelData } from '@typedefs/tracker';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { ChannelRole } from './MusicAnalysis';
import type { ChannelSubrole } from './ChannelNaming';
import { hardwareChannelClass } from './ChannelNaming';
import { soundingSemitones, extractSynthTimbre, classifyBySynthParams, classifyByNativeSynth } from './synthEvidence';
import { analyzeSampleForClassification, classifyBySpectralFeatures, sampleLoopOf, type SampleSpectrumFeatures } from './SampleSpectrum';
import { samplePlaybackRate } from '@/engine/samplePlaybackRate';
import { DRUM_SYNTHS } from '@/midi/performance/lightGuide';
import { rowsPerBeat } from '@/lib/dub/musicalClock';
import { effectsOf } from '@/lib/tracker/timeToPosition';
import { timeOrderPositions } from '@/lib/tracker/orderWalk';
import { flowEffect, flowRules, type FlowRules } from '@/lib/tracker/flowRules';
import { PSA_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';
import type { TrackerFormat } from '@/engine/TrackerReplayer';
import { useTransportStore } from '@stores/useTransportStore';
import { useFormatStore } from '@stores/useFormatStore';

// ─── Vocabulary ─────────────────────────────────────────────────────────────

/** What an instrument (and, derived, a channel) IS. */
export type InstrumentRole = 'drums' | 'bass' | 'lead' | 'harmony' | 'fx';
export type DrumPart = 'kick' | 'snare' | 'hat' | 'perc' | 'mixed';
export type HarmonyKind = 'chord' | 'pad' | 'skank' | 'arpeggio';

const ROLES: readonly InstrumentRole[] = ['drums', 'bass', 'lead', 'harmony', 'fx'];
export type RoleScores = Record<InstrumentRole, number>;

/** One piece of evidence: where it came from, and how it votes. */
export interface Evidence {
  source: 'explicit' | 'hardware' | 'synth' | 'spectrum' | 'name' | 'pitches' | 'register' | 'polyphony' | 'motion' | 'rhythm' | 'sparse';
  scores: Partial<RoleScores>;
  note?: string;
}

export interface InstrumentVerdict {
  id: number;
  name: string;
  role: InstrumentRole;
  /** 0..1: the winning score's share of all score mass. */
  confidence: number;
  drumPart?: DrumPart;
  /** The drum's spectral centroid as the song plays it, when its part was judged by ear. */
  heardCentroidHz?: number;
  harmonyKind?: HarmonyKind;
  scores: RoleScores;
  evidence: Evidence[];
  usage: InstrumentUsage;
}

/** How an instrument is played across the song. */
export interface InstrumentUsage {
  onsets: number;
  /** Distinct sounding pitches. */
  pitches: number;
  medianPitch: number;
  /** Median WRITTEN note (tracker numbering), to play the instrument as the song does. */
  writtenMedian: number;
  /** Median Amiga period of its notes, when the cells carry one (MOD); 0 otherwise. */
  periodMedian: number;
  /** Semitones above the song's lowest instrument median. */
  register: number;
  /** Share of consecutive onsets (same channel, same position) moving <= 2 semitones. */
  stepwise: number;
  /** Share of consecutive onsets leaping > 7 semitones. */
  leaps: number;
  /** Onsets per active row (rows on which this instrument was the channel's current one). */
  density: number;
  /** Share of onset rows on which the instrument sounds on 2+ channels. */
  polyphony: number;
  /** Share of onsets on rows % 4 == 0 (the beat) and == 2 (the off-beat eighth). */
  onBeat: number;
  offBeat: number;
  /** Share of onsets on beats 1/3 and on beats 2/4 (bar halves: kick / snare positions). */
  barStart: number;
  barMid: number;
  /** Median note length in beats: how long a note owns its channel (a chop is short, a pad is long). */
  lengthBeats: number;
  /** Share of onsets carrying the arpeggio effect (a chord on one channel). */
  arpeggio: number;
  /** Positions (order indices) the instrument plays in. */
  positions: number;
  /** Channels the instrument plays on. */
  channels: number[];
}

export interface ChannelSection {
  channel: number;
  fromOrder: number;
  toOrder: number;
  role: InstrumentRole | 'silent';
  /** Instruments by onset count in the section, most played first. */
  instruments: number[];
  /** A second role played on the channel in the section (bass + snare). */
  also?: InstrumentRole;
}

export interface SongAnalysis {
  /** Per instrument, its verdict over every channel it plays on. */
  instruments: Map<number, InstrumentVerdict>;
  /**
   * Per part - an instrument as played on one channel, keyed "id:channel".
   * One chip waveform can be the bass on one channel and the lead on another;
   * the sections are built from these. A part that plays two registers an
   * octave or more apart on one channel (one sample as bass and as lead) is
   * two parts: the register with more notes keeps "id:channel", the other is
   * "id:channel:hi" or "id:channel:lo". `Onset.part` names each note's part.
   */
  parts: Map<string, InstrumentVerdict>;
  /** Every note of the song, in order walked (position, channel, row). */
  onsets: readonly Onset[];
  /** Per channel, its sections in order. */
  timeline: ChannelSection[][];
  /** Per channel, the role it plays most of the song ('silent' when never). */
  channelRoles: (InstrumentRole | 'silent')[];
  /** The old vocabulary, for consumers that still speak it. */
  legacyRoles: ChannelRole[];
  /** Whether instrument names were trusted for this song. */
  namesInformative: boolean;
}

// ─── 1. Usage walk ──────────────────────────────────────────────────────────

/** One note of the song, as the one pattern walk found it. */
export interface Onset {
  /** Index into the walked positions (play order; each E6x loop pass is its own position); `ChannelSection` counts in these. */
  position: number;
  /** Index into the song order as given (unplayable entries keep their slot). */
  orderIndex: number;
  channel: number;
  row: number;
  instrument: number;
  pitch: number;
  written: number;
  period?: number;
  arp: boolean;
  /** Rows until the channel's next note or note-off (or the pattern end): how long the note owns the channel. */
  lengthRows: number;
  /** Rows per beat where the note plays (2, 4, 8 or 16), from the speed in force. */
  rowsPerBeat: number;
  /** Key of the note's part in `SongAnalysis.parts`. */
  part: string;
}

interface Walk {
  onsets: Onset[];
  /** Per instrument, rows on which it was a channel's current instrument. */
  activeRows: Map<number, number>;
  /** The order actually walked. */
  order: number[];
}

/** The rows of one walked position that play: [start, end). */
interface RowSpan { start: number; end: number }

/**
 * The song's start speed and tempo: the transport's, the one value the owner edits and the
 * current song (liveTrackerSong) starts from; applySong sets it on load. While playing, the
 * transport follows Fxx, so the value read last while stopped stands.
 */
let _startTiming: { speed: number; bpm: number } | null = null;
function startTiming(): { speed: number; bpm: number } {
  const t = useTransportStore.getState();
  if (!t.isPlaying || !_startTiming) _startTiming = { speed: t.speed || 6, bpm: t.bpm || 125 };
  return _startTiming;
}

/**
 * Rows per beat of each walked pattern. The tracker clock has 24 ticks to a
 * beat at 125 BPM, so speed 6 is 4 rows a beat, speed 3 is 8 and speed 12 is
 * 2; a tempo above 125 makes the rows shorter by the same factor. The grid is
 * the power of two at or under the clock's figure for the mean row time of the
 * rows the pattern plays: a swing pair (F03/F06 on alternate rows) and speed 5
 * stay on 4. A pattern that holds each speed for a bar or more (fewer than one
 * change in 8 rows) reads the median row time instead: a slow-down written over
 * its last rows (bookworm position 53: F03, then F04/F05/F0C at the end) must not
 * drag the grid of the rows before it, while a swing changes speed every row.
 * The start speed and tempo are the song's own (startTiming), and Fxx is
 * followed in play order: under 32 a speed, from 32 a tempo.
 */
function rowsPerBeatOf(patterns: Pattern[], walked: { pattern: number }[], spans: RowSpan[], rules: FlowRules): number[] {
  let { speed, bpm } = startTiming();
  return walked.map(({ pattern }, position) => {
    const channels = patterns[pattern].channels ?? [];
    const { start, end } = spans[position];
    const rowTicks: number[] = [];
    for (let row = start; row < end; row++) {
      for (const c of channels) {
        const cell = c.rows?.[row];
        if (!cell) continue;
        for (const [cellTyp, cellParam] of effectsOf(cell)) {
          const [typ, param] = flowEffect(rules, cellTyp ?? 0, cellParam ?? 0);
          if (!param) continue;
          if (typ === PSA_FX.speed || (typ === 15 && param < 32)) speed = param;
          else if (typ === 15) bpm = param;
        }
      }
      rowTicks.push(speed * 125 / bpm);
    }
    const changes = rowTicks.filter((t, i) => i > 0 && t !== rowTicks[i - 1]).length;
    const rowTime = rowTicks.length === 0 ? speed * 125 / bpm
      : changes * 8 < rowTicks.length ? median(rowTicks)
        : rowTicks.reduce((a, b) => a + b, 0) / rowTicks.length;
    const clock = rowsPerBeat(rowTime);
    // Composers write 4 rows to the beat at any slow speed (measured: lickaget F0A/F07 and
    // world class dub F0C/F07 read wrong on a 2-row beat), so the grid only ever gets finer.
    return Math.min(16, Math.max(4, 2 ** Math.floor(Math.log2(clock))));
  });
}

/** The loaded song's cell layout: it says whether the cells hold the format's own effect numbers (flowRules.ts). */
function songLayout() {
  return useFormatStore.getState?.()?.uadePatternLayout ?? undefined;
}

/** The one walk of the pattern cells: every note that plays, with its instrument, length and grid. */
/** The order position the selected order-list subsong starts at (0 when the song has one). */
function subsongStart(order: number[]): number {
  // Optional chaining: some tests mock the store with getState only, or without it.
  const subs = useFormatStore.getState?.()?.orderSubsongs;
  const start = subs?.starts[subs.current] ?? 0;
  return start > 0 && start < order.length ? start : 0;
}

function walkSong(patterns: Pattern[], order: number[], offsets: ReadonlyMap<number, number>, startPos: number): Walk {
  // A note without an instrument number plays the channel's last one, across pattern boundaries.
  // The rows the replayer plays, in play order: the shared order walk follows
  // Dxx / Bxx targets, replays E6x loops (each pass its own walked position of
  // the same order index) and ends at F00 or the song loop.
  const valid = order.some((p) => p >= 0 && p < patterns.length);
  const songPositions = valid ? order : patterns.map((_, i) => i);
  const { speed, bpm } = startTiming();
  const format = (patterns[0]?.importMetadata?.sourceFormat ?? 'MOD') as TrackerFormat;
  const uadePatternLayout = songLayout();
  const rules = flowRules({ format, uadePatternLayout });
  const { positions } = timeOrderPositions({
    format, uadePatternLayout, patterns, songPositions, songLength: songPositions.length, initialSpeed: speed, initialBPM: bpm,
  }, { startPos: valid ? startPos : 0 });
  // A walk that plays nothing (F00 on the first row, a broken order) still has
  // notes worth reading: fall back to the order as listed.
  const played = (positions.length ? positions : songPositions.map((patternIndex, index) => ({
    index, patternIndex, startRow: 0, rows: patterns[patternIndex]?.length ?? 0,
  }))).filter((p) => patterns[p.patternIndex]);
  const walked = played.map((p) => ({ pattern: p.patternIndex, orderIndex: p.index }));
  const spans: RowSpan[] = played.map((p) => ({ start: p.startRow, end: p.startRow + p.rows }));
  const grid = rowsPerBeatOf(patterns, walked, spans, rules);
  const onsets: Onset[] = [];
  const activeRows = new Map<number, number>();
  const channelCount = patterns[0]?.channels?.length ?? 0;
  const current: number[] = new Array(channelCount).fill(0);
  for (let position = 0; position < walked.length; position++) {
    const pattern = patterns[walked[position].pattern];
    for (let ch = 0; ch < channelCount; ch++) {
      const rows = pattern.channels?.[ch]?.rows ?? [];
      const end = Math.min(rows.length, spans[position].end);
      let open: Onset | null = null;
      for (let row = spans[position].start; row < end; row++) {
        const cell = rows[row];
        if (!cell) continue;
        if (cell.instrument >= 1 && cell.instrument <= 128) current[ch] = cell.instrument;
        const inst = current[ch];
        if (inst > 0) activeRows.set(inst, (activeRows.get(inst) ?? 0) + 1);
        // Any note cell - a note-off too - ends the note before it.
        if (cell.note >= 1 && open) { open.lengthRows = row - open.row; open = null; }
        if (cell.note >= 1 && cell.note <= 96 && inst > 0) {
          const pitch = cell.note + (offsets.get(inst) ?? 0);
          // 0xy on a note: the classic tracker chord (arpeggio effect). A format's own effect 0 is no effect.
          const arp = !rules.native && ((cell.effTyp === 0 && cell.eff > 0) || (cell.effTyp2 === 0 && cell.eff2 > 0));
          open = {
            position, orderIndex: walked[position].orderIndex, channel: ch, row, instrument: inst, pitch, written: cell.note,
            period: cell.period || undefined, arp, lengthRows: end - row, rowsPerBeat: grid[position], part: `${inst}:${ch}`,
          };
          onsets.push(open);
        }
      }
    }
  }
  return { onsets, activeRows, order: walked.map((e) => e.pattern) };
}

/**
 * One sample as bass and as lead on one channel: a part whose pitches fall in
 * two registers with an octave or more of nothing between them, eight notes
 * or more in each, is two parts. The register with more notes keeps the
 * "id:channel" key (it is the channel's main part for that instrument); the
 * other gets ":hi" or ":lo". Noise has no register.
 */
function splitRegisters(onsets: Onset[], noisy: (instrument: number) => boolean): void {
  const byPart = new Map<string, Onset[]>();
  for (const o of onsets) if (!noisy(o.instrument)) (byPart.get(o.part) ?? byPart.set(o.part, []).get(o.part)!).push(o);
  for (const [key, mine] of byPart) {
    const pitches = [...new Set(mine.map((o) => o.pitch))].sort((a, b) => a - b);
    let gap = 0, cut = 0;
    for (let i = 1; i < pitches.length; i++) if (pitches[i] - pitches[i - 1] > gap) { gap = pitches[i] - pitches[i - 1]; cut = pitches[i]; }
    if (gap < 12) continue;
    const high = mine.filter((o) => o.pitch >= cut);
    const low = mine.filter((o) => o.pitch < cut);
    if (Math.min(high.length, low.length) < 8) continue;
    // An octave line (bass hopping low-high-low) is one part: two parts play in separate stretches.
    let crossings = 0;
    for (let i = 1; i < mine.length; i++) if ((mine[i].pitch >= cut) !== (mine[i - 1].pitch >= cut)) crossings++;
    if (crossings * 4 > mine.length) continue;
    for (const o of high.length <= low.length ? high : low) o.part = `${key}:${high.length <= low.length ? 'hi' : 'lo'}`;
  }
}

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// ─── 2. Playing evidence ────────────────────────────────────────────────────

/** How instrument `id` is played - as one part or over all of them. */
function usageOf(id: number, walk: Walk, lowestMedian: number, part?: string): InstrumentUsage {
  const mine = walk.onsets.filter((o) => o.instrument === id && (part === undefined || o.part === part));
  const pitches = new Set(mine.map((o) => o.pitch));
  const medianPitch = median(mine.map((o) => o.pitch));
  // Motion: consecutive onsets on the same channel within the same position.
  let pairs = 0, steps = 0, leaps = 0;
  const byLane = new Map<string, Onset[]>();
  for (const o of mine) {
    const k = `${o.position}:${o.channel}`;
    (byLane.get(k) ?? byLane.set(k, []).get(k)!).push(o);
  }
  for (const lane of byLane.values()) {
    for (let i = 1; i < lane.length; i++) {
      const d = Math.abs(lane[i].pitch - lane[i - 1].pitch);
      pairs++;
      if (d <= 2) steps++;
      if (d > 7) leaps++;
    }
  }
  // Polyphony: the same instrument on 3+ channels in one row at DIFFERENT
  // pitch classes - a chord voiced across channels. Counted over every
  // channel the instrument plays on, whichever part this is. A bass doubled
  // an octave up on a second channel is not a chord, nor is a bass and a
  // lead on the same waveform.
  const rowKey = new Map<string, Set<number>>();
  for (const o of walk.onsets) {
    if (o.instrument !== id) continue;
    const k = `${o.position}:${o.row}`;
    (rowKey.get(k) ?? rowKey.set(k, new Set()).get(k)!).add(((o.pitch % 12) + 12) % 12);
  }
  let polyRows = 0;
  for (const classes of rowKey.values()) if (classes.size >= 3) polyRows++;
  const share = (pred: (o: Onset) => boolean) => mine.length ? mine.filter(pred).length / mine.length : 0;
  return {
    onsets: mine.length,
    pitches: pitches.size,
    medianPitch,
    writtenMedian: median(mine.map((o) => o.written)),
    periodMedian: median(mine.flatMap((o) => (o.period ? [o.period] : []))),
    register: mine.length ? medianPitch - lowestMedian : 0,
    stepwise: pairs ? steps / pairs : 0,
    leaps: pairs ? leaps / pairs : 0,
    density: mine.length / Math.max(1, walk.activeRows.get(id) ?? 0),
    polyphony: rowKey.size ? polyRows / rowKey.size : 0,
    onBeat: share((o) => o.row % o.rowsPerBeat === 0),
    offBeat: share((o) => o.row % o.rowsPerBeat === o.rowsPerBeat / 2),
    barStart: share((o) => o.row % (2 * o.rowsPerBeat) === 0),
    barMid: share((o) => o.row % (2 * o.rowsPerBeat) === o.rowsPerBeat),
    lengthBeats: median(mine.map((o) => o.lengthRows / o.rowsPerBeat)),
    arpeggio: share((o) => o.arp),
    positions: new Set(mine.map((o) => o.position)).size,
    channels: [...new Set(mine.map((o) => o.channel))].sort((a, b) => a - b),
  };
}

/** What the sound itself is, as far as its pcm says. */
export interface Timbre {
  /** Has a period: a tone, however distorted. */
  pitched: boolean;
  /** No period and a noisy spectrum. */
  noisy: boolean;
  /** Loops, so it sustains as long as the note holds. */
  looped: boolean;
  /** A one-shot that dies within 300 ms. */
  short: boolean;
  /** A one-shot longer than a second. */
  long: boolean;
  /** The fundamental at the base note, Hz (0 when unknown). */
  f0: number;
  /** Pitched with its energy at the fundamental: one line's timbre. */
  toneLike: boolean;
  /** Pitched with its energy spread far above a low common period: a chord or a rich pad sample. */
  chordLike: boolean;
  known: boolean;
}

const UNKNOWN_TIMBRE: Timbre = { pitched: false, noisy: false, looped: false, short: false, long: false, f0: 0, toneLike: false, chordLike: false, known: false };

/** Back-beat skank placement: never on beats 1/3, mostly on beats 2/4 and the "and"s, some of each kind. */
function isBackBeatSkank(u: InstrumentUsage, t: Timbre): boolean {
  return !t.noisy && u.onsets >= 8 && u.barStart <= 0.05 && u.offBeat >= 0.15 && u.barMid >= 0.15 && u.barMid + u.offBeat >= 0.5;
}

function playingEvidence(u: InstrumentUsage, t: Timbre): Evidence[] {
  const ev: Evidence[] = [];
  if (u.onsets === 0) return ev;

  // Pitch variety, read through the timbre. A drum is triggered at one
  // pitch; but so is a dub bass root, and a chip hat is a noise sample played
  // at several. Only a pitched sound's pitch count says anything about a
  // line, and only a non-pitched sound's fixed pitch says "hit".
  if (u.onsets >= 4 && u.pitches <= 2) {
    if (t.noisy) ev.push({ source: 'pitches', scores: { drums: 0.8, fx: 0.15 }, note: `${u.pitches} pitch(es), noise` });
    else if (t.pitched && t.short) ev.push({ source: 'pitches', scores: { drums: 0.5, bass: 0.1, lead: -0.4 }, note: `${u.pitches} pitch(es), short tone: a kick or tom` });
    else if (t.pitched) ev.push({ source: 'pitches', scores: { lead: -0.4, harmony: 0.1 }, note: `${u.pitches} pitch(es), tone: a root or a stab - the register decides` });
    else if (t.looped) ev.push({ source: 'pitches', scores: { bass: 0.2, harmony: 0.1, lead: -0.3 }, note: `${u.pitches} pitch(es), sustaining loop` });
    else ev.push({ source: 'pitches', scores: { drums: 0.3, bass: 0.1, fx: 0.1 }, note: `${u.pitches} pitch(es), sound unknown` });
  } else if (u.pitches >= 5) {
    ev.push({ source: 'pitches', scores: { bass: 0.25, lead: 0.3, harmony: 0.3, drums: t.noisy ? -0.1 : -0.6 }, note: `${u.pitches} pitches` });
  } else if (u.pitches >= 3) {
    ev.push({ source: 'pitches', scores: { bass: 0.15, lead: 0.1, harmony: 0.15, drums: t.noisy ? 0 : -0.3 } });
  }

  // Register, relative to the song's lowest pitched instrument. Only a
  // pitched part has a register worth reading.
  if ((t.toneLike && u.pitches >= 1) || (!t.known && u.pitches >= 2) || ((t.chordLike || (t.pitched && !t.toneLike)) && u.pitches >= 3)) {
    if (u.register <= 5) ev.push({ source: 'register', scores: { bass: 0.6, lead: -0.2, harmony: -0.1 }, note: `+${u.register.toFixed(0)} st over the lowest` });
    else if (u.register <= 11) ev.push({ source: 'register', scores: { bass: 0.2, harmony: 0.1 }, note: `+${u.register.toFixed(0)} st` });
    else if (u.register >= 19) ev.push({ source: 'register', scores: { lead: 0.35, harmony: 0.2, bass: -0.5 }, note: `+${u.register.toFixed(0)} st` });
    else ev.push({ source: 'register', scores: { lead: 0.15, harmony: 0.15, bass: -0.3 }, note: `+${u.register.toFixed(0)} st` });
  }

  // Chords: the same instrument sounding on several channels at once, or the
  // arpeggio effect (0xy) - the tracker chord on one channel.
  if (u.polyphony >= 0.3) ev.push({ source: 'polyphony', scores: { harmony: 0.4, lead: -0.2 }, note: `${(u.polyphony * 100).toFixed(0)} % chord rows` });
  if (u.arpeggio >= 0.5) ev.push({ source: 'polyphony', scores: { harmony: 0.6, lead: -0.2, bass: -0.3, drums: -0.3 }, note: `${(u.arpeggio * 100).toFixed(0)} % arpeggio effect` });

  // Motion: a melody moves in steps with the odd leap; a bass line walks; a
  // part that only leaps between many pitches is broken chords.
  if (!t.noisy && u.pitches >= 5 && u.stepwise >= 0.5) ev.push({ source: 'motion', scores: { lead: 0.3, bass: 0.15 } });
  if (!t.noisy && u.pitches >= 5 && u.stepwise <= 0.1 && u.leaps >= 0.3) ev.push({ source: 'motion', scores: { harmony: 0.45, lead: -0.25 }, note: 'leaps only: broken chords' });

  // Rhythm: off-beat stabs of a sustaining sound are a skank.
  if (!t.noisy && !t.short && (t.pitched || t.looped || u.pitches >= 2) && u.offBeat >= 0.6 && u.onsets >= 8) ev.push({ source: 'rhythm', scores: { harmony: 0.35, bass: -0.1 }, note: 'off-beat' });
  // A skank chop also sits on the back beats (2 and 4) with off-beat ghost
  // chops, and is a short one-shot (rumors riddim.mod channel 1: 250 ms chops
  // on rows 4 and 12, ghosts on the "and"s, never on beats 1 or 3 - read as
  // a drum). A snare shares the back beat but is noise, and does not stab
  // the "and"s; a kit part that never touches the downbeat with neither is
  // left to the drum votes.
  if (isBackBeatSkank(u, t)) ev.push({ source: 'rhythm', scores: { harmony: 0.7, drums: -0.5 }, note: 'chops on the back beats and off-beats, never the downbeat: a skank' });

  // Sparse one-shots are effects: a few hits in the whole song, no line.
  if (u.onsets <= 3 && u.positions <= 2) ev.push({ source: 'sparse', scores: { fx: 0.5, drums: -0.2 }, note: `${u.onsets} onsets` });
  return ev;
}

// ─── 3. Timbre and name evidence ────────────────────────────────────────────

function roleFromLegacy(role: ChannelRole): InstrumentRole | null {
  switch (role) {
    case 'percussion': return 'drums';
    case 'bass': return 'bass';
    case 'lead': case 'arpeggio': return 'lead';
    case 'chord': case 'pad': case 'skank': return 'harmony';
    default: return null;
  }
}

function drumPartOf(sub: ChannelSubrole | undefined): DrumPart | undefined {
  switch (sub) {
    case 'kick': return 'kick';
    case 'snare': return 'snare';
    case 'hat': return 'hat';
    case 'clap': case 'perc': return 'perc';
    case 'mixed': return 'mixed';
    default: return undefined;
  }
}

/** The spectrum's reading of a sample, as it SOUNDS (the loop repeating). */
function timbreOf(inst: InstrumentConfig | undefined): { timbre: Timbre; features?: SampleSpectrumFeatures; legacy?: ReturnType<typeof analyzeSampleForClassification> } {
  const url = inst?.sample?.url;
  if (!inst || typeof url !== 'string' || url.length === 0) return { timbre: UNKNOWN_TIMBRE };
  const loop = sampleLoopOf(inst.sample);
  const spec = analyzeSampleForClassification(url, loop);
  if (!spec) return { timbre: UNKNOWN_TIMBRE };
  const f = spec.features;
  const looped = loop !== undefined;
  // A period, or a spectrum concentrated enough to be a tone even when the
  // autocorrelation cannot see the period (a plucked bass whose loop restarts
  // its decay).
  const periodic = f.harmonicity >= 0.55 && f.periodFrames > 0;
  const tonal = f.flatness < 0.2 && f.peakHz > 0;
  const pitched = periodic || tonal;
  const noisy = !pitched && f.flatness >= 0.3;
  const f0 = periodic ? f.sampleRate / f.periodFrames : tonal ? f.peakHz : 0;
  // A single cycle's period IS its pitch, however bright the waveform (a
  // square's centroid sits several times above its f0). A sampled chord's
  // common period sits far below everything heard.
  const singleCycle = loop !== undefined && loop.end - loop.start <= 256;
  const toneLike = pitched && f0 > 0 && (singleCycle || f.centroidHz <= 8 * f0);
  const chordLike = pitched && f0 > 0 && !singleCycle && f0 < 80 && f.centroidHz > 8 * f0;
  const short = !looped && f.decayMs > 0 && f.decayMs < 300 && f.tailRatio < 0.5;
  const long = !looped && f.durationSec >= 1;
  return { timbre: { pitched, noisy, looped, short, long, f0, toneLike, chordLike, known: true }, features: f, legacy: spec };
}

/** Spectrum, synth parameters, explicit drum types - what the sound itself says. */
function timbreEvidence(inst: InstrumentConfig, sound: ReturnType<typeof timbreOf>, hints: { drumPart?: DrumPart; harmonyKind?: HarmonyKind }): Evidence[] {
  const ev: Evidence[] = [];

  // Explicit: the instrument says what it is.
  if (inst.drumMachine?.drumType) {
    hints.drumPart = drumPartOf(({ kick: 'kick', snare: 'snare', hihat: 'hat', clap: 'clap' } as Record<string, ChannelSubrole>)[inst.drumMachine.drumType] ?? 'perc');
    ev.push({ source: 'explicit', scores: { drums: 2 }, note: `drumType ${inst.drumMachine.drumType}` });
    return ev;
  }
  if (DRUM_SYNTHS.has(inst.synthType)) {
    hints.drumPart = 'mixed';   // a drum machine is a kit
    ev.push({ source: 'explicit', scores: { drums: 1.5 }, note: `drum synth ${inst.synthType}` });
    return ev;
  }
  const native = classifyByNativeSynth(inst);
  if (native) {
    const r = roleFromLegacy(native.role);
    if (r) { ev.push({ source: 'synth', scores: { [r]: native.confidence }, note: inst.synthType }); if (r === 'drums') hints.drumPart ??= drumPartOf(native.subrole); }
  }

  const { timbre: t, features: f, legacy } = sound;
  if (f && legacy) {
    const scores: Partial<RoleScores> = {};
    const notes: string[] = [];
    if (t.noisy) {
      // Noise: a drum when it is a short hit or a bright dense loop (hats),
      // an effect when it is a long one-shot, a distorted chord or organ
      // chop when it is a low-centred sustaining loop.
      if (t.long) { scores.fx = 0.5; scores.drums = 0.1; notes.push('long noise'); }
      else if (t.looped && f.centroidHz < 1500) { scores.harmony = 0.45; scores.drums = 0.15; notes.push('low noisy loop: a distorted chord'); }
      else { scores.drums = 0.7; scores.fx = 0.1; notes.push('noise'); }
    } else if (t.pitched) {
      scores.drums = -0.5;
      // A low fundamental carrying the energy, in a sustaining sound, is a
      // bass timbre; a kick is low too but dies fast and never loops. A low
      // common period under a spread spectrum is a chord sample, not a bass.
      if (t.toneLike && t.f0 < 110 && (t.looped || !t.short)) { scores.bass = 0.4; notes.push(`f0 ${t.f0.toFixed(0)} Hz`); }
      else if (t.toneLike && t.f0 < 110 && t.short) { scores.drums = 0.3; scores.bass = 0.2; notes.push(`low short f0 ${t.f0.toFixed(0)} Hz`); }
      if (t.chordLike) { scores.harmony = 0.3; scores.bass = (scores.bass ?? 0) - 0.2; notes.push(`chord-like: centroid ${f.centroidHz.toFixed(0)} Hz over f0 ${t.f0.toFixed(0)} Hz`); }
      if (t.looped || f.decayMs >= 500) { scores.harmony = (scores.harmony ?? 0) + 0.2; scores.lead = 0.15; notes.push('sustains'); }
      if (t.long && f.decayMs >= 1000 && f.harmonicity < 0.7) { scores.fx = 0.3; notes.push('long, semi-periodic'); }
    } else {
      // Neither clearly a tone nor clearly noise: a thump, a chop, a hit.
      if (t.looped) { scores.harmony = 0.3; scores.lead = 0.1; scores.drums = -0.3; notes.push('sustaining loop, in between: a chop or an organ'); }
      else if (t.short) { scores.drums = 0.5; notes.push('short hit'); }
      else if (t.long) { scores.fx = 0.4; notes.push('long one-shot'); }
    }
    // The old spectrum rules, as a weak vote on drum parts and pads.
    const r = roleFromLegacy(legacy.role);
    // Its drum part is judged as the sample sounds in the song (soundingDrumPart), not here.
    if (r === 'drums' && legacy.confidence >= 0.6) scores.drums = (scores.drums ?? 0) + 0.2;
    if (legacy.role === 'pad') hints.harmonyKind ??= 'pad';
    if (Object.keys(scores).length) ev.push({ source: 'spectrum', scores, note: `${notes.join(', ')}; centroid ${f.centroidHz.toFixed(0)} Hz, flat ${f.flatness.toFixed(2)}, harm ${f.harmonicity.toFixed(2)}, decay ${f.decayMs.toFixed(0)} ms${t.looped ? ', loop' : ''}` });
  }

  // Synth parameters (AHX, SoundMon, envelopes): what the synth is set to do.
  const timbre = extractSynthTimbre(inst);
  if (timbre) {
    const v = classifyBySynthParams(timbre);
    const r = roleFromLegacy(v.role);
    if (r === 'drums' && v.confidence >= 0.8) {
      // Owner decision 2026-12-09: a synth set to play noise (or a swept
      // kick) on a short envelope is a drum, whatever pitches it is played
      // at. aces_high.ahx ch1 plays its noise snare at 18 pitches and its
      // kick at 16; the pitch-count vote made the drum channel a lead.
      ev.push({ source: 'explicit', scores: { drums: v.confidence }, note: `synth parameters: ${v.subrole ?? 'perc'}` });
      hints.drumPart ??= drumPartOf(v.subrole);
    } else if (r && v.confidence >= 0.5) {
      ev.push({ source: 'synth', scores: { [r]: v.confidence * 0.7 }, note: 'synth parameters' });
      if (r === 'drums') hints.drumPart ??= drumPartOf(v.subrole);
    }
  }
  return ev;
}

/**
 * Semitones a sample's notes sound above what is written: its own
 * fundamental at its base note (a bass sample recorded at 47 Hz sounds two
 * octaves under a bell sample at the same note; a 32-frame chip cycle sounds
 * two octaves above a 128-frame one), plus a replayer's transpose. 0 when the
 * sound has no period.
 */
export function soundingOffset(inst: InstrumentConfig | undefined, timbre: Timbre): number {
  let offset = soundingSemitones(inst);
  // Only a tone's fundamental places its notes: a chord sample's common
  // period sits far below what is heard.
  if (timbre.toneLike && timbre.f0 > 0) {
    offset += 12 * Math.log2(timbre.f0 / 261.63);
    const base = parseBaseNote(inst?.sample?.baseNote);
    if (base !== null) offset -= base - 48;
  }
  return Math.round(offset);
}

/** "C3" / "C-3" / "F#4" -> MIDI-style number (C3 = 48, the converter's Amiga reference). */
function parseBaseNote(name: string | undefined): number | null {
  if (!name) return null;
  const m = /^([A-G])(#|b)?-?(-?\d+)$/i.exec(name.trim());
  if (!m) return null;
  const idx = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase()]!;
  const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  return (Number(m[3]) + 1) * 12 + idx + acc;
}

/**
 * The role a name states, or null. Tracker names are smushed - "jstbass5",
 * "WAHBASS1.WAV", "SuperHyperBass" - so these match substrings, not words.
 */
export function roleFromName(name: string): { role: InstrumentRole; drumPart?: DrumPart; harmonyKind?: HarmonyKind } | null {
  const n = name.trim().toLowerCase();
  if (!n) return null;
  if (/kick|bassdrum|\bbd\b|bdrum/.test(n)) return { role: 'drums', drumPart: 'kick' };
  if (/snare|\bsd\b|sdrum/.test(n)) return { role: 'drums', drumPart: 'snare' };
  if (/hihat|hi-hat|\bhat|hat\b|\bhh\b|openhat|closedhat/.test(n)) return { role: 'drums', drumPart: 'hat' };
  if (/clap|cymb|crash|ride|\btom|drum|perc|shaker|tamb|conga|bongo|cowbell|rimshot|\bkit\b/.test(n)) return { role: 'drums', drumPart: 'perc' };
  if (/bass|\bsub\b|303/.test(n)) return { role: 'bass' };
  if (/arp/.test(n)) return { role: 'harmony', harmonyKind: 'arpeggio' };
  if (/chord|chrd|stab|minor|major|maj7|min7|\bmin\b|\bmaj\b/.test(n)) return { role: 'harmony', harmonyKind: 'chord' };
  if (/\bpad|pad\d|string|strng|choir|organ|piano|harpsi|rhodes|wurli|clav|keys|synth\b|atmo|ambien/.test(n)) return { role: 'harmony', harmonyKind: 'pad' };
  if (/lead|\bld\b|solo|melod|guitar|gtr|flute|sax|violin|horn|trumpet|brass|whistle|pluck|harp\b/.test(n)) return { role: 'lead' };
  if (/\bfx\b|effect|sweep|siren|laser|explo|speech|vocal|voice|vox|scratch|noise/.test(n)) return { role: 'fx' };
  return null;
}

/**
 * Whether this song's instrument names are instrument names. Tracker name
 * slots carry greetings and credits as often as names: a song where few
 * names say what the sound is (or all are "Sample N") is not trusted.
 */
export function namesInformative(instruments: Iterable<InstrumentConfig>, used: ReadonlySet<number>): boolean {
  let named = 0, informative = 0;
  for (const inst of instruments) {
    if (!used.has(inst.id)) continue;
    const n = (inst.name ?? '').trim();
    if (!n || /^(sample|instrument|inst)\s*\d+$/i.test(n)) continue;
    named++;
    if (roleFromName(n)) informative++;
  }
  return named >= 1 && informative / named >= 0.4;
}

// ─── 4. Fusion ──────────────────────────────────────────────────────────────

function fuse(ev: Evidence[]): RoleScores {
  const s: RoleScores = { drums: 0, bass: 0, lead: 0, harmony: 0, fx: 0 };
  for (const e of ev) for (const r of ROLES) s[r] += e.scores[r] ?? 0;
  return s;
}

function verdictOf(id: number, inst: InstrumentConfig | undefined, usage: InstrumentUsage, sound: ReturnType<typeof timbreOf>, trustNames: boolean, format: string, label?: OwnerLabel): InstrumentVerdict {
  const hints: { drumPart?: DrumPart; harmonyKind?: HarmonyKind } = {};
  const evidence: Evidence[] = [];
  // The owner's word settles it; the other evidence is still listed.
  if (label) {
    evidence.push({ source: 'explicit', scores: { [label.role]: 3 }, note: 'labelled by the owner' });
    if (label.drumPart) hints.drumPart = label.drumPart;
  }
  if (inst) {
    evidence.push(...timbreEvidence(inst, sound, hints));
    if (trustNames) {
      const byName = roleFromName(inst.name ?? '');
      if (byName) {
        evidence.push({ source: 'name', scores: { [byName.role]: 1.0 }, note: inst.name });
        if (byName.drumPart) hints.drumPart ??= byName.drumPart;
        if (byName.harmonyKind) hints.harmonyKind ??= byName.harmonyKind;
      }
    }
  }
  evidence.push(...playingEvidence(usage, sound.timbre));

  const explicit = evidence.find((e) => e.source === 'explicit');
  const scores = fuse(evidence);
  let role: InstrumentRole = 'lead';
  if (explicit) {
    role = (Object.keys(explicit.scores) as InstrumentRole[])[0];
  } else {
    let best = -Infinity;
    for (const r of ROLES) if (scores[r] > best) { best = scores[r]; role = r; }
    if (best <= 0) role = usage.onsets ? 'lead' : 'fx';
  }
  const positive = ROLES.reduce((sum, r) => sum + Math.max(0, scores[r]), 0);
  const confidence = positive > 0 ? Math.max(0, scores[role]) / positive : 0;

  const v: InstrumentVerdict = { id, name: inst?.name ?? '', role, confidence: label ? 1 : confidence, scores, evidence, usage };
  if (role === 'drums') {
    const byEar = hints.drumPart ? undefined : soundingDrumPart(inst, sound, usage, format);
    if (byEar) { evidence.push(byEar.evidence); v.heardCentroidHz = byEar.heardCentroidHz; }
    // Beat position names a part only when it is decisive.
    v.drumPart = hints.drumPart ?? byEar?.part ?? (usage.barStart >= 0.7 ? 'kick' : usage.barMid >= 0.7 ? 'snare' : usage.density >= 0.5 ? 'hat' : 'perc');
  } else if (role === 'harmony') {
    v.harmonyKind = hints.harmonyKind ?? (usage.offBeat >= 0.6 || isBackBeatSkank(usage, sound.timbre) ? 'skank' : usage.density >= 0.5 && usage.leaps >= 0.3 ? 'arpeggio' : 'chord');
  }
  return v;
}

/**
 * A drum's part from its spectrum AS PLAYED. A tracker plays a drum sample at
 * its written note: micro15.mod's snare is a 197 Hz, 260 ms thump at its
 * recorded speed - a kick by the numbers - and sounds at 1.6 kHz and 32 ms,
 * three octaves up, where the song writes it. Frequencies scale with the
 * playback rate, times against it; the spectral rules then read the sound
 * the listener hears. A hat keeps time: a bright click heard only a few
 * times a pattern is a rimshot or a percussion accent.
 */
function soundingDrumPart(inst: InstrumentConfig | undefined, sound: ReturnType<typeof timbreOf>, usage: InstrumentUsage, format: string): { part: DrumPart; heardCentroidHz: number; evidence: Evidence } | undefined {
  const f = sound.features;
  if (!f || usage.onsets === 0) return undefined;
  const rate = samplePlaybackRate(inst, usage.writtenMedian, usage.periodMedian || undefined, format);
  const heard: SampleSpectrumFeatures = {
    ...f,
    centroidHz: f.centroidHz * rate, peakHz: f.peakHz * rate,
    decayMs: f.decayMs / rate, durationSec: f.durationSec / rate, sampleRate: f.sampleRate * rate,
  };
  const c = classifyBySpectralFeatures(heard);
  if (c.role !== 'percussion') return undefined;
  let part = drumPartOf(c.subrole);
  if (!part) return undefined;
  if (part === 'hat' && usage.onsets / Math.max(1, usage.positions) < 16) part = 'perc';
  return {
    part,
    heardCentroidHz: heard.centroidHz,
    evidence: { source: 'spectrum', scores: {}, note: `as played (x${rate.toFixed(1)}): centroid ${heard.centroidHz.toFixed(0)} Hz, decay ${heard.decayMs.toFixed(0)} ms - ${part}` },
  };
}

/**
 * Drum parts are relative within a kit. Spectral rules judge each drum
 * alone, so a chip kit's snare - a low, dull noise burst - can read as a
 * second kick, and a rimshot as a second snare. Among the drums judged by
 * ear: the lowest-sounding "kick" is the kick, and one sounding an octave or
 * more above it is the snare; the most-played "snare" is the snare, and one
 * heard under a quarter as often is a percussion accent (a rim, a clap).
 * Parts from a label, a name or the instrument itself are left alone.
 */
function resolveKit(verdicts: Iterable<InstrumentVerdict>): Map<number, DrumPart> {
  const byEar = [...verdicts].filter((v) => v.role === 'drums' && v.heardCentroidHz !== undefined);
  const moved = new Map<number, DrumPart>();
  const part = (v: InstrumentVerdict) => moved.get(v.id) ?? v.drumPart;
  const kicks = byEar.filter((v) => part(v) === 'kick').sort((a, b) => a.heardCentroidHz! - b.heardCentroidHz!);
  for (const v of kicks.slice(1)) if (v.heardCentroidHz! >= 2 * kicks[0].heardCentroidHz!) moved.set(v.id, 'snare');
  const snares = byEar.filter((v) => part(v) === 'snare').sort((a, b) => b.usage.onsets - a.usage.onsets);
  for (const v of snares.slice(1)) if (v.usage.onsets * 4 < snares[0].usage.onsets) moved.set(v.id, 'perc');
  return moved;
}

// ─── 5. Channel timeline ────────────────────────────────────────────────────

function timelineOf(walk: Walk, channelCount: number, parts: Map<string, InstrumentVerdict>, hardware: (InstrumentRole | null)[]): ChannelSection[][] {
  const positions = walk.order.length;
  const timeline: ChannelSection[][] = [];
  for (let ch = 0; ch < channelCount; ch++) {
    // Per position: onsets per instrument.
    const perPos: Map<number, number>[] = Array.from({ length: positions }, () => new Map());
    const perPosPart: Map<string, number>[] = Array.from({ length: positions }, () => new Map());
    for (const o of walk.onsets) {
      if (o.channel !== ch) continue;
      perPos[o.position].set(o.instrument, (perPos[o.position].get(o.instrument) ?? 0) + 1);
      perPosPart[o.position].set(o.part, (perPosPart[o.position].get(o.part) ?? 0) + 1);
    }
    const roleAt = (pos: number): { role: InstrumentSection; instruments: number[]; also?: InstrumentRole } => {
      const counts = perPos[pos];
      if (counts.size === 0) return { role: 'silent', instruments: [] };
      const instruments = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
      if (hardware[ch]) return { role: hardware[ch]!, instruments };
      const byRole = new Map<InstrumentRole, number>();
      for (const [key, n] of perPosPart[pos]) {
        const r = parts.get(key)?.role ?? 'lead';
        byRole.set(r, (byRole.get(r) ?? 0) + n);
      }
      const ranked = [...byRole.entries()].sort((a, b) => b[1] - a[1]);
      return { role: ranked[0][0], instruments, also: ranked[1]?.[0] };
    };
    type InstrumentSection = InstrumentRole | 'silent';
    const raw = Array.from({ length: positions }, (_, p) => roleAt(p));
    // A one-position blip between equal neighbours is a fill, not a part.
    for (let p = 1; p + 1 < positions; p++) {
      if (raw[p].role !== raw[p - 1].role && raw[p - 1].role === raw[p + 1].role && raw[p - 1].role !== 'silent') raw[p] = { ...raw[p], role: raw[p - 1].role };
    }
    const sections: ChannelSection[] = [];
    for (let p = 0; p < positions; p++) {
      const last = sections[sections.length - 1];
      if (last && last.role === raw[p].role) {
        last.toOrder = p;
        for (const id of raw[p].instruments) if (!last.instruments.includes(id)) last.instruments.push(id);
        if (!last.also && raw[p].also) last.also = raw[p].also;
      } else {
        sections.push({ channel: ch, fromOrder: p, toOrder: p, role: raw[p].role, instruments: [...raw[p].instruments], ...(raw[p].also ? { also: raw[p].also } : {}) });
      }
    }
    timeline.push(sections);
  }
  return timeline;
}

function toLegacy(role: InstrumentRole | 'silent', v: InstrumentVerdict | undefined): ChannelRole {
  switch (role) {
    case 'drums': return 'percussion';
    case 'bass': return 'bass';
    case 'lead': return 'lead';
    case 'harmony':
      return v?.harmonyKind === 'skank' ? 'skank' : v?.harmonyKind === 'pad' ? 'pad' : v?.harmonyKind === 'arpeggio' ? 'arpeggio' : 'chord';
    case 'fx': return 'fx';
    case 'silent': return 'empty';
  }
}

/** The legacy subrole a verdict maps to (for channel naming and dub targeting). */
export function legacySubrole(v: InstrumentVerdict | undefined): ChannelSubrole | undefined {
  if (!v) return undefined;
  if (v.role === 'drums') return v.drumPart === 'perc' ? 'perc' : v.drumPart;
  if (v.role === 'bass') return v.usage.medianPitch <= 12 ? 'sub' : 'synth';
  if (v.role === 'lead') return 'synth';
  return undefined;
}

// ─── Entry point ────────────────────────────────────────────────────────────

const _cache = new WeakMap<Pattern[], { key: string; value: SongAnalysis }>();

/** The owner's word on an instrument, as explicit evidence. */
export interface OwnerLabel { role: InstrumentRole; drumPart?: DrumPart }

export function analyzeSong(
  patterns: Pattern[],
  order: number[],
  instruments: ReadonlyMap<number, InstrumentConfig>,
  labels?: ReadonlyMap<number, OwnerLabel>,
): SongAnalysis {
  const { speed, bpm } = startTiming();
  const startPos = subsongStart(order);
  const cacheKey = `${songLayout()?.formatId ?? ''}|${speed}:${bpm}@${startPos}|${order.join(',')}|${labels ? [...labels.entries()].map(([id, l]) => `${id}:${l.role}:${l.drumPart ?? ''}`).join(',') : ''}`;
  const cached = _cache.get(patterns);
  if (cached && cached.key === cacheKey) return cached.value;
  const channelCount = patterns[0]?.channels?.length ?? 0;

  // Every instrument's sound and, from it, what its notes sound like.
  const sounds = new Map<number, ReturnType<typeof timbreOf>>();
  const offsets = new Map<number, number>();
  for (const [id, inst] of instruments) {
    const sound = timbreOf(inst);
    sounds.set(id, sound);
    offsets.set(id, soundingOffset(inst, sound.timbre));
  }
  const walk = walkSong(patterns, order, offsets, startPos);
  splitRegisters(walk.onsets, (id) => sounds.get(id)?.timbre.noisy ?? false);
  const used = new Set(walk.onsets.map((o) => o.instrument));

  // The song's register floor: the lowest median among pitched PARTS played
  // at two or more pitches (a hit at one pitch is not a floor).
  const medians: number[] = [];
  const byPart = new Map<string, number[]>();
  for (const o of walk.onsets) {
    if (sounds.get(o.instrument)?.timbre.noisy) continue;
    // Keyed before the register split: a few low notes split off must not move the floor.
    const k = `${o.instrument}:${o.channel}`;
    (byPart.get(k) ?? byPart.set(k, []).get(k)!).push(o.pitch);
  }
  for (const pitches of byPart.values()) if (new Set(pitches).size >= 2) medians.push(median(pitches));
  const lowest = medians.length ? Math.min(...medians) : 0;

  const trustNames = namesInformative(instruments.values(), used);
  const format = patterns[0]?.importMetadata?.sourceFormat ?? 'MOD';
  const verdicts = new Map<number, InstrumentVerdict>();
  const parts = new Map<string, InstrumentVerdict>();
  for (const id of [...used].sort((a, b) => a - b)) {
    const sound = sounds.get(id) ?? { timbre: UNKNOWN_TIMBRE };
    const label = labels?.get(id);
    verdicts.set(id, verdictOf(id, instruments.get(id), usageOf(id, walk, lowest), sound, trustNames, format, label));
    for (const key of new Set(walk.onsets.filter((o) => o.instrument === id).map((o) => o.part))) {
      parts.set(key, verdictOf(id, instruments.get(id), usageOf(id, walk, lowest, key), sound, trustNames, format, label));
    }
  }

  const kit = resolveKit(verdicts.values());
  for (const [id, drumPart] of kit) {
    const note = (from: DrumPart | undefined) => ({ source: 'spectrum' as const, scores: {}, note: `in this kit: ${from} -> ${drumPart}` });
    const v = verdicts.get(id)!;
    v.evidence.push(note(v.drumPart));
    v.drumPart = drumPart;
    for (const [k, p] of parts) if (k.startsWith(`${id}:`) && p.role === 'drums') { p.evidence.push(note(p.drumPart)); p.drumPart = drumPart; }
  }

  // A chip's noise channel is its drum channel whatever plays on it.
  const hardware = (patterns[0]?.channels ?? []).map((ch: ChannelData) => {
    const h = hardwareChannelClass(ch);
    return h ? roleFromLegacy(h.role) : null;
  });
  const timeline = timelineOf(walk, channelCount, parts, hardware);

  // A tie in positions never goes to lead: lead is the catch-all role a part
  // gets when nothing more specific fits. lickaget.mod channel 3 trades a
  // lead-ish part and a skank part 1-1; first-seen used to hand it the lead.
  const channelRoles = timeline.map((sections) => {
    const weight = new Map<InstrumentRole | 'silent', number>();
    for (const s of sections) if (s.role !== 'silent') weight.set(s.role, (weight.get(s.role) ?? 0) + (s.toOrder - s.fromOrder + 1));
    let best: InstrumentRole | 'silent' = 'silent', n = 0;
    for (const [r, w] of weight) if (w > n || (w === n && best === 'lead')) { n = w; best = r; }
    return best;
  });
  const legacyRoles = timeline.map((sections, ch) => {
    const role = channelRoles[ch];
    const lead = sections.filter((s) => s.role === role).flatMap((s) => s.instruments)[0];
    return toLegacy(role, lead !== undefined ? parts.get(`${lead}:${ch}`) : undefined);
  });

  const analysis: SongAnalysis = { instruments: verdicts, parts, onsets: walk.onsets, timeline, channelRoles, legacyRoles, namesInformative: trustNames };
  _cache.set(patterns, { key: cacheKey, value: analysis });
  return analysis;
}

/** The dominant instrument verdict of a channel over the whole song. */
export function channelInstrument(a: SongAnalysis, ch: number): InstrumentVerdict | undefined {
  const counts = new Map<number, number>();
  for (const s of a.timeline[ch] ?? []) {
    const span = s.toOrder - s.fromOrder + 1;
    s.instruments.forEach((id, i) => counts.set(id, (counts.get(id) ?? 0) + span / (i + 1)));
  }
  let best: number | undefined, n = 0;
  for (const [id, w] of counts) if (w > n) { n = w; best = id; }
  return best !== undefined ? (a.parts.get(`${best}:${ch}`) ?? a.instruments.get(best)) : undefined;
}
