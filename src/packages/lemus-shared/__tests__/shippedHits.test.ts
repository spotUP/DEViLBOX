/** The first strikes in public/lemus/hits: they are what the engine of today renders, a kit plays them at once, and without them it renders. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SHIPPED, renderShipped } from '../../../../tools/render-lemus-hits';
import { HitKit } from '../hits/HitKit';
import type { RenderedHit } from '../hits/plan';
import type { PoolJob } from '../hits/renderPool';
import { SHIPPED_RATES, fileMark, shippedJobs, type ShippedIndex } from '../hits/shipped';

const file = (name: string): ArrayBuffer => new Uint8Array(readFileSync(resolve('public/lemus', name))).buffer;
const serve = (change: (url: string) => Partial<Response> | undefined = () => undefined) => {
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url);
    const data = () => file(url.replace(/^.*lemus\//, ''));
    return { ok: true, status: 200, arrayBuffer: async () => data(), json: async () => JSON.parse(Buffer.from(data()).toString()) as unknown, ...change(url) };
  });
  return asked;
};

/** A kit with a pool that only notes what it is asked for */
const open = async (at: number, { values, rate = 48000, wasm }: { values?: number[]; rate?: number; wasm?: ArrayBuffer } = {}) => {
  vi.resetModules(); // no files left from the test before
  const { HitKit: Kit } = await import('../hits/HitKit') as { HitKit: typeof HitKit };
  const [machine, plan] = SHIPPED[at], jobs: PoolJob[] = [], posted: Array<{ hit: number; layer: number; samples: Float32Array; gains: number[] }> = [];
  const kit = new Kit(`shipped:${Math.random()}`, machine, plan, rate, (job) => { jobs.push(job); });
  const member = { post: (m: object) => { posted.push(m as (typeof posted)[number]); } };
  let ready = false;
  const joined = kit.join(member, { js: '', wasm: wasm ?? file(`${machine.id}.wasm`) }, values ?? machine.params.map((p) => p.def)).then(() => { ready = true; });
  const count = shippedJobs(machine, plan).length;
  await vi.waitFor(() => expect(posted.length + jobs.length).toBeGreaterThanOrEqual(count), { timeout: 20_000 });
  await new Promise((done) => setTimeout(done, 20));
  return { machine, plan, kit, member, jobs, posted, count, joined, isReady: () => ready };
};

beforeEach(() => { vi.stubGlobal('Worker', undefined); vi.spyOn(console, 'warn').mockImplementation(() => undefined); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe.each(SHIPPED.map(([machine], at) => [machine.id, at] as const))('the shipped hits of the %s', (id, at) => {
  it.each(SHIPPED_RATES)('are the strikes this engine renders at these defaults at %i Hz, to 16 bits (else run tools/render-lemus-hits.ts)', async (rate) => {
    const [machine, plan] = SHIPPED[at];
    const index = JSON.parse(Buffer.from(file(`hits/${id}-${rate}.json`)).toString()) as ShippedIndex, sound = file(`hits/${id}-${rate}.flac`);
    const fresh = await renderShipped(machine, plan, rate);
    expect(index).toEqual({ ...fresh.index, sound: fileMark(sound) });
    const { FLACDecoder } = await import('@wasm-audio-decoders/flac');
    const decoder = new FLACDecoder();
    await decoder.ready;
    const { channelData } = await decoder.decodeFile(new Uint8Array(sound));
    expect(channelData[0].length).toBe(fresh.samples.length);
    let far = 0;
    fresh.samples.forEach((v, i) => { far = Math.max(far, Math.abs(v - channelData[0][i])); });
    expect(far * 32768).toBeLessThan(0.01);
  }, 300_000);

  it('hold nothing of a user\'s ROM', async () => {
    const [machine, plan] = SHIPPED[at];
    const fromRoms = plan.hits.filter((hit) => hit.rom !== undefined).map((hit) => JSON.stringify(hit.notes));
    expect(fromRoms.length > 0).toBe(id === 'tr909');
    for (const { notes } of shippedJobs(machine, plan)) expect(fromRoms).not.toContain(JSON.stringify(notes));
  });

  it.each(SHIPPED_RATES)('make a new kit ready at %i Hz without a render; the variants follow from the engine', async (rate) => {
    const asked = serve();
    const k = await open(at, { rate });
    await k.joined;
    expect(asked.map((url) => url.replace(/^.*lemus\//, ''))).toEqual([`hits/${id}-${rate}.json`, `hits/${id}-${rate}.flac`]);
    expect(k.posted).toHaveLength(k.count);
    for (const { hit, samples, gains } of k.posted) {
      expect(samples.reduce((top, v) => Math.max(top, Math.abs(v)), 0), `hit ${hit}`).toBeGreaterThan(1e-3);
      expect(gains).toHaveLength(k.plan.hits[hit].notes.length);
    }
    k.kit.leave(k.member);
  }, 60_000);
});

describe('without the shipped hits every hit is rendered', () => {
  const FIRST = 2; // the TR-606, the smallest
  const rendered = async (k: Awaited<ReturnType<typeof open>>) => {
    expect(k.posted).toHaveLength(0);
    expect(k.jobs).toHaveLength(k.count);
    expect(k.isReady()).toBe(false);
    for (const job of k.jobs.splice(0)) job.done({ samples: new Float32Array(128).fill(0.5), gains: [1], loudness: 1 } satisfies RenderedHit);
    await k.joined;
    expect(k.posted).toHaveLength(k.count);
    k.kit.leave(k.member);
  };

  it('when a file is not there', async () => {
    serve((url) => (url.endsWith('.json') ? { ok: false, status: 404 } : undefined));
    await rendered(await open(FIRST));
    serve((url) => (url.endsWith('.flac') ? { ok: false, status: 404 } : undefined));
    await rendered(await open(FIRST));
  }, 60_000);

  it('when the server gives the app\'s page for a missing file', async () => {
    serve(() => ({ json: async () => JSON.parse('<!doctype html>') as unknown }));
    await rendered(await open(FIRST));
  }, 60_000);

  it('when the sound does not decode, or is the one of an older index', async () => {
    const broken = file('hits/tr606-48000.flac').slice(0, 40_000);
    const index = JSON.parse(Buffer.from(file('hits/tr606-48000.json')).toString()) as ShippedIndex;
    serve((url) => (url.endsWith('.flac') ? { arrayBuffer: async () => broken } : { json: async () => ({ ...index, sound: fileMark(broken) }) }));
    await rendered(await open(FIRST));
    serve((url) => (url.endsWith('.flac') ? { arrayBuffer: async () => file('hits/tr808-48000.flac') } : undefined));
    await rendered(await open(FIRST));
  }, 60_000);

  it('when the engine was built anew, or runs at another rate', async () => {
    serve();
    const wasm = file('tr606.wasm');
    new Uint8Array(wasm)[wasm.byteLength - 1] ^= 1;
    await rendered(await open(FIRST, { wasm }));
    await rendered(await open(FIRST, { rate: 96000 }));
  }, 60_000);

  it('when its controls are moved, and only then', async () => {
    serve();
    const [machine, plan] = SHIPPED[FIRST];
    const spec = plan.hits.findIndex((hit) => hit.notes.length === 1 && hit.controls.length > 0);
    const moved = plan.hits[spec].controls[0];
    const values = machine.params.map((p) => (p.key === moved ? (p.def === p.max ? p.min : p.max) : p.def));
    const k = await open(FIRST, { values });
    const heard = plan.hits.filter((hit) => hit.controls.includes(moved)).length * plan.velocities.length;
    expect(heard).toBeLessThan(k.count);
    // What the shipped strikes cover is there; the pool has the others and the first variants of those
    expect(k.posted).toHaveLength(k.count - heard);
    expect(k.isReady()).toBe(false);
    k.kit.leave(k.member);
  }, 60_000);
});
