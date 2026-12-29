/**
 * Owner, 2026-12-29: "nothing happens when i click play now". The headphones were removed, the system's
 * output hung, and AudioContext.resume() never settled: Play waited on it for ever and said nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ ctx: null as unknown as { resume(): Promise<void> } }));
vi.mock('tone', async (orig) => ({
  ...(await orig<object>()),
  start: () => h.ctx.resume(),
  getContext: () => ({ state: 'suspended', rawContext: h.ctx, resume: () => h.ctx.resume() }),
}));

import { useTransportStore } from '@stores/useTransportStore';
import { useNotificationStore } from '@stores/useNotificationStore';
import { followMainOutput, getMainOutputDeviceId } from '../mainOutputDevice';
import { ToneEngine } from '../../ToneEngine';

class FakeContext extends EventTarget {
  state = 'suspended';
  sinkId = '';
  /** What resume() does: a hung system output never settles it. */
  works = false;
  resume = vi.fn((): Promise<void> => {
    if (!this.works) return new Promise(() => {});
    this.setState('running');
    return Promise.resolve();
  });
  setSinkId = vi.fn(async (id: string) => { this.sinkId = id; });
  setState(state: string): void { this.state = state; this.dispatchEvent(new Event('statechange')); }
}

let ctx: FakeContext;
let present: string[];
let mediaDevices: EventTarget;
const notices = () => useNotificationStore.getState().notifications.map((n) => n.message);
const added = vi.fn();
useNotificationStore.subscribe((now, before) => { if (now.notifications.length > before.notifications.length) added(); });
const settle = () => vi.advanceTimersByTimeAsync(0);
const changeDevices = async (ids: string[]) => {
  present = ids;
  mediaDevices.dispatchEvent(new Event('devicechange'));
  await settle();
};

beforeEach(async () => {
  vi.useFakeTimers();
  localStorage.clear();
  present = ['default', 'headphones'];
  mediaDevices = Object.assign(new EventTarget(), {
    enumerateDevices: async () => present.map((deviceId) => ({ kind: 'audiooutput', deviceId })),
  });
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: mediaDevices });
  ctx = new FakeContext();
  h.ctx = ctx;
  useNotificationStore.getState().clearAll();
  added.mockClear();
  followMainOutput(ctx as unknown as AudioContext);
  await settle();
});
afterEach(() => {
  ctx.setState('running'); // clears the fault the module remembers
  useTransportStore.getState().stop();
  vi.useRealTimers();
});

describe('Play without a sound output', () => {
  it.each(['play', 'togglePlayPause'] as const)('%s gives up, stays stopped and says so once', async (press) => {
    let settled = false;
    void useTransportStore.getState()[press]().then(() => { settled = true; });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(settled).toBe(true);
    expect(useTransportStore.getState().isPlaying).toBe(false);
    expect(notices()).toEqual([expect.stringContaining('press Play again')]);
    expect(added).toHaveBeenCalledTimes(1);
  });

  it('the engine start of a Play press gives up, so the song cannot start later by itself', async () => {
    const outcome = vi.fn();
    void ToneEngine.prototype.init.call({ _nativeContext: ctx } as never, { forPlay: true }).then(() => outcome('started'), () => outcome('gave up'));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(outcome).toHaveBeenCalledWith('gave up');
    expect(added).toHaveBeenCalledTimes(1);
  });

  it('starts at once and without a notice when the output works', async () => {
    ctx.works = true;
    void useTransportStore.getState().play();
    await settle();
    expect(useTransportStore.getState().isPlaying).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(notices()).toEqual([]);
  });

  it('does not count the time before the first user gesture', async () => {
    const activation = { hasBeenActive: false };
    Object.defineProperty(navigator, 'userActivation', { configurable: true, value: activation });
    try {
      void useTransportStore.getState().play();
      await vi.advanceTimersByTimeAsync(20_000);
      expect(notices()).toEqual([]);
      activation.hasBeenActive = true;
      await vi.advanceTimersByTimeAsync(7_000);
      expect(notices()).toHaveLength(1);
    } finally {
      Reflect.deleteProperty(navigator, 'userActivation');
    }
  });
});

describe('the sound output fails while the song plays', () => {
  beforeEach(async () => {
    ctx.works = true;
    await useTransportStore.getState().play();
    ctx.works = false;
  });
  const fail = () => { ctx.setState('suspended'); ctx.dispatchEvent(new Event('error')); };

  it('stops the transport and says so once, however many errors follow', async () => {
    fail();
    await vi.advanceTimersByTimeAsync(4_000);
    ctx.dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(4_000);
    expect(useTransportStore.getState().isPlaying).toBe(false);
    expect(notices()).toEqual([expect.stringContaining('reload the page')]);
    expect(added).toHaveBeenCalledTimes(1);
  });

  it('says that only a reload helps when the context is closed', async () => {
    ctx.setState('closed');
    await settle();
    expect(notices()).toEqual([expect.stringContaining('cannot start again on this page')]);
  });

  it('goes on without a notice when the output comes back', async () => {
    fail();
    ctx.works = true;
    await changeDevices(present);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(ctx.state).toBe('running');
    expect(useTransportStore.getState().isPlaying).toBe(true);
    expect(notices()).toEqual([]);
  });
});

describe('the chosen output device goes and comes back', () => {
  beforeEach(async () => {
    localStorage.setItem('devilbox-main-output-device-v1', 'headphones');
    ctx.sinkId = 'headphones';
    ctx.setState('running');
  });

  it('falls back to the system default, keeps the choice, and restores the device', async () => {
    await changeDevices(['default']);
    expect(ctx.sinkId).toBe('');
    expect(getMainOutputDeviceId()).toBe('headphones');
    await changeDevices(['default', 'headphones']);
    expect(ctx.sinkId).toBe('headphones');
    expect(added).toHaveBeenCalledTimes(1);
  });
});
