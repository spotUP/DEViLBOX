/**
 * A saved song with a MAME chip whose engine did not start played silence and told nobody: MAMEBaseSynth kept the
 * failure to the console. For the chips with a ROM it asked for a ROM upload that cannot help.
 */
import { beforeAll, expect, it, vi } from 'vitest';
import { warmEngineModules, WARM_ENGINE_TIMEOUT_MS } from './offlineEngineRender';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';
import type { InstrumentConfig } from '@typedefs/instrument';

beforeAll(warmEngineModules, WARM_ENGINE_TIMEOUT_MS);

it('names a chip without an engine when its song loads, and asks for no ROM', async () => {
  vi.resetModules();
  installRealWebAudio(); resolveWorkletsFromPublic(); servePublicToFetch();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { getInitialConfig } = await import('@stores/instrument/presetOps');
  const { useInstrumentStore } = await import('@stores/useInstrumentStore');
  const { useNotificationStore } = await import('@stores/useNotificationStore');
  const { useRomDialogStore } = await import('@stores/useRomDialogStore');
  const { getToneEngine } = await import('@engine/ToneEngine');
  const engine = getToneEngine();
  vi.spyOn(engine as unknown as { isContextActuallyRunning(): boolean }, 'isContextActuallyRunning').mockReturnValue(true);
  const messages = new Set<string>();
  useNotificationStore.subscribe((s) => s.notifications.forEach((n) => messages.add(n.message)));

  const instruments = (['MAMEPS1SPU', 'MAMESWP20', 'MAMERolandGP'] as const).map((synthType, i) => (
    { ...getInitialConfig(synthType), id: i + 1, name: `Saved ${synthType}`, synthType, effects: [] }) as InstrumentConfig);
  useInstrumentStore.setState({ instruments });
  await engine.preloadInstruments(instruments);

  const notice = [...messages].find((m) => m.startsWith('Could not start')) ?? '';
  for (const { name } of instruments) expect(notice).toContain(name);
  expect(useRomDialogStore.getState().pendingRomRequest).toBeNull();
  expect(useInstrumentStore.getState().instruments.map((i) => i.synthType)).toEqual(instruments.map((i) => i.synthType));
}, 120_000);
