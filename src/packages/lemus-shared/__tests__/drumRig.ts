/** A lemus drum machine in node: its live engine, its rendered hits as the workers make them, and the worklet that plays them. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startWorklet, ROOT } from '@/engine/__tests__/workletHarness';
import { BLOCK, RATE, lemusRig, type Values } from '@/engine/lemus/__tests__/lemusMachineRig';
import { renderHit, type HitModule, type HitPlan, type RenderedHit } from '../hits/plan';
import type { LemusMachine } from '../machine';

export type Roms = ReadonlyArray<readonly [number, Uint8Array]>;
/** `accent`: a song's accented note; `velocity`: a key's */
export interface Strike { at: number; note: number; accent?: boolean; velocity?: number }
type Wasm = HitModule & { HEAPU8: Uint8Array; _free(at: number): void; _lemus_set_rom(index: number, at: number, size: number): number; _malloc(n: number): number; _lemus_create(rate: number, seed: number): number };

/** `roms`: made up samples by ROM index; nothing of a real unit is in the repository */
export function drumRig(machine: LemusMachine, plan: HitPlan, roms: Roms = [], side: 0 | 1 = 0) {
  const plain = lemusRig(machine, side);
  const live = async (v: Values = {}) => {
    const u = await plain(v);
    setRoms(u.m as unknown as Wasm, roms);
    return u;
  };
  const velocityOf = (s: Strike) => s.velocity ?? plan.song[s.accent ? 1 : 0];
  const values = (v: Values) => machine.params.map((p) => v[p.key] ?? p.def);

  const bench = async () => {
    const js = readFileSync(resolve(ROOT, `public/lemus/${machine.id}.js`), 'utf8');
    const m = await (new Function(`${js}\nreturn createLemus;`)() as (o: object) => Promise<Wasm>)({ wasmBinary: readFileSync(resolve(ROOT, `public/lemus/${machine.id}.wasm`)) });
    m._lemus_create(RATE, 0);
    setRoms(m, roms);
    const l = m._malloc(512), r = m._malloc(512);
    return (hit: number, layer: number, v: Values): RenderedHit => {
      const spec = plan.hits[hit], heard = new Set([...spec.controls, ...(layer > 0 ? plan.accentControls : [])]);
      return renderHit(m, {
        values: machine.params.map((p) => (heard.has(p.key) ? v[p.key] ?? p.def : p.def)),
        notes: spec.notes, velocity: plan.velocities[layer], seconds: spec.seconds, bits: spec.bits, stereo: plan.stereo,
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
    for (const s of line) { until(s.at + 0.1); u.on(s.note, 0, velocityOf(s)); }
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
    for (const [index, data] of roms) await send({ type: 'rom', index, data });
    await send({ type: 'setParams', values: values(v) });
    const run = (seconds: number): Float32Array => {
      const blocks = Math.ceil((seconds * RATE) / BLOCK), out = new Float32Array(blocks * BLOCK);
      for (let b = 0; b < blocks; b++) {
        const pair = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
        proc.process([[]], [pair]);
        out.set(pair[side], b * BLOCK);
      }
      return out;
    };
    return { proc, send, posted, run };
  };

  const playKit = async (line: readonly Strike[], seconds: number, v: Values = {}): Promise<Float32Array> => {
    const w = await kitWorklet(v), render = await bench();
    let generation = 0;
    for (const [hit, spec] of plan.hits.entries()) for (const layer of plan.velocities.keys()) {
      // The layers next to a strike's velocity
      const near = (v: number) => (plan.velocities[layer] >= v ? !(plan.velocities[layer - 1] >= v) : !(plan.velocities[layer + 1] <= v));
      if (!spec.notes.some((n) => line.some((s) => s.note === n && near(velocityOf(s))))) continue;
      generation++;
      for (let k = 0; k < spec.variants; k++) await w.send({ type: 'hit', hit, layer, generation, ...render(hit, layer, v) });
    }
    const parts: Float32Array[] = [];
    let at = 0;
    const until = (t: number) => { if (t - at > 1e-6) { const x = w.run(t - at); parts.push(x); at += x.length / RATE; } };
    until(0.1);
    for (const s of line) { until(s.at + 0.1); await w.send({ type: 'noteOn', note: s.note, velocity: velocityOf(s) }); }
    until(seconds + 0.1);
    return join(parts).slice(Math.round(0.1 * RATE));
  };

  return { live, bench, playLive, playKit, kitWorklet, values };
}

function setRoms(m: Wasm, roms: Roms): void {
  for (const [index, data] of roms) {
    const at = m._malloc(data.length);
    m.HEAPU8.set(data, at);
    if (m._lemus_set_rom(index, at, data.length) !== 0) throw new Error(`ROM ${index}`);
    m._free(at);
  }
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
