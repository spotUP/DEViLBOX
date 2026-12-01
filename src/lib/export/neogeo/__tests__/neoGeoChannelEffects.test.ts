/** Allowed Furnace effects per YM2610 extended-FM channel kind: the set the lint, effect picker and pattern entry share. */
import { describe, it, expect } from 'vitest';
import { FurnaceDispatchPlatform } from '@/engine/furnace-dispatch/platforms';
import { NEO } from '../neoGeoCompose';
import { neoGeoAllowedEffects, neoGeoChannelEffects, neoGeoDroppedEffectWarning } from '../neoGeoChannelEffects';

const EXT = [FurnaceDispatchPlatform.YM2610_EXT];

describe('neoGeoAllowedEffects', () => {
  it('gives each channel kind the effects furtool keeps', () => {
    const fm = neoGeoAllowedEffects('fm');
    expect([0x12, 0x15, 0x08, 0xe5, 0xfd].every((t) => fm.has(t))).toBe(true);
    expect(fm.has(0x07)).toBe(false);
    expect([...neoGeoAllowedEffects('op')].sort((a, b) => a - b)).toEqual([0x03, 0x04, 0x0a, 0xea, 0xed, 0xfd]);
    const ssg = neoGeoAllowedEffects('ssg');
    expect([0x08, 0x80, 0x12].some((t) => ssg.has(t))).toBe(false);
    expect(ssg.has(0x0a)).toBe(true);
    expect(neoGeoAllowedEffects('adpcmA').size).toBe(0);
    const b = neoGeoAllowedEffects('adpcmB');
    expect(b.has(0xe5)).toBe(false);
    expect(b.has(0x08)).toBe(true);
  });

  it('maps editor channels only on the extended-FM layout', () => {
    expect(neoGeoChannelEffects(EXT, NEO.SSG1)).toBe(neoGeoAllowedEffects('ssg'));
    expect(neoGeoChannelEffects(EXT, NEO.A1)).toBe(neoGeoAllowedEffects('adpcmA'));
    expect(neoGeoChannelEffects([FurnaceDispatchPlatform.YM2610], 0)).toBeUndefined();
    expect(neoGeoChannelEffects(undefined, 0)).toBeUndefined();
    expect(neoGeoDroppedEffectWarning(EXT, NEO.SSG1, 0x12)).toBe('Effect 12 is dropped by the Neo Geo compiler on SSG channels');
    expect(neoGeoDroppedEffectWarning(EXT, NEO.FM1, 0x12)).toBeNull();
  });
});
