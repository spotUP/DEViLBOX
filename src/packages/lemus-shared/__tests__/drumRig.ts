/** A lemus drum machine in node: its live engine, its rendered hits as the workers make them, and the worklet that plays them. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startWorklet, ROOT } from '@/engine/__tests__/workletHarness';
import { BLOCK, RATE, lemusRig, type Values } from '@/engine/lemus/__tests__/lemusMachineRig';
import { renderHit, type HitModule, type HitPlan, type RenderedHit } from '../hits/plan';
import type { LemusMachine } from '../machine';

export interface Strike { at: number; note: number; accent?: boolean }
type Wasm = HitModule & { _malloc(n: number): number; _lemus_create(rate: number, seed: number): number };

export function drumRig(machine: LemusMachine, plan: HitPlan) {
  const live = lemusRig(machine);
  const values = (v: Values) => machine.params.map((p) => v[p.key] ?? p.def);

  const bench = async () => {
    const js = readFileSync(resolve(ROOT, `public/lemus/${machine.id}.js`), 'utf8');
    const m = await (new Function(`${js}\nreturn createLemus;`)() as (o: object) => Promise<Wasm>)({ wasmBinary: readFileSync(resolve(ROOT, `public/lemus/${machine.id}.wasm`)) });
    m._lemus_create(RATE, 0);
    const l = m._malloc(512), r = m._malloc(512);
    return (hit: number, accent: boolean, v: Values): RenderedHit => {
      const spec = plan.hits[hit], heard = new Set([...spec.controls, ...(accent ? plan.accentControls : [])]);
      return renderHit(m, {
        values: machine.params.map((p) => (heard.has(p.key) ? v[p.key] ?? p.def : p.def)),
        notes: spec.notes, velocity: plan.velocities[accent ? 1 : 0], seconds: spec.seconds, bits: spec.bits,
      }, RATE, l, r);
    };
  };

  /** The live engine striking `line`; both renders end at `seconds` */
  const playLive = async (line: readonly Strike[], seconds: number, v: Values = {}): Promise<Float32Array> => {
    const u = await live(v);
    const parts: Float32Array[] = [];
    let at = 0;
    const until = (t: number) => { if (t - at > 1e-6) { const x = u.render(t - at); parts.push(x); at += x.length / RATE; } };
    until(0.1);
    for (const s of line) { until(s.at + 0.1); u.on(s.note, 0, plan.velocities[s.accent ? 1 : 0]); }
    until(seconds + 0.1);
    return join(parts).slice(Math.round(0.1 * RATE));
  };

  /** The worklet with the kit striking the same line */
  const kitWorklet = async (v: Values = {}) => {
    const { proc, send, posted } = await startWorklet('lemus', 'Lemus', undefined, machine.id);
    await send({
      type: 'init', machine: machine.id, sampleRate: RATE, kit: { id: `test-${Math.random()}`, plan },
      wasmBinary: readFileSync(resolve(ROOT, `public/lemus/${machine.id}.wasm`)), jsCode: readFileSync(resolve(ROOT, `public/lemus/${machine.id}.js`), 'utf8'),
    });
    for (let i = 0; i < 200 && posted.filter((p) => p.type === 'ready').length < 2; i++) await new Promise((done) => setTimeout(done, 10));
    await send({ type: 'setParams', values: values(v) });
    const run = (seconds: number): Float32Array => {
      const blocks = Math.ceil((seconds * RATE) / BLOCK), out = new Float32Array(blocks * BLOCK);
      for (let b = 0; b < blocks; b++) {
        const pair = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
        proc.process([[]], [pair]);
        out.set(pair[0], b * BLOCK);
      }
      return out;
    };
    return { proc, send, posted, run };
  };

  const playKit = async (line: readonly Strike[], seconds: number, v: Values = {}): Promise<Float32Array> => {
    const w = await kitWorklet(v), render = await bench();
    let generation = 0;
    for (const [hit, spec] of plan.hits.entries()) for (const accent of [false, true]) {
      if (!spec.notes.some((n) => line.some((s) => s.note === n && !!s.accent === accent))) continue;
      generation++;
      for (let k = 0; k < spec.variants; k++) await w.send({ type: 'hit', hit, accent, generation, ...render(hit, accent, v) });
    }
    const parts: Float32Array[] = [];
    let at = 0;
    const until = (t: number) => { if (t - at > 1e-6) { const x = w.run(t - at); parts.push(x); at += x.length / RATE; } };
    until(0.1);
    for (const s of line) { until(s.at + 0.1); await w.send({ type: 'noteOn', note: s.note, velocity: plan.velocities[s.accent ? 1 : 0] }); }
    until(seconds + 0.1);
    return join(parts).slice(Math.round(0.1 * RATE));
  };

  return { live, bench, playLive, playKit, kitWorklet, values };
}

function join(parts: readonly Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** What is left of `a` when `b` is taken out, dB under `a`; the best of a shift of up to `shift` samples */
export function residualDb(a: Float32Array, b: Float32Array, shift = 2): number {
  const n = Math.min(a.length, b.length) - shift;
  let all = 0, best = Infinity;
  for (let i = shift; i < n; i++) all += a[i] * a[i];
  for (let s = -shift; s <= shift; s++) {
    let left = 0;
    for (let i = shift; i < n; i++) left += (a[i] - b[i + s]) ** 2;
    best = Math.min(best, left);
  }
  return 10 * Math.log10(best / all + 1e-20);
}

/** The energy over the time of a sound, dB per 20 ms */
export function envelopeDb(x: Float32Array): number[] {
  const n = Math.round(0.02 * RATE), out: number[] = [];
  for (let at = 0; at + n <= x.length; at += n) {
    let e = 0;
    for (let i = at; i < at + n; i++) e += x[i] * x[i];
    out.push(10 * Math.log10(e / n + 1e-12));
  }
  return out;
}
