/**
 * useMatrix.ts - what both views of a Matrix-1000 instrument read and write: its values, and the voices that sound.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PackageConfig } from '@engine/registry/SynthDescriptor';
import { getToneEngine } from '@engine/ToneEngine';
import { matrixValues } from './machine';

/** The values with every write of this frame in them, and a setter that hands the whole config on (docs/CONTROL_PATTERNS.md). */
export function useMatrixValues(config: Partial<PackageConfig> | undefined, onChange: (config: PackageConfig) => void): { values: number[]; set: (index: number, value: number) => void } {
  const values = matrixValues(config?.params);
  const latest = useRef<PackageConfig>({ ...config, params: values });
  useEffect(() => { latest.current = { ...config, params: matrixValues(config?.params) }; }, [config]);
  const set = useCallback((index: number, value: number) => {
    const params = [...latest.current.params];
    params[index] = value;
    latest.current = { ...latest.current, params };
    onChange(latest.current);
  }, [onChange]);
  return { values, set };
}

/** Bits 0-5: the voices of the keyboard's unit whose amplifier envelope runs. Pattern voices are units of their own. */
export function useMatrixVoices(instrumentId: number | undefined): number {
  const [voices, setVoices] = useState(0);
  useEffect(() => {
    if (instrumentId === undefined) return undefined;
    type Voice = { onVoices?: (voices: number) => void };
    let bound: Voice | undefined;
    // The unit is made on first use, so look for it until it is there
    const bind = () => {
      let unit: Voice | undefined;
      // No engine without an audio context (tests, audio not yet unlocked)
      try { unit = getToneEngine().instruments.get((instrumentId << 16) | 0xFFFF) as unknown as Voice | undefined; } catch { return; }
      if (!unit || unit === bound) return;
      bound = unit;
      unit.onVoices = setVoices;
    };
    bind();
    const timer = window.setInterval(bind, 1000);
    return () => {
      window.clearInterval(timer);
      if (bound) bound.onVoices = undefined;
    };
  }, [instrumentId]);
  return voices;
}
