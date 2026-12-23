/**
 * Auto Dub — autonomous dub-move performer.
 *
 * Phase 1 MVP: blind (no pattern-data classification). A 250 ms tick polls
 * transport, computes bar-clock from enable-time + BPM, evaluates a rule
 * table, picks one move via seeded-able roulette, and fires it through
 * DubRouter. Recorder captures to dubLane for free if armed.
 *
 * Opt-in / off by default: start() is only called from the UI toggle.
 * stop() is a panic-off — disposes every currently-held hold disposer so
 * no channelMute / dubSiren / filterDrop gets stuck.
 *
 * Pure decision logic lives in `chooseMove(ctx, rng)` so tests can drive
 * the rule engine deterministically without faking the tick loop.
 */

import { getPersona, type AutoDubPersona } from './AutoDubPersonas';
import { getToneEngine } from '../ToneEngine';
import { chooseRide, clampRide, MASTER_ALL_PARAM } from './chooseRide';
import { RideBook } from './rideRunner';
import { dubSendBaselines } from '@/lib/dub/channelSendBaseline';
import { readDubParameter, routeParameterToEngine } from '@/midi/performance/parameterRouter';
import { getHeldDubParams } from '@/midi/DJControllerMapper';
import {
  startAutoEqDriver,
  stopAutoEqDriver,
  setAutoEqSnapshot,
  resetAutoEqDriver,
  makeFlatEqBaseline,
} from './AutoEQDriver';
import { useDubStore } from '@/stores/useDubStore';
import { useTransportStore } from '@/stores/useTransportStore';
import { useMixerStore } from '@/stores/useMixerStore';
import { useAudioStore } from '@/stores/useAudioStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useOscilloscopeStore } from '@/stores/useOscilloscopeStore';
import { type ChannelRole } from '@/bridge/analysis/MusicAnalysis';
import { readSongChannelIdentity } from './songChannelIdentity';
import { isGenericChannelName } from '@/bridge/analysis/ChannelNaming';
import {
  updateChannelClassifierFromTap,
  resetRuntimeChannelClassifier,
} from '@/bridge/analysis/ChannelAudioClassifier';
import { useChannelTypeStore } from '@/stores/useChannelTypeStore';
import { useFormatStore } from '@/stores/useFormatStore';
import { cedChannelAccumulator } from '@/bridge/analysis/CedChannelAccumulator';
import { sidVoiceClassifier } from '@/bridge/analysis/SidVoiceClassifier';
import { getActiveC64SidEngine } from '@engine/replayer/NativeEngineRouting';
import { AudioDataBus } from '@/engine/vj/AudioDataBus';
import type { Pattern } from '@/types/tracker';
import { useTrackerAnalysisStore } from '@/stores/useTrackerAnalysisStore';
import { getActiveDubBus } from '@/engine/dub/DubBus';
import { movesNeedingChannelIsolation } from './DubRouter';
import { getCurrentRow, msToNextGridBoundary, partChannelsNow, partInSong, nextPartOnset } from './dubGrid';
import {
  computeMusicalPosition,
  computeMusicalPositionFromBeats,
  DEFAULT_MUSICAL_CLOCK_SETTINGS,
  type MusicalClockSettings,
} from '@/lib/dub/musicalClock';
import type { MusicalPosition } from '@/lib/dub/musicalClock';
import { resolveTransportRow } from '@/lib/dub/transportRow';
import { getPerformanceMemory } from './performanceMemoryBridge';
import {
  setPerformanceAnnotator,
  getPerformanceJournalRecorder,
  clearPerformanceJournal,
} from './performanceJournalBridge';
import {
  releaseAllDubTransients,
  reapOrphanedDubTransients,
  releaseStrandedDubMutes,
  strandedDubMutes,
} from '@/lib/dub/dubChannelTransient';
import { automationFor } from '@/lib/dub/moveAutomation';
import { seededRng } from '@/lib/dub/simulator';
import { JOURNAL_VERSION, type JournalEntry, type PerformanceJournal } from '@/lib/dub/performanceJournal';
import type { AutomatedShape, ShapeCurve } from '@/lib/dub/gestureShape';
import { channelShapeEffectIndex, channelShapeNormFromValue, type ChannelShapeKind } from '@/lib/dub/channelShape';
import type { AutoDubPersonaId } from '@/stores/useDubStore';
import {
  beginGesture,
  cancelAllGestures,
  gestureCount,
  activeGestures,
} from './GestureEngine';
import { EnergyLedger, type EnergyBudget } from '@/lib/dub/moveEnergy';
import {
  readWetEnergy,
  type ArrangementSnapshot,
  type WetEnergyInputs,
  type Intention,
} from '@/lib/dub/performanceContext';
import { IntentionPlanner, type IntentionDecision } from '@/lib/dub/intention';
import { moveServes } from '@/lib/dub/moveIntentions';
import type { PerformanceState } from '@/lib/dub/performanceState';
import {
  runPerformanceCycle,
  type PerformanceCycleInput,
} from '@/lib/dub/performanceCycle';
import { trackerEventSources } from '@/lib/dub/musicalEvents';
import { buildInstrumentLookup, getChannelProfiles } from './channelProfiles';
import {
  behaviourFor,
  behaviourAtIntensity,
  restScaleFor,
  QUIET_FROM,
  intentionPolicyFor,
  energyBudgetFor,
  type PersonaBehaviour,
} from '@/lib/dub/personaBehaviour';
import { allowSurprise, varianceInputsFrom } from '@/lib/dub/contextualVariance';
import {
  classifyRepetition,
  repetitionWeight,
  atMotifPosition,
} from '@/lib/dub/repetition';
import {
  measureConsequence,
  consequenceWeight,
  type Consequence,
  type MixReading,
} from '@/lib/dub/consequence';

/** Live analysis context injected into every tick. Null until analysis has run. */
export interface EQSnapshot {
  genre: string;
  energy: number;           // 0–1
  danceability: number;     // 0–1
  bpm: number;
  beatPhase: number;        // 0–1, position within current beat
  frequencyPeaks: [number, number][];  // [[hz, db], ...] sorted by magnitude desc
  baseline: import('@/engine/effects/Fil4EqEffect').Fil4Params;
}

/**
 * Adapt a move's raw persona params using live analysis data.
 * Returns raw params unchanged when snapshot is null (analysis not yet run).
 * Pure function — no side effects.
 */
export function adaptEQParams(
  moveId: string,
  rawParams: Record<string, number>,
  snapshot: EQSnapshot | null,
  persona: AutoDubPersona,
  /** Transport BPM — use for timing so sweepSec matches the holdMs
   *  calculated from the same bpm in tickImpl (avoids mismatch when
   *  the audio analyzer detects a different BPM than the transport). */
  transportBpm?: number,
): Record<string, number> {
  if (!snapshot) return rawParams;

  const { energy, danceability, frequencyPeaks } = snapshot;
  // Timing uses transport bpm when provided; falls back to snapshot bpm
  // (analysis-detected) only when transport isn't available.
  const bpm = transportBpm ?? snapshot.bpm;

  if (moveId === 'eqSweep') {
    // Dominant peak = highest-magnitude entry (first in sorted-by-db array)
    const dominant = frequencyPeaks.length > 0 ? frequencyPeaks[0][0] : null;
    const startHz = dominant !== null
      ? Math.max(20, Math.min(20000, dominant * 0.5))
      : rawParams.startHz;
    const endHz = dominant !== null
      ? Math.max(20, Math.min(20000, dominant * 2.5))
      : rawParams.endHz;
    const depth = persona.improvConfig?.depth ?? 8;
    const gain = depth * (0.5 + energy * 0.5);
    const q = 2 + danceability * 3;
    const sweepSec = 4 * 60 / bpm; // 4 beats at detected tempo
    return { ...rawParams, startHz, endHz, gain, q, sweepSec };
  }

  if (moveId === 'hpfRise') {
    // Highest-magnitude peak above 800 Hz
    const above = frequencyPeaks.filter(([hz]) => hz > 800);
    const peakHz = above.length > 0
      ? Math.max(1200, Math.min(6000, above[0][0]))
      : rawParams.peakHz;
    const beatMs = 60000 / bpm;
    const holdMs = 2 * beatMs * energy;
    return { ...rawParams, peakHz, holdMs };
  }

  return rawParams;
}

/**
 * Compute the gain delta (dB) for the improv loop for a single tick.
 * Pure function — no side effects.
 *
 * @param driver     Which modulation engine to use
 * @param beatPhase  0–1 position within current beat
 * @param energy     Current song energy 0–1
 * @param prevEnergy Energy from previous tick (for energy-reactive delta)
 * @param depth      Max modulation in dB
 */
export function computeImprovDelta(
  driver: 'beat-sync' | 'energy-reactive' | 'spectral',
  beatPhase: number,
  energy: number,
  prevEnergy: number,
  depth: number,
): number {
  switch (driver) {
    case 'beat-sync':
      return Math.sin(beatPhase * 2 * Math.PI) * depth * energy;

    case 'energy-reactive': {
      // Proportional: the full depth is a swing of the whole 0..1 energy range
      // in one tick. It was `* 8`, which made a swing of 0.125 the full depth;
      // a drum loop swings 0.3-0.4 on every kick, so a 12 dB persona hit +12 dB
      // on every band at every beat and -12 dB on the next tick.
      const rawDelta = (energy - prevEnergy) * depth;
      return Math.max(-depth, Math.min(depth, rawDelta));
    }

    case 'spectral':
      // Spectral is computed per-band inline in improvTick (needs frequency peak data).
      return 0;
  }
}

const TICK_MS = 250;
const HARD_FIRES_PER_BAR_CAP = 3;
/** Per-move cooldown table (bars). Moves not listed use DEFAULT_COOLDOWN_BARS. */
const MOVE_COOLDOWNS: Record<string, number> = {
  // Phrase-structure moves — rare, don't repeat within a phrase
  versionDrop:        16,
  riddimSection:      16,
  tapeStop:            8,
  masterDrop:          8,
  dubSiren:            8,
  transportTapeStop:  12,
  // Signature moves — medium cooldown
  hpfRise:             4,
  echoBuildUp:         4,
  ghostReverb:         4,
  madProfPingPong:     6,
  filterDrop:          4,
  eqSweep:             4,
  // Accent moves — can repeat within a phrase
  echoThrow:           2,
  springKick:          2,
  springSlam:          2,
  snareCrack:          2,
  sonarPing:           3,
  channelMute:         2,
  combSweep:           3,
  channelThrow:        2,
  skankEchoThrow:      2,
  skankFloatThrow:     4,
  // Shaping is a colour on one channel, several rules share the id: two bars
  // keeps one persona from re-shaping every bar without starving the others.
  channelShape:        2,
};
const DEFAULT_COOLDOWN_BARS = 6;
/** Cap on wet moves (echo/reverb-contributing) per bar, regardless of total
 *  budget. Without this cap, bar-phase echoThrow + transient-echoThrow +
 *  springSlam + echoBuildUp + reverseEcho all stack into a reverb mush
 *  (2026-04-21 feedback). Dry moves (tapeStop, filterDrop, channelMute,
 *  etc.) are unaffected. */
const WET_FIRES_PER_BAR_CAP = 1;
/** Extra decay time (ms) added after a wet hold releases before allowing the
 *  next wet fire. The hold itself is already tracked — this is for echo/spring
 *  ring-out after the hold ends. 2 seconds covers most reverb tails. */
const WET_DECAY_EXTRA_MS = 2000;
/** Minimum wet block duration for oneshot (non-hold) wet fires (ms). */
const WET_ONESHOT_BLOCK_MS = 3500;
/** How long after a fire the consequence is measured. Long enough for an echo
 *  throw's first repeat to be in the mix, short enough to still be about THIS
 *  move rather than about whatever came next. */
const CONSEQUENCE_DELAY_MS = 700;
/** Sparse tracker songs (classic 4-channel modules especially) do not tolerate
 *  autonomous full-mix drops well — a "version drop" or "master drop" wipes
 *  most of the arrangement and feels random rather than musical. Keep these
 *  dramatic gestures manual-only on small arrangements. */
export const AUTO_DUB_SPARSE_DROP_CHANNEL_LIMIT = 4;
/** Rolling peak window for transient detection — last N ticks (~N * 250ms). */
const TRANSIENT_WINDOW = 8;
/** A channel's peak must exceed `RATIO * rollingAvg` to count as a transient. */
const TRANSIENT_RATIO = 1.6;
/** Minimum absolute peak for a transient to register — avoids noise floor spikes. */
const TRANSIENT_MIN_PEAK = 800;

// masterDrop and versionDrop left this set 2026-12-05: the planner now times
// them to the phrase seam and masterDrop echoes the mix out instead of cutting
// to silence, so on a 4-channel module they read as a drop, not an accident.
const SPARSE_FULL_MIX_DROP_MOVES = new Set(['tapeStop']);
const STARTUP_DISRUPTIVE_MOVES = new Set(['masterDrop', 'ghostReverb', 'versionDrop', 'tapeStop']);

export function shouldSuppressAutoDubSparseDrop(
  moveId: string,
  channelCount: number,
): boolean {
  return channelCount > 0
    && channelCount <= AUTO_DUB_SPARSE_DROP_CHANNEL_LIMIT
    && SPARSE_FULL_MIX_DROP_MOVES.has(moveId);
}

export function shouldSuppressAutoDubStartupMove(
  moveId: string,
  bar: number,
): boolean {
  return bar === 0 && STARTUP_DISRUPTIVE_MOVES.has(moveId);
}

/**
 * Detect transient spikes per channel by comparing the current peak sample
 * (abs max) against a rolling average of prior peaks. Pure — tests pass a
 * fake `channelData` array directly.
 *
 * Returns the subset of channel indices whose peak this tick is at least
 * `TRANSIENT_RATIO`× the rolling average AND above `TRANSIENT_MIN_PEAK`.
 * The rolling-peaks buffer is mutated in-place: caller owns it across ticks.
 */
export function detectTransients(
  channelData: readonly (Int16Array | null)[],
  rollingPeaks: Array<number[]>,   // parallel to channelData; each inner array is the last N peaks
): number[] {
  const transients: number[] = [];
  for (let i = 0; i < channelData.length; i++) {
    const buf = channelData[i];
    if (!buf || buf.length === 0) continue;
    let peak = 0;
    for (let j = 0; j < buf.length; j++) {
      const v = buf[j];
      const a = v < 0 ? -v : v;
      if (a > peak) peak = a;
    }
    const history = rollingPeaks[i] ?? (rollingPeaks[i] = []);
    let avg = 0;
    if (history.length > 0) {
      let sum = 0;
      for (const p of history) sum += p;
      avg = sum / history.length;
    }
    // Push then trim BEFORE testing so a long silence doesn't spike on the
    // first loud hit (the prior tick's peak of 0 would divide anything).
    // But we still need to keep sensitivity to sharp onsets, so the test
    // uses avg prior to the current peak — history is updated after.
    if (peak >= TRANSIENT_MIN_PEAK && avg > 0 && peak >= avg * TRANSIENT_RATIO) {
      transients.push(i);
    }
    history.push(peak);
    if (history.length > TRANSIENT_WINDOW) history.shift();
  }
  return transients;
}

/** The live song's parts for one tick; each part's channels are read once per tick. */
export function tickParts(bpm: number): NonNullable<AutoDubTickCtx['parts']> {
  const channels = new Map<ChannelRole, readonly number[]>();
  const mixer = useMixerStore.getState().channels;
  return {
    channels(want) {
      let c = channels.get(want);
      if (!c) channels.set(want, c = partChannelsNow(want));
      return c;
    },
    hasNote: (want, ch) => nextPartOnset(want, bpm, ch, 4) !== null,
    inSong: want => partInSong(want),
    pinned: ch => !!mixer[ch]?.dubRole,
  };
}

/** Helper: does any channel with the given role have a transient this tick? */
export function hasTransientForRole(ctx: AutoDubTickCtx, role: ChannelRole): boolean {
  if (ctx.transientChannels.length === 0 || ctx.roles.length === 0) return false;
  // A lane's transient is the mix of every part on it, so a channel carrying
  // the part here counts even when its one-role label says something else.
  const partChannels = ctx.parts?.channels(role);
  for (const idx of ctx.transientChannels) {
    if (ctx.roles[idx] === role || partChannels?.includes(idx)) return true;
  }
  return false;
}

/**
 * Is there any note event on channel `ch` within the next `windowRows`
 * rows of `pattern`, starting from `fromRow` (inclusive)? Used by the
 * Auto-Dub look-ahead so echoThrow.chN / channelMute.chN don't fire on
 * a channel that has nothing to say over the move's effective window.
 *
 * Returns false for out-of-range channel / missing pattern. Wraps past
 * the pattern end is intentionally NOT supported — a move that lands
 * in the final few rows simply gets a tighter window, not visibility
 * into the next pattern (which might be a drum break with totally
 * different content).
 */
export function channelHasNoteInWindow(
  pattern: Pattern | null,
  fromRow: number,
  ch: number,
  windowRows: number,
): boolean {
  if (!pattern || !Array.isArray(pattern.channels)) return false;
  const channel = pattern.channels[ch];
  if (!channel || !Array.isArray(channel.rows)) return false;
  const start = Math.max(0, fromRow);
  const end = Math.min(channel.rows.length, start + windowRows);
  for (let r = start; r < end; r++) {
    const cell = channel.rows[r];
    if (cell && cell.note >= 1 && cell.note <= 96) return true;
  }
  return false;
}

/**
 * Count active notes per role over the next `windowRows` rows, normalised
 * to 0..1 where 0 = no notes on that role, 1 = every row of every
 * channel-of-that-role fires. Personas with `densityBias > 0` favour
 * dense passages; `< 0` favour sparse ones.
 *
 * Normalization caps density at 0.75 before dividing so a single very
 * busy channel can saturate without needing every channel to hit every
 * row — otherwise reasonable tracker songs max out around 0.1-0.2.
 */
export function computeDensityByRole(
  pattern: Pattern | null,
  fromRow: number,
  roles: readonly ChannelRole[],
  windowRows: number,
): Map<ChannelRole, number> {
  const out = new Map<ChannelRole, number>();
  if (!pattern || !Array.isArray(pattern.channels) || roles.length === 0) return out;
  const start = Math.max(0, fromRow);
  const end = Math.min(pattern.channels[0]?.rows.length ?? 0, start + windowRows);
  const span = end - start;
  if (span <= 0) return out;

  const counts = new Map<ChannelRole, { notes: number; channels: number }>();
  for (let ch = 0; ch < Math.min(roles.length, pattern.channels.length); ch++) {
    const role = roles[ch];
    if (role === 'empty') continue;
    const channel = pattern.channels[ch];
    if (!channel) continue;
    let notes = 0;
    for (let r = start; r < end; r++) {
      const cell = channel.rows[r];
      if (cell && cell.note >= 1 && cell.note <= 96) notes += 1;
    }
    const bucket = counts.get(role) ?? { notes: 0, channels: 0 };
    bucket.notes += notes;
    bucket.channels += 1;
    counts.set(role, bucket);
  }

  const CAP = 0.75;
  for (const [role, { notes, channels }] of counts) {
    if (channels === 0) continue;
    const maxPossible = span * channels * CAP;
    const density = Math.max(0, Math.min(1, notes / maxPossible));
    out.set(role, density);
  }
  return out;
}

// ── Phrase-level intensity arc ────────────────────────────────────────────────

/** Shape of the 16-bar intensity envelope. Controls how firing probability
 *  ramps over the phrase cycle. Each persona has a characteristic shape that
 *  defines their musical phrasing style. */
export type PhraseArcShape = 'standard' | 'sharp' | 'flat' | 'inverted' | 'slow';

// Clamped: an arc segment must never extrapolate past its own end values
// (Jammy's fall once ran to ~0 and silenced the performer for the last bars).
function lerp(a: number, b: number, t: number): number { return a + (b - a) * Math.max(0, Math.min(1, t)); }

/**
 * Returns a 0..1.5 multiplier on rollProb from where we are in the PHRASE.
 *
 * Gate L2: the position is a normalized 0..1 from `MusicalClock`, not
 * `bar % 16`. The modulo was two assumptions in one: that a phrase is sixteen
 * bars, and that a bar is what the transport's bar counter says — neither of
 * which holds at a phrase length the user has set, or in a metre that is not
 * 4/4. The arcs keep their shapes exactly; only what feeds them changed.
 *
 * @param phrasePosition 0..1 through the current phrase.
 * @param arc            persona arc shape
 */
export function getPhraseIntensityMult(phrasePosition: number, arc: PhraseArcShape): number {
  const raw = Number.isFinite(phrasePosition) ? phrasePosition : 0;
  // Accept a legacy bar index (>= 1) as well as a 0..1 position, so a caller
  // that has not been migrated degrades to the old behaviour rather than
  // silently pinning the arc at its start.
  const t = raw > 1 ? Math.max(0, Math.min(1, (raw % 16) / 16)) : Math.max(0, Math.min(1, raw));
  switch (arc) {
    case 'standard': // Tubby — gradual build, sustained peak, gentle decay
      if (t < 0.25)  return lerp(0.30, 0.90, t / 0.25);
      if (t < 0.75)  return 1.00;
      return lerp(1.00, 0.30, (t - 0.75) / 0.25);
    case 'sharp':    // Scientist — fast attack, long peak
      if (t < 0.10)  return lerp(0.20, 1.00, t / 0.10);
      if (t < 0.85)  return 1.00;
      return lerp(1.00, 0.20, (t - 0.85) / 0.15);
    case 'flat':     // Perry — constant chaos, no arc
      return 1.00;
    case 'inverted': // Jammy — fires hard at start, falls silent
      if (t < 0.10)  return 1.20;
      return lerp(1.00, 0.10, (t - 0.10) / 0.90);
    case 'slow':     // Mad Professor — patient, very gradual build, no decay
      if (t < 0.50)  return lerp(0.20, 1.00, t / 0.50);
      return 1.00;
  }
}

// ──────────────────────────────────────────────────────────────────────────────

/** riddimSection's standing conditions, apart from its bar clock. */
function riddimSectionAllowed(c: AutoDubTickCtx): boolean {
  return (c.persona.riddimConfig?.enabled ?? false)
    && c.bar > 0                                             // never fire on bar 0 (instant mute on start)
    && c.intensity >= 0.35
    && !c.inRiddimSection;
}

/** Rule = "when this condition holds, consider firing `moveId` with weight
 *  `baseWeight`." channelRole narrows channel selection to channels matching
 *  that role (when roles are available — Phase 2). 'any' accepts any
 *  non-empty channel. Falls back to random channel pick if no role data. */
interface Rule {
  moveId: string;
  channelRole?: 'any' | 'percussion' | 'bass' | 'chord' | 'pad' | 'lead' | 'arpeggio' | 'skank';
  condition: (ctx: AutoDubTickCtx) => boolean;
  baseWeight: number;
  /** For hold-kind moves: how many bars to hold before auto-release. Default 1. */
  holdBars?: number;
  /** True when the move contributes wet tail (echo/reverb/delay feedback).
   *  Counts against `WET_FIRES_PER_BAR_CAP` so multiple wet moves don't
   *  stack into a reverb mush. Dry moves (mute, tapeStop, filter)
   *  keep firing normally. */
  wet?: boolean;
  /** Only these personas consider the rule. Undefined = every persona. */
  personas?: readonly AutoDubPersonaId[];
  /** Params the rule fires with, under the persona's paramOverrides. */
  params?: Record<string, number>;
  /** The part of `condition` that is NOT a bar clock (persona switch, section
   *  state, intensity floor). Still checked when the planner times the move. */
  guard?: (ctx: AutoDubTickCtx) => boolean;
  /** Trace one param across the hold (overrides moveAutomation's default). */
  automate?: { param: string; shape: AutomatedShape; from: number; to: number; curve: ShapeCurve };
  /** Intentions this rule serves; overrides MOVE_INTENTIONS[moveId]. One move id
   *  (channelShape) carries several effects, and an HPF on a part serves BUILD
   *  while an LPF closing serves DROP, so the effect decides, not the move id. */
  serves?: readonly Intention[];
}

/**
 * A persona reaching for a channel's sound-shaping slot (F2, 2026-10-06).
 * The table these rows come from — which persona, which effect, which role,
 * when, how long, how it releases — and its sources are in
 * thoughts/shared/plans/2026-10-06-fix-all-open.md ("F2 persona shaping
 * table"). Values are in the effect's own unit (Hz, bits, ms, drive) and
 * become the move's 0..1 `amount` here. A `sweep` traces the amount there and
 * back across the hold, so the slot hands back where the gesture began; a
 * flat value snaps back through the stage's 6 ms duck. Dry: the slot colours
 * what the channel already sends and adds no tail.
 */
function shapeRule(o: {
  personas: readonly AutoDubPersonaId[];
  effect: Exclude<ChannelShapeKind, 'off'>;
  role: NonNullable<Rule['channelRole']>;
  condition: Rule['condition'];
  baseWeight: number;
  holdBars: number;
  value?: number;
  sweep?: readonly [number, number];
  /** Intensity the rule needs (strictly above). Kept as the `guard`, so it
   *  still holds when the planner times the move and the bar clock is waived. */
  floor?: number;
}): Rule {
  const norm = (v: number) => channelShapeNormFromValue(o.effect, v);
  const from = o.sweep ? norm(o.sweep[0]) : norm(o.value ?? 0);
  // TEXTURE alone never met the planner: tubby/scientist/jammy never get
  // TEXTURE, and the bar clocks missed it for the rest. BUILD/DROP are
  // planner-timed, so these rules fire in the planner's own windows.
  const serves: readonly Intention[] | undefined = o.effect === 'hpf' ? ['BUILD', 'TEXTURE']
    : o.effect === 'lpf' ? [...(o.sweep ? [] : ['ACCENT' as const]), 'DROP', 'TRANSITION', 'TEXTURE'] : undefined;
  const floor = o.floor;
  const guard = floor === undefined ? undefined : (c: AutoDubTickCtx) => c.intensity > floor;
  return {
    ...(serves ? { serves } : {}),
    ...(guard ? { guard } : {}),
    moveId: 'channelShape',
    channelRole: o.role,
    personas: o.personas,
    condition: guard ? (c) => guard(c) && o.condition(c) : o.condition,
    baseWeight: o.baseWeight,
    holdBars: o.holdBars,
    params: { effect: channelShapeEffectIndex(o.effect), amount: from },
    ...(o.sweep ? { automate: { param: 'amount', shape: 'sweep' as const, from, to: norm(o.sweep[1]), curve: 'linear' as const } } : {}),
  };
}

const SHAPE_RULES: Rule[] = [
  // Tubby — the Altec filter moved across a part, on the source.
  shapeRule({ personas: ['tubby', 'custom'], effect: 'hpf', role: 'skank',
    condition: (c) => c.isNewBar && c.bar % 4 === 1, baseWeight: 0.20, holdBars: 1, sweep: [255, 2100] }),
  shapeRule({ personas: ['tubby', 'custom'], effect: 'lpf', role: 'bass',
    condition: (c) => c.isNewBar && c.bar % 8 === 7, baseWeight: 0.18, holdBars: 1, sweep: [1000, 300] }),
  shapeRule({ personas: ['tubby', 'custom'], effect: 'saturation', role: 'bass',
    condition: (c) => c.isNewBar && c.bar % 8 === 0, baseWeight: 0.12, holdBars: 2, value: 0.5 }),
  // Scientist — HPF sweeps on the drum stem, resonant LPF at the seams, rare ring.
  shapeRule({ personas: ['scientist'], effect: 'hpf', role: 'percussion',
    condition: (c) => c.barPos > 0.5 && c.bar % 4 === 2, baseWeight: 0.20, holdBars: 1, sweep: [300, 5000] }),
  shapeRule({ personas: ['scientist'], effect: 'lpf', role: 'bass',
    condition: (c) => c.isNewBar && c.bar % 8 === 7, baseWeight: 0.16, holdBars: 1, sweep: [1000, 300] }),
  shapeRule({ personas: ['scientist'], effect: 'ringMod', role: 'percussion', floor: 0.5,
    condition: (c) => c.barPos > 0.6 && c.bar % 4 === 3, baseWeight: 0.05, holdBars: 1, value: 80 }),
  // Perry — ring on the drums, a starved skank, a wobbling lead.
  shapeRule({ personas: ['perry'], effect: 'ringMod', role: 'percussion', floor: 0.5,
    condition: (c) => c.barPos > 0.6 && c.bar % 4 === 3, baseWeight: 0.14, holdBars: 1, value: 120 }),
  shapeRule({ personas: ['perry'], effect: 'lofi', role: 'skank', floor: 0.6,
    condition: (c) => c.isNewBar && c.bar % 8 === 5, baseWeight: 0.12, holdBars: 1, value: 4 }),
  shapeRule({ personas: ['perry'], effect: 'wobble', role: 'lead', floor: 0.3,
    condition: (c) => c.isNewBar && c.bar % 4 === 1, baseWeight: 0.12, holdBars: 2, value: 3.7 }),
  // Mad Professor — slow HPF into the reverb, gentle wow, warm bass.
  shapeRule({ personas: ['madProfessor'], effect: 'hpf', role: 'lead',
    condition: (c) => c.barPos > 0.5 && c.bar % 4 === 2, baseWeight: 0.16, holdBars: 2, sweep: [500, 4000] }),
  shapeRule({ personas: ['madProfessor'], effect: 'wobble', role: 'pad',
    condition: (c) => c.isNewBar && c.bar % 8 === 0, baseWeight: 0.10, holdBars: 2, value: 1.8 }),
  shapeRule({ personas: ['madProfessor'], effect: 'saturation', role: 'bass',
    condition: (c) => c.isNewBar && c.bar % 8 === 4, baseWeight: 0.10, holdBars: 2, value: 0.3 }),
  // Jammy — minimal and digital: a hard bass cut, a rare crushed drum bar.
  shapeRule({ personas: ['jammy'], effect: 'lpf', role: 'bass',
    // Every 16 bars, not 8: on ACCENT the cut is often the only candidate, and
    // at 8 it took 7 of Jammy's 25 fires and pushed subHarmonic out.
    condition: (c) => c.isNewBar && c.bar % 16 === 0, baseWeight: 0.14, holdBars: 1, value: 200 }),
  shapeRule({ personas: ['jammy'], effect: 'lofi', role: 'percussion',
    condition: (c) => c.isNewBar && c.bar % 16 === 8, baseWeight: 0.06, holdBars: 1, value: 8 }),
];

const RULES: Rule[] = [
  // Bar 1 of 4 — Tubby's Altec Big Knob HPF rise. Research: Tubby swept the
  // HPF up at the top of a 4-bar phrase to build tension, then released on
  // the downbeat. Bar 1 (the second bar of a 4-bar phrase) is the sweet spot.
  { moveId: 'hpfRise',
    condition: (c) => c.isNewBar && c.bar % 4 === 1,
    baseWeight: 0.30, holdBars: 1 },
  // Bar 3 of 4 — echo throw on percussion (the signature Tubby move).
  { moveId: 'echoThrow', channelRole: 'percussion',
    condition: (c) => c.isNewBar && c.bar % 4 === 3,
    baseWeight: 0.35, wet: true },
  // Phrase end (bar 7 of 8) — tape stop and filter drop stack here.
  // Tape Stop — the bus drops away and comes back. It is a HOLD, so it needs a
  // length: without one the return gain stayed at zero and took the whole mix
  // with it, because the master insert runs the mix through that return.
  { moveId: 'tapeStop',
    condition: (c) => c.isNewBar && c.bar % 8 === 7,
    baseWeight: 0.15, holdBars: 1 },
  { moveId: 'filterDrop',
    condition: (c) => c.isNewBar && c.bar % 8 === 7,
    baseWeight: 0.30, holdBars: 1 },
  // Bar 4 lead-in rise.
  { moveId: 'radioRiser',
    condition: (c) => c.barPos > 0.85 && c.bar % 4 === 3,
    baseWeight: 0.25 },
  // Offbeat snare crack (mid-bar "&" between beats).
  { moveId: 'snareCrack', channelRole: 'percussion',
    condition: (c) => c.barPos >= 0.375 && c.barPos < 0.5,
    baseWeight: 0.20, wet: true },
  // Every other bar — mute the bass (hold 1 bar).
  { moveId: 'channelMute', channelRole: 'bass',
    condition: (c) => c.isNewBar && c.bar % 2 === 1,
    baseWeight: 0.20, holdBars: 1 },
  // Mid-bar spring slam.
  { moveId: 'springSlam',
    condition: (c) => c.barPos >= 0.45 && c.barPos < 0.55,
    baseWeight: 0.15, wet: true },
  // Bar 2 of 4 — echo build-up leading into next bar.
  { moveId: 'echoBuildUp',
    condition: (c) => c.isNewBar && c.bar % 4 === 2,
    baseWeight: 0.25, holdBars: 2, wet: true },
  // Dub siren — the signature move. Bar 1 of 4, or any bar at high intensity.
  // wet:true so it respects WET_FIRES_PER_BAR_CAP and the cross-bar cooldown —
  // prevents simultaneous firing with echoThrow which creates a saturating echo tail.
  { moveId: 'dubSiren',
    condition: (c) => c.isNewBar && (c.bar % 4 === 1 || c.intensity > 0.7),
    baseWeight: 0.22, holdBars: 1, wet: true },
  // Reverse echo — Perry territory.
  { moveId: 'reverseEcho',
    condition: (c) => c.barPos > 0.75 && c.bar % 4 === 3,
    baseWeight: 0.10, wet: true },
  // Backward reverb — every 8 bars late.
  { moveId: 'backwardReverb',
    condition: (c) => c.barPos > 0.8 && c.bar % 8 === 6,
    baseWeight: 0.10, wet: true },
  // tubbyScream removed from AutoDub — it builds uncontrollable spring
  // energy and saturates the mix when fired autonomously. Manual-only.
  // Sonar ping — narrow window mid-bar.
  { moveId: 'sonarPing',
    condition: (c) => c.barPos >= 0.6 && c.barPos < 0.65,
    baseWeight: 0.10, wet: true },
  // Sub swell — deep, slow, every 8 bars.
  { moveId: 'subSwell',
    condition: (c) => c.isNewBar && c.bar % 8 === 3,
    baseWeight: 0.15, holdBars: 2 },
  // Stereo doubler — Mad Prof ping-pong.
  { moveId: 'stereoDoubler',
    condition: (c) => c.isNewBar && c.bar % 4 === 2,
    baseWeight: 0.15, holdBars: 2 },
  // Channel throw — Perry offbeat.
  { moveId: 'channelThrow', channelRole: 'any',
    condition: (c) => c.barPos > 0.625 && c.barPos < 0.75 && c.bar % 2 === 0,
    baseWeight: 0.15, wet: true },
  // Sub harmonic — Jammy downbeat anchor.
  { moveId: 'subHarmonic',
    condition: (c) => c.isNewBar && c.bar % 4 === 0,
    baseWeight: 0.10, holdBars: 2 },

  // ─── Phase 3: transient-reactive rules ──────────────────────────────────
  // Fire on the ACTUAL hit rather than guessing from bar phase. Base weights
  // are kept deliberately low (2026-04-21) because transients fire on every
  // kick/snare — at higher weights the echoThrow dominated every bar and
  // the result felt spammy rather than musical. Also wet-tagged so they
  // respect the per-bar wet cap.
  { moveId: 'echoThrow', channelRole: 'percussion',
    condition: (c) => hasTransientForRole(c, 'percussion'),
    baseWeight: 0.25, wet: true },
  // Snare crack on a fresh transient — additive pop on top of the hit.
  { moveId: 'snareCrack', channelRole: 'percussion',
    condition: (c) => hasTransientForRole(c, 'percussion') && c.barPos > 0.25,
    baseWeight: 0.12, wet: true },
  // Perry-style sonar ping on a lead transient.
  { moveId: 'sonarPing',
    condition: (c) => hasTransientForRole(c, 'lead'),
    baseWeight: 0.12, wet: true },
  // Skank-specific rules — reggae off-beat chord stabs benefit from:
  //   1. Echo throw on the stab hit itself (off-beat echo tail)
  //   2. Channel mute for 1 bar ("drop the skank") — classic roots move
  //   3. Transient-reactive echo on every stab hit (lower weight to avoid spam)
  { moveId: 'echoThrow', channelRole: 'skank',
    condition: (c) => c.isNewBar && c.bar % 4 === 1,
    baseWeight: 0.30, wet: true },
  { moveId: 'channelMute', channelRole: 'skank',
    condition: (c) => c.isNewBar && c.bar % 8 === 4,
    baseWeight: 0.22, holdBars: 2 },
  { moveId: 'echoThrow', channelRole: 'skank',
    condition: (c) => hasTransientForRole(c, 'percussion') && c.barPos > 0.25,
    baseWeight: 0.18, wet: true },

  // ─── Phase 4: expanded move palette ─────────────────────────────────────
  // Spring kick — punchier spring hit, fits drum-heavy sections.
  // Also fires mid-bar on any beat (Perry's random tank-kick gesture).
  { moveId: 'springKick',
    condition: (c) => hasTransientForRole(c, 'percussion') && c.barPos > 0.4,
    baseWeight: 0.10, wet: true },
  { moveId: 'springKick',
    condition: (c) => c.barPos >= 0.45 && c.barPos < 0.52 && c.bar % 3 === 1,
    baseWeight: 0.08, wet: true },
  // Ghost reverb — subtle reverb swell on non-percussion channels.
  // Also fires on bar 2 of 4 for Mad Professor's lush swell pattern.
  { moveId: 'ghostReverb',
    condition: (c) => c.isNewBar && c.bar % 4 === 0,
    baseWeight: 0.12, holdBars: 2, wet: true },
  { moveId: 'ghostReverb',
    condition: (c) => c.isNewBar && c.bar % 4 === 2,
    baseWeight: 0.10, holdBars: 2, wet: true },
  // Mad Professor ping-pong — Ariwa SDE-3000 asymmetric stereo delay.
  // Fires on the downbeat of a 4-bar phrase, held for 2 bars of wide motion.
  { moveId: 'madProfPingPong',
    condition: (c) => c.isNewBar && c.bar % 8 === 4,
    baseWeight: 0.10, holdBars: 2, wet: true },
  // Ring mod — metallic Perry-style texture burst.
  { moveId: 'ringMod',
    condition: (c) => c.intensity > 0.5 && c.barPos > 0.6 && c.bar % 4 === 3,
    guard: (c) => c.intensity > 0.5,
    baseWeight: 0.08, holdBars: 1, wet: true },
  // Voltage starve — bit-crush degradation, sparing use.
  { moveId: 'voltageStarve',
    condition: (c) => c.intensity > 0.6 && c.isNewBar && c.bar % 8 === 5,
    guard: (c) => c.intensity > 0.6,
    baseWeight: 0.08, holdBars: 1, wet: true },
  // EQ sweep — resonant filter sweep, mid-bar transitions.
  { moveId: 'eqSweep',
    condition: (c) => c.barPos > 0.5 && c.bar % 4 === 2,
    baseWeight: 0.10, holdBars: 1, wet: true },
  // Delay preset snaps — occasional rate changes for variety.
  { moveId: 'delayPresetDotted',
    condition: (c) => c.isNewBar && c.bar % 8 === 3,
    baseWeight: 0.08, wet: true },
  { moveId: 'delayPresetTriplet',
    condition: (c) => c.isNewBar && c.bar % 8 === 7,
    baseWeight: 0.08, wet: true },
  // 380ms — King Tubby's classic chord delay. Fires on phrase starts.
  { moveId: 'delayPreset380',
    condition: (c) => c.isNewBar && c.bar % 8 === 0 && c.intensity > 0.3,
    baseWeight: 0.12, wet: true },
  // Quarter-note grid lock — rhythmically tight echo.
  { moveId: 'delayPresetQuarter',
    condition: (c) => c.isNewBar && c.bar % 8 === 4 && c.intensity > 0.4,
    baseWeight: 0.10, wet: true },
  // 8th note — double-time density, high-intensity moments.
  { moveId: 'delayPreset8th',
    condition: (c) => c.isNewBar && c.bar % 16 === 12 && c.intensity > 0.6,
    baseWeight: 0.08, wet: true },
  // 16th — machine-gun echo, sparing use at peak intensity.
  { moveId: 'delayPreset16th',
    condition: (c) => c.isNewBar && c.bar % 16 === 8 && c.intensity > 0.75,
    baseWeight: 0.06, wet: true },
  // Doubler — 25ms slapback, odd-bar fills.
  { moveId: 'delayPresetDoubler',
    condition: (c) => c.isNewBar && c.bar % 12 === 11 && c.intensity > 0.5,
    baseWeight: 0.07, wet: true },
  // Echo time throw — pitch whoosh on bar 2 of 4, builds tension.
  { moveId: 'delayTimeThrow',
    condition: (c) => c.isNewBar && c.bar % 4 === 2 && c.intensity > 0.4,
    baseWeight: 0.14, wet: true },
  // Master Drop — the full-song echo-out: the whole mix is thrown into the
  // echo while the dry fades over a beat, the tail rings for the hold, and the
  // mix slams back on the downbeat the hold ends on. Weight sits beside the
  // riddim strip so a planner DROP alternates between the two.
  { moveId: 'masterDrop',
    condition: (c) => c.isNewBar && c.bar % 8 === 0 && c.intensity > 0.5,
    baseWeight: 0.45, holdBars: 2, params: { echoOut: 1, holdBars: 2 } },
  // Transport Tape Stop — the REAL tape stop: slows tempo and pitch to a floor
  // and releases on let-go, rather than the bus-return mute that `tapeStop`
  // does. It carried a 12-bar cooldown here from the start but had no
  // candidate entry, so no persona could ever fire it: dead config that read
  // as an intention. Rare and loud, so it rides the same phrase slots as
  // Master Drop, and only above mid intensity — a tape stop over a quiet
  // passage just stalls the song.
  { moveId: 'transportTapeStop',
    condition: (c) => c.isNewBar && c.bar % 12 === 0 && c.intensity > 0.55,
    guard: (c) => c.intensity > 0.55,
    baseWeight: 0.09, holdBars: 1 },
  // Tape Wobble — LFO on echo rate, 2-bar hands-free texture.
  { moveId: 'tapeWobble',
    condition: (c) => c.isNewBar && c.bar % 4 === 1 && c.intensity > 0.35,
    guard: (c) => c.intensity > 0.35,
    baseWeight: 0.10, holdBars: 2, wet: true },
  // Comb sweep — liquid LFO flanger swirl. Two rules:
  //   1. Bar-edge hold on every even bar for percussion channels — the
  //      classic "underwater drums" texture from dub's golden era.
  //   2. Transient-reactive: fires on skank off-beats for that swirling
  //      chord stab feel. Short hold (1 bar) so it doesn't overstay.
  { moveId: 'combSweep', channelRole: 'percussion',
    condition: (c) => c.isNewBar && c.bar % 2 === 0,
    baseWeight: 0.22, holdBars: 2, wet: true },
  { moveId: 'combSweep', channelRole: 'skank',
    condition: (c) => hasTransientForRole(c, 'percussion') && c.barPos < 0.15,
    baseWeight: 0.18, holdBars: 1, wet: true },
  // ── Skank echo throw ─────────────────────────────────────────────────────
  // The defining offbeat dub move: catch ONE upbeat chord stab and throw it
  // into a dotted-eighth echo so the repeats land in the spaces between the
  // following stabs. Fires on bar 1 and 3 of each 4-bar phrase (strong phrase
  // positions for the chord change feel), plus transient-reactive on the stab
  // itself — which is the musically correct trigger, since the gesture is
  // "that chord just hit, that's the one I want".
  //
  // These are trigger-kind rules: the move owns its own capture window and
  // closes itself. `holdBars` is deliberately absent — an AutoDub hold would
  // pin the channel tap open across many stabs, which is the exact 2026-09-17
  // regression the reshape fixed.
  { moveId: 'skankEchoThrow', channelRole: 'skank',
    condition: (c) => c.isNewBar && c.bar % 4 === 1,
    baseWeight: 0.28, wet: true },
  { moveId: 'skankEchoThrow', channelRole: 'chord',
    condition: (c) => c.isNewBar && c.bar % 4 === 3,
    baseWeight: 0.20, wet: true },
  { moveId: 'skankEchoThrow', channelRole: 'skank',
    condition: (c) => hasTransientForRole(c, 'skank') && c.barPos > 0.25 && c.barPos < 0.5,
    baseWeight: 0.22, wet: true },
  // The 3:2 floating variant. Low base weight — personas that like it
  // (Perry, Mad Professor) multiply it up; the rest reach it only rarely.
  { moveId: 'skankFloatThrow', channelRole: 'skank',
    condition: (c) => c.isNewBar && c.bar % 8 === 5,
    baseWeight: 0.14, wet: true },

  // Dub stab — a short echo kiss on the skank's beat-two chop, the
  // decoration beside the full throw. It had a move, intentions and a
  // note-aimed path but no rule, so no persona could ever fire it.
  { moveId: 'dubStab', channelRole: 'skank',
    condition: (c) => c.barPos >= 0.25 && c.barPos < 0.3 && c.bar % 2 === 1,
    baseWeight: 0.14, wet: true },

  // oscBass and crushBass are intentionally excluded from AutoDub:
  // both are self-oscillating generators that stomp on the mix when
  // auto-fired. They are manual-only performance pads.

  // ── Lead channel targeting ────────────────────────────────────────────────
  // Lead channels are melodic and benefit from resonant EQ sweeps and
  // occasional ghost reverb. Echo throws on lead transients create the
  // "catch the melody note in echo" technique.
  { moveId: 'echoThrow', channelRole: 'lead',
    condition: (c) => hasTransientForRole(c, 'lead') && c.barPos > 0.30,
    baseWeight: 0.14, holdBars: 1, wet: true },
  { moveId: 'eqSweep', channelRole: 'lead',
    condition: (c) => c.isNewBar && c.bar % 4 === 2,
    baseWeight: 0.12, holdBars: 1 },
  { moveId: 'ghostReverb', channelRole: 'lead',
    condition: (c) => c.isNewBar && c.bar % 8 === 0,
    baseWeight: 0.10, holdBars: 2, wet: true },

  // ── Chord / skank targeting ───────────────────────────────────────────────
  // Chord channels suit dotted-eighth echo (classic reggae timing) and
  // occasional ghost reverb.
  { moveId: 'delayPresetDotted', channelRole: 'chord',
    condition: (c) => c.isNewBar && c.bar % 4 === 1,
    baseWeight: 0.12, holdBars: 2, wet: true },

  // ── Pad targeting ─────────────────────────────────────────────────────────
  // Pad channels are slow-attack sustained tones — ghost reverb makes them
  // bloom into the bus return beautifully.
  { moveId: 'ghostReverb', channelRole: 'pad',
    condition: (c) => c.isNewBar && c.bar % 4 === 2,
    baseWeight: 0.14, holdBars: 2, wet: true },

  // ── Version Drop ─────────────────────────────────────────────────────────
  // The defining dub technique: mute all melodic channels, keep the riddim.
  // Fires at bar 4 of a 16-bar phrase (classic "drop" position) and on a
  // 32-bar cycle for longer drops at higher intensity.
  { moveId: 'versionDrop',
    condition: (c) => c.isNewBar && c.bar % 16 === 4,
    baseWeight: 0.18, holdBars: 2 },
  { moveId: 'versionDrop',
    condition: (c) => c.isNewBar && c.bar % 32 === 20 && c.intensity > 0.5,
    guard: (c) => c.intensity > 0.5,
    baseWeight: 0.14, holdBars: 4 },

  // ── Riddim Section — bass+drums breakdown with skank echo return ──────────
  // Per-persona config. Only fires when persona enables it, every N bars.
  // Guarded by !inRiddimSection so the rule can't re-trigger itself mid-hold.
  { moveId: 'riddimSection',
    condition: (c) =>
      c.isNewBar
      && c.bar % (c.persona.riddimConfig?.freqBars ?? 16) === 0
      && riddimSectionAllowed(c),
    guard: (c) => riddimSectionAllowed(c),
    baseWeight: 0.60, holdBars: 4 },

  ...SHAPE_RULES,
];

/** Unique move IDs Auto Dub can fire. Deduplicated from RULES — several
 *  moves appear in multiple rules (e.g. echoThrow on bar 3 + transient).
 *  Exported so the UI can render a blacklist checkbox per move. */
export const AUTO_DUB_RULE_MOVES: readonly string[] = Array.from(
  new Set(RULES.map(r => r.moveId))
).sort();

export interface AutoDubTickCtx {
  bar: number;
  barPos: number;
  /** First tick in a newly-entered bar. Used for "fire on bar edge" rules so
   *  they fire exactly once per bar regardless of tick jitter. */
  isNewBar: boolean;
  intensity: number;
  persona: AutoDubPersona;
  blacklist: Set<string>;
  movesFiredThisBar: number;
  /** Subset of movesFiredThisBar that fired wet-tagged rules. Capped by
   *  `WET_FIRES_PER_BAR_CAP`. */
  wetFiredThisBar: number;
  /** performance.now() ms after which the next wet fire is allowed. Compared
   *  directly against performance.now() — no arithmetic needed in the gate. */
  nextWetAllowedMs: number;
  moveLastFiredBar: ReadonlyMap<string, number>;
  channelCount: number;
  /** Per-channel role, parallel to channel indices (0..channelCount-1).
   *  Empty array = no classification available (Phase 1 fallback). */
  roles: readonly ChannelRole[];
  /** Indices of channels that had a transient spike detected this tick.
   *  Empty when no oscilloscope data is flowing (Phase 1/2 fallback). */
  transientChannels: readonly number[];
  /** Currently-playing pattern (null if no song loaded). Used by the
   *  look-ahead / density / upcoming-note helpers below. */
  currentPattern: Pattern | null;
  /** Row within the current pattern, 0-based. */
  currentRow: number;
  /** Per-channel names as they appear in the tracker store — usually
   *  auto-named ("Drums", "Bass") or user-renamed. Used to boost
   *  selection of channels the user explicitly cared about. Empty
   *  array = no name data (fall through to uniform selection). */
  channelNames: readonly (string | null | undefined)[];
  /** Per-role "note density" estimate for the current + next few bars,
   *  normalised 0..1. Higher = more notes per row. Personas use this to
   *  bias rule firing toward dense (Scientist) or sparse (Jammy) passages. */
  densityByRole: ReadonlyMap<ChannelRole, number>;
  /** Phrase-arc multiplier for this tick (0.1..1.2). Modulates rollProb so
   *  firing probability rises and falls with the 16-bar phrase envelope. */
  phraseIntensityMult: number;
  /** Bar inside the musical clock's phrase and the phrase length. Absent:
   *  a 16-bar phrase counted from bar 0. */
  barInPhrase?: number;
  phraseBars?: number;
  /** Bar of the last move fired by ANY rule this session. Used to enforce the
   *  persona's `minBarsBetweenFires` breathing room between gestures. */
  lastGlobalFireBar: number;
  /** Live EQ analysis snapshot. Null when no analysis has run yet. */
  eqSnapshot: EQSnapshot | null;
  /** True while a riddimSection hold is active — restricts channel picks to bass/percussion. */
  inRiddimSection: boolean;
  /** Gate E: what the performer decided it wants, chosen before the move.
   *  Undefined leaves the rule engine in its pre-Gate-E behaviour. */
  intention?: Intention;
  /** Channel the intention is aimed at, when it named one. Role-targeted
   *  rules prefer it over a random pick from their matching channels. */
  intentionChannel?: number;
  /**
   * The song read by instrument part instead of by channel (dubGrid
   * partChannelsNow / nextPartOnset). A channel is a lane several parts share
   * and a part spans channels, so with this a role-targeted rule finds the
   * channels carrying its part in the playing position even when no channel
   * is labelled with that role. Undefined (tests, runPersonaTake) keeps the
   * one-role-per-channel reading.
   */
  parts?: {
    /** Channels carrying the part in the playing position, most notes first. */
    channels(want: ChannelRole): readonly number[];
    /** Does the part have a note coming on `ch` within a bar? */
    hasNote(want: ChannelRole, ch: number): boolean;
    /** Does the song have the part anywhere? */
    inSong(want: ChannelRole): boolean;
    /** The performer set this channel's role on the mixer; that label wins. */
    pinned(ch: number): boolean;
  };
  /** Gate G: may this move be added to what is already in the air? Undefined
   *  leaves the pre-Gate-G behaviour (the `wet` flag and its bar counter). */
  admitsMove?: (moveId: string) => boolean;
  /** Told the gate that returned null and the values that decided it, so the
   *  live fire log can say why a tick made no move. Rule-loop rejections are
   *  reported once as `noEligibleRule` with a per-gate count. */
  onReject?: (gate: string, detail: Record<string, number | string>) => void;
  /** Gate K2: the music is settled enough for a departure from the rules, and
   *  the persona took the chance. Undefined falls back to the flat
   *  `variance * 0.1` roll. */
  surpriseAllowed?: boolean;
  /** Gate K4: weight multiplier per move — above 1 where a motif belongs,
   *  below 1 for a move the performer is stuck in. Undefined = no adjustment. */
  repetitionWeightFor?: (moveId: string) => number;
  /** Gate K4: moves barred outright for having just fired too many times in a
   *  row. Weighting alone was too gentle — measured live, 18 of 22 fires were
   *  the same move. Undefined = nothing barred. */
  barredForRepetition?: (moveId: string) => boolean;
  /** The roll passed on an earlier tick that had no eligible rule
   *  (`noEligibleRule`): the performer has decided to move and waits for a
   *  tick where a rule fits, so this tick skips the roll. The caller sets it
   *  from that reject and clears it when a move fires. Without it a pass that
   *  lands between rule slots is thrown away, and a narrowed move set (a Dub
   *  School lesson gate) can sit a whole phrase without a move. */
  rollArmed?: boolean;
}

export interface AutoDubChoice {
  moveId: string;
  channelId: number | undefined;
  /** The rule's role as an instrument part, for moves that aim at one note (onsetThrow). */
  part?: ChannelRole;
  params: Record<string, number>;
  holdBars: number;
  /** True when the chosen rule was wet-tagged. Caller uses this to
   *  increment its per-bar wet-fires counter. */
  wet: boolean;
  /** The rule's own gesture automation, when it has one. */
  automate?: Rule['automate'];
  /** A skank drop: the fire history keeps it under SKANK_DROP_KEY (see fireHistoryKey). */
  skankDrop?: boolean;
  /** Decided mid-bar, it must start on the next bar line (quantizeStart 'bar');
   *  holdBars then counts whole bars from that line. */
  startOnBar?: boolean;
  /** Every eligible move with its roulette weight, highest first. Weights sum
   *  to the roll's total weight, so weight / total is the move's chance. */
  candidates?: readonly AutoDubCandidate[];
  /** A pinned-skank motif throw. It does not consume the global breathing gap
   *  (`lastGlobalFireBar`), or the standing motif would starve every other move. */
  motif?: boolean;
  /** An owed skank drop fired on a tick that had nothing else to fire. It is
   *  outside the fire-rate budget: it does not consume the breathing gap
   *  (`lastGlobalFireBar`), so it never delays another move. */
  owed?: boolean;
}

/** Intentions whose timing the planner owns outright; see chooseMove.
 *  TRANSITION (phrase or pattern edge) and SPACE (taking away while the wet
 *  rings) joined DROP and BUILD on 2026-12-05: their rules (channelMute,
 *  filterDrop, tapeStop, versionDrop) carry bar clocks that never met the
 *  planner's tick, so the census counted zero fires for them in every persona.
 *  TEXTURE stays on the rules' own clocks: lifting it let every wet texture
 *  move crowd the channelShape rows (the persona's own texture) out. */
const PLANNER_TIMED_INTENTIONS: ReadonlySet<Intention> = new Set<Intention>(['DROP', 'BUILD', 'TRANSITION', 'SPACE']);

/** Moves that take the riddim away: they open on the phrase seam, hold whole
 *  bars and give it back on a downbeat, one per phrase. */
const STRIP_MOVES: ReadonlySet<string> = new Set(['channelMute', 'riddimSection', 'versionDrop', 'masterDrop']);
/** Moves that brake the music to a halt: they run in the phrase's last bar and
 *  stop exactly on the next phrase's downbeat. */
const TAPE_STOP_MOVES: ReadonlySet<string> = new Set(['tapeStop', 'transportTapeStop']);

/**
 * The bar-line timing a strip or tape-stop move must keep, or null when the
 * move may not fire on this tick. Every other move keeps its rule's hold.
 * Holds run from the fire, so subtracting `barPos` lands the release on a bar
 * line instead of the same offset into a later bar.
 */
function momentHoldBars(rule: Rule, ctx: AutoDubTickCtx): number | null {
  const moveId = rule.moveId;
  const ruleHoldBars = rule.holdBars ?? 1;
  const phraseBars = ctx.phraseBars ?? 16;
  const barInPhrase = Math.floor(ctx.barInPhrase ?? ctx.bar % phraseBars);
  // The skank drop is not a seam strip: the seam belongs to the signature
  // drops, so as a strip it never sounded (census 2026-12-05: 0 of 4 seeds in
  // 32 bars, every persona). It takes a bar inside the phrase instead, starts
  // on a bar line (startOnBar) and holds whole bars, so its release lands on a
  // downbeat.
  if (isSkankDropRule(rule)) return skankDropWindow(ctx) ? Math.max(1, Math.round(ruleHoldBars)) : null;
  if (TAPE_STOP_MOVES.has(moveId)) {
    return barInPhrase === phraseBars - 1 ? 1 - ctx.barPos : null;
  }
  if (STRIP_MOVES.has(moveId)) {
    // Only the seam bar. The planner's seam DROP can be decided after the
    // downbeat (a SPACE tick may hold it off), so the start may trail the bar
    // line; the release never does.
    if (barInPhrase !== 0) return null;
    for (const id of STRIP_MOVES) {
      const last = ctx.moveLastFiredBar.get(id);
      if (last !== undefined && ctx.bar - last < phraseBars) return null;
    }
    // riddimSection's length is the persona's, not the rule row's.
    const bars = moveId === 'riddimSection' ? ctx.persona.riddimConfig?.holdBars ?? 4 : ruleHoldBars;
    return Math.max(1, Math.round(bars)) - ctx.barPos;
  }
  return ruleHoldBars;
}

/** Fire-history key of the skank drop. Kept apart from 'channelMute' so the
 *  bass mute's cooldown and the seam strips' once-per-phrase check do not see it. */
export const SKANK_DROP_KEY = 'channelMute:skank';
/** Bars after which a skank drop is owed and forced on the next eligible tick. */
const SKANK_DROP_OWED_BARS = 32;

const isSkankDropRule = (r: Rule): boolean => r.moveId === 'channelMute' && r.channelRole === 'skank';

/** The key a fire is kept under in moveLastFiredBar. */
export const fireHistoryKey = (choice: AutoDubChoice): string => (choice.skankDrop ? SKANK_DROP_KEY : choice.moveId);

/** Bars of the phrase a skank drop may start in: clear of the seam strip's
 *  bars at the top and of the last bars, so a start deferred to the next bar
 *  line plus its hold ends before the phrase's last bar (the tape stop's).
 *  One per phrase, never inside a riddim section (that already mutes it). */
function skankDropWindow(ctx: AutoDubTickCtx): boolean {
  const phraseBars = ctx.phraseBars ?? 16;
  const barInPhrase = Math.floor(ctx.barInPhrase ?? ctx.bar % phraseBars);
  if (barInPhrase < 4 || barInPhrase > phraseBars - 4 || ctx.inRiddimSection) return false;
  const last = ctx.moveLastFiredBar.get(SKANK_DROP_KEY);
  return last === undefined || ctx.bar - last >= phraseBars;
}

/** A skank drop is owed: none yet, or none for SKANK_DROP_OWED_BARS. */
function skankDropOwed(ctx: AutoDubTickCtx): boolean {
  if (!ctx.roles.includes('skank') || !skankDropWindow(ctx)) return false;
  const last = ctx.moveLastFiredBar.get(SKANK_DROP_KEY);
  return last === undefined || ctx.bar - last >= SKANK_DROP_OWED_BARS;
}

export interface AutoDubCandidate { moveId: string; weight: number }

/**
 * Pure rule-engine step. Given context + an RNG, decides whether to fire a
 * move and which one. Tests drive this directly for determinism.
 */
/** Moves that send ONE note of a channel (moves/onsetThrow): they can aim at a part on a shared lane. */
const NOTE_AIMED_MOVES: ReadonlySet<string> = new Set(['echoThrow', 'dubStab', 'channelThrow', 'skankEchoThrow', 'skankFloatThrow']);

/** Bars after which the strip-down and the echo-out are each owed again on a
 *  planner DROP. Two phrases: one drop of each kind inside about 32 bars. */
const SIGNATURE_DROP_OWED_BARS = 32;
/** Bars since EITHER signature drop before one is forced again. One planner
 *  DROP per 16-bar phrase with each signature owed every 32 bars meant every
 *  DROP was forced, so filterDrop / tapeStop / versionDrop / channelMute /
 *  transportTapeStop never won a seam and masterDrop + riddimSection were 43 %
 *  of all fires, identical in every persona. Forcing at most every other phrase
 *  leaves the other seams to the persona's weights. */
const SIGNATURE_DROP_GAP_BARS = 24;
const SIGNATURE_DROP_MOVES: ReadonlySet<string> = new Set(['riddimSection', 'versionDrop', 'masterDrop']);

const ruleServes = (r: Rule, i: Intention): boolean => (r.serves ? r.serves.includes(i) : moveServes(r.moveId, i));

export function chooseMove(ctx: AutoDubTickCtx, rng: () => number): AutoDubChoice | null {
  // Density tuning (2026-04-21 feedback — Auto Dub was chaotic + reverb-heavy):
  // - Budget: ceil(intensity * 2) → 0 at 0, 1 at 0<=intensity<=0.5, 2 at 1.0.
  //   Old formula (1 + floor(intensity * 3)) always fired ≥1 move/bar even at
  //   low intensity, compounding into density.
  // - Roll probability halved (0.6 → 0.3) so fewer ticks pass the gate.
  // - Wet cap: separate per-bar budget for reverb-contributing moves so
  //   echoThrow + springSlam + echoBuildUp don't stack into a reverb mush.
  const personaCap = ctx.persona.budgetCap;
  const intensityBudget = Math.ceil(ctx.intensity * 2);
  const budget = Math.min(personaCap ?? intensityBudget, HARD_FIRES_PER_BAR_CAP);
  const reject = (gate: string, detail: Record<string, number | string>): null => {
    ctx.onReject?.(gate, detail);
    return null;
  };
  if (budget === 0) return reject('budgetZero', { intensity: ctx.intensity });
  if (ctx.movesFiredThisBar >= budget) return reject('barBudget', { fired: ctx.movesFiredThisBar, budget });

  // Density bias on the per-tick fire roll. Scientist fires MORE during
  // dense passages, Jammy fires LESS — so the rate gate itself has to
  // move, not just the weighted pick. Using max-density across roles
  // gives a single "how busy is the song right now" scalar.
  //   mult = 1 + bias * (maxDensity - 0.5) * 1.5, clamped to [0.25, 1.75]
  // so extremes can't zero out or double firing rate. Neutral personas
  // (bias=0) leave the rollProb untouched.
  let maxDensity = 0;
  for (const d of ctx.densityByRole.values()) {
    if (d > maxDensity) maxDensity = d;
  }
  const rollBias = ctx.persona.densityBias ?? 0;
  const rollDensityMult = rollBias !== 0
    ? Math.max(0.25, Math.min(1.75, 1 + rollBias * (maxDensity - 0.5) * 1.5))
    : 1;
  // Global inter-fire breathing room — persona sets minimum bars between any
  // two AutoDub moves so the mix has space to breathe between gestures. The
  // intensity slider stretches or shortens it: twice the persona's rest at 0,
  // half at 1 (restScaleFor).
  const minBetween = (ctx.persona.minBarsBetweenFires ?? 1.0) * restScaleFor(ctx.intensity);
  // A channel the performer pinned as skank (mixer dub-role override) makes the
  // skank throw a standing motif: the "SKANK skank skank ..." of every dub
  // record. The breathing gate and the roll used to starve it (rumors riddim,
  // 2026-12-05: a ~6 % roll on top of a 2-bar gap left one phrase-bar tick per
  // four bars almost never reached), so a failed gate here only narrows the
  // pick to the skank throw instead of rejecting the tick.
  const skankMotif = !!ctx.parts && ctx.roles.some((r, ch) => r === 'skank' && ctx.parts!.pinned(ch));
  let motifGate: { gate: string; detail: Record<string, number> } | null = null;
  // A planner DROP is already rationed: once per phrase, at the seam, never
  // after a resting phrase. Re-rolling it here (a ~10-20 % roll plus the
  // persona's breathing gap) threw away almost every drop the planner chose,
  // so the mix was never stripped to bass and drums.
  const plannerDrop = ctx.intention === 'DROP';
  // A skank drop is owed (never on a pinned skank: that is the performer's motif).
  // It only takes a tick that would otherwise fire nothing (a failed breathing
  // gap or roll narrows the pick to it, like the motif), so it never steals a
  // tick from another move.
  const skankOwed = !skankMotif && skankDropOwed(ctx);
  let owedGate: { gate: string; detail: Record<string, number> } | null = null;
  if (!plannerDrop && ctx.bar - ctx.lastGlobalFireBar < minBetween) {
    const detail = { bar: ctx.bar, lastGlobalFireBar: ctx.lastGlobalFireBar, minBetween };
    if (skankMotif) motifGate = { gate: 'minBarsBetweenFires', detail };
    else if (skankOwed) owedGate = { gate: 'minBarsBetweenFires', detail };
    else return reject('minBarsBetweenFires', detail);
  }

  // Phrase-arc multiplier modulates the roll gate so AutoDub naturally builds
  // and breathes over 16-bar phrases instead of firing at a constant rate.
  // The intensity part keeps the tuned linear `intensity * 0.3` from 0.35 to
  // 0.5 (where the personas were tuned and censused), falls as a square below
  // 0.35 and climbs three times as steep above 0.5: linear left 0.2 and 0.9 a
  // hard-to-hear ~2x apart in fires (census 2026-12-05); now 0.034 / 0.15 / 0.51.
  const level = ctx.intensity;
  const intensityRoll = level > 0.5 ? 0.15 + (level - 0.5) * 0.9
    : level < QUIET_FROM ? QUIET_FROM * 0.3 * (level / QUIET_FROM) ** 2
    : level * 0.3;
  const rollProb = intensityRoll * rollDensityMult * ctx.phraseIntensityMult;
  if (!ctx.rollArmed && !motifGate && !owedGate && !plannerDrop) {
    const roll = rng();
    if (roll > rollProb) {
      const detail = {
        roll: +roll.toFixed(3), rollProb: +rollProb.toFixed(3),
        phraseIntensityMult: +ctx.phraseIntensityMult.toFixed(3), rollDensityMult: +rollDensityMult.toFixed(3),
      };
      if (skankMotif) motifGate = { gate: 'roll', detail };
      else if (skankOwed) owedGate = { gate: 'roll', detail };
      else return reject('roll', detail);
    }
  }

  // Gate K2: a surprise is only a surprise when the situation is otherwise
  // settled. The flat `variance * 0.1` roll below is the pre-K2 fallback for
  // callers (and tests) that do not supply a contextual verdict.
  const variance = ctx.persona.variance ?? 0;
  const hasRoles = ctx.roles.length > 0;
  const eligible: Array<{ rule: Rule; weight: number; matchingChannels: readonly number[] }> = [];
  // The owed skank drop: it fires only if nothing else is eligible this tick.
  let owedFallback: (typeof eligible)[number] | undefined;
  const skipped: Record<string, number> = {};
  const skip = (gate: string): void => { skipped[gate] = (skipped[gate] ?? 0) + 1; };

  for (const rule of RULES) {
    if (ctx.blacklist.has(rule.moveId)) { skip('blacklist'); continue; }
    if (rule.personas && !rule.personas.includes(ctx.persona.id)) { skip('persona'); continue; }
    // Gate E: the intention was chosen before the move, so only moves that can
    // express it are eligible. Without an intention (older callers, tests that
    // drive the rule engine directly) every move stays eligible and the
    // behaviour is the pre-Gate-E one.
    const isMotif = skankMotif && rule.moveId === 'skankEchoThrow';
    if (motifGate && !isMotif) { skip(motifGate.gate); continue; }
    const owedSkankDrop = skankOwed && isSkankDropRule(rule);
    if (owedGate && !owedSkankDrop) { skip(owedGate.gate); continue; }
    // The skank drop fires only when owed, so it never perturbs the rng or roulette of other moves.
    if (isSkankDropRule(rule) && !owedSkankDrop) { skip('phraseMoment'); continue; }
    // The performer's pinned skank outranks the planner's intention.
    // An owed skank drop is owed whatever the tick's intention (its rule serves
    // only SPACE/DROP/ANSWER, which seldom fall inside the phrase).
    const servesIntention = !ctx.intention || isMotif || ruleServes(rule, ctx.intention);
    if (!servesIntention && !owedSkankDrop) { skip('intention'); continue; }
    // Gate G: energy accounting replaces the wet flag's blunt one-per-bar
    // rationing. A cheap move may still layer over a cheap one; a wash on top
    // of a wash is refused on the axis that refused it.
    if (ctx.admitsMove && !ctx.admitsMove(rule.moveId)) { skip('energy'); continue; }
    // Nothing musical needs the same move four times running.
    if (ctx.barredForRepetition?.(rule.moveId)) { skip('repetitionBar'); continue; }
    if (shouldSuppressAutoDubSparseDrop(rule.moveId, ctx.channelCount)) { skip('sparseDrop'); continue; }
    if (shouldSuppressAutoDubStartupMove(rule.moveId, ctx.bar)) { skip('startup'); continue; }
    // Per-bar wet cap: once a wet move has fired this bar, skip every
    // other wet rule until the next bar. Dry moves (tapeStop, filterDrop,
    // channelMute, subSwell, etc.) stay eligible.
    if (rule.wet && ctx.wetFiredThisBar >= WET_FIRES_PER_BAR_CAP) { skip('wetCap'); continue; }
    // Cross-bar wet block: block new wet fires until the current wet hold has
    // released AND the echo/spring tail has had WET_DECAY_EXTRA_MS to decay.
    // This correctly tracks hold duration (not a fixed constant) so a 2-bar
    // hold at slow BPM can't have a new wet move fire while it's still active.
    if (rule.wet && performance.now() < ctx.nextWetAllowedMs) { skip('wetBlock'); continue; }
    // Strips and tape stops are phrase events: whichever path times them
    // (planner, bar clock, surprise), they keep the phrase's bar lines.
    if (momentHoldBars(rule, ctx) === null) { skip('phraseMoment'); continue; }

    // An owed-only tick draws nothing from the rng: the drop must not reshuffle
    // the moves that follow it.
    const surprise = !owedSkankDrop && (ctx.surpriseAllowed ?? (variance > 0 && rng() < variance * 0.1));
    // The planner already chose WHEN to drop or build (phrase seam, last
    // third of the phrase). The rules' fixed bar clocks (bar % 16 === 4,
    // bar % 8 === 7 ...) predate the planner and almost never agree with its
    // window, so strip and filter moves met DROP/BUILD with no condition true
    // and the tick fell to noEligibleRule. Inside those windows a move that
    // serves the intention is in time by definition. Only the bar clock is
    // waived: a rule's `guard` (persona switch, section state, intensity
    // floor) still has to hold.
    const plannerTimed = ctx.intention !== undefined
      // The channelShape rows' bar clocks (F2 table) predate the planner the
      // same way and never met its TEXTURE/TRANSITION ticks, so a planner tick
      // whose intention the row serves times it.
      && (PLANNER_TIMED_INTENTIONS.has(ctx.intention) || (rule.moveId === 'channelShape' && ctx.intention !== 'ACCENT'))
      && ruleServes(rule, ctx.intention)
      && (rule.guard?.(ctx) ?? true);
    const condOk = plannerTimed || rule.condition(ctx) || surprise;
    if (!condOk && !owedSkankDrop) { skip('condition'); continue; }

    // Resolve channel candidates for role-targeted rules:
    //   - with role data: filter to channels whose role matches the rule
    //   - 'any' matches any non-empty channel
    //   - without role data: all channels are candidates (Phase 1 fallback)
    //   - if role required but no match → rule skipped this tick
    let matchingChannels: readonly number[] = EMPTY_CHANNELS;
    if (rule.channelRole) {
      if (hasRoles) {
        const want = rule.channelRole;
        const parts = want !== 'any' ? ctx.parts : undefined;
        const partChannels = parts && want !== 'any' ? parts.channels(want) : EMPTY_CHANNELS;
        const partInSong = !!parts && want !== 'any' && parts.inSong(want);
        // A throw sends one note, so it can take the part off a shared lane;
        // a whole-channel move (mute, sweep) on a shared lane hits the lane's
        // other parts too, so it takes a part channel only when the role is
        // on no channel at all.
        const aimed = NOTE_AIMED_MOVES.has(rule.moveId);
        const matches: number[] = [];
        const viaPart: number[] = [];
        const nonEmpty: number[] = [];
        for (let i = 0; i < ctx.roles.length; i++) {
          const r = ctx.roles[i];
          if (r === 'empty') continue;
          nonEmpty.push(i);
          const byRole = want === 'any' || r === want;
          const pinned = !!parts && parts.pinned(i);
          const byPart = partChannels.includes(i) && (!pinned || byRole);
          // A throw at a role channel where the part rests in this position
          // would catch the lane's other instrument: drop it (the performer's
          // own label still wins).
          if (byRole && !(aimed && partInSong && !byPart && !pinned)) matches.push(i);
          else if (byPart) viaPart.push(i);
        }
        if (aimed) matches.push(...viaPart);
        else if (matches.length === 0) matches.push(...viaPart);
        if (matches.length > 0) {
          matchingChannels = matches;
        } else if (partInSong) {
          // The song has the part; it rests in this position. Not the "song
          // lacks the role" case below: there is nothing to dub this bar.
          skip('partRests');
          continue;
        } else if (nonEmpty.length > 0) {
          // Classifier returned roles but none match this rule's want
          // (e.g. rule wants 'percussion' but nobody was classified as
          // percussion — common on MOD songs with sparse pattern 0 or
          // purely melodic material). Fall back to any non-empty channel
          // rather than silently dropping the rule — otherwise bass /
          // percussion-targeted rules would never fire on songs without
          // strong role signatures and the pattern editor would see zero
          // Zxx cells from Auto Dub.
          // A throw sends the lane's next note, so a melodic throw (skank,
          // chord, lead) that falls back onto the drum or bass lane throws the
          // drums: rumors riddim fired every skankEchoThrow at channel 0
          // (2026-12-05). It keeps to the lanes that can carry its part.
          const lanes = aimed && want !== 'percussion' && want !== 'bass'
            ? nonEmpty.filter(ch => ctx.roles[ch] !== 'percussion' && ctx.roles[ch] !== 'bass')
            : nonEmpty;
          if (lanes.length === 0) { skip('noPartLane'); continue; }
          matchingChannels = lanes;
        } else {
          // Every channel is empty — nothing to fire at.
          skip('allChannelsEmpty');
          continue;
        }
      } else if (ctx.channelCount > 0) {
        // No classification — any channel is fair game.
        matchingChannels = ALL_CHANNELS.slice(0, ctx.channelCount);
      }
    }

    const lastBar = ctx.moveLastFiredBar.get(rule.moveId);
    const moveCooldown = MOVE_COOLDOWNS[rule.moveId] ?? DEFAULT_COOLDOWN_BARS;
    const cooldownDecay = lastBar !== undefined
      ? Math.min(1, (ctx.bar - lastBar) / moveCooldown)
      : 1;
    if (cooldownDecay <= 0) { skip('cooldown'); continue; }

    const persWeight = ctx.persona.weights[rule.moveId] ?? 1.0;
    if (persWeight <= 0) { skip('personaWeight'); continue; }

    // Look-ahead: if this rule targets a specific role and the chosen
    // window (≈ 1 bar of notes at standard tracker speed, ~16 rows) has
    // NO notes on ANY candidate channel, skip the rule. Firing
    // echoThrow.chN when channel N is silent for the next 16 rows is
    // wasted — there's nothing to echo. Falls through silently when
    // `currentPattern` is null (no song loaded → Phase 1 behaviour).
    if (rule.channelRole && matchingChannels.length > 0 && ctx.currentPattern) {
      const LOOK_AHEAD_ROWS = 16;
      // On a channel carrying the rule's part, the note has to be the PART's:
      // the lane's other instrument playing next is not a reason to fire.
      const want = rule.channelRole;
      const partChannels = ctx.parts && want !== 'any' ? ctx.parts.channels(want) : EMPTY_CHANNELS;
      const liveCandidates = matchingChannels.filter(
        ch => want !== 'any' && partChannels.includes(ch)
          ? ctx.parts!.hasNote(want, ch)
          : channelHasNoteInWindow(ctx.currentPattern, ctx.currentRow, ch, LOOK_AHEAD_ROWS),
      );
      if (liveCandidates.length === 0) { skip('lookAhead'); continue; }
      matchingChannels = liveCandidates;
    }

    // Riddim section guard: while a riddimSection hold is active, only
    // bass- and percussion-targeted rules are eligible. Melodic-role rules
    // are skipped entirely; 'any'-role rules have their channel candidates
    // trimmed to bass/percussion channels so they stay in-genre.
    if (ctx.inRiddimSection && rule.moveId !== 'riddimSection') {
      const RIDDIM_ROLES = new Set<ChannelRole>(['percussion', 'bass']);
      if (rule.channelRole && rule.channelRole !== 'any') {
        // Rule explicitly targets a non-bass/percussion role — skip it
        if (!RIDDIM_ROLES.has(rule.channelRole as ChannelRole)) { skip('riddim'); continue; }
      } else if (rule.channelRole === 'any' && matchingChannels.length > 0 && ctx.roles.length > 0) {
        // 'any'-role rule: restrict candidates to bass+percussion channels
        const riddimCandidates = matchingChannels.filter(
          ch => RIDDIM_ROLES.has(ctx.roles[ch] ?? 'empty'),
        );
        if (riddimCandidates.length === 0) { skip('riddim'); continue; }
        matchingChannels = riddimCandidates;
      } else if (!rule.channelRole) {
        // Global (no channelRole) rules are still eligible — they don't
        // target any channel, so they can still fire (e.g. tapeWobble,
        // masterDrop). Keep them in the pool.
      }
    }

    // Density bias: personas with densityBias != 0 steer rule firing
    // toward dense (Scientist) or sparse (Jammy) passages. For role-
    // targeted rules, use the role's density; for global rules, use the
    // max role density (approximates "how busy is the song right now").
    let densityMult = 1;
    const densityBias = ctx.persona.densityBias ?? 0;
    if (densityBias !== 0 && ctx.densityByRole.size > 0) {
      let density = 0;
      if (rule.channelRole && rule.channelRole !== 'any') {
        density = ctx.densityByRole.get(rule.channelRole) ?? 0;
      } else {
        for (const d of ctx.densityByRole.values()) {
          if (d > density) density = d;
        }
      }
      // density in [0, 1]; bias in [-1, +1]. Offset from 0.5 so a neutral
      // passage (0.5) leaves weight unchanged. Clamp to [0.25, 1.75] so
      // extremes don't zero-out or bloom a rule to dominance.
      const mult = 1 + densityBias * (density - 0.5) * 1.5;
      densityMult = Math.max(0.25, Math.min(1.75, mult));
    }

    // Gate K4: protect a motif where it belongs, break a rut anywhere.
    const repetitionMult = ctx.repetitionWeightFor?.(rule.moveId) ?? 1;
    const weight = rule.baseWeight * ctx.intensity * persWeight * cooldownDecay
      * densityMult * repetitionMult;
    if (weight <= 0) { skip('weightZero'); continue; }

    // The owed drop is always the fallback, never a roulette candidate: in the
    // roulette it took ticks from the strips and filters (census 2026-12-05,
    // madProfessor 11 -> 8 distinct moves).
    if (owedSkankDrop) owedFallback = { rule, weight, matchingChannels };
    else eligible.push({ rule, weight, matchingChannels });
  }

  if (eligible.length === 0) {
    // Motif-only tick with no skank throw due: the original gate stands, and
    // must not arm the roll the way a genuine noEligibleRule does.
    if (motifGate) return reject(motifGate.gate, motifGate.detail);
    // The tick is still the rejection it would have been (the caller arms its
    // roll the same way); the owed skank drop only fills it.
    if (owedGate) reject(owedGate.gate, owedGate.detail);
    else {
      reject('noEligibleRule', {
        ...skipped,
        bar: ctx.bar, barPos: +ctx.barPos.toFixed(3), isNewBar: ctx.isNewBar ? 1 : 0,
        intention: ctx.intention ?? 'none',
      });
    }
    if (!owedFallback) return null;
    eligible.push(owedFallback);
  }

  // The two drops a dub mix is known for must not be left to the roulette: with
  // one planner DROP per phrase among seven drop moves, a whole song could pass
  // without either. On a planner DROP, whichever of the two has not sounded for
  // SIGNATURE_DROP_OWED_BARS goes first, the longest-silent one before the other.
  let owedSignature: (typeof eligible)[number] | undefined;
  let pool = eligible;
  if (plannerDrop) {
    const lastFired = (e: (typeof eligible)[number]) => ctx.moveLastFiredBar.get(e.rule.moveId) ?? -Infinity;
    const strip = eligible.find(e => e.rule.moveId === 'riddimSection')
      ?? eligible.find(e => e.rule.moveId === 'versionDrop');
    const echoOut = eligible.find(e => e.rule.moveId === 'masterDrop' && (e.rule.params?.echoOut ?? 0) > 0);
    const lastSignature = Math.max(
      ctx.moveLastFiredBar.get('riddimSection') ?? -Infinity,
      ctx.moveLastFiredBar.get('versionDrop') ?? -Infinity,
      ctx.moveLastFiredBar.get('masterDrop') ?? -Infinity,
    );
    // A drop that has never sounded is owed at once (both land early in a set);
    // after that each waits SIGNATURE_DROP_GAP_BARS behind the other signature.
    const owed = [strip, echoOut]
      .filter((e): e is (typeof eligible)[number] => e !== undefined
        && (lastFired(e) === -Infinity
          || (ctx.bar - lastFired(e) >= SIGNATURE_DROP_OWED_BARS && ctx.bar - lastSignature >= SIGNATURE_DROP_GAP_BARS)))
      .sort((x, y) => lastFired(x) - lastFired(y));
    owedSignature = owed[0];
    // A seam no signature is owed goes to the other drops, by the persona's
    // weights. The signatures get their seams through the forcing above; left
    // in this roulette they still won ~58 % of the free seam, so in a 64-bar
    // stretch a song without a skank (no owed skank drop) almost never heard
    // a channel mute (census 2026-12-06, bass/bass/percussion/bass).
    if (!owedSignature) {
      const rest = eligible.filter(e => !SIGNATURE_DROP_MOVES.has(e.rule.moveId));
      if (rest.length > 0) pool = rest;
    }
  }
  const owedOnly = eligible[0] === owedFallback;

  const totalWeight = pool.reduce((s, e) => s + e.weight, 0);
  let pick = owedOnly ? 0 : rng() * totalWeight;
  let picked = pool[0];
  for (const e of pool) {
    if (pick < e.weight) { picked = e; break; }
    pick -= e.weight;
  }
  if (owedSignature) picked = owedSignature;

  let channelId: number | undefined;
  if (picked.rule.channelRole) {
    // Gate E: the intention named a channel — an ACCENT on the snare about to
    // sound, an ANSWER on the channel the player just threw. Honour it when
    // the rule's own role filter agrees; a rule that wants percussion does not
    // get pointed at the pad just because the intention did.
    if (ctx.intentionChannel !== undefined
        && picked.matchingChannels.includes(ctx.intentionChannel)) {
      channelId = ctx.intentionChannel;
    } else if (picked.matchingChannels.length > 0) {
      // User-rename boost: if the user explicitly renamed a candidate
      // channel (name is non-generic — not "Channel N" / "CH N"), weight
      // it 1.5× higher when picking the target. That respects "I cared
      // enough about this channel to name it — dub moves should prefer
      // it over the auto-named defaults." Auto-names like "Kick" /
      // "Bass" / "Lead" are still generic enough that they don't
      // trigger this boost (they match the output of suggestChannelName
      // which comes from the classifier, not from user intent).
      const hasNames = ctx.channelNames.length > 0;
      const weights = picked.matchingChannels.map((ch) => {
        if (!hasNames) return 1;
        const name = ctx.channelNames[ch] ?? null;
        return isGenericChannelName(name) ? 1 : 1.5;
      });
      const total = weights.reduce((s, w) => s + w, 0);
      let roll = owedOnly ? 0 : rng() * total;
      channelId = picked.matchingChannels[0]; // safe default: first match
      for (let i = 0; i < picked.matchingChannels.length; i++) {
        if (roll < weights[i]) { channelId = picked.matchingChannels[i]; break; }
        roll -= weights[i];
      }
    }
  }

  const paramOverrides = ctx.persona.paramOverrides?.[picked.rule.moveId] ?? {};
  const params: Record<string, number> = { ...(picked.rule.params ?? {}), ...paramOverrides };

  const role = picked.rule.channelRole;
  return {
    moveId: picked.rule.moveId,
    channelId,
    ...(ctx.parts && role && role !== 'any' ? { part: role } : {}),
    params,
    holdBars: momentHoldBars(picked.rule, ctx) ?? picked.rule.holdBars ?? 1,
    ...(isSkankDropRule(picked.rule) ? { skankDrop: true, ...(ctx.barPos > 0 ? { startOnBar: true } : {}) } : {}),
    ...(picked === owedFallback ? { owed: true } : {}),
    wet: picked.rule.wet === true,
    ...(picked.rule.automate ? { automate: picked.rule.automate } : {}),
    ...(skankMotif && picked.rule.moveId === 'skankEchoThrow' ? { motif: true } : {}),
    candidates: eligible
      .map(e => ({ moveId: e.rule.moveId, weight: e.weight }))
      .sort((a, b) => b.weight - a.weight),
  };
}

/**
 * Every rule move outside `moves`: the blacklist that restricts the rule
 * engine to one lesson's gate (dub school), live or in `runPersonaTake`.
 */
/**
 * The user's blacklist plus every move the song cannot carry (owner answer 4,
 * plan 2026-12-06 section 13: Auto Dub never picks a move the song cannot use).
 * On the whole-mix fallback there is no per-channel audio.
 */
export function songBlacklist(user: readonly string[], wholeMixOnly: boolean): Set<string> {
  const set = new Set(user);
  if (wholeMixOnly) for (const id of movesNeedingChannelIsolation()) set.add(id);
  return set;
}

export function gateBlacklist(moves: readonly string[]): Set<string> {
  const keep = new Set(moves);
  return new Set(RULES.map(r => r.moveId).filter(id => !keep.has(id)));
}

/**
 * A persona's take over `bars` bars, reproducible from `seed`: the same
 * `chooseMove` roll the live tick runs, on a neutral 8-channel song with no
 * pattern, roles or EQ data. Returns an `origin: 'ai'` journal.
 * shortcut: no song context (roles, density, intention), so it shows the
 * persona's rule table alone; feed a tick context from the song when lessons need it.
 */
export function runPersonaTake(
  personaId: AutoDubPersonaId, seed: number, bars: number,
  options: { bpm?: number; intensity?: number; ticksPerBar?: number; moves?: readonly string[] } = {},
): PerformanceJournal {
  const bpm = options.bpm ?? 120;
  const ticksPerBar = options.ticksPerBar ?? 8;
  const rng = seededRng(seed);
  const persona = getPersona(personaId);
  const blacklist = options.moves ? gateBlacklist(options.moves) : new Set<string>();
  const moveLastFiredBar = new Map<string, number>();
  const entries: JournalEntry[] = [];
  let lastGlobalFireBar = -99;
  let rollArmed = false;
  for (let bar = 0; bar < bars; bar++) {
    let movesFiredThisBar = 0;
    let wetFiredThisBar = 0;
    for (let t = 0; t < ticksPerBar; t++) {
      const barPos = t / ticksPerBar;
      const choice = chooseMove({
        bar, barPos, isNewBar: t === 0,
        intensity: options.intensity ?? 0.8,
        persona,
        blacklist,
        movesFiredThisBar, wetFiredThisBar,
        // Wet spacing is wall-clock in the live tick; the per-bar wet cap still applies here.
        nextWetAllowedMs: -Infinity,
        moveLastFiredBar,
        channelCount: 8, roles: [], transientChannels: [],
        currentPattern: null, currentRow: 0, channelNames: [],
        densityByRole: new Map(), phraseIntensityMult: 1, lastGlobalFireBar,
        eqSnapshot: null, inRiddimSection: false,
        rollArmed,
        onReject: gate => { if (gate === 'noEligibleRule') rollArmed = true; },
      }, rng);
      if (!choice) continue;
      moveLastFiredBar.set(fireHistoryKey(choice), bar);
      // An owed skank drop is outside the fire-rate budget (AutoDubChoice.owed).
      if (!choice.owed) {
        rollArmed = false;
        movesFiredThisBar++;
        lastGlobalFireBar = bar;
      }
      if (choice.wet) wetFiredThisBar++;
      const total = (choice.candidates ?? []).reduce((s, c) => s + c.weight, 0);
      const mine = choice.candidates?.find(c => c.moveId === choice.moveId)?.weight ?? 0;
      entries.push({
        invocationId: `take-${seed}-${entries.length}`,
        moveId: choice.moveId,
        ...(choice.channelId !== undefined ? { channelId: choice.channelId } : {}),
        row: bar * 16 + barPos * 16,
        timeSec: (bar + barPos) * 4 * 60 / bpm,
        origin: 'ai',
        reason: `${Math.round(total > 0 ? (mine / total) * 100 : 0)}% chance among ${choice.candidates?.length ?? 0} moves`,
      });
    }
  }
  return { version: JOURNAL_VERSION, entries };
}

/**
 * The gesture a choice is performed as: how long it holds, and the parameter
 * it traces while held — the rule's own sweep when it has one (a persona's
 * shaping sweep), else the move's default (`moveAutomation.ts`). Only a hold
 * with a length has anything to travel over.
 */
export function autoDubGesture(choice: AutoDubChoice, bpm: number): {
  holdMs: number;
  automation: { shape: AutomatedShape; param: string; from: number; to: number; curve: ShapeCurve } | null;
} {
  const holdMs = choice.holdBars > 0 ? (60000 / bpm) * 4 * choice.holdBars : 0;
  return { holdMs, automation: holdMs > 0 ? (choice.automate ?? automationFor(choice.moveId)) : null };
}

const EMPTY_CHANNELS: readonly number[] = Object.freeze([]);
const ALL_CHANNELS: readonly number[] = Object.freeze(
  Array.from({ length: 64 }, (_, i) => i),
);

// ───────────────────────── Module-local runtime state ─────────────────────────

/**
 * Gate E: the performer's intention planner. One per process, like the
 * memory it reads — a second planner would keep its own rest commitments and
 * the two would take turns resting.
 */
/**
 * Gate G: what the performer has put in the air, with decay. Replaces the
 * `wet: true` boolean plus one-fire-per-bar counter as the thing that decides
 * whether another move may layer — a flag could not tell a sonarPing from a
 * springSlam, so it rationed the cheap move like the expensive one.
 */
const _energyLedger = new EnergyLedger();

/** Persona whose behaviour is currently applied to the planner (Gate K1). */
let _appliedBehaviourFor: string | null = null;
let _appliedIntensity: number | null = null;

/**
 * Gate J: how each move went last time it fired. The performer used to make
 * every decision in the same state of ignorance as the last one — a throw at a
 * silent channel and a throw that lifted the snare looked identical from the
 * inside.
 */
const _consequences = new Map<string, Consequence>();

/** The last consequence measured, for MCP diagnostics and the fire log. */
let _lastConsequence: { moveId: string; consequence: Consequence } | null = null;

/** The live tick's last choice, kept after stop so Dub School can explain it. */
let _lastChoice: AutoDubChoice | null = null;

export function getAutoDubLastChoice(): AutoDubChoice | null {
  return _lastChoice;
}

export function getAutoDubConsequences(): ReadonlyMap<string, Consequence> {
  return _consequences;
}

export function getAutoDubLastConsequence(): { moveId: string; consequence: Consequence } | null {
  return _lastConsequence;
}

/**
 * Read the mix as it is right now.
 *
 * Per-channel levels come from the engine's own meters, which is what makes
 * `targetAudibility` a measurement rather than an assumption: a throw aimed at
 * a channel that was not playing shows up as the no-op it was.
 */
function readMix(channelCount: number): MixReading | null {
  const audio = sampleAutoDubAudio();
  if (!audio) return null;
  const channelLevels = new Map<number, number>();
  let audibleChannels = 0;
  try {
    const levels = getToneEngine().getChannelLevels(Math.max(1, channelCount));
    levels.forEach((level, index) => {
      channelLevels.set(index, level);
      if (level > 0.01) audibleChannels++;
    });
  } catch { /* engine not ready — the whole-mix half of the reading still works */ }

  const energy = _energyLedger.read(performance.now() / 1000);
  return {
    rms: audio.rms,
    sub: audio.sub,
    bass: audio.bass,
    mid: audio.mid,
    high: audio.high,
    channelLevels,
    audibleChannels,
    wet: energy.wet,
    feedback: energy.feedback,
  };
}

/** Live energy reading, for MCP diagnostics and the fire log. */
export function getAutoDubEnergy(): ReturnType<EnergyLedger['read']> {
  return _energyLedger.read(performance.now() / 1000);
}

const _intentionPlanner = new IntentionPlanner();
/** Gate E3: where the performer is in a gesture. One machine, all personas. */
let _performanceState: PerformanceState = 'LISTEN';

/** The state machine's view of the last tick — MCP diagnostics read it. */
export function getAutoDubPerformanceState(): PerformanceState {
  return _performanceState;
}

let _lastIntention: IntentionDecision | null = null;
/** Bar position of the last cycle, so a journal entry reads musically. */
let _lastPosition: { bar: number; barInPhrase: number } | null = null;
/** 0..1 through the phrase at the last cycle — the monitor's phrase readout. */
let _lastPhrasePosition: number | null = null;

/** The intention behind the most recent tick — read by MCP diagnostics and
 *  by the fire log, so a fire can be explained rather than just listed. */
export function getAutoDubIntention(): IntentionDecision | null {
  return _lastIntention;
}

/**
 * Everything the Gate O1 monitor needs, in one read.
 *
 * Assembled here because the monitor must never reach into the performer's
 * internals — a UI that reads private state is a UI that breaks every time the
 * performer is refactored, and one that polls five getters can show five
 * different instants at once.
 */
export interface PerformanceSnapshot {
  running: boolean;
  persona: string;
  state: PerformanceState;
  intention: string | null;
  target: { kind: string; channelId?: number; reason?: string } | null;
  /** Why this intention — the planner's own words. */
  reason: string | null;
  bar: number | null;
  barInPhrase: number | null;
  /** 0..1 through the phrase. */
  phrasePosition: number | null;
  wet: number;
  feedback: number;
  gesturesInFlight: number;
  lastMove: { moveId: string; channelId?: number; bar?: number } | null;
  /** The next event the performer can see, if it is aiming at one. */
  nextTargetRow: number | null;
  /** Concise factors behind the current state — the monitor's WHY? line. */
  why: string[];
}

export function getPerformanceSnapshot(): PerformanceSnapshot {
  const energy = _energyLedger.read(performance.now() / 1000);
  const journal = (() => {
    try {
      const entries = getPerformanceJournalRecorder().snapshot().entries;
      const last = entries[entries.length - 1];
      return last ? { moveId: last.moveId, channelId: last.channelId, bar: last.bar } : null;
    } catch { return null; }
  })();

  const why: string[] = [];
  if (_lastIntention) {
    why.push(_lastIntention.reason);
    if (_lastIntention.holdBars > 1) why.push(`committed for ${_lastIntention.holdBars} bars`);
  }
  if (_heldGestureCount() > 0) why.push(`${_heldGestureCount()} in flight`);
  if (energy.wet > 0.6) why.push(`wet ${energy.wet.toFixed(2)} — little room left`);
  if (energy.feedback > 0.7) why.push(`feedback ${energy.feedback.toFixed(2)}`);

  // Why it CANNOT be heard, which is a different question from why it chose to
  // rest and the one that actually gets asked.
  //
  // A performer can be running, hearing the tune, and deciding perfectly well
  // while the bus receives nothing at all — no channel is sending to it, so
  // every move lands in silence. Measured 2026-09-18 chasing "King Tubby is
  // mostly idle": `registeredChannelTaps: 0`, `inputRms: 0`, `returnRms: 0`,
  // and every decision REST. Nothing in the product said so, which is exactly
  // the question this monitor exists to answer.
  for (const reason of inaudibilityReasons()) why.push(reason);

  return {
    running: _timer !== null,
    persona: _appliedBehaviourFor ?? useDubStore.getState().autoDubPersona,
    state: _performanceState,
    intention: _lastIntention?.intention ?? null,
    target: _lastIntention?.target ?? null,
    reason: _lastIntention?.reason ?? null,
    bar: _lastPosition?.bar ?? null,
    barInPhrase: _lastPosition?.barInPhrase ?? null,
    phrasePosition: _lastPhrasePosition,
    wet: energy.wet,
    feedback: energy.feedback,
    gesturesInFlight: _heldGestureCount(),
    lastMove: journal,
    nextTargetRow: _lastIntention?.targetRow ?? null,
    why,
  };
}

function _heldGestureCount(): number {
  try { return gestureCount(); } catch { return 0; }
}

let _timer: ReturnType<typeof setInterval> | null = null;
let _enableTimeMs = 0;
let _lastBar = -1;
let _lastGlobalFireBar = -99;
let _movesFiredThisBar = 0;
/** See `AutoDubTickCtx.rollArmed`. */
let _rollArmed = false;

/**
 * Rides in flight, and the bar the last one started on.
 *
 * AutoDub could fire and hold but never move a value over time — "the autodub
 * doesn't move any sliders only buttons" (2026-09-23). For a dub performer
 * that is the missing gesture: the effects are on aux sends, so the work IS
 * riding the sends and the return.
 */
const _rideBook = new RideBook();
let _lastRideBar: number | null = null;
let _lastMasterRideBar: number | null = null;
/** Write one ride value. The master ALL ride goes through the router as ONE
 *  parameter: the router opens every channel send from where it rested and
 *  records the ride once, on the global lane. */
function writeRideValue(param: string, value: number): void {
  routeParameterToEngine(param, value, undefined, 'live');
}

/** Ride clock period. The planner decides every TICK_MS (250 ms); a ride moved
 *  only on those ticks stepped the faders 4 times a second (owner 2026-12-05:
 *  "can the fader anims be smooth instead of stepped"). ~33 writes a second
 *  is under the recorder's 60 a second it already thins (DubRecorder). */
export const RIDE_CLOCK_MS = 30;
let _rideTimer: ReturnType<typeof setInterval> | null = null;
/** Bar position the rides last moved to. A clock reading behind it is a seek
 *  back that tickImpl has not rebased yet (shiftBars); the rides wait for it. */
let _ridePos = -Infinity;

/**
 * Move every ride to `pos` (bar + barPos, the transport's own clock) and write
 * what moved. 'live' so the ride is RECORDED like a hand on the fader — riding
 * the send was the one gesture that could be performed but not replayed.
 * `bar` is the bar a landing counts its rest from.
 */
function advanceRides(pos: number, bar: number, heldParams: ReadonlySet<string>): void {
  _ridePos = pos;
  for (const outcome of _rideBook.tick({ bar: pos, nowMs: performance.now(), heldParams })) {
    if (outcome.kind === 'abandoned') continue;
    writeRideValue(outcome.param, outcome.value);
    // The rest before the next ride counts from the hand coming home.
    if (outcome.kind === 'done') _lastRideBar = bar;
  }
}

/** The ride clock: rides only, never the planner. tickImpl owns stop and the
 *  bus switching off (it releases the rides); here they just do not move. */
function rideClockTick(): void {
  if (_rideBook.active.length === 0) return;
  if (!useTransportStore.getState().isPlaying) return;
  if (!getActiveDubBus()?.getSettings?.().enabled) return;
  const { bar, barPos } = getAutoDubBarClock();
  const pos = bar + barPos;
  if (pos <= _ridePos) return;
  advanceRides(pos, bar, getHeldDubParams());
}

/** A channel's resting send: the baseline a move holding the channel will
 *  restore, else the live send. A ride that started from a move's transient
 *  (ghostReverb at 1.0) wrote that 1.0 back as the user's value on landing, and
 *  the send never came down again (2026-12-05). */
function restingSend(ch: number): number | null {
  return dubSendBaselines.peek(ch)?.dubSend ?? readDubParameter(`dub.channelSend.ch${ch}`);
}

/** Channel sends a move holds right now; a ride leaves them to the move. */
function moveHeldSends(channelCount: number): string[] {
  const held: string[] = [];
  for (let ch = 0; ch < channelCount; ch++) if (dubSendBaselines.depthOf(ch) > 0) held.push(`dub.channelSend.ch${ch}`);
  return held;
}

/**
 * End every ride and hand each parameter back to where the hand found it.
 *
 * Called whenever the performer stops being in charge: transport stop, or the
 * dub bus being switched off. Both cases bit on 2026-09-23 — an interrupted
 * high-pass ride persisted 410 Hz into the saved settings so the next song had
 * no low end, and rides that had opened channel sends left those channels
 * routed into a bus that was then unwired, which killed the audio outright.
 */
function releaseRides(): void {
  for (const restore of _rideBook.releaseAll()) {
    try {
      writeRideValue(restore.param, restore.value);
    } catch { /* the bus may already be gone; the store write is what matters */ }
  }
  _lastRideBar = null;
  _lastMasterRideBar = null;
}
let _wetFiredThisBar = 0;
/** performance.now() timestamp (ms) after which the next wet fire is allowed.
 *  Set to: holdMs + WET_DECAY_EXTRA_MS after a hold-based wet fire so new
 *  wet moves can't stack on top of an active hold. -Infinity = no block. */
let _nextWetAllowedMs = -Infinity;
/**
 * Held moves live in the GestureEngine (Gate F4), not in a Set and a Map here.
 * AutoDub used to keep its own disposer set with paired timers, which meant the
 * AI's holds were cancellable and the user's were not, and "how many gestures
 * are in flight" had two answers. The engine owns the shape — start, hold,
 * release, cancel — and still fires everything through DubRouter.
 */
const _moveLastFiredBar = new Map<string, number>();
let _rng: () => number = Math.random;
/** Per-channel rolling peak history for transient detection. Grown lazily. */
const _rollingPeaks: number[][] = [];
let _eqSnapshot: EQSnapshot | null = null;
let _inRiddimSection = false;
/**
 * The pattern the rule look-ahead reads: the one playing, as the moves' own
 * onset timing (dubGrid) reads it. The song's richest pattern only stands in
 * when the playing one has no notes (a stale index at 0 on a sparse intro).
 * Reading the richest pattern while another plays let echoThrow pass the
 * look-ahead on a lane the performer had emptied here (rumors riddim,
 * 2026-12-05: throws at channel 0 after the drums were cleared).
 */
function lookAheadPattern(richest: Pattern | null): Pattern | null {
  try {
    const tracker = useTrackerStore.getState();
    const playing = tracker.patterns[tracker.currentPatternIndex];
    const hasNotes = playing?.channels?.some(ch => ch?.rows?.some(c => c && c.note >= 1 && c.note <= 96));
    return hasNotes ? playing : richest;
  } catch {
    return richest;
  }
}

function getChannelCount(): number {
  try {
    const osc = useOscilloscopeStore.getState();
    if (osc.numChannels > 0) return osc.numChannels;
    const tracker = useTrackerStore.getState();
    const pattern = tracker.patterns[tracker.currentPatternIndex];
    const trackerChannels = pattern?.channels?.length ?? 0;
    if (trackerChannels > 0) return trackerChannels;
    const mixer = useMixerStore.getState();
    const chans = mixer.channels;
    const activeSends = chans.filter((channel) => channel.dubSend > 0.001).length;
    if (activeSends > 0) return activeSends;
    return Array.isArray(chans) ? chans.length : 0;
  } catch {
    return 0;
  }
}

/** Read the oscilloscope store and run transient detection against our
 *  rolling peak buffer. Returns indices of channels with spikes this tick. */
function detectTransientsFromOscilloscope(): number[] {
  try {
    const osc = useOscilloscopeStore.getState();
    const data = osc.channelData;
    if (!Array.isArray(data) || data.length === 0) return [];
    return detectTransients(data, _rollingPeaks);
  } catch {
    return [];
  }
}

// ── SID per-voice offline render — trigger once per file load ────────────────
let _lastSidFileRef: Uint8Array | null = null;

function triggerSidVoiceClassificationIfNew(): void {
  try {
    const sidData = useFormatStore.getState().c64SidFileData;
    if (!sidData || sidData === _lastSidFileRef) return;
    _lastSidFileRef = sidData;
    useChannelTypeStore.getState().classifySidVoicesFromFile(sidData, 'song.sid');
  } catch { /* never throw into tick */ }
}


/** Run the runtime channel classifiers (spectral and CED) over the
 *  contiguous per-channel audio the engines stream into ChannelAudioTap. */
function updateRuntimeClassifierFromOscilloscope(): void {
  try {
    const osc = useOscilloscopeStore.getState();
    const count = osc.channelData.length;
    if (count === 0) return;
    // Both read ChannelAudioTap: each channel's unbroken recent audio.
    updateChannelClassifierFromTap(count);
    cedChannelAccumulator.feed(count);
  } catch { /* classifier must never throw into the tick loop */ }
}


function tickImpl(): void {
  const dub = useDubStore.getState();
  if (!dub.autoDubEnabled) {
    stopAutoDub();
    return;
  }

  const transport = useTransportStore.getState();
  if (!transport.isPlaying) {
    // Release all held auto-dub moves so effects don't linger after stop.
    cancelAllGestures('stopped');
    // Rides go with them, and they GIVE BACK what they borrowed. A ride left
    // in flight across a stop otherwise holds its parameter wherever the
    // journey happened to reach — and that value is persisted, so the next
    // song boots with it.
    releaseRides();
    // And hand back anything still held at the mixer. A cancelled gesture
    // normally closes its own transient; this covers the case where the closer
    // was lost, which is how every channel ended up muted with the song
    // rendering silence on 2026-09-18.
    releaseAllDubTransients();
    _inRiddimSection = false;
    return;
  }

  const bpm = transport.bpm || 120;
  // Bar-line rules used to fire on the first tick INSIDE the new bar, up to a
  // whole tick (250 ms) after the downbeat, so a bar-line mute landed late. The
  // tick that falls just before the bar line now enters the bar early and its
  // fire is deferred onto the line (quantizeStart 'bar' below).
  const clock = getAutoDubBarClock();
  const barLeadMs = autoDubBarLineLeadMs(clock, bpm);
  const bar = barLeadMs > 0 ? clock.bar + 1 : clock.bar;
  const barPos = barLeadMs > 0 ? 0 : clock.barPos;

  // The bar clock is the transport's row, so it runs BACKWARDS whenever the
  // song restarts, loops or is seeked back. Every bar-keyed gate below
  // (`bar - lastGlobalFireBar`, `bar - moveLastFiredBar`) then goes negative
  // and holds every move shut until the clock climbs past the bar of the last
  // fire again. Rides escaped because `releaseRides` clears their gate on stop;
  // the move gates never did, so on a riddim restarted at row 53-60 AutoDub
  // kept riding but never fired again (2026-11-28).
  if (_lastBar >= 0 && bar < _lastBar) {
    const rebased = rebaseAutoDubBarHistory(_moveLastFiredBar, _lastGlobalFireBar, _lastBar, bar);
    _lastGlobalFireBar = rebased.lastGlobalFireBar;
    _rideBook.shiftBars(bar - _lastBar);
    if (_lastRideBar !== null) _lastRideBar = Math.min(bar, _lastRideBar - (_lastBar - bar));
    if (_lastMasterRideBar !== null) _lastMasterRideBar = Math.min(bar, _lastMasterRideBar - (_lastBar - bar));
    // The planner's REST is committed until an absolute bar; its own contract
    // says a seek voids commitments.
    _intentionPlanner.reset();
  }

  const isNewBar = bar !== _lastBar;
  if (isNewBar) {
    // Once a bar, close any transient that has been open far too long to be
    // real. Cheap, and it only ever acts on state that is already wrong.
    reapOrphanedDubTransients();
    // And any mute a move left behind with nothing holding it. The reaper
    // above walks OPEN transients, so it cannot see this case at all — which
    // is why the song could come back muted with only effects firing and
    // nothing in the registry able to explain it.
    releaseStrandedDubMutes();
    _lastBar = bar;
    _movesFiredThisBar = 0;
    _wetFiredThisBar = 0;
  }


  // Feed the live tap into the runtime spectral classifier BEFORE the
  // bundle is resolved — the bundle reads the classifier's current roles
  // and merges them with the offline analysis. Cheap: one FFT pass per
  // non-empty channel, capped at 4× per second by the tick cadence.
  updateRuntimeClassifierFromOscilloscope();

  // SID voice register classifier — accumulate voice state statistics and
  // classify each voice into a ChannelRole every CLASSIFY_EVERY_BARS bars.
  // Works with all SID backends (no audio capture needed).
  try {
    const sidEngine = getActiveC64SidEngine();
    if (sidEngine) sidVoiceClassifier.tick(sidEngine, bar);
  } catch { /* never throw into tick */ }

  // SID per-voice offline render — fires once when a new SID file is loaded,
  // produces CED-quality classifications that override the register heuristics.
  triggerSidVoiceClassificationIfNew();

  const persona = getPersona(dub.autoDubPersona);

  // Gate K1: the persona's behavioural profile drives the intention policy and
  // the energy budget. `intensity` used to do all of this at once — how often
  // anything fired, how many moves a bar could hold, and how bold they were —
  // so "restless but gentle" was unsayable. These are separate axes now.
  // The intensity slider leans the persona (behaviourAtIntensity), so the
  // planner's rests and fire points follow it, not only the rule table's roll.
  const behaviour = behaviourAtIntensity(behaviourFor(persona.id), dub.autoDubIntensity);
  if (_appliedBehaviourFor !== persona.id || _appliedIntensity !== dub.autoDubIntensity) {
    _intentionPlanner.setPolicy(intentionPolicyFor(behaviour));
    _intentionPlanner.setRng(_rng);
    _appliedBehaviourFor = persona.id;
    _appliedIntensity = dub.autoDubIntensity;
  }

  const bundle = readSongChannelIdentity();

  // Apply user-set channel role overrides (highest priority — overrides
  // both offline analysis and runtime audio classifier).
  // The performer's own role for a channel is already applied: one identity,
  // shared with the moves (songChannelIdentity.ts).
  const roles: ChannelRole[] = bundle.roles;
  _lastComputedRoles = roles;
  const channelCount = roles.length > 0 ? roles.length : getChannelCount();
  const transientChannels = detectTransientsFromOscilloscope();

  // Density window: roughly a bar of notes at standard tracker speed.
  // Matches the look-ahead window so the two signals agree on what "the
  // upcoming passage" means.
  const densityByRole = computeDensityByRole(bundle.pattern, bundle.currentRow, roles, 16);

  // Gate L2: normalized phrase position from the clock. `bar % 16` assumed a
  // 16-bar phrase in 4/4; the clock knows the song's actual phrase length and
  // metre, so a persona's arc now lines up with the music rather than with a
  // constant.
  const phrasePosition = getPhrasePosition(transport, bundle.currentRow);
  const phraseIntensityMult = getPhraseIntensityMult(phrasePosition, persona.phraseArcShape ?? 'standard');

  // Beat phase within the current beat (0-1), with sub-row resolution.
  //
  // `barPos` comes from `computeMusicalPosition(<integer row>, ...)`, so it can
  // only land on exact row boundaries. At speed 12 a bar is 8 rows, which puts
  // `barPos * 4` on exact halves and `% 1` on either 0.0 or 0.5 — and
  // `sin(2*PI*phase)` is ZERO at both. The `beat-sync` improv driver is
  // `sin(beatPhase * 2PI) * depth * energy`, so it could never return anything
  // but zero, no matter the persona depth or the music. The EQ was not idle;
  // it was being driven by a term that was always 0. Measured as deltas of
  // 2.4e-16 with the driver ticking normally.
  //
  // So the row grid gives the BEAT, and the wall clock fills in where we are
  // inside it: re-anchor whenever the row-derived beat index changes, then
  // interpolate. Still locked to the transport — it cannot drift, because
  // every beat boundary resets it — but now continuous between rows.
  const beatInBar = barPos * 4; // 4 beats per bar
  const beatPhase = resolveBeatPhase(bar * 4 + Math.floor(beatInBar), bpm);

  // Refresh EQ snapshot each tick.
  //
  // The EQ performer needs two things that change moment to moment: how loud
  // the mix is right now, and where its energy sits. Both are in the audio bus
  // on every tick. Gating the snapshot on the OFFLINE classifier meant
  // `improvTick` hit `if (!snapshot) return` on every tick until someone had
  // run the capture-and-classify pipeline by hand — which is not part of
  // loading a song. So in an ordinary session the EQ never moved at all, which
  // is exactly the "eq and bus are dead in the ui" report.
  //
  // The offline result is still used for what only it knows: genre, the song's
  // nominal bpm, danceability. Energy is read LIVE even when the analysis
  // exists, because `genre.energy` is one number describing the whole song. It
  // never changes between ticks, so `energy-reactive` computed
  // `(energy - prevEnergy) === 0` forever and `beat-sync` scaled by a constant.
  // A static descriptor standing in for a live signal is the same stale-copy
  // fault as the rest of this sweep, just better hidden.
  const analysis = useTrackerAnalysisStore.getState().currentAnalysis;
  const liveAudio = sampleAutoDubAudio();
  if (analysis || liveAudio) {
    let baseline = makeFlatEqBaseline();
    try {
      const dubBus = getActiveDubBus();
      if (dubBus) baseline = dubBus.getReturnEQ().getParams();
    } catch { /* ok */ }
    _eqSnapshot = {
      genre: analysis?.genre.primary || 'Unknown',
      energy: liveAudio ? liveEnergy(liveAudio.rms) : analysis!.genre.energy,
      danceability: analysis?.genre.danceability ?? 0.5,
      bpm: analysis?.genre.bpm || bpm,
      beatPhase,
      frequencyPeaks: (analysis?.frequencyPeaks as [number, number][] | undefined)
        ?? liveFrequencyPeaks(liveAudio),
      baseline,
    };
  } else {
    _eqSnapshot = null;
  }
  // Gate AE1: the technical-assistive driver reads the same snapshot rather
  // than sampling the analysis a second time — two reads of one instant would
  // be two different answers.
  setAutoEqSnapshot(_eqSnapshot);

  // ── Gate E: decide what the performer WANTS, before choosing a move ──
  //
  // Built from the Gate D context so the decision sees the same music the
  // rules do: what is about to sound, what just sounded, what the player just
  // did by hand, and how much wet is already in the air.
  // ── One decision cycle — the same function the offline simulator runs ──
  const cycle = runPerformanceCycle(
    getPerformanceMemory(),
    _intentionPlanner,
    buildCycleInput(bundle, transport, bpm, behaviour, _performanceState),
  );
  const decision = cycle.decision;
  const performanceCtx = cycle.context;
  const step = cycle.step;
  _lastIntention = decision;
  _lastPosition = {
    bar: Math.floor(performanceCtx.position.bar),
    barInPhrase: Math.floor(performanceCtx.position.barInPhrase),
  };
  _lastPhrasePosition = performanceCtx.position.positionInPhrase;
  _performanceState = cycle.state;

  if (step.shouldRelease) {
    cancelAllGestures('cancelled');
  }

  // ── Rides ────────────────────────────────────────────────────────────────
  //
  // Advance whatever is already in flight, THEN consider starting something
  // new. In that order, because a ride that finishes this tick frees its
  // parameter for the next one, and the other order would make every ride
  // wait a full tick for a hand that had already let go.
  // BEFORE the planner's fire gate. Riding the sends is what the performer
  // does between moves, not one of them: behind the gate a ride could only
  // start on a bar line the planner happened to fire on (2 of 768 for Perry
  // in the census) and only advanced on fire ticks, so the fader jumped in
  // stairs. Owner 2026-12-05: "i rarely see the personas pull the channel sends".
  // The bus going off ends the performance too. Rides that had opened channel
  // sends would otherwise leave those channels routed into a bus that is about
  // to be unwired, and the audio dies with it.
  if (!getActiveDubBus()?.getSettings?.().enabled) {
    releaseRides();
  } else {

    const heldParams = getHeldDubParams();
    // Landings first, so a ride that just came home frees its parameter and
    // starts its rest before chooseRide looks. The ride clock moves the faders
    // between these ticks.
    advanceRides(clock.bar + clock.barPos, bar, heldParams);

    const ride = chooseRide({
      bar,
      isNewBar,
      intensity: dub.autoDubIntensity,
      persona,
      lastRideBar: _lastRideBar,
      lastMasterRideBar: _lastMasterRideBar,
      ridingParams: new Set(_rideBook.active.map((a) => a.ride.param)),
      channelCount,
      roles,
      heldParams: new Set([...heldParams, ...moveHeldSends(channelCount)]),
      currentValue: (p) => p.startsWith('dub.channelSend.ch') ? restingSend(parseInt(p.slice(18), 10)) : readDubParameter(p),
    }, _rng);

    if (ride) {
      const clamped = clampRide(ride);
      const isMaster = clamped.param === MASTER_ALL_PARAM;
      const from = isMaster ? 0 : readDubParameter(clamped.param);
      if (from !== null && _rideBook.start(clamped, from, bar + barPos, performance.now())) {
        if (isMaster) _lastMasterRideBar = bar;
        else _lastRideBar = bar;
        console.log(
          `[AutoDub] ride ${clamped.param} ${from.toFixed(3)} -> ${clamped.target.toFixed(3)} ` +
          `over ${clamped.bars} bars (${clamped.curve})`,
        );
      }
    }
  }

  if (!step.shouldFire) {
    _recordAutoDubReject('planner', { state: step.state, reason: step.reason, intention: decision.intention, bar });
    // Silence with a reason. A committed REST is logged once per bar so the
    // fire log shows the decision rather than an unexplained gap; the other
    // non-firing states (ANTICIPATE, PREPARE, RIDE) are the performer waiting
    // on purpose and would only fill the log.
    if (decision.intention === 'REST' && isNewBar) {
      _recordAutoDubFire({
        kind: 'fire',
        timeMs: performance.now(),
        bar, barPos,
        moveId: 'REST',
        holdBars: decision.holdBars,
        activeHolds: gestureCount(),
        audio: null,
        bus: null,
      });
    }
    return;
  }

  // Gate G: the ledger decides what may layer, from what is actually in the
  // air. Personas scale the budget; none of them scale the hard ceiling.
  const nowSec = performance.now() / 1000;
  const budget: EnergyBudget = energyBudgetFor(behaviour);
  // Gate K2: contextual variance replaces the flat per-rule roll. Computed
  // once per tick, not once per rule — the question "may the performer depart
  // from the rules right now" is about the moment, not about which rule is
  // being considered.
  const surprise = allowSurprise(varianceInputsFrom(performanceCtx), behaviour, _rng);

  // Gate K4: is the performer building a motif or stuck in a rut? Both look
  // like "the same move again" in a log; musically they are opposites, and the
  // difference is WHERE in the phrase the repeats land.
  const repetition = classifyRepetition(performanceCtx.recentMoves, {
    rowsPerBar: performanceCtx.position.rowsPerBar,
    rowsPerPhrase: performanceCtx.position.rowsPerPhrase,
  });
  const motifRow = repetition.kind === 'motif'
    ? performanceCtx.recentMoves.filter(m => m.moveId === repetition.moveId).at(-1)?.row ?? null
    : null;
  const atMotif = motifRow !== null && atMotifPosition(
    performanceCtx.row,
    motifRow,
    performanceCtx.position.rowsPerPhrase,
    performanceCtx.position.rowsPerBar,
  );

  if (!getActiveDubBus()?.getSettings?.().enabled) {
    _recordAutoDubReject('busDisabled', { hasBus: getActiveDubBus() ? 1 : 0, bar });
    releaseRides();
    return;
  }

  const choice = chooseMove({
    bar, barPos, isNewBar,
    admitsMove: (moveId: string) => _energyLedger.admits(moveId, nowSec, budget).ok,
    surpriseAllowed: surprise.allowed,
    barredForRepetition: cycle.barredFor,
    repetitionWeightFor: (moveId: string) =>
      repetitionWeight(moveId, repetition, behaviour.novelty, atMotif)
      // Gate J: what happened last time this move fired. A move that did
      // nothing measurable is pushed down hard; one that muddied the mix, less.
      * consequenceWeight(_consequences.get(moveId)),
    intention: decision.intention,
    intentionChannel: decision.target.kind === 'channel' ? decision.target.channelId : undefined,
    intensity: dub.autoDubIntensity,
    persona,
    blacklist: songBlacklist(dub.autoDubMoveBlacklist, getActiveDubBus()?.hasUsableWholeMixFallback() ?? false),
    movesFiredThisBar: _movesFiredThisBar,
    wetFiredThisBar: _wetFiredThisBar,
    nextWetAllowedMs: _nextWetAllowedMs,
    moveLastFiredBar: _moveLastFiredBar,
    channelCount,
    roles,
    parts: tickParts(bpm),
    transientChannels,
    currentPattern: lookAheadPattern(bundle.pattern),
    currentRow: bundle.currentRow,
    channelNames: bundle.names,
    densityByRole,
    phraseIntensityMult,
    barInPhrase: performanceCtx.position.barInPhrase,
    phraseBars: performanceCtx.clockSettings.phraseBars,
    lastGlobalFireBar: _lastGlobalFireBar,
    eqSnapshot: _eqSnapshot,
    inRiddimSection: _inRiddimSection,
    rollArmed: _rollArmed,
    onReject: (gate, detail) => {
      if (gate === 'noEligibleRule') _rollArmed = true;
      _recordAutoDubReject(gate, detail);
    },
  }, _rng);

  if (!choice) return;

  // Gate EQ-based rule moves on eqMode — 'off' suppresses all EQ moves,
  // 'improv' lets the improv loop handle EQ exclusively (avoid double-EQ).
  const eqMode = dub.autoDubEqMode ?? 'both';
  const isEqMove = choice.moveId === 'eqSweep' || choice.moveId === 'hpfRise';
  if (isEqMove && (eqMode === 'off' || eqMode === 'improv')) {
    _recordAutoDubReject('eqMode', { moveId: choice.moveId, eqMode });
    return;
  }
  _lastChoice = choice;

  let adaptedParams = isEqMove
    ? adaptEQParams(choice.moveId, choice.params, _eqSnapshot, persona, bpm)
    : choice.params;
  // riddimSection plays its own strip for the hold chooseMove timed to the bar line.
  if (choice.moveId === 'riddimSection') {
    adaptedParams = { ...adaptedParams, holdBars: choice.holdBars };
  }
  // Gate F4: the gesture engine owns the shape — fire, hold, release — and
  // still executes through DubRouter, so nothing bypasses the single path.
  const { holdMs: holdMsForGesture, automation } = autoDubGesture(choice, bpm);
  const chStrForLog = choice.channelId !== undefined ? ` ch${choice.channelId}` : '';
  // Moves whose parameter is worth MOVING under the hand get the gesture
  // traced across the hold instead of a single position held flat. Only where
  // the travel is the point of the move — see `moveAutomation.ts` — and only
  // when the hold has a length to travel over.
  //
  // The move's own internal ramp is harmless here: the first automated value
  // is pushed synchronously, in the same block as the fire, and cancels the
  // schedule before a frame of it is rendered.
  const gestureId = beginGesture({
    moveId: choice.moveId,
    channelId: choice.channelId,
    part: choice.part,
    params: adaptedParams,
    holdMs: holdMsForGesture,
    ...(automation
      ? {
          shape: automation.shape,
          automate: {
            param: automation.param,
            from: automation.from,
            to: automation.to,
            curve: automation.curve,
          },
        }
      : {}),
    bpm,
    source: 'live',
    // Decided ahead of the bar line: land on it. GestureEngine passes
    // preQuantized to DubRouter, so throwQuantize does not snap it again.
    // A skank drop decided mid-bar waits for the next bar line the same way.
    ...(barLeadMs > 0 || choice.startOnBar ? { quantizeStart: 'bar' as const } : {}),
    // The performer declares itself. Without this the router labels the fire
    // as the user's, the memory believes it, and the performer answers its own
    // last move for ever.
    origin: 'ai',
    onStart: g => {
      // Gate G: what this move puts in the air starts counting when it starts,
      // and starts decaying when it is released — not when a bar turns over.
      _energyLedger.add(g.id, choice.moveId, performance.now() / 1000, holdMsForGesture > 0);

      // Gate J: measure what it actually did. The reading has to be taken
      // AFTER the move has arrived — an echo throw is not in the mix on the
      // frame it fired — so the comparison waits out the tail's onset rather
      // than being taken on the spot and reporting every move as inaudible.
      const before = readMix(channelCount);
      if (!before) return;
      setTimeout(() => {
        const after = readMix(channelCount);
        if (!after) return;
        const consequence = measureConsequence(before, after, {
          targetChannel: choice.channelId,
        });
        _consequences.set(choice.moveId, consequence);
        _lastConsequence = { moveId: choice.moveId, consequence };
      }, CONSEQUENCE_DELAY_MS);
    },
    onEnd: (g, reason) => {
      _energyLedger.release(g.id, performance.now() / 1000);
      if (choice.moveId === 'riddimSection') _inRiddimSection = false;
      if (holdMsForGesture <= 0) return;   // one-shots have nothing to report
      console.log(`[AutoDub] ◀ RELEASE ${choice.moveId}${chStrForLog} (${reason})`);
      _recordAutoDubFire({
        kind: 'release',
        timeMs: performance.now(),
        bar,
        barPos,
        moveId: choice.moveId,
        channelId: choice.channelId,
        holdBars: choice.holdBars,
        holdMs: Math.round(holdMsForGesture),
        wet: choice.wet,
        activeHolds: gestureCount(),
        audio: sampleAutoDubAudio(),
        bus: sampleDubBusDiagnostics(),
      });
    },
  });
  // Held means THIS gesture is still in flight — not that some gesture is.
  // `gestureCount() > 0` would call a one-shot a hold whenever anything else
  // happened to be running.
  const isHeld = activeGestures().some(g => g.id === gestureId);
  // An owed skank drop is outside the fire-rate budget (AutoDubChoice.owed).
  if (!choice.owed) _movesFiredThisBar += 1;
  if (choice.wet) {
    _wetFiredThisBar += 1;
    // Block the next wet fire until this hold expires + decay time.
    // For oneshots (no holdBars), use WET_ONESHOT_BLOCK_MS.
    const holdMs = choice.holdBars > 0 ? (60000 / bpm) * 4 * choice.holdBars : 0;
    const blockMs = Math.max(WET_ONESHOT_BLOCK_MS, holdMs + WET_DECAY_EXTRA_MS);
    _nextWetAllowedMs = performance.now() + blockMs;
  }
  _moveLastFiredBar.set(fireHistoryKey(choice), bar);
  if (!choice.motif && !choice.owed) _lastGlobalFireBar = bar;
  if (!choice.owed) _rollArmed = false;

  const chStr = chStrForLog;
  const holdMs = holdMsForGesture;
  _recordAutoDubFire({
    kind: 'fire',
    timeMs: performance.now(),
    bar,
    barPos,
    moveId: choice.moveId,
    channelId: choice.channelId,
    holdBars: choice.holdBars,
    holdMs: Math.round(holdMs),
    wet: choice.wet,
    activeHolds: gestureCount(),
    audio: sampleAutoDubAudio(),
    bus: sampleDubBusDiagnostics(),
  });
  if (isHeld) {
    if (choice.moveId === 'riddimSection') _inRiddimSection = true;
    console.log(`[AutoDub] ▶ HOLD ${choice.moveId}${chStr} holdBars=${choice.holdBars} (${holdMs.toFixed(0)}ms) heldTotal=${gestureCount()} id=${gestureId}`);
  } else {
    console.log(`[AutoDub] ▶ ONESHOT ${choice.moveId}${chStr}`);
  }
}

/**
 * Shift bar-keyed fire history when the bar clock jumps back from `fromBar`
 * to `toBar`, so cooldowns keep the spacing they had in bars PLAYED rather
 * than comparing against bar numbers the transport has left behind.
 * Mutates `moveLastFiredBar` in place; returns the shifted global fire bar.
 */
export function rebaseAutoDubBarHistory(
  moveLastFiredBar: Map<string, number>,
  lastGlobalFireBar: number,
  fromBar: number,
  toBar: number,
): { lastGlobalFireBar: number } {
  const shift = fromBar - toBar;
  if (!(shift > 0)) return { lastGlobalFireBar };
  for (const [moveId, firedBar] of moveLastFiredBar) {
    moveLastFiredBar.set(moveId, Math.min(toBar, firedBar - shift));
  }
  return { lastGlobalFireBar: Math.min(toBar, lastGlobalFireBar - shift) };
}

// ───────────────────────── Public API ─────────────────────────

export function startAutoDub(): void {
  if (_timer !== null) return;
  // Give the performer material on every start - panel, reload, MCP - not only
  // when the panel's toggle was clicked (it held the seeding until 2026-09-30).
  void import('@/lib/dub/seedAutoDubSends').then(({ seedAutoDubSends }) => seedAutoDubSends()).catch(() => { /* stores not ready */ });
  _enableTimeMs = performance.now();
  _lastBar = -1;
  _lastGlobalFireBar = -99;
  _rollArmed = false;
  _movesFiredThisBar = 0;
  _wetFiredThisBar = 0;
  _nextWetAllowedMs = -Infinity;
  _moveLastFiredBar.clear();
  _rollingPeaks.length = 0;
  _rejects.clear();
  // Drop any runtime role votes from a previous session / previous song so
  // stale classifications don't bleed into a fresh bundle. The classifier
  // needs ~2 s of live audio to refill before it starts voting again.
  resetRuntimeChannelClassifier();
  resetAutoEqDriver();

  // Hand back anything still held at the mixer BEFORE the first tick.
  //
  // Symmetric with `stopAutoDub`, and the asymmetry mattered: nothing
  // legitimate holds a channel at the moment the performer starts, so a mute
  // still open here is left over from a previous run. It would then be captured
  // as the BASELINE by the next move that touches that channel — the live store
  // value is what `beginDubTransient` records as "the user's state" — and from
  // then on every correct release restores the channel to muted. A leak that
  // lasted one gesture becomes permanent.
  //
  // That is what "it started muted with effects now" looks like from the
  // outside: the music never comes back, while the wet path keeps working
  // because the send is untouched. Reported 2026-09-21.
  releaseAllDubTransients();

  _timer = setInterval(tickImpl, TICK_MS);
  _ridePos = -Infinity;
  _rideTimer = setInterval(rideClockTick, RIDE_CLOCK_MS);
  // Gate M1: the journal records every fire; this is how the AI's own get a
  // reason attached. Registered here rather than imported by the journal, so
  // the journal works when the performer is not running at all.
  getPerformanceJournalRecorder();
  setPerformanceAnnotator(() => _lastIntention === null ? null : {
    intention: _lastIntention.intention,
    target: _lastIntention.target,
    reason: _lastIntention.reason,
    state: _performanceState,
    bar: _lastPosition?.bar,
    barInPhrase: _lastPosition?.barInPhrase,
  });
  clearPerformanceJournal();
  startAutoEqDriver();
  const { bar, barPos } = getAutoDubBarClock();
  _recordAutoDubFire({
    kind: 'start',
    timeMs: performance.now(),
    bar,
    barPos,
    activeHolds: gestureCount(),
    audio: sampleAutoDubAudio(),
    bus: sampleDubBusDiagnostics(),
  });
}

/** Stop the loop AND dispose every currently-held move — the panic off. */
export function stopAutoDub(): void {
  const { bar, barPos } = getAutoDubBarClock();
  stopAutoEqDriver();
  if (_timer !== null) {
    clearInterval(_timer);
    _timer = null;
  }
  if (_rideTimer !== null) {
    clearInterval(_rideTimer);
    _rideTimer = null;
  }
  _inRiddimSection = false;
  cancelAllGestures('stopped');
  // A ride in flight hands its fader back. Without this, Auto Dub switched off
  // during the master ALL ride's hold left every send at 1.0 (2026-12-05).
  releaseRides();
  releaseAllDubTransients();
  _energyLedger.clear();
  _consequences.clear();
  _lastConsequence = null;
  // Gate D: nothing is in flight once the disposers have run, and the open
  // phrase is over. History of what was played survives — that is the part
  // the next session's decisions are allowed to learn from.
  try { getPerformanceMemory().reset(); } catch { /* memory optional */ }
  // Gate E/E3: commitments and gesture state do not survive a stop. A rest
  // committed until bar 40 means nothing once the transport has left.
  _intentionPlanner.reset();
  _appliedBehaviourFor = null;
  _performanceState = 'LISTEN';
  _lastPosition = null;
  _lastPhrasePosition = null;
  // The journal itself survives a stop — it is the record of what was just
  // played, and throwing it away on stop would delete the take.
  setPerformanceAnnotator(null);
  _recordAutoDubFire({
    kind: 'stop',
    timeMs: performance.now(),
    bar,
    barPos,
    activeHolds: 0,
    audio: sampleAutoDubAudio(),
    bus: sampleDubBusDiagnostics(),
  });
}

export function isAutoDubRunning(): boolean {
  return _timer !== null;
}

/** Last computed channel roles (merged offline + runtime + user overrides).
 *  Updated every tick while AutoDub is running. Empty array when stopped or
 *  no song is loaded. Used by the dub deck UI to show what the classifier
 *  currently thinks so the user can confirm or correct it. */
let _lastComputedRoles: ChannelRole[] = [];

interface AutoDubAudioSnapshot {
  rms: number;
  peak: number;
  sub: number;
  bass: number;
  mid: number;
  high: number;
  beat: boolean;
}

export interface AutoDubFireLogEntry {
  kind: 'start' | 'fire' | 'release' | 'stop';
  timeMs: number;
  bar: number;
  barPos: number;
  moveId?: string;
  channelId?: number;
  holdBars?: number;
  holdMs?: number;
  wet?: boolean;
  activeHolds: number;
  audio: AutoDubAudioSnapshot | null;
  bus: Record<string, number | boolean | string | null> | null;
}

/**
 * Centre frequencies the audio bus's four energy bands stand for.
 *
 * Only used to give the live spectrum somewhere to sit on the frequency axis
 * so the spectral driver can match a band to an EQ band.
 */
const LIVE_BAND_HZ = [60, 250, 1000, 6000] as const;

/**
 * Mix loudness as a 0-1 drive amount.
 *
 * `EQSnapshot.energy` is documented 0-1 and is multiplied straight into the
 * improv depth, but raw RMS on real material sits around 0.1, which would
 * scale every gesture down to a tenth of its intended depth. 0.2 RMS is taken
 * as "full", which puts ordinary playback near the middle of the range.
 */
function liveEnergy(rms: number): number {
  return Math.max(0, Math.min(1, rms / 0.2));
}

/**
 * The live spectrum as peaks, in dB RELATIVE to the mix's own average band.
 *
 * Relative rather than absolute because the consumer compares a peak against
 * an EQ band's gain (`nearest[1] - baseline.gain`). Absolute dBFS would be
 * tens of dB below any sane band gain and would read as "cut everything";
 * measured against the mix's own average, a positive number means this band is
 * hot FOR THIS MIX, which is the question the driver is actually asking.
 */
function liveFrequencyPeaks(audio: AutoDubAudioSnapshot | null): [number, number][] {
  if (!audio) return [];
  const bands = [audio.sub, audio.bass, audio.mid, audio.high];
  const mean = bands.reduce((a, b) => a + b, 0) / bands.length;
  if (mean <= 1e-6) return [];
  return bands.map(
    (e, i) => [LIVE_BAND_HZ[i], 20 * Math.log10(Math.max(e, 1e-6) / mean)] as [number, number],
  );
}

function sampleAutoDubAudio(): AutoDubAudioSnapshot | null {
  try {
    const bus = AudioDataBus.getShared();
    bus.update();
    const frame = bus.getFrame();
    return {
      rms: +frame.rms.toFixed(4),
      peak: +frame.peak.toFixed(4),
      sub: +frame.subEnergy.toFixed(4),
      bass: +frame.bassEnergy.toFixed(4),
      mid: +frame.midEnergy.toFixed(4),
      high: +frame.highEnergy.toFixed(4),
      beat: !!frame.beat,
    };
  } catch {
    return null;
  }
}

/**
 * Reasons the performer would not be heard, whatever it decides.
 *
 * Deliberately separate from the musical `why`: "I am resting because the
 * phrase wants space" and "nothing I play can reach the speakers" are
 * different answers, and conflating them is how an hour goes into the wrong
 * one. Empty when the signal path is fine.
 */
function inaudibilityReasons(): string[] {
  const reasons: string[] = [];
  try {
    const bus = getActiveDubBus();
    if (!bus) {
      reasons.push('no dub bus — nothing to perform through');
      return reasons;
    }
    const diag = bus.getDiagnosticSnapshot() as Record<string, unknown> | null;
    if (!diag) return reasons;

    if (diag.enabled === false) {
      reasons.push('the dub bus is OFF — moves would be inaudible');
      return reasons;
    }
    // A registered tap is how a channel's audio reaches the bus at all. With
    // none, and no whole-mix fallback carrying anything, the return is silent
    // however good the decisions are.
    const taps = typeof diag.registeredChannelTaps === 'number' ? diag.registeredChannelTaps : 0;
    const wholeMixGain = typeof diag.wholeMixTapGainMax === 'number' ? diag.wholeMixTapGainMax : 0;
    if (taps === 0 && wholeMixGain <= 0) {
      reasons.push('no channel is sending to the dub bus — raise a channel send');
    }
  } catch { /* diagnostics must never break the snapshot */ }
  return reasons;
}

function sampleDubBusDiagnostics(): Record<string, number | boolean | string | null> | null {
  try {
    const diag = getActiveDubBus()?.getDiagnosticSnapshot() ?? null;
    if (!diag) return null;

    // Which channels are MUTED, recorded next to everything else.
    //
    // Reported 2026-09-21: "the music is mutet for a pattern or two and only
    // effects fire". Several moves mute the dry signal while held — versionDrop,
    // masterDrop, channelMute, ghostReverb — so a hold whose release is lost
    // leaves the music off while the wet path keeps sounding, which is exactly
    // that description.
    //
    // The log recorded the BUS in detail and the mixer not at all, so the one
    // fact needed to tell "the performer is resting" from "the music is muted"
    // was the one fact missing. Cheap, and it makes the next occurrence
    // diagnosable from the log rather than from a second report.
    try {
      // Static import, already present at the top of this file. `require` does
      // not exist in the browser bundle: it would have thrown straight into the
      // catch below and recorded nothing, while looking like it worked.
      const channels = useMixerStore.getState().channels ?? [];
      const muted: number[] = [];
      for (let i = 0; i < Math.min(channels.length, 16); i++) {
        if (channels[i]?.muted) muted.push(i);
      }
      diag.mutedChannels = muted.length ? muted.join(',') : '';
      diag.mutedChannelCount = muted.length;
      // Which of those mutes are ours and have no owner left. A muted channel
      // alone does not say whose it is; this does.
      const stranded = strandedDubMutes();
      diag.strandedMutes = stranded.length ? stranded.join(',') : '';
    } catch { /* mixer unavailable — the bus half is still worth having */ }

    return diag;
  } catch {
    return null;
  }
}

/**
 * Gate E entry point: assemble the Gate D context and ask the planner what
 * the performer wants.
 *
 * Event rows are lifted to ABSOLUTE rows with the same offset the clock uses,
 * so "an onset an eighth away" is measured against the same timeline the bar
 * position came from. Getting that wrong would put the look-ahead in a
 * different song than the decision.
 */

/**
 * Assemble the cycle input from the live stores.
 *
 * Everything past this point — intention, targeting, state machine, variance,
 * repetition — happens in `runPerformanceCycle`, which the offline simulator
 * (Gate N1) also calls. A tick that decided things its own way would be a
 * second performer that merely resembles this one, and the simulator's results
 * would describe that second performer rather than this one.
 *
 * Event rows are lifted to ABSOLUTE rows with the same offset the clock uses,
 * so "an onset an eighth away" is measured against the timeline the bar
 * position came from.
 */
function buildCycleInput(
  bundle: { pattern: Pattern | null; currentRow: number; names: readonly (string | null | undefined)[]; roles: readonly ChannelRole[] },
  transport: { currentGlobalRow?: number; speed?: number },
  bpm: number,
  behaviour: PersonaBehaviour,
  state: PerformanceState,
): PerformanceCycleInput {
  // The same coarse/fine join the bar clock uses. `currentGlobalRow` only
  // moves when the PATTERN changes, and this row decides `rowOffset` — which
  // is how the performer locates the song's onsets. Stale, it was off by up to
  // a whole pattern, so the "is an onset approaching?" lookahead searched rows
  // the playhead was nowhere near, ACCENT never matched, and every bar fell
  // through to "nothing worth doing yet". Measured 2026-09-19: with the bar
  // clock already fixed and the bus properly wired, bars advanced 52..61 one at
  // a time and all ten decisions were still REST.
  const globalRow = resolveTransportRow(transport.currentGlobalRow, bundle.currentRow)
    ?? bundle.currentRow;
  const ticksPerRow = transport.speed || 6;

  const sources = bundle.pattern
    ? trackerEventSources(bundle.pattern.channels, {
        rowOffset: globalRow - bundle.currentRow,
      })
    : [];

  // Wet energy from the settings that actually produce it. No bus (tracker
  // view not mounted) means nothing is wet, which is true.
  let energyInputs: WetEnergyInputs = {
    returnGain: 0, echoWet: 0, springWet: 0, echoIntensity: 0, extFeedbackGain: 0,
  };
  try {
    const bus = getActiveDubBus();
    if (bus) {
      const st = bus.getSettings();
      // The owner's echo setting is where a ride on it started; with no ride
      // the knob is all the owner's. extFeedbackGain is never ridden.
      const echoRide = _rideBook.active.find(a => a.ride.param === 'dub.echoIntensity');
      energyInputs = {
        returnGain: st.returnGain,
        echoWet: st.echoWet,
        springWet: st.springWet,
        echoIntensity: st.echoIntensity,
        extFeedbackGain: st.extFeedbackGain ?? 0,
        ownerFeedback: {
          echoIntensity: echoRide?.from ?? st.echoIntensity,
          extFeedbackGain: st.extFeedbackGain ?? 0,
        },
      };
    }
  } catch { /* no bus */ }

  const gridPos = computeMusicalPosition(globalRow, ticksPerRow, getMusicalClockSettings());
  const profiles = getChannelProfiles(
    bundle.pattern,
    bundle.names,
    gridPos.rowsPerBeat,
    gridPos.rowsPerBar,
    buildInstrumentLookup(),
    bundle.roles,
  );

  return {
    row: globalRow,
    ticksPerRow,
    bpm,
    clockSettings: getMusicalClockSettings(),
    sources,
    channelProfiles: profiles,
    arrangement: readArrangementSnapshot(),
    energy: readWetEnergy(energyInputs, gestureCount()),
    state,
    gesturesInFlight: gestureCount(),
    canFire: true,
    // How far the transport moves between ticks. The commit window must be at
    // least this wide or a target lands between two ticks and is never acted
    // on — which is what the simulator caught.
    rowsPerCycle: (TICK_MS / 1000) / ((60 / Math.max(30, bpm)) * (ticksPerRow / 24)),
    behaviour,
    rng: _rng,
  };
}

/** Where the song is in its own order. Null when no song is loaded. */
function readArrangementSnapshot(): ArrangementSnapshot | null {
  try {
    const tracker = useTrackerStore.getState();
    const order: number[] = tracker.patternOrder ?? [];
    if (order.length === 0) return null;
    // Playback writes the tracker store's index, not the transport's — the
    // transport copy is known to stay at 0 on engine-driven formats. The
    // order index is the FIRST occurrence of that pattern: a pattern used
    // twice in the order is ambiguous from the index alone, and the only
    // consequence here is which of the two seams "isLastInOrder" reports.
    const patternIndex = tracker.currentPatternIndex ?? 0;
    const found = order.indexOf(patternIndex);
    const orderIndex = found >= 0 ? found : 0;
    const pattern = tracker.patterns?.[patternIndex] ?? null;
    const nextPattern = orderIndex + 1 < order.length ? order[orderIndex + 1] : null;
    return {
      orderIndex,
      orderLength: order.length,
      patternIndex,
      patternRows: pattern?.channels?.[0]?.rows?.length ?? 64,
      isLastInOrder: orderIndex === order.length - 1,
      patternChangesNext: nextPattern !== null && nextPattern !== patternIndex,
    };
  } catch {
    return null;
  }
}

/**
 * Where we are through the current phrase, 0..1, from the musical clock.
 *
 * Falls back to 0 when there is no row information yet (AutoDub enabled before
 * playback): the arc then starts at the beginning of a phrase, which is the
 * honest reading of "we have not started".
 */
function getPhrasePosition(
  transport: { currentGlobalRow?: number; speed?: number },
  currentRow: number,
): number {
  // Same coarse/fine join as the bar clock and the cycle input — this is the
  // third reader of that pair. Reading `currentGlobalRow` alone here froze the
  // phrase arc at whatever position the last pattern change left it on, so the
  // build-and-breathe shape never moved through the phrase.
  const globalRow = resolveTransportRow(transport.currentGlobalRow, currentRow) ?? currentRow;
  if (!Number.isFinite(globalRow) || globalRow < 0) return 0;
  const pos = computeMusicalPosition(globalRow, transport.speed || 6, getMusicalClockSettings());
  return pos.positionInPhrase;
}

/**
 * Sub-row beat phase, anchored to the row grid.
 *
 * The row grid is authoritative for WHICH beat we are on; the wall clock fills
 * in the position inside it. Re-anchoring on every beat change means the phase
 * cannot accumulate drift, and a transport jump (seek, loop, pattern change)
 * simply re-anchors on the next beat rather than smearing across it.
 */
let _beatAnchor: { beatIndex: number; atMs: number } | null = null;

function resolveBeatPhase(beatIndex: number, bpm: number): number {
  const now = performance.now();
  if (!_beatAnchor || _beatAnchor.beatIndex !== beatIndex) {
    _beatAnchor = { beatIndex, atMs: now };
    return 0;
  }
  const beatMs = 60000 / Math.max(1, bpm);
  // Clamped rather than wrapped: running past the end of a beat means the row
  // grid has not ticked over yet (a stalled or very slow transport), and
  // wrapping there would invent a beat the music did not play.
  return Math.max(0, Math.min(0.999, (now - _beatAnchor.atMs) / beatMs));
}

function getAutoDubBarClock(): { bar: number; barPos: number; isRowAligned: boolean } {
  // Gate D: the performer's memory follows the same clock the rules do, so
  // phrase history closes on real phrase turns rather than on tick count.
  // Fires and releases reach it from the DubRouter subscription — including
  // the user's own, which is the point of listening to the router.
  const notePosition = (pos: MusicalPosition) => {
    try { getPerformanceMemory().observePosition(pos); } catch { /* memory optional */ }
  };
  const transport = useTransportStore.getState();
  // Coarse position from `currentGlobalRow`, fine position from `currentRow`.
  // See `transportRow.ts` for why neither is sufficient alone, and for the
  // one-decision-per-pattern bug that reading the global row alone caused.
  // Passed straight in rather than bound to locals first, so there is no
  // intermediate that looks like a direct read of the stale field.
  const rowLike = resolveTransportRow(transport.currentGlobalRow, transport.currentRow);

  if (rowLike !== null) {
    // Plan B1: was `floor(row / 16)`, true only for 4/4 at speed 6. At speed 3
    // a bar is 32 rows, so every `bar % N` phrase rule below drifted against
    // the music. MusicalClock derives the grid from the real transport speed.
    const pos = computeMusicalPosition(rowLike, transport.speed, getMusicalClockSettings());
    notePosition(pos);
    return { bar: pos.bar, barPos: pos.positionInBar, isRowAligned: true };
  }
  // No row information yet (enabled before playback started) — count beats off
  // the wall clock. Same metre, so a bar means the same thing on both paths.
  const bpm = transport.bpm || 120;
  const beats = ((performance.now() - _enableTimeMs) / 1000) * (bpm / 60);
  const pos = computeMusicalPositionFromBeats(beats, getMusicalClockSettings());
  // Deliberately NOT fed to the performance memory: this path counts bars off
  // the wall clock and carries no phrase index, so it cannot say when a phrase
  // turned. Phrase history accumulates only while the transport is running,
  // which is the only time it means anything.
  return { bar: pos.bar, barPos: pos.positionInBar, isRowAligned: false };
}

/**
 * Milliseconds until the next bar line when it falls before the next tick, else
 * 0. Such a tick decides the coming bar's bar-line rules now and defers the fire
 * onto the line, instead of the next tick firing them up to TICK_MS late.
 * Only on the row clock (the wall-clock fallback has no grid to land on) and
 * only in the back half of the bar, so the two clocks cannot disagree on which
 * bar line is meant.
 */
export function autoDubBarLineLeadMs(
  clock: { barPos: number; isRowAligned: boolean },
  bpm: number,
  rowNow: number = getCurrentRow(),
): number {
  if (!clock.isRowAligned || clock.barPos < 0.5) return 0;
  const ms = msToNextGridBoundary('bar', bpm, rowNow, undefined, true);
  return ms > 0 && ms <= TICK_MS ? ms : 0;
}

/**
 * Clock settings in force. Metre and phrase length are user/song-level
 * metadata the reviewer ruled must never be inferred from pattern length or
 * note onsets, so this returns the documented defaults (4/4, 16-bar phrase)
 * until a settings surface exists. Centralised here so both clock paths and
 * the future settings UI read one source.
 */
function getMusicalClockSettings(): MusicalClockSettings {
  return DEFAULT_MUSICAL_CLOCK_SETTINGS;
}

export function getAutoDubCurrentRoles(): readonly ChannelRole[] {
  return _lastComputedRoles;
}

// ───────────────────────── Pre-play audio scrub ───────────────────────────────

let _scrubActive = false;

/**
 * Silently play the song's richest pattern for ~5 seconds before AutoDub
 * starts, so the ChannelAudioClassifier gets actual audio content to work
 * with instead of relying solely on the offline note-data heuristics.
 *
 * Flow:
 *  1. Find richest pattern (most total notes) — avoids sparse intros
 *  2. Seek transport to that pattern with correct tempo context
 *  3. Mute master output (inaudible to the user)
 *  4. Start playback and poll oscilloscope every 250 ms for 5 s
 *  5. Stop, seek back to 0, restore master volume
 *
 * Resolves immediately if the song is already playing or if no patterns
 * are loaded. Cancelled cleanly if the user starts playback themselves.
 */
export async function runChannelAudioScrub(
  onProgress?: (done: boolean) => void,
): Promise<void> {
  const transport = useTransportStore.getState();
  if (transport.isPlaying) return; // Classifier is already running via playback

  const tracker = useTrackerStore.getState();
  const patterns = tracker.patterns;
  if (!Array.isArray(patterns) || patterns.length === 0) return;

  // Find richest pattern (most note activity — typically the chorus/main drop)
  let richestIdx = 0;
  let richestTotal = 0;
  for (let i = 0; i < patterns.length; i++) {
    const pat = patterns[i];
    if (!pat?.channels) continue;
    let total = 0;
    for (const ch of pat.channels) {
      if (!ch?.rows) continue;
      for (const cell of ch.rows) if (cell && cell.note >= 1 && cell.note <= 96) total++;
    }
    if (total > richestTotal) { richestTotal = total; richestIdx = i; }
  }

  // Mute master output so the user does not hear the scrub. The mute flag,
  // not the volume: the scrub used to drive a second master-volume copy in the
  // mixer store (default 1.0) and restore from it, which snapped the engine's
  // master to 0 dB while useAudioStore.masterVolume, the only owner, still
  // showed the user's level.
  const audio = useAudioStore.getState();
  const priorMuted = audio.masterMuted;
  const restoreMaster = () => { try { useAudioStore.getState().setMasterMuted(priorMuted); } catch { /* ok */ } };
  try { audio.setMasterMuted(true); } catch { /* ok */ }

  // Seek to the first order position that plays the richest pattern (tempo-aware — engine processes Fxx up to this point)
  const richestPosition = Math.max(0, tracker.patternOrder.indexOf(richestIdx));
  try { useTrackerStore.getState().setCurrentPosition(richestPosition); } catch { /* ok */ }

  // Start silent playback
  try { await useTransportStore.getState().play({ countIn: false }); } catch {
    restoreMaster();
    return;
  }

  _scrubActive = true;
  onProgress?.(false);

  const SCRUB_MS = 5000;
  const POLL_MS = 250;
  const deadline = performance.now() + SCRUB_MS;

  await new Promise<void>(resolve => {
    const poll = setInterval(() => {
      // Feed oscilloscope data into the classifier each tick
      updateRuntimeClassifierFromOscilloscope();

      const stopped = !useTransportStore.getState().isPlaying;
      const done = performance.now() >= deadline;

      if (!_scrubActive || stopped || done) {
        clearInterval(poll);
        _scrubActive = false;
        resolve();
      }
    }, POLL_MS);
  });

  // Stop, restore, return to start
  try { useTransportStore.getState().stop(); } catch { /* ok */ }
  try { useTrackerStore.getState().setCurrentPosition(0); } catch { /* ok */ }
  restoreMaster();

  onProgress?.(true);
}

/** Cancel an in-progress scrub (e.g. user pressed play during the scrub window). */
export function cancelChannelScrub(): void {
  _scrubActive = false;
}

// ───────────────────────── Fire log (bridge + CI assertions) ─────────────────
// Ring buffer of the last FIRE_LOG_CAP moves chosen by the tick loop.
// Exposed via getAutoDubFireLog / clearAutoDubFireLog MCP tools so
// ui-smoke tests can assert that role-targeted moves actually fired.

const FIRE_LOG_CAP = 200;
const _fireLog: string[] = [];
const _fireEntries: AutoDubFireLogEntry[] = [];

export function _recordAutoDubFire(entry: string | AutoDubFireLogEntry): void {
  if (typeof entry === 'string') {
    _fireLog.push(entry);
  } else {
    if (entry.moveId) _fireLog.push(entry.moveId);
    _fireEntries.push(entry);
    if (_fireEntries.length > FIRE_LOG_CAP) _fireEntries.shift();
  }
  if (_fireLog.length > FIRE_LOG_CAP) _fireLog.shift();
}

export function getAutoDubFireLog(): readonly string[] {
  return _fireLog;
}

export function getAutoDubFireLogEntries(): readonly AutoDubFireLogEntry[] {
  return _fireEntries;
}

export function clearAutoDubFireLog(): void {
  _fireLog.length = 0;
  _fireEntries.length = 0;
  _rejects.clear();
}

/** Why ticks made no move: one row per gate (deduplicated), so a silent live
 *  run can be read back over MCP without a per-tick flood. */
export interface AutoDubRejectEntry {
  gate: string;
  count: number;
  lastTimeMs: number;
  last: Record<string, number | string>;
}

const _rejects = new Map<string, AutoDubRejectEntry>();

export function _recordAutoDubReject(gate: string, detail: Record<string, number | string>): void {
  const row = _rejects.get(gate);
  if (row) {
    row.count++;
    row.lastTimeMs = performance.now();
    row.last = detail;
  } else {
    _rejects.set(gate, { gate, count: 1, lastTimeMs: performance.now(), last: detail });
  }
}

export function getAutoDubRejects(): AutoDubRejectEntry[] {
  return [..._rejects.values()].sort((a, b) => b.count - a.count);
}

// ───────────────────────── Test-only hooks ─────────────────────────

export function _setAutoDubRngForTest(rng: () => number): void {
  _rng = rng;
}

export function _resetAutoDubStateForTest(): void {
  stopAutoDub();
  _moveLastFiredBar.clear();
  _movesFiredThisBar = 0;
  _wetFiredThisBar = 0;
  _nextWetAllowedMs = -Infinity;
  _lastBar = -1;
  _lastGlobalFireBar = -99;
  _rollArmed = false;
  _rollingPeaks.length = 0;
  _rng = Math.random;
  _lastChoice = null;
  clearAutoDubFireLog();
}
