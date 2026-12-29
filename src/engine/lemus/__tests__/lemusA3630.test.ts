/** The Alesis 3630 of lemus as an effect: the shipped wasm against its table, each control, both channels, the side chain, the lamps. */
import { describe, it, expect } from 'vitest';
import { A3630_MACHINE_PARAMS as A3630_PARAMS, a3630Lamps, a3630Text, a3630Value, type A3630Channel, type A3630ParamKey } from '../a3630';
import { startWorklet } from '../../__tests__/workletHarness';
import { BLOCK, RATE, chord, expectSameTable, lemusEffectRig, peak, silence, sine, toneDb } from './lemusEffectRig';

type Values = Partial<Record<A3630ParamKey, number>>;
const make = lemusEffectRig('LemusA3630');
type Unit = Awaited<ReturnType<typeof make>>;
const levelsOf = ({ m }: Unit) => { const at = m._malloc(4 * 64), n = m._lemus_levels!(at, 64); return Array.from(m.HEAPF32.subarray(at >> 2, (at >> 2) + n)); };
const lamps = (unit: Unit, channel: A3630Channel) => a3630Lamps(levelsOf(unit), channel);
/** The first dark lamp of a ladder: how many are lit */
const lit = (row: readonly number[]) => row.filter((v) => v > 0.5).length;
/** Threshold at -20 dB, limiting, hard knee, so that everything has something to do */
const SQUASH: Values = { a_threshold: 1 / 3, a_ratio: 1, a_knee: 1, b_threshold: 1 / 3, b_ratio: 1, b_knee: 1 };
const loud = sine(1000, 0.4), quiet = sine(1000, 0.004);
/** Loud for a quarter of a second, then quiet, over and over */
const pulse = (i: number) => (i % (RATE / 2) < RATE / 4 ? loud(i) : quiet(i));

describe('Alesis 3630', () => {
  it('has the table of the shipped wasm', async () => expectSameTable((await make()).m, 'LemusA3630'));

  // What each control needs around it to be heard; the meter switch is on the lamps, the side chain has its own test
  const around: Partial<Record<string, Values>> = {
    a_attack: { a_peak: 1 }, b_attack: { b_peak: 1 }, a_release: { a_peak: 1 }, b_release: { b_peak: 1 },
    a_rate: { a_gate: 0.6 }, b_rate: { b_gate: 0.6 }, a_knee: { a_threshold: 0.6 }, b_knee: { b_threshold: 0.6 },
    link: { b_threshold: 1 },
  };
  const heard = A3630_PARAMS.filter((p) => !p.key.endsWith('_meter') && !p.key.endsWith('_sidechain'));
  it.each(heard.map((p) => [p.key, p] as const))('%s changes the sound of its own channel', async (key, p) => {
    const base = { ...SQUASH, ...around[key] };
    const from = base[key as A3630ParamKey] ?? p.def;
    const plain = (await make(base)).render(1.5, pulse);
    const moved = (await make({ ...base, [key]: from > 0.5 ? p.min : p.max })).render(1.5, pulse);
    const change = [0, 1].map((ch) => peak(moved[ch].map((v, i) => v - plain[ch][i])));
    expect(moved.every((x) => x.every(Number.isFinite))).toBe(true);
    const [own, other] = key.startsWith('b_') || key === 'link' ? [change[1], change[0]] : change;
    expect(own).toBeGreaterThan(0.003);
    // On the unit a resistor joins the two control nodes (R205, core/unit.cpp), so a little reaches the other side
    if (key !== 'power' && key !== 'link') expect(own).toBeGreaterThan(other * 5);
  }, 30000);

  it('passes the signal at its level where nothing compresses, and limits above the threshold', async () => {
    const out = async (values: Values, level: number) => toneDb((await make(values)).render(1.5, sine(1000, level))[0], 1000);
    expect(await out({}, 0.1)).toBeCloseTo(-19.2, 0); // the unit adds 0.8 dB (upstream README)
    // -20 dB threshold: 20 dB more in is hardly more out
    expect(await out(SQUASH, 0.5) - await out(SQUASH, 0.05)).toBeLessThan(4);
    expect(await out({}, 0.2) - await out({}, 0.02)).toBeCloseTo(20, 0);
  });

  it('hears its own input with no plug, and the side chain with one: a kick there ducks the pad', async () => {
    const kick = (i: number) => (i % (RATE / 2) < RATE / 8 ? sine(60, 0.5)(i) : 0);
    const reduction = async (values: Values, side = kick) => {
      const unit = await make({ ...SQUASH, ...values });
      unit.render(1.05, quiet, quiet, side); // ends inside a kick
      return [lit(lamps(unit, 'a').reduction), lit(lamps(unit, 'b').reduction)];
    };
    expect(await reduction({})).toEqual([0, 0]);
    const [a, b] = await reduction({ a_sidechain: 1 });
    expect(a).toBeGreaterThan(5);
    expect(b).toBe(0);
    // A plug with nothing on its other end hears nothing, so even a loud signal passes
    const deaf = await make({ ...SQUASH, a_sidechain: 1 });
    deaf.render(1, loud);
    expect(lit(lamps(deaf, 'a').reduction)).toBe(0);
    expect(lit(lamps(deaf, 'b').reduction)).toBeGreaterThan(5);
  });

  it('shows input or output on the second ladder, and the gate on its two lamps', async () => {
    const unit = await make({ ...SQUASH, a_gate: 0.7, a_rate: 0 });
    unit.render(1, loud);
    expect(lamps(unit, 'a').open).toBeGreaterThan(0.8);
    expect(lamps(unit, 'a').close).toBe(0);
    const output = lit(lamps(unit, 'a').level);
    unit.set({ a_meter: 1 });
    unit.render(0.5, loud);
    expect(lit(lamps(unit, 'a').level)).toBeGreaterThan(output);
    unit.render(1, silence);
    expect(lamps(unit, 'a').open).toBe(0);
    expect(lamps(unit, 'a').close).toBeGreaterThan(0.8);
    expect(lit(lamps(unit, 'a').level)).toBe(0);
  });

  it('goes dark and silent with Power off, and comes back', async () => {
    const unit = await make(SQUASH);
    unit.render(0.5, chord);
    unit.set({ power: 0 });
    unit.render(8, chord);
    expect(peak(unit.render(0.1, chord)[0])).toBe(0);
    expect(Math.max(...levelsOf(unit))).toBe(0);
    unit.set({ power: 1 });
    unit.render(3, chord);
    expect(peak(unit.render(0.2, chord)[0])).toBeGreaterThan(0.01);
    // A song saved with Power off starts silent
    expect(peak((await make({ power: 0 })).render(0.2, chord)[0])).toBe(0);
  });

  it('knobs say what the panel prints, and go evenly between', () => {
    expect([0, 0.5, 1].map((v) => a3630Text('threshold', v))).toEqual(['-40.0 dB', '-10.0 dB', '+20.0 dB']);
    expect([0, 0.5, 1].map((v) => a3630Text('ratio', v))).toEqual(['1.0:1', '4.0:1', '\u221e:1']);
    expect([0, 0.5, 1].map((v) => a3630Text('attack', v))).toEqual(['0.1 ms', '50 ms', '200 ms']);
    expect([0, 0.5, 1].map((v) => a3630Text('release', v))).toEqual(['50 ms', '500 ms', '3.00 s']);
    expect([0, 0.05, 1].map((v) => a3630Text('gate', v))).toEqual(['Off', 'between Off and -45 dB', '-10.0 dB']);
    expect(a3630Value('output', 0.75)).toBeCloseTo(-0 + (75 / 80) * 10, 5);
  });

  it('gets both channels, the side chain and the lamps through the shared worklet', async () => {
    const { proc, send, posted } = await startWorklet('lemus', 'Lemus', undefined, 'a3630');
    await send({ type: 'setParams', values: A3630_PARAMS.map((p) => ({ ...SQUASH, b_sidechain: 1 })[p.key as string] ?? p.def) });
    let out: Float32Array[] = [];
    const run = (side: number, blocks: number) => {
      for (let b = 0; b < blocks; b++) {
        const tone = (level: number) => Float32Array.from({ length: BLOCK }, (_, i) => sine(1000, level)(b * BLOCK + i));
        out = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
        proc.process([[tone(0.004), tone(0.004)], side ? [tone(side)] : []], [out]);
      }
      const last = posted.filter((p) => p.type === 'levels').at(-1) as unknown as { levels: number[] };
      return [lit(a3630Lamps(last.levels, 'a').reduction), lit(a3630Lamps(last.levels, 'b').reduction)];
    };
    const [a, b] = run(0.5, 400); // a mono key reaches both jacks; only B has a plug
    expect([a, b > 5]).toEqual([0, true]);
    expect(peak(out[0])).toBeGreaterThan(0.003);
    expect(peak(out[1])).toBeLessThan(0.002);
    expect(run(0, 2000)).toEqual([0, 0]); // the key is pulled out of the app's side: silence, not the last block
  });
});
