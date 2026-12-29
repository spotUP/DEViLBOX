/**
 * useAutomationRecording - Wires ManualOverrideManager to automation store for knob recording
 *
 * While automation Record or the pattern's REC is on and playback is running, knob movements are captured
 * as automation points at the current playback position (owner, 2026-12-29: "REC writes both").
 */

import { useEffect } from 'react';
import { useAutomationStore } from '@stores';
import { useTransportStore } from '@stores/useTransportStore';
import { useTrackerStore } from '@stores';
import { getManualOverrideManager } from '@/engine/ManualOverrideManager';
import { useEditorStore } from '@stores/useEditorStore';
import { useAudioStore } from '@stores/useAudioStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { startHybridLanes } from '@/lib/automation/hybridLanes';
import { startPadLaneRecorder } from '@engine/automation/padLaneRecorder';
import { knobLaneMoves } from '@/midi/performance/parameterRouter';
import {
  findMasterFxParamDef, masterFxLaneFlush, masterFxParamId, normalizeMasterFx,
} from '@engine/automation/MasterFxAutomationParams';
import { instrumentFxDefs, instrumentFxParamId } from '@engine/automation/InstrumentFxAutomationParams';
import type { EffectConfig } from '@typedefs/instrument';
import { isBlended, type AutomationCurve } from '@typedefs/automation';
import { useHistoryStore } from '@stores/useHistoryStore';
import { useUIStore } from '@stores/useUIStore';

/** One gesture moves a knob or a graph handle (an envelope point moves up to two values); more at once is a preset. */
const MAX_KNOBS_AT_ONCE = 3;

/** Parameters that live on the Global lane (-1), not on a channel lane. */
const isGlobalLaneParam = (p: string) => p.startsWith('masterFx.') || p.startsWith('global.') || p.startsWith('dub.');

/** Lane address and normalized value for each value of an effect chain that changed. */
function effectChanges(
  prev: readonly EffectConfig[], next: readonly EffectConfig[],
  defOf: (fx: EffectConfig, key: string) => Parameters<typeof normalizeMasterFx>[0] | null | undefined, idOf: (effectId: string, key: string) => string,
): Array<{ param: string; value: number }> {
  const out: Array<{ param: string; value: number }> = [];
  for (const fx of next) {
    const old = prev.find((e) => e.id === fx.id);
    if (!old || old === fx || old.type !== fx.type) continue;
    const values: Record<string, unknown> = { ...fx.parameters, wet: fx.wet };
    const oldValues: Record<string, unknown> = { ...old.parameters, wet: old.wet };
    for (const [key, v] of Object.entries(values)) {
      if (typeof v !== 'number' || v === oldValues[key]) continue;
      const def = defOf(fx, key);
      if (def) out.push({ param: idOf(fx.id, key), value: normalizeMasterFx(def, v) });
    }
  }
  return out;
}

export const masterFxChanges = (prev: EffectConfig[], next: EffectConfig[]): Array<{ param: string; value: number }> =>
  effectChanges(prev, next, (fx, key) => findMasterFxParamDef(fx.type, key), masterFxParamId);

const instrumentFxChanges = (prev: readonly EffectConfig[] = [], next: readonly EffectConfig[] = []): Array<{ param: string; value: number }> =>
  effectChanges(prev, next, (fx, key) => instrumentFxDefs(fx).find((d) => d.key === key), instrumentFxParamId);

/** The lanes as they were before the first knob of this recording pass moved; null while nothing is recorded. */
let lanesBeforePass: AutomationCurve[] | null = null;

/** Write one recorded value. The first touch of a parameter creates its pattern lane and shows it. */
function recordTouch(patternId: string, channelIndex: number, parameter: string, row: number, value: number): void {
  const store = useAutomationStore.getState();
  const curve = store.curves.find(
    (c) => c.patternId === patternId && c.channelIndex === channelIndex && c.parameter === parameter);
  // An add or multiply lane moves with its knob: turning the knob moves the base, it does not redraw the lane.
  if (curve && isBlended(curve)) return;
  lanesBeforePass ??= store.curves;
  store.recordPoint(patternId, channelIndex, parameter, row, value);
  if (curve) return;
  store.addActiveParameter(channelIndex, parameter);
  store.setShowLane(channelIndex, true);
  if (!useUIStore.getState().showAutomationLanes) useUIStore.getState().toggleAutomationLanes();
}

/** One undo step for everything a recording pass drew. */
function closeRecordingPass(): void {
  const before = lanesBeforePass;
  lanesBeforePass = null;
  const after = useAutomationStore.getState().curves;
  if (before && before !== after) useHistoryStore.getState().pushCurvesAction('Record Automation', before, after);
}

/**
 * Hook that connects ManualOverrideManager's record callback to the automation store.
 * Mount this once at the app level (e.g., in the main tracker component).
 */
export function useAutomationRecording(): void {
  const automationRecord = useAutomationStore((s) => s.recordMode);
  const patternRecord = useEditorStore((s) => s.recordMode);
  const recording = automationRecord || patternRecord;

  useEffect(() => {
    if (!recording) {
      // Clear callback when recording is off
      getManualOverrideManager().setRecordCallback(null);
      return;
    }

    // Set callback that fires on every knob override
    getManualOverrideManager().setRecordCallback((parameter, value, instrumentId) => {
      const transportState = useTransportStore.getState();
      if (!transportState.isPlaying) return;

      const row = transportState.currentRow;
      // Get current pattern ID
      const { patterns, currentPatternIndex: patternIndex } = useTrackerStore.getState();
      const pattern = patterns[patternIndex];
      if (!pattern) return;

      const patternId = pattern.id;

      if (isGlobalLaneParam(parameter)) {
        recordTouch(patternId, -1, parameter, row, value);
        return;
      }

      if (instrumentId === undefined) return;
      // A knob moves every channel that plays its instrument, so each of them gets the lane.
      pattern.channels.forEach((channel, channelIndex) => {
        if (channel.instrumentId !== instrumentId && !channel.rows.some((cell) => cell.instrument === instrumentId)) return;
        recordTouch(patternId, channelIndex, parameter, row, value);
      });
    });

    return () => {
      getManualOverrideManager().setRecordCallback(null);
    };
  }, [recording]);

  // The lanes of an Amiga Hybrid song are drawn from its cells and written into them.
  useEffect(() => startHybridLanes(), []);

  // Instrument editor knobs write the instrument store: each changed value that has a lane is a knob in the hand.
  // Lane playback never writes this store, so its own values do not come back here.
  useEffect(() => useInstrumentStore.subscribe((state, prevState) => {
    if (state.instruments === prevState.instruments || !useTransportStore.getState().isPlaying) return;
    for (const next of state.instruments) {
      const prev = prevState.instruments.find((i) => i.id === next.id);
      if (!prev || prev === next || prev.synthType !== next.synthType || prev.name !== next.name) continue;
      const moves: Array<{ param: string; value: number }> = [...knobLaneMoves(prev, next), ...instrumentFxChanges(prev.effects, next.effects)];
      if (moves.length > MAX_KNOBS_AT_ONCE) continue;
      for (const { param, value } of moves) getManualOverrideManager().setOverride(param, value, next.id);
    }
  }), []);

  // Master effect card moves (knob, MIDI, sweep of a slider) go to the Global
  // lane. Lane playback writes the store only on stop / seek, under
  // masterFxLaneFlush, so its own values are never recorded back.
  useEffect(() => {
    if (!recording) return;
    const touched = new Set<string>();
    const unsubFx = useAudioStore.subscribe((state, prevState) => {
      if (state.masterEffects === prevState.masterEffects || masterFxLaneFlush.active) return;
      const transport = useTransportStore.getState();
      if (!transport.isPlaying) return;
      const { patterns, currentPatternIndex } = useTrackerStore.getState();
      const pattern = patterns[currentPatternIndex];
      if (!pattern) return;
      const moves = masterFxChanges(prevState.masterEffects, state.masterEffects);
      // REC stays on while the user edits, so a preset picked on an effect card is no knob move. Automation Record draws it.
      if (moves.length > MAX_KNOBS_AT_ONCE && !useAutomationStore.getState().recordMode) return;
      for (const { param, value } of moves) {
        recordTouch(pattern.id, -1, param, transport.currentRow, value);
        touched.add(`${pattern.id}|-1|${param}`);
      }
    });
    // The X/Y effect pad: down, X and Y of the hand, on the lanes of the pad's target.
    const pad = startPadLaneRecorder((patternId, channelIndex, param, row, value) => {
      recordTouch(patternId, channelIndex, param, row, value);
      touched.add(`${patternId}|${channelIndex}|${param}`);
    });
    const thinTouched = () => {
      const auto = useAutomationStore.getState();
      for (const key of touched) {
        const [patternId, channel, param] = key.split('|');
        const curve = auto.curves.find((c) => c.patternId === patternId && c.channelIndex === Number(channel) && c.parameter === param);
        if (curve && !isBlended(curve)) auto.thinCurve(curve.id);
      }
      touched.clear();
    };
    // Thin first, so the undo step holds the lanes as they stay.
    const endPass = () => { pad.lift(); thinTouched(); closeRecordingPass(); };
    const unsubTransport = useTransportStore.subscribe((state, prevState) => {
      if (prevState.isPlaying && !state.isPlaying) endPass();
    });
    return () => { unsubFx(); unsubTransport(); pad.stop(); endPass(); };
  }, [recording]);
}
