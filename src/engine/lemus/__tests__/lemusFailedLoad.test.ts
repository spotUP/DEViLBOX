/**
 * A lemus effect whose files do not load stays on its dry path. LemusEffect loads by machine and had no loader the notice could
 * join (effectLoadNotice.ts), so nobody was told: one notice per type, and none for an effect removed meanwhile.
 */
import { beforeAll, expect, it, vi } from 'vitest';
import { installRealWebAudio, resolveWorkletsFromPublic } from '@/test/audio/realWebAudio';
import { LEMUS_EFFECTS } from '../lemusEffects';

let build: (type: string) => Promise<{ dispose(): void }>;
const notices: string[] = [];

beforeAll(async () => {
  installRealWebAudio();
  resolveWorkletsFromPublic();
  globalThis.fetch = window.fetch = () => Promise.reject(new Error('offline (test)'));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const Tone = await import('tone');
  Tone.setContext(new OfflineAudioContext(2, 48000, 48000) as never);
  await import('@engine/registry/effects');
  const { createEffect } = await import('@engine/factories/EffectFactory');
  build = (type) => createEffect({ id: type, category: 'wasm', type, enabled: true, wet: 100, parameters: {} } as never) as never;
  const { notify } = await import('@stores/useNotificationStore');
  vi.spyOn(notify, 'error').mockImplementation((message) => { notices.push(String(message)); return ''; });
}, 120000);

it.each(Object.keys(LEMUS_EFFECTS))('%s', async (type) => {
  notices.length = 0;
  (await build(type)).dispose();
  await new Promise((r) => setTimeout(r, 200));
  expect(notices).toEqual([]);
  await build(type);
  await vi.waitFor(() => expect(notices.length).toBeGreaterThan(0), { timeout: 20000 });
  await build(type);
  await new Promise((r) => setTimeout(r, 200));
  expect(notices).toEqual([expect.stringMatching(/did not load/)]);
}, 60000);
