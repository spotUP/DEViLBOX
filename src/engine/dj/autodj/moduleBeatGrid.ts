/**
 * The module's own beat grid (dj-juggling plan P1.1): a tracker song carries
 * its timing (rows, speed, tick tempo, pattern breaks), so its beats and bars
 * are read from the order-list walk, not guessed from the rendered audio.
 * One tempo source per track: the deck grid, the deck BPM, the DJTrackAnalysis
 * and the playlist BPM all come from here when the walk matches the render.
 *
 * Pure over a TrackerSong.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { timeOrderPositions, rowSeconds, type OrderWalk } from './trackerMixAnalysis';
import { resolveSongChannelRoles } from '@/engine/dub/songChannelIdentity';
import { getRoleAtPosition } from '@/bridge/analysis/SongRoleTimeline';
import { rowsPerBeat as speedRowsPerBeat, DEFAULT_BEATS_PER_BAR } from '@/lib/dub/musicalClock';
import { PHRASE_BOUNDARY_SUPPORT, PHRASE_LENGTHS, PHRASE_UNALIGNED_CONFIDENCE } from './structure';
import { PLAUSIBLE_BPM_MIN, PLAUSIBLE_BPM_MAX } from './beatGrid';
import { classifyInstrument } from '@/bridge/analysis/ChannelNaming';

/**
 * Confidence of a beat level the song's own drums confirm, and of one that
 * rests on the speed convention alone (owner juggling plan section 31: every
 * decision carries the confidence of its evidence). The convention sits below
 * the juggle layer's beat-level minimum (POLICY_MIN.beat.beat, 0.8) and at or
 * above its phrase-level one (0.6): a module whose beat no drum confirms gets
 * phrase trading, never 1-bar or beat cuts.
 */
export const BEAT_CONFIRMED_CONFIDENCE = 1;
export const BEAT_CONVENTION_CONFIDENCE = 0.7;
/** The drums' backbeat fit at the conventional level that counts as confirming it. */
const BACKBEAT_CONFIRMS = 0.5;
/** Meter confidence with no drum repetition to read (owner plan section 56: the default meter is assumed, not known). */
export const METER_ASSUMED_CONFIDENCE = 0.5;
/** Meter confidence when only the pattern lengths say it (each pattern a whole number of bars). */
export const METER_LENGTH_CONFIDENCE = 0.65;
/** How much better the drums must repeat at one bar length than the other before it counts. */
const METER_EVIDENCE_MARGIN = 0.1;
/**
 * Walk-vs-render agreement needed before the song's timing is trusted. Plan
 * default (2 %); probe P0.4 (walk / render ratio over the owner's recent
 * tracker tracks) has not run yet and may move it.
 */
export const MODULE_GRID_TOLERANCE = 0.02;
/** How much better the drums must fit another beat level before it replaces the speed convention. */
const DRUM_EVIDENCE_MARGIN = 0.15;

export interface ModuleBeatGrid {
  /** Seconds, on the rendered audio. */
  beats: number[];
  /** Seconds; bar 1 = row 0 of every order position, then every beatsPerBar beats. */
  downbeats: number[];
  /** Musical BPM at the speed / tempo the song plays longest (the same number detectBPM reports). */
  bpm: number;
  /** The song's meter (see songMeter): from its drums and pattern lengths, the musical-clock default only without evidence. */
  beatsPerBar: number;
  /** Rows per beat the grid uses (see songRowsPerBeat). */
  rowsPerBeat: number;
  /** Beat-level confidence: the beat positions are exact, the level is as sure as its evidence (songRowsPerBeat). */
  confidence: number;
  /** Meter confidence (songMeter). */
  meterConfidence: number;
  /** The song's phrases, from its order list (see modulePhrases); null when the order has too little structure to read. */
  phrase: ModulePhraseGrid | null;
  source: 'module';
}

/**
 * A tracker module's phrase grid (owner plan sections 31, 37): phrases of 4,
 * 8 or 16 bars that start on the song's own pattern starts - exact times from
 * the order walk, not an audio guess.
 */
export interface ModulePhraseGrid {
  /** Bars per phrase: the longest of 4/8/16 whose grid sits on the pattern starts and that the pattern changes fall on; 4 when none does. */
  lengthBars: number;
  /**
   * Mean of the grid's alignment (share of its phrase starts that land on a
   * pattern start, or a whole phrase into a longer pattern) and its change fit
   * (share of the pattern changes that land on a phrase start);
   * PHRASE_UNALIGNED_CONFIDENCE when the 4-bar grid itself misses the patterns.
   */
  confidence: number;
  /** Bar index of every phrase start. */
  startBars: number[];
}

/**
 * The phrase grid of an order walk, from the bar each played position starts
 * on. Bar 0 starts a phrase; each next phrase starts lengthBars later when
 * that lands on a pattern start or a whole phrase into a longer pattern, and
 * otherwise (a 3-bar pattern, a pattern break) restarts on the start of the
 * pattern it lands in. A position that repeats the previous pattern continues
 * the music; a change of pattern is an arrangement boundary, and the phrase
 * length is the one those changes fall on (the audio detector's threshold,
 * PHRASE_BOUNDARY_SUPPORT). Null for a song too short to count.
 */
export function modulePhrases(patternIndices: number[], positionBars: number[], totalBars: number): ModulePhraseGrid | null {
  const changes = positionBars.filter((b, p) => p > 0 && b > 0 && b < totalBars && patternIndices[p] !== patternIndices[p - 1]);
  const positionStartOf = (bar: number) => { let s = 0; for (const b of positionBars) if (b <= bar) s = b; return s; };
  const grid = (lag: number) => {
    const startBars = [0];
    let hits = 0, misses = 0;
    for (let cur = 0; cur + lag < totalBars;) {
      const next = cur + lag;
      const ps = positionStartOf(next);
      if ((next - ps) % lag === 0) { hits++; cur = next; } else { misses++; cur = ps; }
      startBars.push(cur);
    }
    const on = new Set(startBars);
    const alignment = hits + misses > 0 ? hits / (hits + misses) : null;
    const changeFit = changes.length ? changes.filter((b) => on.has(b)).length / changes.length : 0;
    return { startBars, alignment, changeFit };
  };
  for (const lag of PHRASE_LENGTHS) {
    const g = grid(lag);
    if (g.alignment !== null && g.alignment >= PHRASE_BOUNDARY_SUPPORT && g.changeFit >= PHRASE_BOUNDARY_SUPPORT) {
      return { lengthBars: lag, confidence: (g.alignment + g.changeFit) / 2, startBars: g.startBars };
    }
  }
  const g = grid(4);
  if (g.alignment === null) return null;
  const confidence = g.alignment >= PHRASE_BOUNDARY_SUPPORT ? (g.alignment + g.changeFit) / 2 : PHRASE_UNALIGNED_CONFIDENCE;
  return { lengthBars: 4, confidence, startBars: g.startBars };
}

/**
 * Whether a channel plays percussion at an order position and row: the
 * per-song identity's role timeline (owner plan section 38: a channel's role
 * changes over the song), the song-wide role where the timeline says nothing.
 */
export type PercussionAt = (channel: number, positionIndex: number, row: number) => boolean;

export function percussionAtFor(song: TrackerSong, walk: OrderWalk): { at: PercussionAt; channels: number } {
  try {
    const identity = resolveSongChannelRoles({
      patterns: song.patterns, patternOrder: walk.positions.map((p) => p.patternIndex),
      instruments: Array.isArray(song.instruments) ? song.instruments : [],
    });
    const tl = identity.timeline;
    const base = identity.baseRoles;
    const at: PercussionAt = (ch, p, row) => (tl ? getRoleAtPosition(tl, ch, p, row, 0.3) ?? base[ch] : identity.roles[ch]) === 'percussion';
    const channels = Math.max(base.length, identity.roles.length);
    return { at, channels };
  } catch {
    return { at: () => false, channels: 0 };
  }
}

/** The drum hits of the walk: per order position, per row, the drum sounds that start there (hat-like sounds left out). */
function drumHits(song: TrackerSong, walk: OrderWalk, perc: { at: PercussionAt; channels: number }): Array<Array<string[]>> {
  const counts = new Map<string, number>();
  const raw: Array<Array<string[]>> = walk.positions.map((pos, p) => {
    const pattern = song.patterns[pos.patternIndex];
    const rows: string[][] = [];
    for (let i = 0; i < pos.rows; i++) {
      const r = pos.startRow + i;
      const hits: string[] = [];
      for (let ch = 0; ch < perc.channels; ch++) {
        const cell = pattern?.channels[ch]?.rows?.[r];
        if (!cell || cell.note < 1 || cell.note > 96 || !perc.at(ch, p, r)) continue;
        const key = `${ch}:${cell.instrument ?? 0}`;
        hits.push(key);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      rows.push(hits);
    }
    return rows;
  });
  const played = walk.positions.reduce((n, p) => n + p.rows, 0) || 1;
  const keep = (k: string) => (counts.get(k) ?? 0) >= 4 && (counts.get(k) ?? 0) / played <= 0.4;
  return raw.map((rows) => rows.map((hits) => hits.filter(keep).sort()));
}


/** Musical BPM of a speed, tick tempo and rows per beat. */
export function musicalBpm(speed: number, tickBpm: number, rowsPerBeat: number): number {
  return 60 / (rowsPerBeat * rowSeconds(speed, tickBpm));
}

/** The speed / tick tempo pair the walk spends the most time at. */
export function dominantTempo(song: TrackerSong, walk: OrderWalk): { speed: number; bpm: number } {
  let best: { speed: number; bpm: number; seconds: number } | null = null;
  for (const e of walk.tempoSeconds) if (!best || e.seconds > best.seconds) best = e;
  return {
    speed: best?.speed ?? (song.initialSpeed > 0 ? song.initialSpeed : 6),
    bpm: best?.bpm ?? (song.initialBPM > 0 ? song.initialBPM : 125),
  };
}

/**
 * Backbeat fit of a beat level: for each drum sound, the share of its hits
 * that land on a beat, times the share of those on beats 2 and 4. A snare on
 * the backbeat scores 1 at the right level and 0 at half of it. Also the
 * sound that fits best (its `${channel}:${instrument}` key): the one carrying
 * the backbeat at that level.
 */
function backbeatScore(walk: OrderWalk, hits: Array<Array<string[]>>, rowsPerBeat: number): { score: number; carrier: string | null } {
  const sounds = new Map<string, { hits: number; onBeat: number; odd: number }>();
  walk.positions.forEach((pos, p) => {
    hits[p].forEach((rowHits, i) => {
      const r = pos.startRow + i;
      for (const key of rowHits) {
        if (!sounds.has(key)) sounds.set(key, { hits: 0, onBeat: 0, odd: 0 });
        const s = sounds.get(key)!;
        s.hits++;
        if (r % rowsPerBeat !== 0) continue;
        s.onBeat++;
        if ((r / rowsPerBeat) % 2 === 1) s.odd++;
      }
    });
  });
  let best = 0, carrier: string | null = null;
  for (const [key, s] of sounds) {
    const fit = (s.onBeat / s.hits) * (s.onBeat > 0 ? s.odd / s.onBeat : 0);
    if (fit > best) { best = fit; carrier = key; }
  }
  return { score: best, carrier };
}

/**
 * Whether a drum sound (a `${channel}:${instrument}` key of drumHits) is a
 * snare or clap to the instrument classifier (classifyInstrument: drum type,
 * sample spectrum, name) - the sound a backbeat belongs to.
 */
function isSnareSound(song: TrackerSong, key: string | null): boolean {
  if (!key) return false;
  const id = Number(key.slice(key.indexOf(':') + 1));
  const inst = Array.isArray(song.instruments) ? song.instruments.find((i) => i?.id === id) : undefined;
  if (!inst) return false;
  try {
    const c = classifyInstrument(inst);
    return c.role === 'percussion' && (c.subrole === 'snare' || c.subrole === 'clap');
  } catch {
    return false;
  }
}

/**
 * The share of the played positions a beat of rpb rows fits a whole number
 * of times. A composer writes beats in rows: a 64-row pattern holds 16 beats
 * of 4 rows or 8 of 8, never beats of 3, 5 or 6 rows.
 */
function beatLengthFit(walk: OrderWalk, rpb: number): number {
  const ps = walk.positions;
  return ps.length ? ps.filter((p) => p.rows % rpb === 0).length / ps.length : 0;
}

/**
 * The beat level the song's speed and its pattern lengths agree on. The
 * tracker convention (24 ticks a beat) when the patterns hold whole beats of
 * it. Otherwise speed sets only the tempo and the convention is not the
 * song's beat (speed 5 gives 5 rows, speed 8 gives 3, and a 64-row pattern
 * holds neither a whole number of times): the beat is one of the two levels
 * of plausible tempo the patterns do hold that sit either side of the
 * convention, the nearer in tempo by default and the other a rival the drums
 * may prefer (songRowsPerBeat). The pattern-length support is the phrase
 * detector's (PHRASE_BOUNDARY_SUPPORT).
 */
function patternBeatLevel(walk: OrderWalk, speed: number, plausible: (rpb: number) => boolean): { rowsPerBeat: number; source: 'speed' | 'patterns'; rivals: number[] } {
  const conventionRows = speedRowsPerBeat(speed);
  const conventional = Math.max(1, Math.round(conventionRows));
  if (walk.positions.length === 0 || beatLengthFit(walk, conventional) >= PHRASE_BOUNDARY_SUPPORT) return { rowsPerBeat: conventional, source: 'speed', rivals: [] };
  const longest = walk.positions.reduce((n, p) => Math.max(n, p.rows), 0);
  const fits = (rpb: number) => plausible(rpb) && beatLengthFit(walk, rpb) >= PHRASE_BOUNDARY_SUPPORT;
  let finer = 0, coarser = 0;
  for (let rpb = Math.ceil(conventionRows) - 1; rpb >= 1 && !finer; rpb--) if (fits(rpb)) finer = rpb;
  for (let rpb = Math.floor(conventionRows) + 1; rpb <= longest && !coarser; rpb++) if (fits(rpb)) coarser = rpb;
  const levels = [finer, coarser].filter((r) => r > 0)
    .sort((a, b) => Math.abs(Math.log(a / conventionRows)) - Math.abs(Math.log(b / conventionRows)) || a - b);
  if (levels.length === 0) return { rowsPerBeat: conventional, source: 'speed', rivals: [] };
  return { rowsPerBeat: levels[0], source: 'patterns', rivals: levels.slice(1) };
}

/**
 * PT-1210 frames-per-beat tag: sample 31's name starts with `!FRM` and two
 * digits (filesystem.c:127). Null when absent, malformed or zero.
 */
export function frmFramesPerBeat(song: TrackerSong): number | null {
  const name = Array.isArray(song.instruments) ? song.instruments.find((i) => i?.id === 31)?.name : undefined;
  const m = /^!FRM(\d{2})/.exec(name ?? '');
  const frames = m ? Number(m[1]) : 0;
  return frames > 0 ? frames : null;
}

/**
 * Rows per beat of a song, from the song itself. The tracker convention (a
 * beat is 24 ticks: 4 rows at speed 6, 8 at speed 3; the same rule as the
 * Auto Dub MusicalClock), or the nearest level its pattern lengths hold
 * when they do not hold the convention (patternBeatLevel), is the default;
 * the drums replace it with half that, or with the other level the patterns
 * hold, when their backbeat fits that level clearly better and its tempo is
 * plausible. Speed alone does not give the beat, so its confidence says
 * whether the drums confirmed the level (owner plan section 31).
 */
export function songRowsPerBeat(song: TrackerSong, walk: OrderWalk = timeOrderPositions(song), perc = percussionAtFor(song, walk)): { rowsPerBeat: number; source: 'drums' | 'speed' | 'patterns'; confidence: number } {
  const { speed, bpm } = dominantTempo(song, walk);
  // The author's tag is the beat: frames per beat / frames per row (speed). source 'speed': it is tick-derived.
  const frames = frmFramesPerBeat(song);
  if (frames !== null && speed > 0) return { rowsPerBeat: frames / speed, source: 'speed', confidence: BEAT_CONFIRMED_CONFIDENCE };
  const plausible = (rpb: number) => {
    const b = musicalBpm(speed, bpm, rpb);
    return b >= PLAUSIBLE_BPM_MIN && b < PLAUSIBLE_BPM_MAX;
  };
  const { rowsPerBeat: conventional, source: levelSource, rivals } = patternBeatLevel(walk, speed, plausible);
  const hits = drumHits(song, walk, perc);
  const anyDrums = hits.some((rows) => rows.some((h) => h.length > 0));
  if (!anyDrums) return { rowsPerBeat: conventional, source: levelSource, confidence: BEAT_CONVENTION_CONFIDENCE };
  const { score: base, carrier: baseCarrier } = backbeatScore(walk, hits, conventional);
  // A backbeat is the snare's. When the default level's backbeat is a snare,
  // a level whose backbeat is some other sound does not replace it: an
  // off-beat hat on rows 2, 6, 10, 14 sits on beats 2 and 4 of a level twice
  // as fast (Mortimer Twang 'suggestive vibes 5': that sound scored 1 at 2
  // rows a beat, 187.5 BPM, while the snare plays rows 4 and 12, 0.75 at 4
  // rows, 93.75; owner taps ~94).
  const snareBackbeat = base >= BACKBEAT_CONFIRMS && isSnareSound(song, baseCarrier);
  let pick = { rowsPerBeat: conventional, source: levelSource as 'drums' | 'speed' | 'patterns', score: base };
  let rival = 0;
  // Only a finer beat can replace the convention: a composer at speed 3 may
  // write 4 rows a beat, but a beat coarser than 24 ticks is not a tracker
  // idiom, and a half-time drum pattern (kick on 1, snare on 3) must not
  // halve a song (the corpus tracker track, 125 BPM at speed 6). When the
  // patterns do not hold the convention, the level they hold on its other
  // side is the exception: there the convention is no beat at all.
  for (const rpb of new Set([conventional / 2, ...rivals])) {
    if (!Number.isInteger(rpb) || rpb < 1 || !plausible(rpb)) continue;
    const { score, carrier } = backbeatScore(walk, hits, rpb);
    if (snareBackbeat && carrier !== baseCarrier && !isSnareSound(song, carrier)) continue;
    rival = Math.max(rival, score);
    if (score >= base + DRUM_EVIDENCE_MARGIN && score > pick.score) pick = { rowsPerBeat: rpb, source: 'drums', score };
  }
  // Confirmed: the drums chose a rival level, or they keep a backbeat on the default one with no close rival.
  const confirmed = pick.source === 'drums' || (base >= BACKBEAT_CONFIRMS && rival < base + DRUM_EVIDENCE_MARGIN / 3);
  return { rowsPerBeat: pick.rowsPerBeat, source: pick.source, confidence: confirmed ? BEAT_CONFIRMED_CONFIDENCE : BEAT_CONVENTION_CONFIDENCE };
}

/**
 * The song's meter, read from the song (owner plan section 56: never assume
 * 4/4 without consulting the music). Each order position starts a bar, so a
 * drum pattern that repeats every 3 beats is 3/4 and one that repeats every 4
 * is 4/4; the pattern lengths (a pattern is a whole number of bars) add their
 * weight. With nothing to read, the musical clock's default meter, at the
 * confidence of an assumption.
 */
export function songMeter(song: TrackerSong, walk: OrderWalk, rowsPerBeat: number, perc = percussionAtFor(song, walk)): { beatsPerBar: number; confidence: number; source: 'drums' | 'lengths' | 'default' } {
  const hits = drumHits(song, walk, perc);
  const candidates = [4, 3];
  const repeat = (beats: number): { same: number; pairs: number } => {
    const lag = beats * rowsPerBeat;
    let same = 0, pairs = 0;
    for (const rows of hits) {
      for (let i = 0; i + lag < rows.length; i++) {
        const a = rows[i], b = rows[i + lag];
        if (a.length === 0 && b.length === 0) continue;
        pairs++;
        if (a.length === b.length && a.every((k, j) => k === b[j])) same++;
      }
    }
    return { same, pairs };
  };
  const lengthFit = (beats: number) => {
    const ps = walk.positions.filter((p) => p.rows % rowsPerBeat === 0);
    return ps.length ? ps.filter((p) => (p.rows / rowsPerBeat) % beats === 0).length / ps.length : 0;
  };
  const rep = candidates.map((c) => repeat(c));
  if (rep.every((r) => r.pairs >= 8)) {
    const score = candidates.map((c, i) => 0.7 * (rep[i].same / rep[i].pairs) + 0.3 * lengthFit(c));
    const best = score[0] >= score[1] ? 0 : 1;
    const margin = Math.abs(score[0] - score[1]);
    if (margin >= METER_EVIDENCE_MARGIN) return { beatsPerBar: candidates[best], confidence: Math.min(1, 0.6 + margin), source: 'drums' };
  }
  const l4 = lengthFit(4), l3 = lengthFit(3);
  if (l4 === 1 && l3 < 1) return { beatsPerBar: 4, confidence: METER_LENGTH_CONFIDENCE, source: 'lengths' };
  if (l3 === 1 && l4 < 1) return { beatsPerBar: 3, confidence: METER_LENGTH_CONFIDENCE, source: 'lengths' };
  return { beatsPerBar: DEFAULT_BEATS_PER_BAR, confidence: METER_ASSUMED_CONFIDENCE, source: 'default' };
}

export interface ModuleBeatGridOptions {
  /**
   * The render was capped at this many seconds (the playlist analyser renders
   * a 90 s preview). A capped render cannot confirm the song's length, so the
   * agreement check is skipped and the grid covers the rendered part.
   */
  renderCapSec?: number;
}

/**
 * The song's own grid, or null when the timing walk does not match the
 * rendered audio. Beats sit at the walk's times: the replayer plays the
 * song's timing exactly, and a render longer than the walk is its tail (a
 * decay, a fade), not a slower song, so the grid is never stretched onto it.
 */
export function moduleBeatGrid(song: TrackerSong, renderedDurationSec: number, opts: ModuleBeatGridOptions = {}): ModuleBeatGrid | null {
  const walk = timeOrderPositions(song);
  const { positions, rowTimes } = walk;
  const walkEnd = positions[positions.length - 1]?.end ?? 0;
  if (walkEnd <= 0 || !(renderedDurationSec > 0)) return null;
  const capped = opts.renderCapSec !== undefined && renderedDurationSec >= opts.renderCapSec - 0.5 && walkEnd > renderedDurationSec;
  if (!capped && Math.abs(renderedDurationSec / walkEnd - 1) > MODULE_GRID_TOLERANCE) return null;
  const beats: number[] = [];
  const downbeats: number[] = [];
  const perc = percussionAtFor(song, walk);
  const level = songRowsPerBeat(song, walk, perc);
  const rowsPerBeat = level.rowsPerBeat;
  const meter = songMeter(song, walk, rowsPerBeat, perc);
  const rowsPerBar = rowsPerBeat * meter.beatsPerBar;
  /** The bar each played position starts on (positions inside the rendered audio). */
  const positionBars: number[] = [];
  rowTimes.forEach((times, p) => {
    const startRow = positions[p].startRow;
    for (let i = 0; i < times.length; i++) {
      const row = startRow + i;
      // A beat every rowsPerBeat pattern rows, a bar every beatsPerBar beats; each position starts a bar (bar 1 = its first row).
      if (i !== 0 && row % rowsPerBeat !== 0) continue;
      const t = times[i];
      if (t >= renderedDurationSec) return; // past the rendered audio
      beats.push(t);
      if (i === 0) positionBars.push(downbeats.length);
      if (i === 0 || row % rowsPerBar === 0) downbeats.push(t);
    }
  });
  const phrase = modulePhrases(positions.slice(0, positionBars.length).map((p) => p.patternIndex), positionBars, downbeats.length);
  // The BPM the song plays longest (an intro or a closing slow-down does not drag it); the beats carry every change.
  const { speed, bpm: tickBpm } = dominantTempo(song, walk);
  const bpm = musicalBpm(speed, tickBpm, rowsPerBeat);
  return {
    beats, downbeats, bpm: Math.round(bpm * 100) / 100,
    beatsPerBar: meter.beatsPerBar, rowsPerBeat, confidence: level.confidence, meterConfidence: meter.confidence, phrase, source: 'module',
  };
}
