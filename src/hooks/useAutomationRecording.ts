/**
 * useAutomationRecording - Wires ManualOverrideManager to automation store for knob recording
 *
 * When record mode is active and playback is running, knob movements are captured
 * as automation points at the current playback position.
 */

import { useEffect } from 'react';
import { useAutomationStore } from '@stores';
import { useTransportStore } from '@stores/useTransportStore';
import { useTrackerStore } from '@stores';
import { getManualOverrideManager } from '@/engine/ManualOverrideManager';
import { useAudioStore } from '@stores/useAudioStore';
import {
  findMasterFxParamDef, masterFxLaneFlush, masterFxParamId, normalizeMasterFx,
} from '@engine/automation/MasterFxAutomationParams';
import type { EffectConfig } from '@typedefs/instrument';

/** Parameters that live on the Global lane (-1), not on a channel lane. */
const isGlobalLaneParam = (p: string) => p.startsWith('masterFx.') || p.startsWith('global.') || p.startsWith('dub.');

/** Lane address and normalized value for each master effect value that changed. */
export function masterFxChanges(prev: EffectConfig[], next: EffectConfig[]): Array<{ param: string; value: number }> {
  const out: Array<{ param: string; value: number }> = [];
  for (const fx of next) {
    const old = prev.find((e) => e.id === fx.id);
    if (!old) continue;
    const values: Record<string, unknown> = { ...fx.parameters, wet: fx.wet };
    const oldValues: Record<string, unknown> = { ...old.parameters, wet: old.wet };
    for (const [key, v] of Object.entries(values)) {
      if (typeof v !== 'number' || v === oldValues[key]) continue;
      const def = findMasterFxParamDef(fx.type, key);
      if (def) out.push({ param: masterFxParamId(fx.id, key), value: normalizeMasterFx(def, v) });
    }
  }
  return out;
}

/**
 * Hook that connects ManualOverrideManager's record callback to the automation store.
 * Mount this once at the app level (e.g., in the main tracker component).
 */
export function useAutomationRecording(): void {
  const recordMode = useAutomationStore((s) => s.recordMode);

  useEffect(() => {
    if (!recordMode) {
      // Clear callback when recording is off
      getManualOverrideManager().setRecordCallback(null);
      return;
    }

    // Set callback that fires on every knob override
    getManualOverrideManager().setRecordCallback((parameter: string, value: number) => {
      const transportState = useTransportStore.getState();
      if (!transportState.isPlaying) return;

      const row = transportState.currentRow;
      // Get current pattern ID
      const { patterns, currentPatternIndex: patternIndex } = useTrackerStore.getState();
      const pattern = patterns[patternIndex];
      if (!pattern) return;

      const patternId = pattern.id;

      if (isGlobalLaneParam(parameter)) {
        useAutomationStore.getState().recordPoint(patternId, -1, parameter, row, value);
        return;
      }

      // Determine which channel this parameter belongs to
      // For now, record to all channels that have an instrument with this parameter
      // A more targeted approach would require knowing which instrument the knob belongs to
      for (let channelIndex = 0; channelIndex < pattern.channels.length; channelIndex++) {
        const channel = pattern.channels[channelIndex];
        if (channel.instrumentId === null) continue;

        // Record the point
        useAutomationStore.getState().recordPoint(
          patternId,
          channelIndex,
          parameter,
          row,
          value,
        );

        // Only record to the first matching channel (most knob panels control one instrument)
        break;
      }
    });

    return () => {
      getManualOverrideManager().setRecordCallback(null);
    };
  }, [recordMode]);

  // Master effect card moves (knob, MIDI, sweep of a slider) go to the Global
  // lane. Lane playback writes the store only on stop / seek, under
  // masterFxLaneFlush, so its own values are never recorded back.
  useEffect(() => {
    if (!recordMode) return;
    const touched = new Set<string>();
    const unsubFx = useAudioStore.subscribe((state, prevState) => {
      if (state.masterEffects === prevState.masterEffects || masterFxLaneFlush.active) return;
      const transport = useTransportStore.getState();
      if (!transport.isPlaying) return;
      const { patterns, currentPatternIndex } = useTrackerStore.getState();
      const pattern = patterns[currentPatternIndex];
      if (!pattern) return;
      for (const { param, value } of masterFxChanges(prevState.masterEffects, state.masterEffects)) {
        useAutomationStore.getState().recordPoint(pattern.id, -1, param, transport.currentRow, value);
        touched.add(`${pattern.id}|${param}`);
      }
    });
    const thinTouched = () => {
      const auto = useAutomationStore.getState();
      for (const key of touched) {
        const [patternId, param] = key.split('|');
        const curve = auto.curves.find((c) => c.patternId === patternId && c.channelIndex === -1 && c.parameter === param);
        if (curve) auto.thinCurve(curve.id);
      }
      touched.clear();
    };
    const unsubTransport = useTransportStore.subscribe((state, prevState) => {
      if (prevState.isPlaying && !state.isPlaying) thinTouched();
    });
    return () => { unsubFx(); unsubTransport(); thinTouched(); };
  }, [recordMode]);
}
