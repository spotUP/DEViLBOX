/**
 * The modular presets are data that no type checks: a cable to a port that does not exist is silently dropped,
 * so a preset could lose its filter sweep or its FM and still load. The loudness, pitch and the effect of every
 * cable are measured with tools/modular-presets, which takes too long for this suite.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { installRealWebAudio, resolveWorkletsFromPublic, audioLoadsSettled } from '@/test/audio/realWebAudio';
import { MODULAR_PRESETS, MODULAR_PRESET_LIST, MODULAR_PRESET_OPTIONS } from '@/constants/modularPresets';
import { ModuleRegistry } from '../ModuleRegistry';
import '../modules';
import { build, peak, pitch } from './modularRig';

beforeAll(() => { installRealWebAudio(); resolveWorkletsFromPublic(); });

describe('the modular preset list', () => {
  it('offers every preset once, under its category', () => {
    const offered = MODULAR_PRESET_OPTIONS.flatMap((group) => group.options.map((o) => o.value));
    expect([...offered].sort()).toEqual(MODULAR_PRESET_LIST.map((p) => p.key).sort());
    expect(new Set(offered).size).toBe(offered.length);
    expect(new Set(MODULAR_PRESET_LIST.map((p) => p.label)).size).toBe(MODULAR_PRESET_LIST.length);
  });

  it('keeps the keys that songs may name', () => {
    expect(Object.keys(MODULAR_PRESETS)).toEqual(expect.arrayContaining(['init', 'bass', 'pad', 'percussion', 'fmBell', 'lead']));
  });
});

describe.each(MODULAR_PRESET_LIST.map((p) => [p.key, p.patch] as const))('preset %s', (_key, patch) => {
  const moduleById = new Map(patch.modules.map((m) => [m.id, m]));

  it('uses only modules and parameter values that exist', () => {
    expect(moduleById.size).toBe(patch.modules.length);
    expect([1, 2, 4, 8]).toContain(patch.polyphony); // the choices of the Voices selector
    for (const m of patch.modules) {
      const parameters = new Map(ModuleRegistry.get(m.descriptorId)!.parameters.map((p) => [p.id, p]));
      for (const [id, value] of Object.entries(m.parameters)) {
        const range = parameters.get(id);
        expect(range, `${m.id}.${id}`).toBeDefined();
        expect(value, `${m.id}.${id}`).toBeGreaterThanOrEqual(range!.min);
        expect(value, `${m.id}.${id}`).toBeLessThanOrEqual(range!.max);
      }
    }
  });

  it('has every cable between ports that exist, and no module without a cable', () => {
    expect(new Set(patch.connections.map((c) => c.id)).size).toBe(patch.connections.length);
    const portOf = (end: { moduleId: string; portId: string }) =>
      ModuleRegistry.get(moduleById.get(end.moduleId)?.descriptorId ?? '')?.ports.find((p) => p.id === end.portId);
    for (const c of patch.connections) {
      expect(portOf(c.source)?.direction, c.id).toBe('output');
      expect(portOf(c.target)?.direction, c.id).toBe('input');
      expect(c.amount).toBeGreaterThan(0);
      expect(c.amount).toBeLessThanOrEqual(1);
    }
    const wired = new Set(patch.connections.flatMap((c) => [c.source.moduleId, c.target.moduleId]));
    expect([...moduleById.keys()].filter((id) => !wired.has(id))).toEqual([]);
  });
});

describe('a rendered preset', () => {
  // A cable loop without a delay in it is legal data, but Web Audio mutes the whole loop.
  it.each(MODULAR_PRESET_LIST.map((p) => p.key))('%s sounds and does not clip', async (key) => {
    const { synth, render } = await build(MODULAR_PRESETS[key], 0.6);
    await audioLoadsSettled(50);
    synth.triggerAttack(48, 0);
    const loudest = peak(await render());
    expect(loudest).toBeGreaterThan(0.02);
    expect(loudest).toBeLessThan(1);
  });

  // Its envelope went into the carrier pitch: the bell slid by about half an octave.
  it('rings the FM bell at one pitch from the strike to the tail', async () => {
    const { synth, render } = await build(MODULAR_PRESETS.fmBell, 2, 'carrier.output');
    await audioLoadsSettled(50);
    synth.triggerAttack(60, 0);
    expect(Math.abs(pitch(await render(), 1.5, 2) - 261.6)).toBeLessThan(2.1);
  });
});
