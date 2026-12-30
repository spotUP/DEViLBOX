/**
 * The real engine with a .dbx song loaded as applySong hands it over, every instrument sounding one note, in Node on an
 * offline context that never renders: the graph is real, no sound comes out. For counts of what Chrome would render
 * (chromePullCensus.ts).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { vi } from 'vitest';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { Pattern } from '@typedefs/tracker';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch, audioLoadsSettled, realDelay } from './realWebAudio';
import { installChromePullCensus } from './chromePullCensus';

export interface SoundingSong {
  ctx: BaseAudioContext;
  /** What each channel strip's scope listens with. */
  scopes: AudioNode[];
}

export async function soundEveryInstrumentOf(file: string): Promise<SoundingSong> {
  vi.resetModules();
  installRealWebAudio(); resolveWorkletsFromPublic(); servePublicToFetch();
  installChromePullCensus();
  const { decompressProject } = await import('@/lib/projectCompression');
  const song = JSON.parse(decompressProject(new Uint8Array(readFileSync(join(process.cwd(), file))).buffer)) as {
    instruments: InstrumentConfig[]; mixer: never; patterns: Pattern[];
  };
  const { useInstrumentStore } = await import('@stores/useInstrumentStore');
  const { useMixerStore } = await import('@stores/useMixerStore');
  const { getToneEngine } = await import('@engine/ToneEngine');
  const { instrumentChannelUsage } = await import('@/lib/song/instrumentChannelUsage');
  const engine = getToneEngine();
  vi.spyOn(engine as unknown as { isContextActuallyRunning(): boolean }, 'isContextActuallyRunning').mockReturnValue(true);
  vi.spyOn(console, 'error').mockImplementation(() => undefined); // DECtalk and eSpeak need a Worker: not in Node
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);

  useInstrumentStore.setState({ instruments: song.instruments });
  useMixerStore.getState().loadMixerState(song.mixer);
  // With the channels each instrument plays on, as applySong does. Without them every native synth is built once more,
  // shared by all channels: 350 nodes that no playing song has.
  const usage = instrumentChannelUsage(song.patterns);
  await engine.preloadInstruments(song.instruments, usage).catch(() => undefined);
  await audioLoadsSettled().catch(() => undefined);
  for (const cfg of song.instruments) {
    const channel = [...usage.get(cfg.id) ?? [0]][0];
    try { engine.triggerNote(cfg.id, 'C3', 1, 0, 1, cfg, false, false, channel); } catch { /* a speech synth without its Worker */ }
  }
  await realDelay(500);
  await audioLoadsSettled().catch(() => undefined);
  engine.releaseAll();

  const inside = engine as unknown as { _nativeContext: BaseAudioContext; channelOutputs: Map<number, { scope: { input: { input: AudioNode } } }> };
  return { ctx: inside._nativeContext, scopes: [...inside.channelOutputs.values()].map((o) => o.scope.input.input) };
}
