/** The BBE 362 of lemus as an effect: the shipped wasm against its table, each control, both channels, and the shared worklet. */
import { describe, it, expect } from 'vitest';
import { BBE362_MACHINE_PARAMS as BBE362_PARAMS, BBE362_PRESETS, bbe362Lamps } from '../lemusEffects';
import { startWorklet } from '../../__tests__/workletHarness';
import { BLOCK, RATE, chord, expectSameTable, lemusEffectRig, peak, same, silence, sine, toneDb } from './lemusEffectRig';

const make = lemusEffectRig('LemusBbe362');
type Unit = Awaited<ReturnType<typeof make>>;
const lampsOf = (unit: Unit) => bbe362Lamps(unit.m._lemus_lamps());

describe('BBE 362', () => {
  it('has the table of the shipped wasm', async () => {
    expectSameTable((await make()).m, 'LemusBbe362');
  });

  it.each(BBE362_PARAMS.map((p) => [p.key, p] as const))('%s changes the sound', async (key, p) => {
    const plain = (await make()).render(0.5, chord)[0];
    for (const value of [p.min, p.max]) {
      if (value === p.def) continue;
      const out = (await make({ [key]: value })).render(0.5, chord)[0];
      expect(out.every(Number.isFinite)).toBe(true);
      expect(peak(out.map((v, i) => v - plain[i])), `${key} = ${value}`).toBeGreaterThan(0.005);
    }
  });

  it('lifts the lows with Lo Contour and the highs with Process, and moves no frequency', async () => {
    const levels = async (v: Record<string, number>) => { const x = (await make(v)).render(1.5, chord)[0]; return [toneDb(x, 60), toneDb(x, 6000), toneDb(x, 1030)]; };
    const low = await levels({ lo: 1, process: 1 }), contour = await levels({ lo: 9, process: 1 }), process = await levels({ lo: 1, process: 9 });
    expect(contour[0] - low[0]).toBeGreaterThan(3);
    expect(Math.abs(contour[1] - low[1])).toBeLessThan(1);
    expect(process[1] - low[1]).toBeGreaterThan(3);
    expect(Math.abs(process[0] - low[0])).toBeLessThan(1);
    // Next to the 1 kHz tone there is nothing: the tone did not shift
    expect(process[2]).toBeLessThan(-70);
  });

  it('has presets that differ, keep the level of the dry sound and stay clear of the Clip lamp (owner 2026-12-28: "The new fx has no presets")', async () => {
    const measured = [];
    for (const { name, values } of BBE362_PRESETS) {
      const unit = await make(values);
      const x = unit.render(1.5, chord)[0];
      const { clipA } = lampsOf(unit);
      measured.push({ name, bands: [60, 1000, 6000].map((hz) => toneDb(x, hz)), rms: 10 * Math.log10(x.subarray(RATE).reduce((s, v) => s + v * v, 0) / (x.length - RATE)), clipA });
    }
    const dry = 10 * Math.log10((0.1 ** 2 + 0.05 ** 2 + 0.05 ** 2) / 2);
    if (process.env.BBE_REPORT) console.log(measured.map((m) => `${m.name}: ${m.bands.map((b) => b.toFixed(1)).join(' ')} level ${(m.rms - dry).toFixed(1)}`).join('\n'));
    expect(measured.length).toBeGreaterThanOrEqual(10);
    for (const [i, a] of measured.entries()) {
      expect(Math.abs(a.rms - dry), `${a.name} against the dry level`).toBeLessThan(4);
      expect(a.clipA, `${a.name} lights Clip`).toBe(0);
      for (const b of measured.slice(i + 1)) {
        // The shape counts, not the level: low and high against the middle
        const shape = (m: typeof a) => [m.bands[0] - m.bands[1], m.bands[2] - m.bands[1]];
        expect(Math.max(...shape(a).map((v, k) => Math.abs(v - shape(b)[k]))), `${a.name} / ${b.name}`).toBeGreaterThan(0.8);
      }
    }
  });

  it('passes the signal through unchanged in level with Function out', async () => {
    const x = (await make({ function: 0, lo: 9, process: 9 })).render(1.5, chord)[0];
    expect(toneDb(x, 60)).toBeCloseTo(-20, 0);
    expect(toneDb(x, 1000)).toBeCloseTo(-26, 0);
    expect(toneDb(x, 6000)).toBeCloseTo(-26, 0);
  });

  it('keeps left and right apart, and two units apart', async () => {
    const a = await make(), b = await make();
    const [left, right] = a.render(1, sine(1000, 0.2), silence);
    expect(peak(left)).toBeGreaterThan(0.1);
    expect(peak(right.subarray(RATE / 2))).toBeLessThan(0.001);
    const swapped = b.render(1, silence, sine(1000, 0.2));
    expect(peak(swapped[1])).toBeGreaterThan(0.1);
    expect(peak(swapped[0].subarray(RATE / 2))).toBeLessThan(0.001);
  });

  it('falls silent and dark with Power off, and comes back', async () => {
    const unit = await make();
    unit.render(0.5, chord);
    unit.set({ power: 0 });
    unit.render(2, chord);
    expect(peak(unit.render(0.2, chord)[0])).toBe(0);
    expect(lampsOf(unit)).toEqual({ clipA: 0, clipB: 0, functionIn: false, functionOut: false });
    unit.set({ power: 1 });
    unit.render(1, chord);
    expect(peak(unit.render(0.2, chord)[0])).toBeGreaterThan(0.1);
    // A song saved with Power off starts silent
    expect(peak((await make({ power: 0 })).render(0.2, chord)[0])).toBe(0);
  });

  it('lights Function green or red, and each channel its own Clip lamp', async () => {
    const unit = await make({ process: 9 });
    unit.render(0.5, sine(5000, 0.05));
    expect(lampsOf(unit)).toEqual({ clipA: 0, clipB: 0, functionIn: true, functionOut: false });
    unit.set({ function: 0 });
    unit.render(0.2, silence);
    expect(lampsOf(unit)).toMatchObject({ functionIn: false, functionOut: true });
    unit.set({ function: 1, input: 24 });
    unit.render(0.5, sine(5000, 0.9), silence);
    expect(lampsOf(unit).clipA).toBeGreaterThan(0.5);
    expect(lampsOf(unit).clipB).toBe(0);
  });

  it('wakes from its sleep on silence at the first sample', async () => {
    const rested = await make(), fresh = await make();
    rested.render(4, silence);
    const a = rested.render(0.1, () => 0.2)[0], b = fresh.render(0.1, () => 0.2)[0];
    expect(peak(a.map((v, i) => v - b[i]))).toBeLessThan(0.001);
  });

  it('gets both channels from the shared worklet', async () => {
    const { proc, send, posted } = await startWorklet('lemus', 'Lemus', undefined, 'bbe362');
    await send({ type: 'setParams', values: BBE362_PARAMS.map((p) => p.def) });
    const run = (stereo: boolean) => {
      let out: Float32Array[] = [];
      for (let b = 0; b < 200; b++) {
        const tone = Float32Array.from({ length: BLOCK }, (_, i) => sine(1000, 0.2)(b * BLOCK + i));
        out = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
        proc.process([stereo ? [tone, new Float32Array(BLOCK)] : [tone]], [out]);
      }
      return out;
    };
    const [left, right] = run(true);
    expect(peak(left)).toBeGreaterThan(0.1);
    expect(peak(right)).toBeLessThan(0.01);
    // A mono source feeds both inputs
    const mono = run(false);
    expect(same(mono[0], mono[1])).toBe(false); // each channel has its own hiss
    expect(peak(mono[1])).toBeGreaterThan(0.1);
    const lamps = posted.filter((m) => m.type === 'lamps') as Array<{ lamps?: number }>;
    expect(bbe362Lamps(lamps.at(-1)?.lamps ?? 0).functionIn).toBe(true);
  });
});
