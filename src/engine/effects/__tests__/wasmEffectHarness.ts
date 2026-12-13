/**
 * Runs a WASM effect (public/<dir>/<Stem>.js + .wasm) headless: create an
 * instance, set parameters through its C setters, process a buffer, and read
 * each frequency's gain with a Goertzel filter.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT } from '@engine/__tests__/workletHarness';

type Mod = Record<string, (...a: number[]) => number>;

export async function loadWasmEffect(dir: string, stem: string): Promise<{ m: Mod; heap: () => Float32Array }> {
  const js = readFileSync(resolve(ROOT, `public/${dir}/${stem}.js`), 'utf8');
  const factoryName = js.match(/var (create\w+)\s*=/)![1];
  const factory = new Function(`${js}\nreturn ${factoryName};`)() as (o: object) => Promise<Mod>;
  let memory: WebAssembly.Memory | null = null;
  const instantiate = WebAssembly.instantiate;
  const capture = async (source: BufferSource, imports?: WebAssembly.Imports) => {
    const r = await instantiate(source, imports);
    memory = Object.values(r.instance.exports).find((v) => v instanceof WebAssembly.Memory) as WebAssembly.Memory;
    return r;
  };
  WebAssembly.instantiate = capture as unknown as typeof instantiate;
  const versions = Object.getOwnPropertyDescriptor(process, 'versions')!;
  Object.defineProperty(process, 'versions', { value: {}, configurable: true });
  try {
    const m = await factory({ wasmBinary: readFileSync(resolve(ROOT, `public/${dir}/${stem}.wasm`)) });
    return { m, heap: () => new Float32Array(memory!.buffer) };
  } finally {
    WebAssembly.instantiate = instantiate;
    Object.defineProperty(process, 'versions', versions);
  }
}

export function goertzel(y: Float32Array, f: number, sr = 48000): number {
  const c = 2 * Math.cos(2 * Math.PI * f / sr);
  let s1 = 0, s2 = 0;
  for (const v of y) { const s0 = v + c * s1 - s2; s2 = s1; s1 = s0; }
  return Math.sqrt(s1 * s1 + s2 * s2 - c * s1 * s2) * 2 / y.length;
}

/**
 * Gain in dB at each frequency for a multitone (all `freqs` at amplitude
 * `amp`) through effect `prefix` with `params` set via `_<prefix>_set_<key>`.
 */
export async function multitoneGainDb(
  dir: string, stem: string, prefix: string, params: Record<string, number>, freqs: number[], amp = 0.05,
): Promise<number[]> {
  const { m, heap } = await loadWasmEffect(dir, stem);
  const h = m[`_${prefix}_create`](48000);
  for (const [k, v] of Object.entries(params)) {
    const setter = m[`_${prefix}_set_${k}`];
    if (!setter) throw new Error(`${stem}: no setter for ${k}`);
    setter(h, v);
  }
  const n = 96000, bytes = n * 4;
  const iL = m._malloc(bytes), iR = m._malloc(bytes), oL = m._malloc(bytes), oR = m._malloc(bytes);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) { let v = 0; for (const f of freqs) v += amp * Math.sin(2 * Math.PI * f * i / 48000 + f); x[i] = v; }
  heap().set(x, iL >> 2); heap().set(x, iR >> 2);
  for (let off = 0; off < n; off += 128) m[`_${prefix}_process`](h, iL + off * 4, iR + off * 4, oL + off * 4, oR + off * 4, 128);
  const y = heap().slice((oL >> 2) + n / 2, (oL >> 2) + n);
  return freqs.map((f) => 20 * Math.log10(goertzel(y, f) / amp));
}

/**
 * Deterministic noise source: 'white', or 'pink' (Paul Kellet's filter, equal
 * energy per octave - closer to music), high-passed at 20 Hz (24 dB/oct).
 * Kellet's filter keeps rising below 20 Hz, and a reverb's combs have their
 * largest gain there (all in phase at DC): unfiltered, the sub-audio part
 * decided the reading, and the Dragonfly reverbs calibrated on it came out
 * 13-17 dB quiet on music (2026-09-29).
 */
export function noiseSource(color: 'white' | 'pink', seed0: number): () => number {
  let seed = seed0;
  // Math.imul: a plain product passes 2^53, loses its low bits and falls into a 419-sample cycle (a 115 Hz buzz, not noise).
  const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed / 2 ** 32) * 2 - 1; };
  if (color === 'white') return rnd;
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  const pink = () => {
    const w = rnd();
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
    const out = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
    b6 = w * 0.115926;
    return out * 0.11;
  };
  // Two Butterworth high-pass biquads at 20 Hz (48 kHz).
  const k = Math.tan(Math.PI * 20 / 48000), q = Math.SQRT1_2, nrm = 1 / (1 + k / q + k * k);
  const a1 = 2 * (k * k - 1) * nrm, a2 = (1 - k / q + k * k) * nrm;
  const stages = [[0, 0, 0, 0], [0, 0, 0, 0]];
  return () => {
    let x = pink();
    for (const st of stages) {
      const y = nrm * (x - 2 * st[0] + st[1]) - a1 * st[2] - a2 * st[3];
      st[1] = st[0]; st[0] = x; st[3] = st[2]; st[2] = y; x = y;
    }
    return x;
  };
}

/**
 * Broadband gain in dB: stereo white noise (rms `amp`; `centre` = the same
 * noise on both channels, as a mix's centre) through effect
 * `prefix`, output RMS over the second half vs input RMS. The level test for
 * reverbs and delays, where a steady tone lands on resonances.
 */
export async function noiseGainDb(
  dir: string, stem: string, prefix: string, params: Record<string, number>, seconds = 3, amp = 0.1,
  color: 'white' | 'pink' = 'white', centre = false,
): Promise<number> {
  const { m, heap } = await loadWasmEffect(dir, stem);
  const h = m[`_${prefix}_create`](48000);
  for (const [k, v] of Object.entries(params)) {
    const setter = m[`_${prefix}_set_${k}`];
    if (!setter) throw new Error(`${stem}: no setter for ${k}`);
    setter(h, v);
  }
  const n = 48000 * seconds, block = 128, bytes = block * 4;
  const iL = m._malloc(bytes), iR = m._malloc(bytes), oL = m._malloc(bytes), oR = m._malloc(bytes);
  let inSq = 0, outSq = 0, count = 0;
  const nl = noiseSource(color, 12345), nr = noiseSource(color, 67890);
  const scale = color === 'white' ? amp * Math.sqrt(3) : amp * 4;
  for (let off = 0; off < n; off += block) {
    const L = new Float32Array(block), R = new Float32Array(block);
    for (let i = 0; i < block; i++) { L[i] = nl() * scale; R[i] = centre ? L[i] : nr() * scale; }
    heap().set(L, iL >> 2); heap().set(R, iR >> 2);
    m[`_${prefix}_process`](h, iL, iR, oL, oR, block);
    if (off >= n / 2) {
      const yl = heap().subarray(oL >> 2, (oL >> 2) + block), yr = heap().subarray(oR >> 2, (oR >> 2) + block);
      for (let i = 0; i < block; i++) { inSq += L[i] * L[i] + R[i] * R[i]; outSq += yl[i] * yl[i] + yr[i] * yr[i]; count += 2; }
    }
  }
  return 10 * Math.log10(outSq / inSq);
}

/**
 * noiseGainDb for an embind-class effect (new Module[className](),
 * initialize(sr), setParameter(id, v), process(inL, inR, outL, outR, n)).
 */
export async function noiseGainDbClass(
  dir: string, stem: string, className: string, params: Record<number, number>, seconds = 3, amp = 0.1,
  color: 'white' | 'pink' = 'white', centre = false,
): Promise<number> {
  const { m, heap } = await loadWasmEffect(dir, stem);
  const Cls = (m as unknown as Record<string, new () => {
    initialize(sr: number): void; setParameter(id: number, v: number): void;
    process(a: number, b: number, c: number, d: number, n: number): void;
  }>)[className];
  const fx = new Cls();
  fx.initialize(48000);
  for (const [id, v] of Object.entries(params)) fx.setParameter(Number(id), v);
  const n = 48000 * seconds, block = 128, bytes = block * 4;
  const iL = m._malloc(bytes), iR = m._malloc(bytes), oL = m._malloc(bytes), oR = m._malloc(bytes);
  let inSq = 0, outSq = 0;
  const nl = noiseSource(color, 12345), nr = noiseSource(color, 67890);
  const scale = color === 'white' ? amp * Math.sqrt(3) : amp * 4;
  for (let off = 0; off < n; off += block) {
    const L = new Float32Array(block), R = new Float32Array(block);
    for (let i = 0; i < block; i++) { L[i] = nl() * scale; R[i] = centre ? L[i] : nr() * scale; }
    heap().set(L, iL >> 2); heap().set(R, iR >> 2);
    fx.process(iL, iR, oL, oR, block);
    if (off >= n / 2) {
      const yl = heap().subarray(oL >> 2, (oL >> 2) + block), yr = heap().subarray(oR >> 2, (oR >> 2) + block);
      for (let i = 0; i < block; i++) { inSq += L[i] * L[i] + R[i] * R[i]; outSq += yl[i] * yl[i] + yr[i] * yr[i]; }
    }
  }
  return 10 * Math.log10(outSq / inSq);
}
