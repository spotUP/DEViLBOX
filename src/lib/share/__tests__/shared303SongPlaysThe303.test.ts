/**
 * Owner: "shared 303 songs only play the drums not the 303" (row SHARE-303-SILENT), Play being the first click on the
 * page. This follows that way: the link is opened while the audio context is still suspended and cannot be resumed,
 * the first click resumes it, Play starts the replayer, and the rows run up to the first 303 note.
 *
 * Real: share container, openShareHash, openSong, applySong, ToneEngine, effect chains, TrackerReplayer, DB303Synth, its
 * worklet and WASM, rendered offline. Stand-ins: the download, and the module player as the row clock (it plays the
 * samples, not the synths; its worklet needs a running context).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch, audioLoadsSettled } from '@/test/audio/realWebAudio';
import { forgetAudioGlobals } from '@/engine/__tests__/forgetAudioGlobals';

const SR = 48000, SECONDS = 0.5; // the first notes: the whole master graph renders in front of it, which is slow

interface Clock { dispatchEnginePosition(row: number, position: number, audioTime?: number, fireHybrid?: boolean): void }
const shared = vi.hoisted(() => ({ container: new Uint8Array(0) as Uint8Array, clock: null as unknown }));
vi.mock('../shareApi', () => ({ downloadShare: async () => shared.container, uploadShare: async () => ({ id: 'x', ownerKey: 'k' }) }));
vi.mock('@engine/libopenmpt/LibopenmptEngine', () => {
  const player = {
    isAvailable: () => true, ready: async () => {}, stop: () => {}, setMuteMask: () => {}, supportsDubSends: () => false,
    startWithCoordinator: async (coordinator: unknown) => { shared.clock = coordinator; return { started: true }; },
  };
  return { LibopenmptEngine: { getInstance: () => new Proxy(player, { get: (t, k) => (k in t ? t[k as keyof typeof t] : k === 'then' ? undefined : () => undefined) }), hasInstance: () => false, MAX_ISOLATION_SLOTS: 16, MAX_DUB_CHANNELS: 32, DUB_OUTPUT_BASE: 17 } };
});
vi.mock('@/lib/song/warmLibopenmptPlayback', () => ({ warmLibopenmptPlayback: async () => {} }));

const real = { AudioContext: globalThis.AudioContext, AudioWorkletNode: globalThis.AudioWorkletNode };
afterEach(() => { Object.assign(globalThis, real); vi.restoreAllMocks(); });

/** An offline context that behaves like the page's before the first click: suspended, and resume() stays pending. */
function pageContext(): { ctx: OfflineAudioContext; click(): void } {
  const ctx = new OfflineAudioContext(2, SR * SECONDS, SR);
  let state = 'suspended';
  const waiting: Array<() => void> = [];
  Object.defineProperty(ctx, 'state', { configurable: true, get: () => state });
  ctx.resume = () => (state === 'running' ? Promise.resolve() : new Promise<void>((resolve) => { waiting.push(resolve); }));
  return { ctx, click: () => { state = 'running'; for (const go of waiting.splice(0)) go(); } };
}

describe('a shared 303 song opened before the first click', () => {
  it.each(['303-Demo.dbx', 'Phuture - Acid Traxx.dbx'])('%s: the 303 is ready at Play, is asked to play, and sounds', async (file) => {
    vi.resetModules();
    forgetAudioGlobals();
    installRealWebAudio(); resolveWorkletsFromPublic(); servePublicToFetch();
    const g = globalThis as unknown as Record<string, unknown>;

    // Every message to a 303 worklet, and whether it had answered 'ready' by then
    const notes: Array<{ time: number; ready: boolean }> = [];
    let ready303 = 0, made303 = 0;
    const RealNode = globalThis.AudioWorkletNode;
    g.AudioWorkletNode = new Proxy(RealNode, {
      construct(target, args) {
        const node = Reflect.construct(target, args) as AudioWorkletNode;
        if (args[1] !== 'db303-processor') return node;
        made303++;
        let ready = false;
        node.port.addEventListener('message', (e: MessageEvent) => { if (e.data?.type === 'ready') { ready = true; ready303++; } });
        const post = node.port.postMessage.bind(node.port);
        node.port.postMessage = (message: { type?: string; time?: number }) => {
          if (message.type === 'noteOn') notes.push({ time: message.time!, ready });
          post(message);
        };
        return node;
      },
    });

    const Tone = await import('tone');
    const { ctx, click } = pageContext();
    Tone.setContext(ctx as unknown as AudioContext);
    g.AudioContext = function () { return ctx; } as unknown;
    (g.window as Record<string, unknown>).AudioContext = g.AudioContext;

    const { packShare } = await import('../shareContainer');
    shared.container = packShare({ name: file, bytes: new Uint8Array(readFileSync(`public/data/songs/devilbox/${file}`)), companions: [] });
    const { openShareHash } = await import('../shareService');
    const { useSharePromptStore } = await import('../sharePromptStore');
    const { getToneEngine } = await import('@engine/ToneEngine');
    const { getTrackerReplayer } = await import('@engine/TrackerReplayer');
    const { useTrackerStore } = await import('@stores/useTrackerStore');
    const { useInstrumentStore } = await import('@stores/useInstrumentStore');

    // ── The link, before any click ──
    expect(await openShareHash('/s/song-orig0001')).toBe(true);
    expect(ctx.state).toBe('suspended');
    expect(useSharePromptStore.getState().name).toBe(file);
    expect(made303).toBeGreaterThan(0);
    expect(ready303, 'every 303 answered before the Play prompt was shown').toBe(made303);

    // ── The click ──
    click();
    await audioLoadsSettled(300, 60_000); // a busy machine needs longer than the 15 s it takes by itself
    const engine = getToneEngine();
    vi.spyOn(engine as unknown as { isContextActuallyRunning(): boolean }, 'isContextActuallyRunning').mockReturnValue(true);
    const { liveTrackerSong } = await import('@/lib/song/liveSong');
    const replayer = getTrackerReplayer();
    replayer.loadSong(liveTrackerSong());
    const before = made303;
    await replayer.play();
    expect(made303, 'Play uses the 303 the link opened').toBe(before);

    // ── The rows, from the position of the first 303 note; the drums stay out, so all that sounds is the 303 ──
    const acid = new Set(useInstrumentStore.getState().instruments.filter((i) => i.synthType === 'TB303').map((i) => i.id));
    const { patterns, patternOrder } = useTrackerStore.getState();
    const position = patternOrder.findIndex((p) => patterns[p].channels.some((c) => c.rows.some((r) => acid.has(r.instrument) && r.note > 0 && r.note < 97)));
    expect(position).toBeGreaterThanOrEqual(0);
    const play = engine.triggerNote.bind(engine);
    vi.spyOn(engine, 'triggerNote').mockImplementation((id, ...rest) => { if (acid.has(id)) play(id, ...rest); });
    for (let row = 0; row < 4; row++) (shared.clock as Clock).dispatchEnginePosition(row, position, 0.1 + row * 0.125, true);

    expect(notes.length).toBeGreaterThan(0);
    expect(notes.every((n) => n.ready), 'no note is sent to a 303 that is not ready').toBe(true);
    const sound = (await ctx.startRendering()).getChannelData(0);
    const from = Math.floor(notes[0].time * SR);
    let peak = 0;
    for (let i = from; i < Math.min(sound.length, from + SR); i++) peak = Math.max(peak, Math.abs(sound[i]));
    expect(peak, 'the 303 reaches the output').toBeGreaterThan(0.01);
    replayer.stop(false);
  }, 600_000);
});
