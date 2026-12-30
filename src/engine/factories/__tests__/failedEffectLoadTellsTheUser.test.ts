/**
 * An effect whose engine file did not load stayed in the chain on its dry path, and only the console knew.
 * Every registry effect that loads a file is built here with every load failing: one notice per effect type,
 * none for an effect that was removed while it loaded, none when the load (or its second try) works.
 */
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch, audioLoadsSettled, realDelay } from '@/test/audio/realWebAudio';
import { loadsHaveEnded } from '@/test/audio/loadsHaveEnded';
import type { EffectConfig } from '@typedefs/instrument';

/** How many of the next worklet loads fail; Infinity also fails every fetch. */
let failing = 0;
let attempts = 0;
let Tone: typeof import('tone');
let registry: typeof import('@engine/registry/EffectRegistry').EffectRegistry;
let factory: typeof import('../EffectFactory');
let notices: () => string[];
let clearNotices: () => void;

/** Loads that are still on their way to failing. */
let falling = 0;
const fail = async (what: string): Promise<never> => {
  falling++;
  await realDelay(2);
  falling--;
  throw new Error(`${what} did not load (test)`);
};
/** Every load has failed and whoever heard of it has spoken. */
const allFailed = () => loadsHaveEnded(() => (falling ? `falling ${attempts} ${performance.now()}` : `${attempts} ${notices().length}`));

function configOf(type: string): EffectConfig {
  return {
    id: `fx-${type}`, category: 'tonejs', type, enabled: true, wet: 100,
    parameters: { ...registry.get(type)?.getDefaultParameters() },
    ...(type === 'Neural' ? { neuralModelIndex: 0 } : {}),
  } as EffectConfig;
}

beforeAll(async () => {
  installRealWebAudio();
  resolveWorkletsFromPublic();
  servePublicToFetch();
  const worklet = (globalThis as unknown as { AudioWorklet: { prototype: { addModule(url: string): Promise<void> } } }).AudioWorklet.prototype;
  const addModule = worklet.addModule;
  worklet.addModule = function (this: unknown, url: string) {
    attempts++;
    if (failing > 0) { failing--; return fail(url); }
    return addModule.call(this as typeof worklet, url);
  };
  const realFetch = globalThis.fetch;
  const patched = ((input: RequestInfo | URL, init?: RequestInit) => {
    attempts++;
    return failing === Infinity ? fail(String(input)) : realFetch(input, init);
  }) as typeof fetch;
  globalThis.fetch = patched;
  window.fetch = patched;
  for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {});

  Tone = await import('tone');
  await import('@engine/registry/effects');
  registry = (await import('@engine/registry/EffectRegistry')).EffectRegistry;
  factory = await import('../EffectFactory');
  const { useNotificationStore } = await import('@stores/useNotificationStore');
  // Notices go away by themselves, so every one is recorded as it is added.
  const seen: string[] = [];
  const known = new Set<string>();
  useNotificationStore.subscribe((state) => {
    for (const n of state.notifications) if (!known.has(n.id)) { known.add(n.id); seen.push(n.message); }
  });
  notices = () => [...seen];
  clearNotices = () => { seen.length = 0; };
}, 120_000);

beforeEach(() => {
  failing = 0;
  clearNotices();
  // A native context, as in the app; Tone.OfflineContext has no audioWorklet on a page that is not https.
  Tone.setContext(new OfflineAudioContext(2, 48000, 48000) as never);
});

describe('an effect whose engine did not load tells the user', () => {
  it('says nothing when the load works, also on the second try', async () => {
    await factory.createEffect(configOf('ShimmerReverb'));
    await audioLoadsSettled();
    failing = 1;
    attempts = 0;
    await factory.createEffect(configOf('TapeDelay'));
    await audioLoadsSettled();
    expect(attempts).toBeGreaterThan(1);
    expect(failing).toBe(0);
    expect(notices()).toEqual([]);
  }, 60_000);

  it('every registry effect that loads a file: one notice per type, none for one removed while it loaded', async () => {
    failing = Infinity;
    // The browser's own ConvolverNode plays the same sound when the lighter kernel does not load: nothing to tell.
    const sameSound = new Set(['Reverb', 'JCReverb', 'SpaceEcho']);
    const wrong: string[] = [];
    let covered = 0;
    const { BUZZ_EFFECT_IDS } = await import('@engine/registry/effects/buzzmachine');
    // Buzz machines report through the synth error dialog. Tone's BitCrusher worklet is a blob inside the app, not a file.
    const skipped = new Set([...BUZZ_EFFECT_IDS, 'BitCrusher']);
    for (const type of registry.getAllIds().filter((id) => !skipped.has(id))) {
      const descriptor = await registry.ensure(type);
      const wam = descriptor?.category === 'wam';
      clearNotices();
      attempts = 0;
      if (!wam) { // a WAM plugin has finished loading before the host gets it
        await factory.createEffect(configOf(type)).then((node) => (node as { dispose(): void }).dispose(), () => {});
        await allFailed();
        if (notices().length) wrong.push(`${type}: a notice although it was removed`);
      }
      for (let i = 0; i < 2; i++) await factory.createEffectChain([configOf(type)]).catch(() => {});
      await allFailed();
      const loads = wam || (attempts > 0 && !sameSound.has(type));
      if (loads) await vi.waitFor(() => expect(notices().length).toBeGreaterThan(0), { timeout: 5000 }).catch(() => {});
      await allFailed(); // one too many would come now
      if (loads) covered++;
      const own = notices().filter((m) => m.startsWith(`${descriptor?.name} did not load`));
      if (own.length !== (loads ? 1 : 0) || notices().length !== own.length) {
        wrong.push(`${type}: ${loads ? 'should tell' : 'nothing to tell'}, notices ${JSON.stringify(notices())}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(covered).toBeGreaterThan(90);
  }, 300_000);
});

describe('a failed load is tried again', () => {
  it('effect code that did not load is loaded again when the effect is added again', async () => {
    let calls = 0;
    registry.registerLazy(['TestLazy'], async () => {
      if (++calls === 1) throw new Error('chunk did not load (test)');
    });
    await expect(registry.ensure('TestLazy')).rejects.toThrow('chunk');
    await registry.ensure('TestLazy').catch(() => {});
    expect(calls).toBe(2);
  });

  it('the nuade module is fetched again after a failed fetch', async () => {
    vi.resetModules(); // the test setup has put the disk loader in the shared copy
    const { nuadeProbe } = await import('@engine/nuade/nuadeProbe');
    failing = Infinity;
    await expect(nuadeProbe()('x', new Uint8Array(4), 'song.x')).rejects.toThrow('did not load');
    attempts = 0;
    await expect(nuadeProbe()('x', new Uint8Array(4), 'song.x')).rejects.toThrow('did not load');
    expect(attempts).toBe(2);
  });
});
