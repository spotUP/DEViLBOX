/**
 * useDx7.ts - what both views of a firmware-free DX7 instrument read and write: its values and the name of its voice.
 */
import { useCallback, useEffect, useRef } from 'react';
import type { PackageConfig } from '@engine/registry/SynthDescriptor';
import { dx7Values } from './machine';

export interface Dx7Access {
  values: number[];
  state: number[] | undefined;
  set: (index: number, value: number) => void;
  /** Several rows and, if given, the name at once: a loaded voice. A null row keeps its value. */
  load: (params: readonly (number | null)[], state?: number[]) => void;
}

/** The values with every write of this frame in them, and setters that hand the whole config on (docs/CONTROL_PATTERNS.md). */
export function useDx7Values(config: Partial<PackageConfig> | undefined, onChange: (config: PackageConfig) => void): Dx7Access {
  const values = dx7Values(config?.params);
  const latest = useRef<PackageConfig>({ ...config, params: values });
  useEffect(() => { latest.current = { ...config, params: dx7Values(config?.params) }; }, [config]);
  const set = useCallback((index: number, value: number) => {
    const params = [...latest.current.params];
    params[index] = value;
    latest.current = { ...latest.current, params };
    onChange(latest.current);
  }, [onChange]);
  const load = useCallback((params: readonly (number | null)[], state?: number[]) => {
    latest.current = { ...latest.current, params: latest.current.params.map((v, i) => params[i] ?? v), ...(state ? { state } : {}) };
    onChange(latest.current);
  }, [onChange]);
  return { values, state: config?.state, set, load };
}
