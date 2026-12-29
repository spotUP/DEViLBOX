/**
 * useChannelAutomationParams - Resolves automatable parameters for a channel's instrument
 *
 * Channel → instrumentId → synthType → getNKSParametersForSynth() → filter isAutomatable
 */

import { useMemo, useSyncExternalStore } from 'react';
import { instrumentIdFromKey } from '@engine/instrumentKey';
import { useShallow } from 'zustand/react/shallow';
import { useTrackerStore, useInstrumentStore } from '@stores';
import { useFormatStore } from '@/stores/useFormatStore';
import { useAudioStore } from '@/stores/useAudioStore';
import {
  getMasterFxParamDefs, masterFxParamId, missingMasterFxParams, parseMasterFxParam,
  MASTER_FX_AUTOMATABLE_TYPES, pendingMasterFxParamId, parsePendingMasterFxParam,
  type MasterFxParamDef,
} from '@/engine/automation/MasterFxAutomationParams';
import {
  findInstrumentFx, INSTRUMENT_FX_PREFIX, instrumentFxDefs, instrumentFxParamId, parseInstrumentFxParam,
} from '@/engine/automation/InstrumentFxAutomationParams';
import { readLaneBase } from '@/engine/automation/laneBase';
import { getChannelIsolationSnapshot, getPlayingIsolationEngine, subscribeChannelIsolation } from '@/engine/tone/ChannelRoutedEffects';
import { enginePlaysInstrument } from '@/engine/replayer/hybridInstruments';
import { AVAILABLE_EFFECTS, effectDisplayName } from '@constants/unifiedEffects';
import { buildEffectConfigFromAvailable } from '@/lib/effects/buildEffectConfigFromAvailable';
import { fxChainActions, MASTER_FX_TARGET } from '@/components/effects/fxChainTarget';
import { useAutomationStore } from '@/stores/useAutomationStore';
import type { EffectConfig, InstrumentConfig } from '@typedefs/instrument';
import { getNKSParametersForSynth, knobPageOf, MIXER_NKS_PARAMETERS, GLOBAL_NKS_PARAMETERS, DUB_NKS_PARAMETERS, DUB_CHANNEL_SEND_PARAM } from '@/midi/performance/synthParameterMaps';
import { NKSSection } from '@/midi/performance/types';
import type { NKSParameter } from '@/midi/performance/types';
import type { SynthType } from '@typedefs/instrument';
import { getToneEngine } from '@/engine/ToneEngine';
import { isWholeSongSynth } from '@/engine/wholeSongSynths';
import { WHOLE_SONG_AUTOMATION, getSongEngineSynthType } from '@/engine/wholeSongAutomation';
import type { ChannelData } from '@typedefs/tracker';
import { carriedInstrument } from '@/lib/tracker/namedEffectColumn';
import { laneColor } from '@/lib/automation/laneColors';
import { AFTERTOUCH_LANE, PITCH_BEND_LANE, performanceRest } from '@/lib/automation/performanceLanes';
import { PAD_ON_LANE, PAD_X_LANE, PAD_Y_LANE, padLaneRest } from '@/lib/automation/padLanes';
import { DEFAULT_MODULATORS, macroParameter } from '@typedefs/instrument/modulators';
import { ownKnobLanes } from '@/midi/performance/parameterRouter';
import { HYBRID_PARAMS } from '@/engine/amigahybrid/amigaHybridParams';
import { HYBRID_LANE } from '@/lib/automation/hybridKnobLane';
import { hybridLaneSeed } from '@/lib/automation/hybridLanes';
import { laneLabel } from '@/lib/automation/laneNames';
import { hasAftertouch, hasPitchBend } from '@/engine/pitchWheel';
import { SONG_LANE_PATTERN_ID } from '@typedefs/automation';

/** Editor modes where synth-internal params are NOT accessible (WASM owns playback) */
const WASM_PLAYBACK_MODES = new Set([
  'tfmx', 'musicline', 'jamcracker',
  'goattracker', 'sidfactory2', 'cheesecutter', 'sc68',
]);

export interface AutomatableParamInfo {
  key: string;         // NKS param id — used as automation curve key
  name: string;        // Display name
  shortLabel: string;  // 3-char label for compact views
  section: string;     // NKSSection value
  color: string;       // Lane colour, one per parameter (laneColors.ts)
  min: number;
  max: number;
}

export interface ParameterGroup {
  label: string;
  section: string;
  params: AutomatableParamInfo[];
}

/** Map NKSSection → CSS variable */
export function getSectionColor(section: string): string {
  switch (section) {
    case NKSSection.FILTER:
      return 'var(--color-synth-filter)';
    case NKSSection.ENVELOPE:
      return 'var(--color-synth-envelope)';
    case NKSSection.SYNTHESIS:
      return 'var(--color-synth-accent)';
    case NKSSection.LFO:
    case NKSSection.MODULATION:
      return 'var(--color-synth-pan)';
    case NKSSection.EFFECTS:
      return 'var(--color-synth-effects)';
    case NKSSection.OUTPUT:
    case NKSSection.MIXER:
      return 'var(--color-synth-volume)';
    case NKSSection.SEQUENCER:
    case NKSSection.ARP:
      return 'var(--color-synth-drive)';
    default:
      return 'var(--color-synth-filter)';
  }
}

/** Generate a 3-char short label from a parameter name */
function makeShortLabel(name: string): string {
  // Common abbreviations
  const abbrevs: Record<string, string> = {
    'Cutoff': 'Cut', 'Resonance': 'Res', 'Volume': 'Vol',
    'Feedback': 'Fb', 'Algorithm': 'Alg', 'Decay': 'Dec',
    'Attack': 'Atk', 'Release': 'Rel', 'Sustain': 'Sus',
    'Detune': 'Det', 'Level': 'Lvl', 'Env Mod': 'Env',
    'Accent': 'Acc', 'Tuning': 'Tun', 'Waveform': 'Wav',
    'Distortion': 'Dst', 'Portamento': 'Prt', 'Unison': 'Uni',
  };
  if (abbrevs[name]) return abbrevs[name];
  // Fall back to first 3 chars
  return name.replace(/[^A-Za-z0-9]/g, '').slice(0, 3);
}

/**
 * Try to get dynamic params from a synth instance (e.g., VSTBridgeSynth with 700+ params).
 */
function getDynamicParamsForInstrument(instrumentId: number): AutomatableParamInfo[] | null {
  try {
    const engine = getToneEngine();
    let inst = null;
    inst = engine.instruments.get((instrumentId << 16) | 0xFFFF);
    if (!inst) {
      for (const [key, i] of engine.instruments.entries()) {
        if (instrumentIdFromKey(key) === instrumentId) { inst = i; break; }
      }
    }

    if (!inst || typeof (inst as unknown as Record<string, unknown>).getAutomatableParams !== 'function') {
      return null;
    }

    const dynamicParams = (inst as unknown as { getAutomatableParams(): Array<{ id: string; name: string; min: number; max: number; section?: string }> }).getAutomatableParams();
    if (!dynamicParams || dynamicParams.length === 0) return null;

    return dynamicParams.map((p) => ({
      key: p.id,
      name: p.name,
      shortLabel: p.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 3),
      section: p.section || NKSSection.SYNTHESIS,
      color: laneColor(p.id),
      min: p.min,
      max: p.max,
    }));
  } catch {
    return null;
  }
}

/** Convert NKSParameter[] to AutomatableParamInfo[] */
function nksToAutomatable(params: NKSParameter[]): AutomatableParamInfo[] {
  return params
    .filter((p) => p.isAutomatable)
    .map((p) => ({
      key: p.id,
      name: p.name,
      shortLabel: makeShortLabel(p.name),
      section: p.section,
      color: laneColor(p.id),
      min: p.min,
      max: p.max,
    }));
}

/** Group flat param list by NKSSection */
export function groupParamsBySection(params: AutomatableParamInfo[]): ParameterGroup[] {
  const map = new Map<string, AutomatableParamInfo[]>();
  for (const p of params) {
    if (!map.has(p.section)) map.set(p.section, []);
    map.get(p.section)!.push(p);
  }
  return Array.from(map.entries()).map(([section, sectionParams]) => ({
    label: section,
    section,
    params: sectionParams,
  }));
}

/**
 * The instrument a channel plays: its default instrument, else the first
 * instrument a cell names. Imported formats (Future Composer and most others)
 * set instruments per cell and leave the channel default null. A channel of the
 * open song that names none in its own pattern still plays the one the patterns
 * before it left on the track (carriedInstrument).
 */
export function resolveChannelInstrumentId(
  channel: Pick<ChannelData, 'instrumentId' | 'rows'> | undefined,
): number | null {
  if (!channel) return null;
  if (channel.instrumentId !== null) return channel.instrumentId;
  for (const cell of channel.rows) if (cell.instrument > 0) return cell.instrument;
  return carriedInstrument(channel) ?? null;
}

export { getSongEngineSynthType };

/**
 * THE automation parameter list for one channel: the synth's own params when
 * the synth really plays (not when a whole-song replayer or a WASM editor
 * mode owns playback), then mixer, global and dub params, which always reach
 * their layer. Unknown or absent synth: no synth params, never another synth's.
 */
export function resolveAutomationParams(opts: {
  synthType: string | null;
  editorMode: string;
  songEngineSynthType: string | null;
  dynamicParams?: AutomatableParamInfo[] | null;
}): AutomatableParamInfo[] {
  const synthReachable = !!opts.synthType
    && !WASM_PLAYBACK_MODES.has(opts.editorMode)
    && !isWholeSongSynth(opts.songEngineSynthType);
  // A whole-song replayer offers only the keys it declares it can apply.
  const songEngineParams = opts.songEngineSynthType
    ? WHOLE_SONG_AUTOMATION[opts.songEngineSynthType]?.params ?? []
    : [];
  const params: AutomatableParamInfo[] = nksToAutomatable(synthReachable
    ? getNKSParametersForSynth(opts.synthType as SynthType)
    : songEngineParams);
  const keys = new Set(params.map((p) => p.key));
  const extra = synthReachable && opts.dynamicParams ? opts.dynamicParams : [];
  for (const p of [
    ...extra,
    ...nksToAutomatable(MIXER_NKS_PARAMETERS),
    ...nksToAutomatable(GLOBAL_NKS_PARAMETERS),
    ...nksToAutomatable(DUB_NKS_PARAMETERS),
  ]) {
    if (!keys.has(p.key)) { keys.add(p.key); params.push(p); }
  }
  return params;
}

/** The panel knobs without a named parameter: each has a lane of its own when the running synth follows it. */
function knobLaneParams(instrumentId: number | null): AutomatableParamInfo[] {
  const instrument = instrumentId === null ? undefined : useInstrumentStore.getState().getInstrument(instrumentId);
  return instrument ? ownKnobLanes(instrument).map(({ id, name, section, min, max }) => (
    { key: id, name, shortLabel: makeShortLabel(name), section, color: laneColor(id), min, max })) : [];
}

/** The knobs of an Amiga Hybrid instrument: the replayer plays the song, and the cells of the track hold these lanes as commands. */
function hybridLaneParams(instrumentId: number | null): AutomatableParamInfo[] {
  const patch = instrumentId === null ? undefined : useInstrumentStore.getState().getInstrument(instrumentId)?.amigaHybrid;
  if (!patch || !useFormatStore.getState().amigaHybridFileData) return [];
  return HYBRID_PARAMS[patch.kind].filter((def) => def.bit === undefined).map(({ key, label, min, max }) => (
    { key: HYBRID_LANE + key, name: label, shortLabel: makeShortLabel(label), section: 'Amiga Hybrid', color: laneColor(HYBRID_LANE + key), min, max }));
}

/** The player's hand on the keyboard: offered for every instrument, with a note where the engine cannot take it. */
const PERFORMANCE_PARAMS: AutomatableParamInfo[] = [
  { key: PITCH_BEND_LANE, name: 'Pitch Bend', shortLabel: 'Pit' },
  { key: AFTERTOUCH_LANE, name: 'Aftertouch', shortLabel: 'Aft' },
].map((p) => ({ ...p, section: 'Performance', color: laneColor(p.key), min: 0, max: 1 }));

/** The macro knobs of an instrument that uses them. */
const MACRO_PARAMS: AutomatableParamInfo[] = DEFAULT_MODULATORS.sources.map((s, i) => ({
  key: macroParameter(s.id), name: s.name, shortLabel: `M${i + 1}`, section: 'Macros', color: laneColor(macroParameter(s.id)), min: 0, max: 1,
}));

/** The X/Y effect pad: on every channel for that channel, on the Global row for the master. */
const PAD_PARAMS: AutomatableParamInfo[] = [[PAD_ON_LANE, 'Pad'], [PAD_X_LANE, 'Pad X'], [PAD_Y_LANE, 'Pad Y']]
  .map(([key, shortLabel]) => ({ key, name: laneLabel(key), shortLabel, section: 'Effect Pad', color: laneColor(key), min: 0, max: 1 }));

/**
 * Why a lane for this parameter would play nothing on the channel, or null. Read from the live synth: before its
 * first note an instrument has none, and nothing is claimed about it.
 */
export function laneTargetNote(channelIndex: number, paramKey: string): string | null {
  if (paramKey === 'wobblebass.lfo.rate') {
    const { patterns, currentPatternIndex } = useTrackerStore.getState();
    const id = resolveChannelInstrumentId(patterns[currentPatternIndex]?.channels[channelIndex]);
    const instrument = id === null ? undefined : useInstrumentStore.getState().getInstrument(id);
    return (instrument?.wobbleBass?.wobbleLFO.sync ?? 'free') === 'free' ? null : 'Plays only while Wobble Sync is free';
  }
  const bend = paramKey === PITCH_BEND_LANE;
  if (!bend && paramKey !== AFTERTOUCH_LANE) return null;
  const { patterns, currentPatternIndex } = useTrackerStore.getState();
  const instrumentId = resolveChannelInstrumentId(patterns[currentPatternIndex]?.channels[channelIndex]);
  const note = `This instrument has no ${bend ? 'pitch bend' : 'aftertouch'}`;
  if (instrumentId === null || isWholeSongSynth(getSongEngineSynthType())
    || WASM_PLAYBACK_MODES.has(useFormatStore.getState().editorMode)) return note;
  const live = getToneEngine().instancesOf(instrumentId);
  return live.length > 0 && !live.some(bend ? hasPitchBend : hasAftertouch) ? note : null;
}

/** Get automatable params for a channel (non-reactive, for engine use) */
export function getAutomatableParamsForChannel(
  channelIndex: number,
  patternIndex: number,
): AutomatableParamInfo[] {
  const channel = useTrackerStore.getState().patterns[patternIndex]?.channels[channelIndex];
  const instrumentId = resolveChannelInstrumentId(channel);
  const instrument = instrumentId !== null ? useInstrumentStore.getState().getInstrument(instrumentId) : undefined;
  return [...resolveAutomationParams({
    synthType: instrument ? knobPageOf(instrument) : null,
    editorMode: useFormatStore.getState().editorMode,
    songEngineSynthType: getSongEngineSynthType(),
    dynamicParams: knobLaneParams(instrumentId),
  }), ...hybridLaneParams(instrumentId), ...(instrument?.modulators ? MACRO_PARAMS : []), ...(instrument ? PERFORMANCE_PARAMS : []), ...PAD_PARAMS, ...(instrument ? instrumentFxAutomationGroups(instrument).flatMap((g) => g.params) : [])];
}

/** Picker entries for lanes whose effect is gone; they play nothing. */
function missingFxGroup(missing: string[]): ParameterGroup {
  const color = 'var(--color-text-muted)';
  return {
    label: 'Effect Missing',
    section: NKSSection.EFFECTS,
    params: missing.map((key) => {
      const label = (parseMasterFxParam(key) ?? parseInstrumentFxParam(key))?.key ?? key;
      return { key, name: `Effect Missing: ${label}`, shortLabel: `Missing ${makeShortLabel(label)}`, section: NKSSection.EFFECTS, color, min: 0, max: 1 };
    }),
  };
}

const fxGroup = (label: string, defs: readonly MasterFxParamDef[], keyOf: (key: string) => string): ParameterGroup => ({
  label,
  section: NKSSection.EFFECTS,
  params: defs.map((d) => ({
    key: keyOf(d.key),
    name: `${label}: ${d.label}`,
    shortLabel: makeShortLabel(d.label),
    section: NKSSection.EFFECTS,
    color: laneColor(d.key),
    min: d.min,
    max: d.max,
  })),
});

/** One group per effect of a chain that has lanes, in chain order, numbered when a type repeats. */
function fxChainGroups(
  effects: readonly EffectConfig[], defsOf: (fx: EffectConfig) => readonly MasterFxParamDef[], idOf: (effectId: string, key: string) => string,
): ParameterGroup[] {
  return effects.flatMap((fx, i) => {
    const defs = defsOf(fx);
    if (defs.length === 0) return [];
    const name = effectDisplayName(fx);
    const repeats = effects.filter((e) => e.type === fx.type).length > 1;
    return [fxGroup(repeats ? `${name} (Slot ${i + 1})` : name, defs, (k) => idOf(fx.id, k))];
  });
}

/** Whether the song's engine plays an instrument through the instrument's own effects. */
const engineRunsInstrumentEffects = (): boolean =>
  (getPlayingIsolationEngine() ?? getChannelIsolationSnapshot().engine)?.supportsInstrumentSlots?.() === true;

/** One picker group per effect of the instrument; none when the song's engine plays the instrument past its effects. */
export function instrumentFxAutomationGroups(instrument: InstrumentConfig): ParameterGroup[] {
  if (!instrument.effects?.length) return [];
  if (enginePlaysInstrument(instrument, useFormatStore.getState()) && !engineRunsInstrumentEffects()) return [];
  return fxChainGroups(instrument.effects, instrumentFxDefs, instrumentFxParamId);
}

/**
 * One picker group per master effect the Global lane can drive: first the
 * chain's effects in chain order (numbered when a type repeats), then every
 * other automatable type, whose entries add that effect when picked
 * (resolveMasterFxPick). Labels are the Master Effects modal names.
 */
export function masterFxAutomationGroups(effects: EffectConfig[]): ParameterGroup[] {
  const groups = fxChainGroups(effects, (fx) => getMasterFxParamDefs(fx.type), masterFxParamId);
  for (const type of MASTER_FX_AUTOMATABLE_TYPES) {
    if (effects.some((e) => e.type === type)) continue;
    groups.push(fxGroup(effectDisplayName({ type: type as EffectConfig['type'] }), getMasterFxParamDefs(type), (k) => pendingMasterFxParamId(type, k)));
  }
  return groups;
}

/**
 * The parameter a picked Global lane entry stands for. An entry of an effect
 * not in the chain adds that effect the way the Master Effects modal does and
 * returns the address bound to the new effect's id; any other key is returned
 * as it is. Null when the effect type cannot be added.
 */
export function resolveMasterFxPick(paramKey: string): string | null {
  const pending = parsePendingMasterFxParam(paramKey);
  if (!pending) return paramKey;
  const available = AVAILABLE_EFFECTS.find((e) => e.type === pending.effectType);
  if (!available) return null;
  const chain = fxChainActions(MASTER_FX_TARGET);
  chain.add(buildEffectConfigFromAvailable(available));
  const added = chain.read();
  const id = added[added.length - 1]?.id;
  return id ? masterFxParamId(id, pending.key) : null;
}

/** True when the channel shows a lane for this parameter (picked, or a drawn curve in this pattern). */
export function isChannelAutomationParamActive(channelIndex: number, patternId: string | undefined, paramKey: string): boolean {
  const s = useAutomationStore.getState();
  // The channel's picked list belongs to pattern lanes; a song lane is active when its curve exists.
  if (patternId !== SONG_LANE_PATTERN_ID && s.channelLanes.get(channelIndex)?.activeParameters?.includes(paramKey)) return true;
  return s.curves.some(c => c.patternId === patternId && c.channelIndex === channelIndex && c.parameter === paramKey && c.points.length > 0);
}

/** Value of the first point of a picked lane. */
export function laneSeedValue(key: string, channelIndex: number): number {
  // An effect lane starts where its knob stands: at full, a feedback or a gain would jump up at once.
  const knob = key.startsWith(INSTRUMENT_FX_PREFIX) ? readLaneBase(key, channelIndex, null) : null;
  return performanceRest(key) ?? padLaneRest(key) ?? knob ?? hybridLaneSeed(key, channelIndex) ?? 1;
}

/**
 * Pick or un-pick one automation parameter on a channel: the one action
 * behind the header "+" picker and the header overflow menu.
 */
export function toggleChannelAutomationParam(channelIndex: number, patternId: string | undefined, paramKey: string): void {
  const s = useAutomationStore.getState();
  const songLane = patternId === SONG_LANE_PATTERN_ID;
  if (isChannelAutomationParamActive(channelIndex, patternId, paramKey)) {
    if (!songLane) s.removeActiveParameter(channelIndex, paramKey);
    // Un-picking a curve that holds only its seed point removes it; drawn
    // points stay (remove those from the lane's right-click menu).
    const curve = s.curves.find(c => c.patternId === patternId && c.channelIndex === channelIndex && c.parameter === paramKey && c.points.length > 0);
    // The one point of a lane drawn from the cells is a command of the song, and closing the lane keeps it.
    if (curve && !curve.fromCells && curve.points.length <= 1) s.removeCurve(curve.id);
    return;
  }
  // A master effect not in the chain yet is added here; the curve binds to its id.
  const key = resolveMasterFxPick(paramKey);
  if (!key) return;
  if (!songLane) {
    s.addActiveParameter(channelIndex, key);
    s.setShowLane(channelIndex, true);
  }
  // Seed a curve point so the lane is immediately visible.
  // Without this, the lane renderer filters out empty curves.
  if (patternId) {
    const existing = s.getCurvesForPattern(patternId, channelIndex).find((c) => c.parameter === key);
    const curveId = existing?.id ?? s.addCurve(patternId, channelIndex, key);
    if (curveId && (!existing || existing.points.length === 0)) s.addPoint(curveId, 0, laneSeedValue(key, channelIndex));
  }
}

/** Lanes of a channel whose effect is on no instrument any more. */
function missingInstrumentFxParams(curves: readonly { channelIndex: number; parameter: string; points: readonly unknown[] }[], channelIndex: number): string[] {
  const { instruments } = useInstrumentStore.getState();
  return [...new Set(curves.filter((c) => {
    const parsed = c.channelIndex === channelIndex && c.points.length > 0 ? parseInstrumentFxParam(c.parameter) : null;
    return parsed !== null && !findInstrumentFx(instruments, parsed.effectId);
  }).map((c) => c.parameter))];
}

/** React hook: subscribes to stores with targeted selectors, memoized */
export function useChannelAutomationParams(channelIndex: number): {
  params: AutomatableParamInfo[];
  groups: ParameterGroup[];
  synthType: string | null;
  instrumentName: string | null;
} {
  // Targeted selector — only re-renders when this channel's instrumentId changes
  const instrumentId = useTrackerStore(
    (s) => resolveChannelInstrumentId(s.patterns[s.currentPatternIndex]?.channels[channelIndex])
  );

  // Narrow selector — only re-renders when this specific instrument's synthType or name changes
  const instrumentInfo = useInstrumentStore(
    useShallow((s) => {
      if (instrumentId === null) return null;
      const inst = s.instruments.find((i) => i.id === instrumentId);
      return inst ? {
        synthType: inst.synthType, page: knobPageOf(inst), name: inst.name, macros: !!inst.modulators,
        effects: (inst.effects ?? []).map((e) => `${e.id}:${e.type}:${instrumentFxDefs(e).length}`).join('|'),
      } : null;
    })
  );

  // Subscribe to editorMode for format-aware filtering
  const editorMode = useFormatStore((s) => s.editorMode);
  // Re-resolve when the loaded song (and so the engine that plays it) changes.
  const songEngineSynthType = useFormatStore(() => getSongEngineSynthType());
  // Re-resolve the Global lane when master effects are added, removed or reordered.
  const masterFxKey = useAudioStore((s) => s.masterEffects.map((e) => `${e.id}:${e.type}`).join('|'));
  // Global lane curves whose master effect left the chain (plan D6).
  const missingFxKey = useAutomationStore((s) => channelIndex === -1
    ? missingMasterFxParams(s.curves, useAudioStore.getState().masterEffects).join('|')
    : missingInstrumentFxParams(s.curves, channelIndex).join('|'));
  // Re-resolve when a song starts whose engine can, or cannot, play an instrument through its effects.
  const instrumentEffectsRun = useSyncExternalStore(subscribeChannelIsolation, engineRunsInstrumentEffects, engineRunsInstrumentEffects);

  return useMemo(() => {
    // Global lane sentinel — show only bus-wide + song-level params.
    // channelIndex = -1 is the "global" pseudo-channel used by the top-of-
    // pattern-editor Global Lane row. No instrument lookup; the picker
    // only surfaces things that make sense at pattern / bus level.
    if (channelIndex === -1) {
      // The channel send is the one per-channel entry in the dub list, and
      // there is no channel here to send. A curve drawn on this lane would
      // dispatch without a channel and silently do nothing.
      const dubParams = nksToAutomatable(DUB_NKS_PARAMETERS)
        .filter(p => p.key !== DUB_CHANNEL_SEND_PARAM.id);
      const globalParams = nksToAutomatable(GLOBAL_NKS_PARAMETERS);
      const fxGroups = masterFxAutomationGroups(useAudioStore.getState().masterEffects);
      if (missingFxKey) fxGroups.push(missingFxGroup(missingFxKey.split('|')));
      const params = [...globalParams, ...dubParams, ...PAD_PARAMS, ...fxGroups.flatMap((g) => g.params)];
      return {
        params,
        groups: [...groupParamsBySection([...globalParams, ...dubParams, ...PAD_PARAMS]), ...fxGroups],
        synthType: null,
        instrumentName: 'Global',
      };
    }

    const synthType = instrumentInfo?.synthType ?? null;
    const ownParams = [...resolveAutomationParams({
      synthType: instrumentInfo?.page ?? null,
      editorMode,
      songEngineSynthType,
      // VST Bridge synths expose hundreds of params from the live instance.
      dynamicParams: instrumentId !== null && synthType
        ? [...(getDynamicParamsForInstrument(instrumentId) ?? []), ...knobLaneParams(instrumentId)] : null,
    }), ...hybridLaneParams(instrumentId), ...(instrumentInfo?.macros ? MACRO_PARAMS : []), ...(synthType ? PERFORMANCE_PARAMS : []), ...PAD_PARAMS];

    const instrument = instrumentId === null ? undefined : useInstrumentStore.getState().getInstrument(instrumentId);
    const fxGroups = instrument ? instrumentFxAutomationGroups(instrument) : [];
    if (missingFxKey) fxGroups.push(missingFxGroup(missingFxKey.split('|')));

    return {
      params: [...ownParams, ...fxGroups.flatMap((g) => g.params)],
      groups: [...groupParamsBySection(ownParams), ...fxGroups],
      synthType,
      instrumentName: instrumentInfo?.name ?? null,
    };
  }, [instrumentInfo, instrumentId, editorMode, songEngineSynthType, channelIndex, masterFxKey, missingFxKey, instrumentEffectsRun]);
}
