/**
 * The latencies the mixer compensates for, measured: an impulse in, and the
 * first sample that comes out. Tone effects render offline; the limiters run
 * their shipped WASM directly, because an offline worklet is not ready in time.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { EffectConfig } from '@typedefs/instrument';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch, audioLoadsSettled } from '@/test/audio/realWebAudio';
import { ZERO_LATENCY_EFFECTS, chainLatency, effectLatencySec } from '../effectLatency';

const SR = 48000;
const AT = 9600;
let Tone: typeof import('tone');
let createEffect: typeof import('@/engine/factories/EffectFactory').createEffect;
let connectAudio: typeof import('@/engine/tone/connectAudio').connectAudio;

beforeAll(async () => {
  installRealWebAudio();
  resolveWorkletsFromPublic();
  servePublicToFetch();
  Tone = await import('tone');
  await import('@/engine/registry/effects');
  ({ createEffect } = await import('@/engine/factories/EffectFactory'));
  ({ connectAudio } = await import('@/engine/tone/connectAudio'));
}, 60000);

const config = (type: string, wet: number, parameters: Record<string, number> = {}): EffectConfig =>
  ({ id: type, category: 'tonejs', type, enabled: true, wet, parameters }) as EffectConfig;

/** Samples between an impulse going in and the first sound coming out. */
async function measured(fx: EffectConfig): Promise<number> {
  const before = Tone.getContext();
  const offline = new OfflineAudioContext(2, SR, SR);
  Tone.setContext(new Tone.Context(offline as unknown as AudioContext));
  try {
    const node = await createEffect(fx) as import('tone').ToneAudioNode;
    const buffer = offline.createBuffer(1, SR, SR);
    buffer.getChannelData(0)[AT] = 0.5;
    const source = offline.createBufferSource();
    source.buffer = buffer;
    connectAudio(source, node);
    connectAudio(node, offline.destination);
    await audioLoadsSettled();
    source.start(0);
    const out = (await offline.startRendering()).getChannelData(0);
    const first = out.findIndex((v) => Math.abs(v) > 1e-3);
    return first - AT;
  } finally {
    Tone.setContext(before);
  }
}

interface LimiterWasm { [fn: `_${string}`]: (...args: number[]) => number }

/** The same for a limiter's shipped WASM, run in blocks as its worklet runs it. */
async function measuredWasm(dir: string, name: string, prefix: string, lookahead?: number): Promise<number> {
  const root = resolve('public', dir);
  const js = readFileSync(join(root, `${name}.js`), 'utf8').replace(/if\s*\(typeof exports\s*===\s*"object".*$/s, '');
  const create = new Function('require', '__filename', '__dirname', `${js};return create${name};`)(
    createRequire(import.meta.url), join(root, `${name}.js`), root,
  ) as (options: object) => Promise<LimiterWasm>;
  // The module does not export its memory: take it from the instance, as the worklet does.
  let memory: WebAssembly.Memory | undefined;
  const M = await create({
    instantiateWasm(imports: WebAssembly.Imports, done: (i: WebAssembly.Instance) => void) {
      void WebAssembly.instantiate(readFileSync(join(root, `${name}.wasm`)), imports).then(({ instance }) => {
        memory = Object.values(instance.exports).find((v) => v instanceof WebAssembly.Memory) as WebAssembly.Memory;
        done(instance);
      });
      return {};
    },
  });
  const h = M[`_${prefix}_create`](SR);
  if (lookahead !== undefined) M[`_${prefix}_set_lookahead`](h, lookahead);
  const [inL, inR, outL, outR] = [0, 0, 0, 0].map(() => M._malloc(512));
  const at = (ptr: number) => new Float32Array(memory!.buffer, ptr, 128);
  for (let block = 0; block < 60; block++) {
    for (const ptr of [inL, inR]) { at(ptr).fill(0); if (block === 0) at(ptr)[0] = 0.5; }
    M[`_${prefix}_process`](h, inL, inR, outL, outR, 128);
    const first = at(outL).findIndex((v) => Math.abs(v) > 1e-3);
    if (first >= 0) return block * 128 + first;
  }
  return -1;
}

describe('listed effect latencies are the measured ones', () => {
  // Half wet: the direct sound of a modulation or echo effect is its dry share.
  it.each(ZERO_LATENCY_EFFECTS.map((t) => [t]))('%s is on time', async (type) => {
    expect(await measured(config(type, 50))).toBe(0);
  }, 30000);

  it.each([0, 5, 12, 100])('Limiter with %i ms lookahead', async (lookahead) => {
    expect(await measuredWasm('limiter', 'Limiter', 'limiter', lookahead))
      .toBe(Math.round(effectLatencySec(config('Limiter', 100, { lookahead }), SR)! * SR));
  });

  it('MultibandLimiter', async () => {
    expect(await measuredWasm('multiband-limiter', 'MultibandLimiter', 'multiband_limiter'))
      .toBe(Math.round(effectLatencySec(config('MultibandLimiter', 100), SR)! * SR));
  });

  it('an effect nobody measured is unknown, not zero', () => {
    expect(chainLatency([config('MVerb', 100)], SR)).toEqual({ seconds: 0, unknown: true });
  });
});
