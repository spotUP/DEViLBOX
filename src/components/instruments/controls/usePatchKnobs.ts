import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getToneEngine } from '@engine/ToneEngine';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { VSTBridgeSynth } from '@engine/vstbridge/VSTBridgeSynth';
import type { VSTBridgeParam } from '@engine/vstbridge/synth-registry';
import { PATCH_KEYS, patchFileValues, storedPatchBytes, withPatchReplaced, type PatchEdits, type PatchValues } from '@engine/vstbridge/patchKnobs';
import { notify } from '@stores/useNotificationStore';

/** Surge renames a parameter when its oscillator or effect type changes, and its drawn editor stores by engine id: the panel uses the same key. */
const knobKey = (synthType: string, { id, name }: VSTBridgeParam): string => (synthType === 'Surge' ? String(id) : name);
const NO_PATCH: PatchValues = { params: {}, selectors: {} };

/**
 * Knobs of a plug-in panel (Vital, Odin2, Surge). Every value shown comes from the instrument: the stored edit, else
 * the patch file, else the engine default. A turn is stored; the store hands it to the running synths.
 */
export function usePatchKnobs(instrument: InstrumentConfig, onChange: (updates: Partial<InstrumentConfig>) => void) {
  const { id: instrumentId, synthType } = instrument;
  const parameters = (instrument.parameters ?? {}) as Record<string, unknown> & PatchEdits;
  const [params, setParams] = useState<VSTBridgeParam[] | null>(null);
  const [patch, setPatch] = useState<PatchValues>(NO_PATCH);
  const [patchBusy, setPatchBusy] = useState(false);

  // Two edits can arrive before a render: the second builds on the first.
  const latest = useRef<PatchEdits>(parameters);
  useLayoutEffect(() => { latest.current = (instrument.parameters ?? {}) as PatchEdits; }, [instrumentId, instrument.parameters]);

  useEffect(() => {
    let cancelled = false;
    const connect = async () => {
      try {
        const engine = getToneEngine();
        const synth = engine.instruments?.get(engine.getInstrumentKey(instrumentId, -1)) as unknown as VSTBridgeSynth | undefined;
        if (!synth || !('getParams' in synth)) {
          setTimeout(() => { if (!cancelled) void connect(); }, 500);
          return;
        }
        await synth.ensureInitialized();
        if (!cancelled) setParams(synth.getParams());
      } catch {
        setTimeout(() => { if (!cancelled) void connect(); }, 1000);
      }
    };
    void connect();
    return () => { cancelled = true; };
  }, [instrumentId]);

  // The patch file is read once per patch, not per knob turn.
  useEffect(() => {
    let cancelled = false;
    storedPatchBytes(synthType, parameters)
      .then((bytes) => (bytes ? patchFileValues(synthType, bytes) : NO_PATCH))
      .catch((err: unknown) => { console.warn(`[usePatchKnobs] ${synthType} patch values not read:`, err); return NO_PATCH; })
      .then((values) => { if (!cancelled) setPatch(values); });
    return () => { cancelled = true; };
  }, [instrumentId, synthType, ...PATCH_KEYS.map((key) => parameters[key])]); // eslint-disable-line react-hooks/exhaustive-deps

  const store = (group: keyof PatchEdits, name: string, value: number) => {
    const edited = { ...latest.current[group], [name]: value };
    latest.current = { ...latest.current, [group]: edited };
    onChange({ parameters: { [group]: edited } });
  };

  const allParams = params ?? [];
  return {
    synthReady: params !== null,
    allParams,
    paramByName: new Map(allParams.map((p) => [p.name, p])),
    paramValues: new Map(allParams.map((p) => [p.id, parameters.knobs?.[knobKey(synthType, p)] ?? patch.params[p.name] ?? p.defaultValue])),
    selectors: { ...patch.selectors, ...parameters.selectors },
    setParam: (id: number, value: number) => {
      const param = allParams.find((p) => p.id === id);
      if (param) store('knobs', knobKey(synthType, param), value);
    },
    setSelector: (name: string, value: number) => store('selectors', name, value),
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
