/**
 * EFFECT-CHAIN-COST, owner 2026-12-29: "Duty Cycle" kept the sound thread busy while it was stopped. Read on the
 * Mac: 45 to 49 % with the master in, 20 % after the master's idle cut (masterIdle.ts), 0 % suspended.
 *
 * The 20 % was the graph still rendering behind the cut. Chrome renders an AnalyserNode without an output by
 * itself, with everything upstream of it: the scope of every channel strip and the meter of the drum group pulled
 * their strips, the instrument chains and the synths. The real engine loads the song here and the nodes are
 * counted with Chrome's own rule (test/audio/chromePullCensus.ts). This counts nodes. It is not a share of the
 * sound thread: that can only be read in Chrome.
 */
import { beforeAll, describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { warmEngineModules, WARM_ENGINE_TIMEOUT_MS } from '@engine/__tests__/offlineEngineRender';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch, audioLoadsSettled, realDelay } from '@/test/audio/realWebAudio';
import { installChromePullCensus, countChromePull, isFed } from '@/test/audio/chromePullCensus';
import type { InstrumentConfig } from '@typedefs/instrument';

beforeAll(warmEngineModules, WARM_ENGINE_TIMEOUT_MS);

describe('Duty Cycle, loaded and silent for a minute', () => {
  it('renders no strip, chain or synth behind the master cut, and has them all back on the next intent', async () => {
    vi.resetModules();
    installRealWebAudio(); resolveWorkletsFromPublic(); servePublicToFetch();
    installChromePullCensus();
    const { decompressProject } = await import('@/lib/projectCompression');
    const song = JSON.parse(decompressProject(new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/devilbox/Duty Cycle.dbx'))).buffer)) as {
      instruments: InstrumentConfig[]; mixer: never; patterns: { channels: { rows: { instrument?: number }[] }[] }[];
    };
    const { useInstrumentStore } = await import('@stores/useInstrumentStore');
    const { useMixerStore } = await import('@stores/useMixerStore');
    const { getToneEngine } = await import('@engine/ToneEngine');
    const idle = await import('@engine/audio/masterIdle');
    const presence = await import('@engine/audio/signalPresence');
    const engine = getToneEngine();
    vi.spyOn(engine as unknown as { isContextActuallyRunning(): boolean }, 'isContextActuallyRunning').mockReturnValue(true);
    vi.spyOn(console, 'error').mockImplementation(() => undefined); // DECtalk and eSpeak need a Worker: not in Node
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);

    // The song as applySong hands it over: instruments, mixer (group, sends, inserts), one note of every
    // instrument on the channel the patterns play it on, so every strip and chain exists.
    useInstrumentStore.setState({ instruments: song.instruments });
    useMixerStore.getState().loadMixerState(song.mixer);
    await engine.preloadInstruments(song.instruments).catch(() => undefined);
    await audioLoadsSettled().catch(() => undefined);
    const channelOf = new Map<number, number>();
    for (const p of song.patterns) p.channels.forEach((c, ci) => c.rows.forEach((r) => { if (r.instrument) channelOf.set(r.instrument, ci); }));
    for (const cfg of song.instruments) {
      try { engine.triggerNote(cfg.id, 'C3', 1, 0, 1, cfg, false, false, channelOf.get(cfg.id) ?? 0); } catch { /* a speech synth without its Worker */ }
    }
    await realDelay(500);
    await audioLoadsSettled().catch(() => undefined);
    engine.releaseAll();

    const inside = engine as unknown as { _nativeContext: BaseAudioContext; channelOutputs: Map<number, { scope: { input: { input: AudioNode } } }> };
    const ctx = inside._nativeContext;
    const scopes = [...inside.channelOutputs.values()].map((o) => o.scope.input.input);
    expect(scopes.length, 'one strip per channel of the song').toBe(16);

    const playing = countChromePull(ctx);
    expect(playing.byDestination, 'the song builds a large graph').toBeGreaterThan(1000);
    expect(scopes.every(isFed), 'every channel scope listens while the master is in').toBe(true);
    // A voice's filter is one plain biquad: before, each of the 16 last voices held four constant sources (64).
    expect(playing.byMaker.filter(([maker]) => maker === 'ConstantSource engine/tone/ChannelRouting.ts'), 'constant sources made by a voice or a strip').toEqual([]);

    // The bypassed pitch shifters of the synth bus and the channel lanes are not rendered (they were: 10 here).
    expect(playing.byMaker.filter(([maker]) => maker.startsWith('Worklet:signalsmith-stretch')), 'bypassed stretchers that Chrome renders').toEqual([]);

    // A minute of silence: the master leaves.
    presence._setSignalWatchedForTest(true);
    presence._setSoundingForTest(false);
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 2 * idle.MASTER_IDLE_MS);
    idle.recheckMasterIdle();
    expect(idle.isMasterPluggedIn()).toBe(false);

    const asleep = countChromePull(ctx);
    // Left: the scopes and meters themselves (a Tone analyser is three nodes) and worklets that only listen.
    // Before the taps followed the master: 1355 nodes, each strip's scope keeping 48 to 197 of them running.
    expect(asleep.sinks.filter((s) => s.keepsRunning > 3), 'a tap that keeps more than itself running').toEqual([]);
    expect(asleep.total, `nodes rendered while asleep (awake: ${playing.total})`).toBeLessThan(120);
    expect(scopes.some(isFed)).toBe(false);

    // The next intent: everything is back before the note starts.
    clock.mockRestore();
    idle.wakeMaster();
    expect(idle.isMasterPluggedIn()).toBe(true);
    expect(scopes.every(isFed), 'every channel scope listens again').toBe(true);
    const awake = countChromePull(ctx);
    expect(awake.byDestination).toBeGreaterThan(1000);
    console.info(`Duty Cycle, nodes Chrome renders: master in ${playing.total}, asleep ${asleep.total}, after the wake ${awake.total}`);
  }, 300_000);
});
