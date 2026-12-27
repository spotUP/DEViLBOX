import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createIdleUnplug, masterActionIsIntent, MASTER_IDLE_MS, installMasterIdleUnplug, followMasterPlug, wakeMaster } from '../masterIdle';
import { _setSignalWatchedForTest, _setSoundingForTest } from '../signalPresence';

function rig(opts: { watched?: boolean; busy?: boolean } = {}) {
  const state = { sounding: false, watched: opts.watched ?? true, busy: opts.busy ?? false };
  const subs = new Set<() => void>();
  const calls: string[] = [];
  const idle = createIdleUnplug({
    plug: () => calls.push('plug'),
    unplug: () => calls.push('unplug'),
    isBusy: () => state.busy,
    now: () => Date.now(),
    signal: {
      isSounding: () => state.sounding,
      isWatched: () => state.watched,
      subscribe: (fn) => { subs.add(fn); return () => subs.delete(fn); },
    },
  });
  const report = (sounding: boolean) => { state.sounding = sounding; subs.forEach((fn) => fn()); };
  return { idle, state, calls, report };
}

describe('master idle unplug', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('unplugs once the first window passes in silence', () => {
    const { idle, calls } = rig();
    expect(idle.pluggedIn).toBe(true);
    vi.advanceTimersByTime(MASTER_IDLE_MS);
    expect(idle.pluggedIn).toBe(false);
    expect(calls).toEqual(['unplug']);
  });

  it('a silence report unplugs only after the wake window', () => {
    const { idle, report } = rig();
    idle.wake();
    report(false);
    expect(idle.pluggedIn).toBe(true);
    vi.advanceTimersByTime(MASTER_IDLE_MS);
    expect(idle.pluggedIn).toBe(false);
  });

  it('never unplugs while sounding', () => {
    const { idle, report } = rig();
    report(true);
    vi.advanceTimersByTime(MASTER_IDLE_MS * 4);
    expect(idle.pluggedIn).toBe(true);
    report(false);
    vi.advanceTimersByTime(MASTER_IDLE_MS);
    expect(idle.pluggedIn).toBe(false);
  });

  it('never unplugs before the presence tap is installed', () => {
    const { idle } = rig({ watched: false });
    vi.advanceTimersByTime(MASTER_IDLE_MS * 4);
    expect(idle.pluggedIn).toBe(true);
  });

  it('never unplugs while busy (transport playing)', () => {
    const { idle, state, report } = rig({ busy: true });
    vi.advanceTimersByTime(MASTER_IDLE_MS * 2);
    report(false);
    expect(idle.pluggedIn).toBe(true);
    state.busy = false;
    report(false);
    vi.advanceTimersByTime(MASTER_IDLE_MS);
    expect(idle.pluggedIn).toBe(false);
  });

  it('an intent plugs back in synchronously and holds the window', () => {
    const { idle, calls } = rig();
    vi.advanceTimersByTime(MASTER_IDLE_MS);
    idle.wake();
    expect(idle.pluggedIn).toBe(true);
    expect(calls).toEqual(['unplug', 'plug']);
    idle.wake(); // already in: no second plug
    vi.advanceTimersByTime(MASTER_IDLE_MS - 1);
    expect(idle.pluggedIn).toBe(true);
    vi.advanceTimersByTime(1);
    expect(idle.pluggedIn).toBe(false);
    expect(calls).toEqual(['unplug', 'plug', 'unplug']);
  });

  it('dispose plugs back in', () => {
    const { idle, calls } = rig();
    vi.advanceTimersByTime(MASTER_IDLE_MS);
    idle.dispose();
    expect(calls).toEqual(['unplug', 'plug']);
  });

  it('classifies ToneEngine actions', () => {
    for (const n of ['triggerNoteAttack', 'syncResume', 'start', 'playSample', 'setMasterVolume', 'updateInstrument']) {
      expect(masterActionIsIntent(n)).toBe(true);
    }
    for (const n of ['getInstrument', 'releaseAll', 'dispose', 'isPlaying', 'syncResumeLater']) {
      expect(masterActionIsIntent(n)).toBe(false);
    }
  });

  it('followers leave and come back with the master', () => {
    _setSignalWatchedForTest(true);
    _setSoundingForTest(false);
    const calls: string[] = [];
    const master = installMasterIdleUnplug(() => calls.push('master+'), () => calls.push('master-'), () => false);
    const unfollow = followMasterPlug(() => calls.push('ka+'), () => calls.push('ka-'));
    expect(calls).toEqual(['ka+']);
    vi.advanceTimersByTime(MASTER_IDLE_MS);
    expect(calls).toEqual(['ka+', 'master-', 'ka-']);
    wakeMaster();
    expect(calls).toEqual(['ka+', 'master-', 'ka-', 'master+', 'ka+']);
    unfollow();
    expect(calls.at(-1)).toBe('ka-');
    master.dispose();
    _setSignalWatchedForTest(false);
  });
});
