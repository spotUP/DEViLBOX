/**
 * Renders the first strikes of the slow lemus drum machines at their default settings into public/lemus/hits, so that a new kit
 * plays at once (src/packages/lemus-shared/hits/shipped.ts). Run it after every build of one of these engines, and when a
 * machine's defaults or its hits change: until then the app renders the hits itself.
 *
 *   npx tsx tools/render-lemus-hits.ts [machine ...]
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeFlac } from '../src/lib/export/audioEncoders';
import { TR606, TR606_HITS } from '../src/packages/lemus-tr606/machine';
import { TR808, TR808_HITS } from '../src/packages/lemus-tr808/machine';
import { TR909, TR909_HITS } from '../src/packages/lemus-tr909/machine';
import { renderHit, type HitModule, type HitPlan } from '../src/packages/lemus-shared/hits/plan';
import { SHIPPED_RATES, fileMark, jobMark, shippedJobs, type ShippedIndex } from '../src/packages/lemus-shared/hits/shipped';
import type { LemusMachine } from '../src/packages/lemus-shared/machine';

const PUBLIC = resolve(dirname(fileURLToPath(import.meta.url)), '../public/lemus');
export const SHIPPED: ReadonlyArray<readonly [LemusMachine, HitPlan]> = [[TR808, TR808_HITS], [TR909, TR909_HITS], [TR606, TR606_HITS]];

type Engine = HitModule & { _malloc(n: number): number; _lemus_create(rate: number, seed: number): number };
const bytesOf = (path: string): ArrayBuffer => new Uint8Array(readFileSync(path)).buffer;

/** The index and the samples, as whole numbers of 16 bits over 32767 */
export async function renderShipped(machine: LemusMachine, plan: HitPlan, rate: number): Promise<{ index: Omit<ShippedIndex, 'sound'>; samples: Float32Array }> {
  const wasm = bytesOf(`${PUBLIC}/${machine.id}.wasm`), js = readFileSync(`${PUBLIC}/${machine.id}.js`, 'utf8');
  const m = await (new Function(`${js}\nreturn createLemus;`)() as (o: object) => Promise<Engine>)({ wasmBinary: wasm });
  if (m._lemus_create(rate, 0) !== 0) throw new Error(`${machine.id} does not start`);
  const left = m._malloc(512), right = m._malloc(512);
  let at = 0;
  const jobs = shippedJobs(machine, plan);
  // The app's workers start with the same noise and render this one first: what they add must be another strike
  renderHit(m, jobs[0], rate, left, right);
  const made = jobs.map((job) => {
    const { samples, gains, loudness } = renderHit(m, job, rate, left, right);
    const peak = samples.reduce((top, v) => Math.max(top, Math.abs(v)), 0);
    if (!(peak > 0)) throw new Error(`${machine.id}: a silent strike, notes ${job.notes.join()}`);
    const strike = { job: jobMark(job), at, length: samples.length, scale: peak, gains, loudness };
    at += samples.length;
    return { strike, samples: samples.map((v) => Math.round((v / peak) * 32767) / 32767) };
  });
  const samples = new Float32Array(at);
  for (const { strike, samples: x } of made) samples.set(x, strike.at);
  return { index: { engine: fileMark(wasm), rate, length: at, strikes: made.map((x) => x.strike) }, samples };
}

async function main(ids: string[]): Promise<void> {
  mkdirSync(`${PUBLIC}/hits`, { recursive: true });
  for (const [machine, plan] of SHIPPED) {
    if (ids.length > 0 && !ids.includes(machine.id)) continue;
    for (const rate of SHIPPED_RATES) {
      const { index, samples } = await renderShipped(machine, plan, rate);
      const file = await encodeFlac([samples], rate, 16);
      writeFileSync(`${PUBLIC}/hits/${machine.id}-${rate}.flac`, file);
      writeFileSync(`${PUBLIC}/hits/${machine.id}-${rate}.json`, `${JSON.stringify({ ...index, sound: fileMark(new Uint8Array(file).buffer) } satisfies ShippedIndex)}\n`);
      console.log(`${machine.id} at ${rate} Hz: ${index.strikes.length} strikes, ${(index.length / rate).toFixed(1)} s, ${Math.round(file.length / 1024)} KB`);
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) void main(process.argv.slice(2));
