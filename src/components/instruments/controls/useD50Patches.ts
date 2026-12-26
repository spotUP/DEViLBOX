/** What the D-50's panel needs besides its knobs: the stored values, patch files, and the wave ROM state. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { instrumentIdFromKey } from '@engine/instrumentKey';
import { getToneEngine } from '@engine/ToneEngine';
import { notify } from '@stores/useNotificationStore';
import { d50WithoutOldKnobs } from '@/engine/d50/d50Patch';
import { D50_NAMES, D50_PARAMS, D50_PLAYING, d50ParamOfKey, d50Snap } from '@/engine/d50/d50Params';
import type { D50Synth } from '@/engine/d50/D50Synth';

type Values = Record<string, number>;
export const D50_VOLUME_DEFAULT = 0.8;
const DEFAULTS: Values = {
  ...Object.fromEntries(D50_NAMES.flatMap((n) => Array.from({ length: n.length }, (_, i) => [`b${n.position + i}`, 0]))),
  ...Object.fromEntries([...D50_PARAMS, ...D50_PLAYING].map((p) => [p.key, p.defaultValue])), volume: D50_VOLUME_DEFAULT,
};

/** Every value of the instrument: what the song stores over the starting patch. */
export function d50Values(stored: Readonly<Record<string, unknown>> | undefined): Values {
  const values = { ...DEFAULTS };
  for (const [key, value] of Object.entries(d50WithoutOldKnobs({ ...stored }))) {
    const param = d50ParamOfKey(key);
    if (key in DEFAULTS && Number.isFinite(Number(value))) values[key] = param ? d50Snap(param, Number(value)) : Number(value);
  }
  return values;
}

/** True when the running engine has no PCM wave ROMs, so PCM partials are silent. */
export function useD50WavesMissing(instrumentId: number | undefined): boolean {
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    if (instrumentId === undefined) return undefined;
    const look = () => {
      // instruments: (instrument id << 16 | channel) to live synth
      const live = [...(getToneEngine().instruments ?? [])].find(([key]) => instrumentIdFromKey(key) === instrumentId)?.[1] as unknown as Partial<D50Synth> | undefined;
      const status = live?.getStatus?.();
      setMissing(!!status?.initialized && !status.romLoaded);
    };
    look();
    const timer = setInterval(look, 1000);
    return () => clearInterval(timer);
  }, [instrumentId]);
  return missing;
}

export interface D50StoredPatch { name: string; values: Values }
/** `write` gets the bytes of the patch to play; name bytes included, the playing controls untouched. */
export function useD50Patches(write: (values: Values, name: string) => void) {
  const [patches, setPatches] = useState<D50StoredPatch[]>([]);
  const [current, setCurrent] = useState(-1);
  const writeRef = useRef(write);
  useEffect(() => { writeRef.current = write; });

  const choose = useCallback((index: number, list: D50StoredPatch[]) => {
    const patch = list[index];
    if (!patch) return;
    setCurrent(index);
    writeRef.current(patch.values, patch.name);
  }, []);

  const load = useCallback(async (files: File[]) => {
    if (!files.length) return;
    const { importPresetFiles } = await import('@/lib/presetImport');
    const result = await importPresetFiles(files, { synthType: 'D50' });
    if (result.errors.length) notify.error(result.errors.join('; '));
    if (!result.presets.length) return;
    const list = result.presets.map((p) => ({ name: p.name, values: p.config?.parameters as Values }));
    setPatches(list);
    choose(0, list);
    notify.success(list.length === 1 ? `Loaded ${list[0].name}` : `Loaded ${list.length} patches, also saved in your presets`);
  }, [choose]);

  return { patches, current, choose: (index: number) => choose(index, patches), load };
}

/**
 * The one editing state of the knob panel and the drawn panel: every value of the instrument, and a write that stores
 * only what changed (the knobs of an older song become the bytes they stood for), with the patches of a loaded file.
 */
export function useD50Editing(config: Record<string, unknown>, onChange: (updates: Record<string, unknown>) => void) {
  const stored = config.parameters as Record<string, unknown> | undefined;
  const values = useMemo(() => d50Values(stored), [stored]);
  const configRef = useRef({ stored, values });
  useEffect(() => { configRef.current = { stored, values }; }, [stored, values]);
  const write = useCallback((changed: Values) => {
    const next: Record<string, unknown> = { ...d50WithoutOldKnobs({ ...configRef.current.stored }), ...changed };
    configRef.current = { stored: next, values: { ...configRef.current.values, ...changed } };
    onChange({ parameters: next });
  }, [onChange]);
  /** The values as of the last write, for a handler that must not wait for the next render. */
  const latest = useCallback((): Values => configRef.current.values, []);
  return { values, latest, write, ...useD50Patches(write) };
}
