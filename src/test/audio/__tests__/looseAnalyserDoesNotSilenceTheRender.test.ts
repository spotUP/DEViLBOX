/**
 * node-web-audio-api renders silence when an analyser is created after the last connect. Scopes that listen only while
 * read leave their analysers unconnected, so the master effect chain measured -240 dB in tests (2026-12-24).
 */
import { beforeAll, expect, it } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';

beforeAll(() => { installRealWebAudio(); });

it.each([
  ['createAnalyser()', (ctx: OfflineAudioContext) => ctx.createAnalyser()],
  ['new AnalyserNode()', (ctx: OfflineAudioContext) => new AnalyserNode(ctx)],
])('a %s nobody connected leaves the render audible', async (_name, makeAnalyser) => {
  const ctx = new OfflineAudioContext(1, 4800, 48000);
  const osc = ctx.createOscillator();
  osc.connect(ctx.destination);
  osc.start();
  makeAnalyser(ctx);
  const out = (await ctx.startRendering()).getChannelData(0);
  expect(Math.max(...out)).toBeGreaterThan(0.9);
});
