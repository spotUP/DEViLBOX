import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { getToneEngine } from '@engine/ToneEngine';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { VSTBridgeSynth } from '@engine/vstbridge/VSTBridgeSynth';
import type { VSTBridgeParam } from '@engine/vstbridge/synth-registry';
import { PATCH_KEYS, patchFileValues, storedPatchBytes, withPatchReplaced, type PatchEdits, type PatchValues } from '@engine/vstbridge/patchKnobs';
import { SURGE_KEPT_VALUES, SURGE_PATCH_PARAM_KEY, surgePatchValues } from '@engine/vstbridge/surgePreset';
import { useBridgeSynth } from './useBridgeSynth';
import { notify } from '@stores/useNotificationStore';

/** Surge renames a parameter when its oscillator or effect type changes, and its drawn editor stores by engine id: the panel uses the same key. */
const knobKey = (synthType: string, { id, name }: VSTBridgeParam): string => (synthType === 'Surge' ? String(id) : name);
const NO_PATCH: PatchValues = { params: {}, selectors: {} };

/**
 * Knobs of a plug-in panel (Vital, Odin2, Surge). Every value shown comes from the instrument: the stored edit, else
 * the patch, else the start value of the engine. A turn is stored; the store hands it to the running synths.
 */
export function usePatchKnobs(instrument: InstrumentConfig, onChange: (updates: Partial<InstrumentConfig>) => void) {
  const { id: instrumentId, synthType } = instrument;
  const parameters = (instrument.parameters ?? {}) as Record<string, unknown> & PatchEdits;
  const { synth, load } = useBridgeSynth(instrument);
  const [patch, setPatch] = useState<PatchValues | null>(NO_PATCH);
  const [patchBusy, setPatchBusy] = useState(false);

  // Two edits can arrive before a render: the second builds on the first.
  const latest = useRef<PatchEdits>(parameters);
  useLayoutEffect(() => { latest.current = (instrument.parameters ?? {}) as PatchEdits; }, [instrumentId, instrument.parameters]);

  // The patch file is read once per patch, not per knob turn.
  useEffect(() => {
    let cancelled = false;
    const surgePatch = synthType === 'Surge' ? parameters[SURGE_PATCH_PARAM_KEY] : undefined;
    if (typeof surgePatch === 'string') {
      // Only the engine reads a .fxp: until a synth has loaded this one its values are unknown
      setPatch(null);
      void surgePatchValues(surgePatch).then((params) => { if (!cancelled) setPatch({ params, selectors: {} }); });
      Promise.resolve(getToneEngine().ensureInstrumentReady(instrument))
        .catch((err: unknown) => console.warn('[usePatchKnobs] Surge patch values not read:', err));
      return () => { cancelled = true; };
    }
    storedPatchBytes(synthType, parameters)
      .then((bytes) => (bytes ? patchFileValues(synthType, bytes) : NO_PATCH))
      .catch((err: unknown) => { console.warn(`[usePatchKnobs] ${synthType} patch values not read:`, err); return NO_PATCH; })
      .then((values) => { if (!cancelled) setPatch(values); });
    return () => { cancelled = true; };
  }, [instrumentId, synthType, ...PATCH_KEYS.map((key) => parameters[key])]); // eslint-disable-line react-hooks/exhaustive-deps

  const store = (group: keyof PatchEdits, values: Record<string, number>) => {
    const edited = { ...latest.current[group], ...values };
    latest.current = { ...latest.current, [group]: edited };
    onChange({ parameters: { [group]: edited } });
  };

  // The engine sends its list again when it renames parameters; a list read once kept the names of the first type
  const [, paramsRenamed] = useReducer((n: number) => n + 1, 0);
  useEffect(() => synth?.subscribeParams?.(paramsRenamed), [synth]);
  const allParams = synth?.getParams() ?? [];
  const picture = useCallback(
    (what: string, scene: number, index: number, count?: number) => synth?.picture?.(what, scene, index, count) ?? Promise.resolve(null),
    [synth]);
  const shown = (p: VSTBridgeParam) => parameters.knobs?.[knobKey(synthType, p)] ?? patch?.params[knobKey(synthType, p)] ?? p.startValue ?? p.defaultValue;
  return {
    synthReady: synth !== null,
    load,
    allParams,
    /** False while the instrument has a patch whose values are not read: the knobs then show the start values. */
    patchValuesKnown: patch !== null,
    paramByName: new Map(allParams.map((p) => [p.name, p])),
    paramValues: new Map(allParams.map((p) => [p.id, shown(p)])),
    selectors: { ...patch?.selectors, ...parameters.selectors },
    /** A picture from the engine's own code, see VSTBridgeSynth.picture. */
    picture,
    /** The stored edit of an engine id that is no knob (a Surge step), undefined when it was never edited. */
    storedValue: (id: number): number | undefined => parameters.knobs?.[String(id)],
    setParam: (id: number, value: number) => {
      // A Surge step has an engine id of its own and no entry in the parameter list
      const param = allParams.find((p) => p.id === id) ?? (synthType === 'Surge' && id >= 100000 ? { id, name: String(id) } as VSTBridgeParam : undefined);
      if (!param) return;
      // Surge moves other values with an offset switch or filter type: store them as shown, so that the engine gets them back
      const moved = synthType === 'Surge' && patch ? allParams.filter((p) => SURGE_KEPT_VALUES[id]?.includes(p.id)) : [];
      store('knobs', { ...Object.fromEntries(moved.map((p) => [knobKey(synthType, p), shown(p)])), [knobKey(synthType, param)]: value });
    },
    setSelector: (name: string, value: number) => store('selectors', { [name]: value }),
    patchBusy,
    /** Load the patch these parameters name into the running synths, then store it in place of the old patch and edits. */
    loadPatch: async (label: string, patchParameters: Record<string, string>, gainTrimDb?: number): Promise<void> => {
      setPatchBusy(true);
      try {
        const bytes = await storedPatchBytes(synthType, patchParameters);
        if (!bytes) return;
        patchFileValues(synthType, bytes);
        const synths = getToneEngine().instancesOf(instrumentId).filter((s) => s && 'sendCommand' in s) as unknown as VSTBridgeSynth[];
        const loaded = await Promise.all(synths.map((s) => s.sendCommand('loadPreset', bytes)));
        if (loaded.includes(false)) {
          notify.error(`${synthType} could not load preset "${label}"`);
          return;
        }
        if (gainTrimDb !== undefined) synths.forEach((s) => s.setPresetGainTrimDb(gainTrimDb));
        latest.current = {};
        onChange({ parameters: withPatchReplaced(patchParameters) });
      } catch (err) {
        notify.error(`${synthType} preset "${label}": ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        setPatchBusy(false);
      }
    },
  };
}
