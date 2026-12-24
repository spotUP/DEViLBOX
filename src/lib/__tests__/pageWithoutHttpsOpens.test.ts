/**
 * Opened as http://<network address>, the page has no audioWorklet. The whole app
 * stopped with "Cannot read properties of undefined (reading 'addModule')"; it must
 * open and say in plain words why there is no sound.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const setSecure = (value: boolean) =>
  Object.defineProperty(window, 'isSecureContext', { configurable: true, value });

afterEach(() => {
  Reflect.deleteProperty(window, 'isSecureContext');
  vi.resetModules();
});

describe('a page without https', () => {
  it('does not stop the sound engine from starting', async () => {
    const { installIdleGate } = await import('@engine/audio/idleGate');
    await expect((async () => installIdleGate({} as AudioContext))()).resolves.toBeUndefined();
  });

  it('still gates later modules when the page has worklets', async () => {
    const { installIdleGate } = await import('@engine/audio/idleGate');
    const addModule = vi.fn((_url: string) => Promise.resolve());
    const ctx = { audioWorklet: { addModule } } as unknown as AudioContext;
    await installIdleGate(ctx);
    await ctx.audioWorklet.addModule('later.js');
    expect(addModule.mock.calls.map(([url]) => url)).toEqual([expect.stringContaining('idle-gate.js'), 'later.js']);
  });

  it('says once that sound needs https or localhost, and the notice stays', async () => {
    setSecure(false);
    const { tellSoundNeedsHttps } = await import('../soundNeedsHttps');
    const { useNotificationStore: store } = await import('@stores/useNotificationStore');
    tellSoundNeedsHttps();
    tellSoundNeedsHttps();
    const shown = store.getState().notifications;
    expect(shown).toHaveLength(1);
    expect(shown[0].message).toMatch(/https.*localhost/);
    expect(shown[0].duration).toBe(0);
  });

  it('says nothing on https or localhost', async () => {
    setSecure(true);
    const { tellSoundNeedsHttps } = await import('../soundNeedsHttps');
    const { useNotificationStore: store } = await import('@stores/useNotificationStore');
    tellSoundNeedsHttps();
    expect(store.getState().notifications).toHaveLength(0);
  });
});
