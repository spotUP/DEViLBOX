/**
 * AelapseEditor — renders the Ælapse JUCE hardware UI inside the DEViLBOX
 * visual effect editor slot.
 *
 * Unlike every other effect editor in this directory (which is a knob grid
 * using the DEViLBOX `Knob` component), this one delegates the entire UI to
 * the real JUCE editor compiled to WASM. Param changes flow:
 *
 *   JUCE knob   → ParamForwarder::parameterValueChanged(idx, val)
 *               → window._aelapseUIParamCallback(idx, val)
 *               → AelapseHardwareUI's `onUpdateParameter(idx, val)` prop
 *               → this editor translates idx→store-key and calls
 *                 onUpdateParameter(key, toStored(key, val)) from VisualEffectEditorProps
 *               → store update triggers EffectParameterEngine.updateEffectParams
 *               → node.setParamById(dspId, val) on the live AelapseEffect
 *
 * And for the springs visualization overlay:
 *
 *   AelapseEffect.worklet.js posts RMS snapshots every ~30Hz
 *               → AelapseEffect.rmsStack / rmsPos updated on main thread
 *               → this editor's `getRMSSnapshot()` callback reads from
 *                 ToneEngine.getEffectNodes(effect.id)
 *               → AelapseHardwareUI feeds the snapshot to its WebGL2 canvas
 */

import React, { useCallback } from 'react';
import type { VisualEffectEditorProps } from './shared';
import { AelapseHardwareUI } from '@components/effects/hardware/AelapseHardwareUI';
import { JUCE_ID_TO_STORE_KEY, toStored, toView } from '@components/effects/hardware/aelapsePreset';
import { useAudioStore } from '@stores/useAudioStore';
import { AelapseEffect } from '@engine/effects/AelapseEffect';

const juceParamIds = () => (window as unknown as { _aelapseParamIds?: string[] })._aelapseParamIds ?? [];

export const AelapseEditor: React.FC<VisualEffectEditorProps> = ({
  effect,
  onUpdateParameter,
  onUpdateParameters,
}) => {
  // JUCE knob → DSP (direct) + store (for persistence).
  // The direct DSP path ensures JUCE preset changes are audible immediately,
  // even if the store → EffectParameterEngine diff path doesn't trigger.
  const handleParam = useCallback(
    (juceIndex: number, value01: number) => {
      const key = JUCE_ID_TO_STORE_KEY[juceParamIds()[juceIndex]];
      if (!key) return;

      // Direct DSP path: forward the 0..1 value to the live effect
      // instance immediately, bypassing the store round-trip.
      const engine = useAudioStore.getState().toneEngineInstance;
      for (const node of engine?.getEffectNodes(effect.id) ?? []) {
        if (node instanceof AelapseEffect) node.forwardJuceParam(juceIndex, value01);
      }

      // Store path: persist the value for save/load.
      onUpdateParameter(key, toStored(key, value01));
    },
    [onUpdateParameter, effect.id],
  );

  // The view starts with the plug-in's defaults, so it is told what the effect really plays.
  const getEffectValues = useCallback(() => juceParamIds().map((id) => {
    const key = JUCE_ID_TO_STORE_KEY[id];
    const stored = key ? effect.parameters[key] : undefined;
    return typeof stored === 'number' ? toView(key, stored) : null;
  }), [effect.parameters]);

  // A loaded preset is one change of the effect, not one per knob.
  const handleLoadPreset = useCallback((values: number[]) => {
    const engine = useAudioStore.getState().toneEngineInstance;
    for (const node of engine?.getEffectNodes(effect.id) ?? []) {
      if (node instanceof AelapseEffect) values.forEach((value, i) => node.forwardJuceParam(i, value));
    }
    const params: Record<string, number> = {};
    juceParamIds().forEach((id, i) => {
      const key = JUCE_ID_TO_STORE_KEY[id];
      if (key) params[key] = toStored(key, values[i]);
    });
    if (onUpdateParameters) onUpdateParameters(params);
    else for (const [key, value] of Object.entries(params)) onUpdateParameter(key, value);
  }, [effect.id, onUpdateParameter, onUpdateParameters]);

  // Pull the RMS snapshot directly off the live effect instance. We look it
  // up every frame via ToneEngine.getEffectNodes(effectId) rather than
  // caching — the instance pointer changes if the user removes + re-adds
  // the effect.
  const getRMSSnapshot = useCallback(() => {
    const engine = useAudioStore.getState().toneEngineInstance;
    const node = engine?.getEffectNodes(effect.id).find((n) => n instanceof AelapseEffect);
    return node?.getRMSSnapshot() ?? null;
  }, [effect.id]);

  return (
    <div className="flex flex-col items-center w-full" style={{ minHeight: 620 }}>
      <div className="w-full" style={{ height: 620 }}>
        <AelapseHardwareUI
          onUpdateParameter={handleParam}
          getEffectValues={getEffectValues}
          onLoadPreset={handleLoadPreset}
          getRMSSnapshot={getRMSSnapshot}
          effectId={effect.id}
        />
      </div>
    </div>
  );
};
