/**
 * vibeFirmwareParams.ts - the VIBE firmware list and each firmware's param_info table. Built-in firmwares
 * (public/vibe/fw/<id>/, tools/vibe-build-firmwares.ts) carry a params.json; hub firmwares
 * (public/vibe/hub/<id>/firmware.wasm + manifest.json) report theirs at runtime through VibeCore, the module the
 * worklet runs. Single source for the VIBE host editor, faceplate, synth loader and MIDI routes.
 */
import { useEffect, useState } from 'react';
import type { VibeParamInfo } from './VibeHostSynth';
import { readVibeParamHelp, type VibeParamWithHelp } from './vibeFirmwareLabels';

export interface VibeFirmwareEntry {
  id: string; name: string; author: string; licence: string; sourceUrl: string;
  /** true: built from source into public/vibe/fw/ (ships); false: hub binary in public/vibe/hub/ */
  builtin: boolean;
  /** the hub's category (synth, groove, drums, chords, tracker, other); missing for many hub firmwares */
  kind?: string;
}

// shortcut: one built-in firmware, written here; read an index from tools/vibe-build-firmwares.ts once it builds more
const BUILTIN: VibeFirmwareEntry[] = [{
  id: 'obervave', name: 'OBERVAVE', author: 'zvenson', licence: 'GPL-3.0', builtin: true, kind: 'synth',
  sourceUrl: 'https://github.com/Vibe-FM-SDK/vibe-fm-sdk/tree/bf4b58f8d85a8ead9baae9d456412a438deaa630/firmwares/obervave-src',
}];

export const baseUrl = (): string => import.meta.env.BASE_URL || '/';
const isBuiltin = (id: string) => BUILTIN.some((f) => f.id === id);

/** URL of a file in the firmware's directory. */
export function vibeFirmwareFileUrl(id: string, file: string): string {
  return `${baseUrl()}vibe/${isBuiltin(id) ? 'fw' : 'hub'}/${id}/${file}`;
}

/** URL of the firmware's wasm. */
export function vibeFirmwareUrl(id: string): string {
  return vibeFirmwareFileUrl(id, 'firmware.wasm');
}

/** The hub's hover-card fields for one firmware: <dir>/info.json, fetched by tools/vibe-hub-thumbs.ts (local only). */
export interface VibeFirmwareInfo {
  version: string; description: string; native: boolean; generative: boolean; untested: boolean;
  installs: number; installs7: number; hubUrl: string;
}
const infoCache = new Map<string, Promise<VibeFirmwareInfo | null>>();
export function loadVibeFirmwareInfo(id: string): Promise<VibeFirmwareInfo | null> {
  let p = infoCache.get(id);
  if (!p) {
    p = fetch(vibeFirmwareFileUrl(id, 'info.json'))
      .then((r) => (r.ok ? (r.json() as Promise<VibeFirmwareInfo>) : null))
      .catch(() => { infoCache.delete(id); return null; });
    infoCache.set(id, p);
  }
  return p;
}

let listPromise: Promise<VibeFirmwareEntry[]> | null = null;
/** Built-ins, then every hub firmware in the manifest (empty hub when the manifest is missing). */
export function loadVibeFirmwareList(): Promise<VibeFirmwareEntry[]> {
  listPromise ??= fetch(`${baseUrl()}vibe/hub/manifest.json`)
    .then((r) => (r.ok ? (r.json() as Promise<Omit<VibeFirmwareEntry, 'builtin'>[]>) : []))
    .catch(() => { listPromise = null; return []; })
    .then((hub) => [...BUILTIN, ...hub.filter((f) => !isBuiltin(f.id)).map((f) => ({
      id: f.id, name: f.name, author: f.author, licence: f.licence, sourceUrl: f.sourceUrl, builtin: false, kind: f.kind,
    }))]);
  return listPromise;
}

/** The firmware browser's categories, in chip order. A firmware with no or an unlisted kind counts as other. */
export const VIBE_FIRMWARE_KINDS = ['synth', 'groove', 'drums', 'chords', 'tracker', 'other'] as const;
export type VibeFirmwareKind = (typeof VIBE_FIRMWARE_KINDS)[number];
export const VIBE_FIRMWARE_KIND_LABELS: Record<VibeFirmwareKind, string> = {
  synth: 'Synth', groove: 'Groovebox', drums: 'Drums', chords: 'Chords', tracker: 'Tracker', other: 'Other',
};

export function vibeFirmwareKind(f: Pick<VibeFirmwareEntry, 'kind'>): VibeFirmwareKind {
  return (VIBE_FIRMWARE_KINDS as readonly string[]).includes(f.kind ?? '') ? (f.kind as VibeFirmwareKind) : 'other';
}

export interface VibeFirmwareFilter { query: string; kind: VibeFirmwareKind | 'all'; sort: 'hub' | 'name' }

/** The browser's visible list: search over name, maker and id, then category, in hub order or A to Z. */
export function filterVibeFirmwares(list: readonly VibeFirmwareEntry[], { query, kind, sort }: VibeFirmwareFilter): VibeFirmwareEntry[] {
  const q = query.trim().toLowerCase();
  const out = list.filter((f) => (kind === 'all' || vibeFirmwareKind(f) === kind)
    && (!q || [f.name, f.author, f.id].some((s) => s.toLowerCase().includes(q))));
  return sort === 'name' ? out.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })) : out;
}

export function useVibeFirmwareList(): VibeFirmwareEntry[] {
  const [list, setList] = useState<VibeFirmwareEntry[]>(BUILTIN);
  useEffect(() => {
    let live = true;
    void loadVibeFirmwareList().then((l) => { if (live) setList(l); });
    return () => { live = false; };
  }, []);
  return list;
}

interface VibeCoreModule {
  VibeCore: { create(wasm: ArrayBuffer): Promise<{ params(): VibeParamInfo[]; x: Record<string, unknown>; dv: DataView; cstr(p: number): string }> };
}

/** The param table the firmware itself reports (param_info) with each param's vibe_param_help, from one instance on the main thread. */
async function paramsFromFirmware(id: string): Promise<VibeParamWithHelp[]> {
  const r = await fetch(vibeFirmwareUrl(id));
  if (!r.ok) return [];
  const mod = (await import(/* @vite-ignore */ `${baseUrl()}vibe/vibeCore.js`)) as VibeCoreModule;
  const core = await mod.VibeCore.create(await r.arrayBuffer());
  const params = core.params(), help = readVibeParamHelp(core, params.length);
  return params.map((p, i) => (help[i] ? { ...p, help: help[i] } : p));
}

const cache = new Map<string, Promise<VibeParamWithHelp[]>>();

export function loadVibeFirmwareParams(firmwareId: string): Promise<VibeParamWithHelp[]> {
  let p = cache.get(firmwareId);
  if (!p) {
    p = (isBuiltin(firmwareId)
      ? fetch(`${baseUrl()}vibe/fw/${firmwareId}/params.json`).then((r) => (r.ok ? (r.json() as Promise<VibeParamWithHelp[]>) : []))
      : paramsFromFirmware(firmwareId))
      .catch((err: unknown) => { console.error(`[VIBE] params of ${firmwareId}:`, err); cache.delete(firmwareId); return []; });
    cache.set(firmwareId, p);
  }
  return p;
}

export function useVibeFirmwareParams(firmwareId: string): VibeParamWithHelp[] {
  const [params, setParams] = useState<VibeParamWithHelp[]>([]);
  useEffect(() => {
    let live = true;
    setParams([]);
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
