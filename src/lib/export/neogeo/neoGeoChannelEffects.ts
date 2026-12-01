/**
 * Which Furnace effects the Neo Geo compiler (ngdevkit furtool / nsstool, nullsound) keeps on each
 * YM2610 extended-FM channel kind. Dependency-free so the pattern editor can use it without pulling
 * in the exporter; the export lint (neoGeoCompose.ts) reads the same sets.
 */
import { FurnaceDispatchPlatform } from '@/engine/furnace-dispatch/platforms';

export type NeoChannelKind = 'fm' | 'op' | 'ssg' | 'adpcmA' | 'adpcmB';
export function neoChannelKind(ch: number): NeoChannelKind {
  if (ch >= 1 && ch <= 4) return 'op';
  if (ch >= 7 && ch <= 9) return 'ssg';
  if (ch >= 10 && ch <= 15) return 'adpcmA';
  if (ch === 16) return 'adpcmB';
  return 'fm';
}

// Effects furtool converts (furtool.py fx table). Everything else is fatal or dropped.
export const FX_ANY = new Set([0x00, 0x01, 0x02, 0x03, 0x04, 0x08, 0x09, 0x0a, 0x0b, 0x0d, 0x0f, 0x80, 0xff,
  0xe0, 0xe1, 0xe2, 0xe5, 0xe6, 0xe8, 0xe9, 0xea, 0xec, 0xed,
  0xf8, 0xf9]); // F8/F9 volume step: ArcadeGame tools/nsstool_fx.py + nullsound vol_step_u/d
export const FX_FM_ONLY = new Set([0x12, 0x13, 0x14, 0x15]);
// FM 2 operator channels: furtool's op-channel table has only these (others raise KeyError).
const FX_OP = new Set([0x03, 0x04, 0x0a, 0xea, 0xed]);
const FD_TEMPO = 0xfd; // BPM change; its value range is checked by the lint (tempoProblem)
const minus = (s: ReadonlySet<number>, drop: number[]) => new Set([...s].filter((t) => !drop.includes(t)));
const ALLOWED_FX: Record<NeoChannelKind, ReadonlySet<number>> = {
  fm: new Set([...FX_ANY, ...FX_FM_ONLY, FD_TEMPO]),
  op: new Set([...FX_OP, FD_TEMPO]),
  ssg: new Set([...minus(FX_ANY, [0x08, 0x80]), FD_TEMPO]),
  adpcmA: new Set<number>(), // reserved for sound effects: nothing on it reaches the song
  adpcmB: new Set([...minus(FX_ANY, [0xe5]), FD_TEMPO]),
};
/** Furnace effect codes furtool keeps on a channel kind (value ranges aside). Single source for the lint, the effect picker and pattern entry. */
export function neoGeoAllowedEffects(kind: NeoChannelKind): ReadonlySet<number> {
  return ALLOWED_FX[kind];
}
/** Readable channel kind names for messages. */
export const NEO_KIND_NAMES: Record<NeoChannelKind, string> = {
  fm: 'FM', op: 'FM 2 operator', ssg: 'SSG', adpcmA: 'ADPCM-A', adpcmB: 'ADPCM-B',
};
/** Effects furtool keeps on editor channel `ch` of a song with these Furnace chips; undefined unless it is the extended-FM YM2610 layout the lint maps. */
export function neoGeoChannelEffects(chipIds: readonly number[] | undefined, ch: number): ReadonlySet<number> | undefined {
  if (!isNeoGeoExtendedFm(chipIds)) return undefined;
  return neoGeoAllowedEffects(neoChannelKind(ch));
}
/** Warning for writing effect `t` on editor channel `ch`, or null when furtool keeps it or the song is not the extended-FM layout. */
export function neoGeoDroppedEffectWarning(chipIds: readonly number[] | undefined, ch: number, t: number): string | null {
  const allowed = neoGeoChannelEffects(chipIds, ch);
  if (!allowed || allowed.has(t)) return null;
  const code = t.toString(16).toUpperCase().padStart(2, '0');
  return `Effect ${code} is dropped by the Neo Geo compiler on ${NEO_KIND_NAMES[neoChannelKind(ch)]} channels`;
}
/** An imported extended-FM YM2610 module (0xa6): the 17-channel layout. */
export function isNeoGeoExtendedFm(chipIds: readonly number[] | undefined): boolean {
  return chipIds?.includes(FurnaceDispatchPlatform.YM2610_EXT) ?? false;
}

