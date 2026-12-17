/**
 * vibeFirmwareParams.ts - the firmware's param_info table, read from public/vibe/fw/<id>/params.json
 * (written by tools/vibe-build-firmwares.ts from the firmware itself). Single source for the VIBE host
 * editor, faceplate and MIDI routes, so they work before the synth exists.
 */
import { useEffect, useState } from 'react';
import type { VibeParamInfo } from './VibeHostSynth';

const cache = new Map<string, Promise<VibeParamInfo[]>>();

export function loadVibeFirmwareParams(firmwareId: string): Promise<VibeParamInfo[]> {
  let p = cache.get(firmwareId);
  if (!p) {
    const baseUrl = import.meta.env.BASE_URL || '/';
    p = fetch(`${baseUrl}vibe/fw/${firmwareId}/params.json`)
      .then((r) => (r.ok ? (r.json() as Promise<VibeParamInfo[]>) : []))
      .catch(() => { cache.delete(firmwareId); return []; });
    cache.set(firmwareId, p);
  }
  return p;
}

export function useVibeFirmwareParams(firmwareId: string): VibeParamInfo[] {
  const [params, setParams] = useState<VibeParamInfo[]>([]);
  useEffect(() => {
    let live = true;
    void loadVibeFirmwareParams(firmwareId).then((p) => { if (live) setParams(p); });
    return () => { live = false; };
  }, [firmwareId]);
  return params;
}

/** Normalized 0..1 to the param's range, snapped to its steps. */
export function vibeParamFromNormalized(p: VibeParamInfo, n: number): number {
  const v = p.min + Math.min(1, Math.max(0, n)) * (p.max - p.min);
  return p.steps > 1 ? p.min + Math.round(((v - p.min) / (p.max - p.min)) * (p.steps - 1)) * ((p.max - p.min) / (p.steps - 1)) : v;
}

/** Groups in firmware order: [group, params]. */
export function groupVibeParams(params: readonly VibeParamInfo[]): [string, VibeParamInfo[]][] {
  const groups = new Map<string, VibeParamInfo[]>();
  for (const p of params) {
    const g = groups.get(p.group) ?? [];
    g.push(p);
    groups.set(p.group, g);
  }
  return [...groups];
}
