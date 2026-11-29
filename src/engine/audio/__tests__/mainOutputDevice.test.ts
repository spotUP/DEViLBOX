import { describe, it, expect, vi, beforeEach } from 'vitest';

const warning = vi.fn();
vi.mock('@stores/useNotificationStore', () => ({ notify: { warning: (m: string) => warning(m) } }));

import { applyMainOutputDevice, setMainOutputDevice, getMainOutputDeviceId } from '../mainOutputDevice';

function fakeContext(present: string[]) {
  const ctx = {
    sinkId: '' as string,
    setSinkId: vi.fn(async (id: string) => {
      if (id !== '' && !present.includes(id)) throw new DOMException('gone', 'NotFoundError');
      ctx.sinkId = id;
    }),
  };
  return ctx;
}

describe('main output device', () => {
  beforeEach(() => { warning.mockClear(); localStorage.clear(); });

  it('routes to the chosen device and persists it', async () => {
    const ctx = fakeContext(['scarlett']);
    await setMainOutputDevice(ctx as unknown as BaseAudioContext, 'scarlett');
    expect(ctx.sinkId).toBe('scarlett');
    expect(getMainOutputDeviceId()).toBe('scarlett');
    expect(warning).not.toHaveBeenCalled();
  });

  it('falls back to the system default with one warning when the device is gone, and keeps the choice', async () => {
    const ctx = fakeContext(['scarlett']);
    await setMainOutputDevice(ctx as unknown as BaseAudioContext, 'scarlett');
    const unplugged = fakeContext([]);
    unplugged.sinkId = 'scarlett';
    await applyMainOutputDevice(unplugged as unknown as BaseAudioContext, 'other');
    await applyMainOutputDevice(unplugged as unknown as BaseAudioContext, 'other');
    expect(unplugged.sinkId).toBe('');
    expect(warning).toHaveBeenCalledTimes(1);
    expect(getMainOutputDeviceId()).toBe('scarlett');
  });

  it('does nothing when setSinkId is unsupported', async () => {
    await expect(applyMainOutputDevice({} as BaseAudioContext, 'scarlett')).resolves.toBeUndefined();
  });
});
