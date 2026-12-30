/** The checks every drum machine with rendered hits passes: the kit in the worklet sounds as the live engine does. */
import { expect } from 'vitest';
import { BLOCK, RATE, peak, rmsDb, type Values } from '@/engine/lemus/__tests__/lemusMachineRig';
import { getNormalizedVolume } from '@engine/factories/volumeNormalization';
import { lemusPresetValues, type LemusMachine } from '../machine';
import type { HitPlan } from '../hits/plan';
import { drumRig, envelopeDb, residualDb, type Roms, type Strike } from './drumRig';

const dB = (x: number) => 20 * Math.log10(x);

const STRIKES = 4;

/**
 * Each hit alone against the live engine. `sure`: hits that strike the same every time are compared sample by sample. Noise and
 * free-running oscillators never strike twice alike, in the live engine either, so the loudness compared is the mean of a few strikes.
 */
export async function checkHitsEqualLive(machine: LemusMachine, plan: HitPlan, sure: Readonly<Record<number, number>>, loose = 2.5, roms: Roms = [], side: 0 | 1 = 0): Promise<void> {
  const rig = drumRig(machine, plan, roms, side);
  for (const [i, { notes, seconds }] of plan.hits.entries()) {
    const length = Math.min(2, seconds), count = sure[i] === undefined ? STRIKES : 1;
    for (const accent of [false, true]) {
      const line = Array.from({ length: count }, (_, k) => notes.map((note) => ({ at: k * length, note, accent }))).flat();
      const a = await rig.playLive(line, count * length), b = await rig.playKit(line, count * length);
      const each = (x: Float32Array) => Array.from({ length: count }, (_, k) => x.slice(k * length * RATE, (k + 1) * length * RATE));
      const mean = (x: Float32Array) => {
        const all = each(x).map(envelopeDb);
        return all[0].map((_, k) => 10 * Math.log10(all.reduce((sum, e) => sum + 10 ** (e[k] / 10), 0) / count));
      };
      const left = residualDb(a, b), ea = mean(a), eb = mean(b), top = Math.max(...ea), own = each(a).map(rmsDb);
      const apart = Math.max(...ea.map((v, k) => (v > top - 40 ? Math.abs(v - eb[k]) : 0)));
      console.log(`[MEASURED] ${machine.id} hit ${notes.join('+')}${accent ? ' accented' : ''}: ${left.toFixed(1)} dB left of the live engine, level ${(rmsDb(b) - rmsDb(a)).toFixed(2)} dB apart (live strikes differ by ${(Math.max(...own) - Math.min(...own)).toFixed(2)} dB among themselves), loudness over time within ${apart.toFixed(2)} dB, ${dB(peak(b) / peak(a)).toFixed(2)} dB peak`);
      expect(peak(a), `${notes} sounds`).toBeGreaterThan(1e-3);
      expect(Math.abs(rmsDb(b) - rmsDb(a)), `${notes} level`).toBeLessThan(0.7);
      expect(apart, `${notes} loudness over time`).toBeLessThan(loose);
      if (sure[i] !== undefined) expect(left, `${notes} sample by sample`).toBeLessThan(sure[i]);
    }
  }
}

/** A whole rhythm: the same loudness over time as the live engine */
export async function checkRhythm(machine: LemusMachine, plan: HitPlan, line: readonly Strike[], seconds: number, within: number, values: Values = {}, roms: Roms = [], side: 0 | 1 = 0, level = 0.5): Promise<void> {
  const rig = drumRig(machine, plan, roms, side);
  const a = await rig.playLive(line, seconds, values), b = await rig.playKit(line, seconds, values);
  const ea = envelopeDb(a), eb = envelopeDb(b), top = Math.max(...ea);
  const loud = ea.map((v, k) => [v, Math.abs(v - eb[k])]).filter(([v]) => v > top - 40).map(([, d]) => d).sort((x, y) => x - y);
  const middle = loud[loud.length >> 1], most = loud[Math.floor(loud.length * 0.95)];
  console.log(`[MEASURED] ${machine.id} rhythm: ${rmsDb(a).toFixed(2)} dBFS live, ${rmsDb(b).toFixed(2)} rendered; per 20 ms ${middle.toFixed(2)} dB apart in the middle, ${most.toFixed(2)} at 95 %; ${residualDb(a, b).toFixed(1)} dB left`);
  expect(Math.abs(rmsDb(a) - rmsDb(b))).toBeLessThan(level);
  expect(most).toBeLessThan(within);
}

/** 10 to 16 presets, all as loud as Default in one rhythm, each its own sound, the kick at the house level of the drum machines */
export async function checkDrumPresets(machine: LemusMachine, plan: HitPlan, synthType: string, line: readonly Strike[], seconds: number, kick = 36, roms: Roms = []): Promise<void> {
  const rig = drumRig(machine, plan, roms);
  expect(machine.presets.length).toBeGreaterThanOrEqual(10);
  expect(machine.presets.length).toBeLessThanOrEqual(16);
  expect(new Set(machine.presets.map((p) => p.name)).size).toBe(machine.presets.length);
  const sounds: Array<{ name: string; x: Float32Array }> = [];
  for (const preset of machine.presets) {
    for (const [key, value] of Object.entries(preset.values)) {
      const p = machine.params.find((q) => q.key === key);
      expect(p, `${preset.name} ${key}`).toBeDefined();
      expect(value !== p!.def && value >= p!.min && value <= p!.max && !p!.needsRom, `${preset.name} ${key}`).toBe(true);
    }
    sounds.push({ name: preset.name, x: await rig.playLive(line, seconds, Object.fromEntries(lemusPresetValues(machine, preset).map((v, i) => [machine.params[i].key, v]))) });
  }
  const level = rmsDb(sounds[0].x), trim = getNormalizedVolume(synthType, 0);
  const strike = dB(peak(await rig.playLive([{ at: 0, note: kick }], 1))) + trim;
  console.log(`[MEASURED] ${machine.id} kick: peak ${strike.toFixed(1)} dBFS with the house trim`);
  // The TR808 and TR909 the app had before peak at +1.1 and +1.6 dBFS there (volumeNormalization.ts); these stand under it plain
  // and over it accented
  expect(Math.abs(strike + 2.5), 'the house level').toBeLessThan(1);
  for (const { name, x } of sounds) {
    console.log(`[MEASURED] ${machine.id} ${name}: ${(rmsDb(x) + trim).toFixed(1)} dBFS RMS, peak ${(dB(peak(x)) + trim).toFixed(1)} dBFS with the house trim`);
    expect(Math.abs(rmsDb(x) - level), `${name} against Default`).toBeLessThan(1);
  }
  const far = (a: Float32Array, b: Float32Array) => rmsDb(a.map((v, k) => v - b[k])) - rmsDb(a);
  sounds.forEach((a, i) => sounds.slice(i + 1).forEach((b) => expect(far(a.x, b.x), `${a.name} against ${b.name}`).toBeGreaterThan(-20)));
}

/**
 * Every control a hit hears is in its list, and none beside: else a turned knob would render nothing, or render for nothing.
 * `faint`: what a hit hears of another voice's knob below this many dB is left out.
 */
export async function checkPlanControls(machine: LemusMachine, plan: HitPlan, roms: Roms = [], faint = -60): Promise<void> {
  const { live } = drumRig(machine, plan, roms);
  const strike = async (hit: number, values: Values): Promise<Float32Array> => {
    const u = await live(values);
    u.render(0.02);
    for (const note of plan.hits[hit].notes) u.on(note, 0, plan.velocities[1]);
    return u.render(0.5);
  };
  // Heard by all alike, after the hits (lemus_stage), or a cable (lemus_hit_gain)
  const after = new Set(machine.params.filter((p) => ['volume', 'power'].includes(p.key) || p.section === 'Multi Out' || p.needsRom).map((p) => p.key));
  const missing: string[] = [], idle: string[] = [];
  for (const hit of plan.hits.keys()) {
    const plain = await strike(hit, {}), heard = new Set([...plan.hits[hit].controls, ...plan.accentControls]);
    for (const p of machine.params) {
      if (after.has(p.key)) continue;
      const other = p.continuous ? p.def + (p.def > (p.min + p.max) / 2 ? -1 : 1) * 0.3 * (p.max - p.min) : p.def === p.max ? p.min : p.max;
      const x = await strike(hit, { [p.key]: other });
      const apart = rmsDb(x.map((v, i) => v - plain[i])) - rmsDb(plain);
      if (apart > faint && !heard.has(p.key)) missing.push(`${plan.hits[hit].notes.join('+')} hears ${p.key} (${apart.toFixed(0)} dB)`);
      if (apart < -90 && heard.has(p.key)) idle.push(`${plan.hits[hit].notes.join('+')} does not hear ${p.key}`);
    }
  }
  expect(missing).toEqual([]);
  expect(idle).toEqual([]);
}

/** One second of the worklet with its hits, as a share of real time */
export async function costOfKit(machine: LemusMachine, plan: HitPlan, notes: readonly number[]): Promise<number> {
  const rig = drumRig(machine, plan), w = await rig.kitWorklet();
  for (const hit of plan.hits.keys()) await w.send({ type: 'hit', hit, layer: 0, generation: 1 + hit, gains: [1, 1], loudness: 1, samples: new Float32Array(2 * RATE).fill(0.01) });
  w.run(0.2);
  const start = performance.now();
  for (let step = 0; step < 32; step++) {
    for (const note of notes) await w.send({ type: 'noteOn', note, velocity: 90 });
    w.run(Math.ceil((RATE * 0.125) / BLOCK) * BLOCK / RATE);
  }
  return (performance.now() - start) / 4000;
}
