import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createIdleUnplug, masterActionIsIntent, MASTER_IDLE_MS, installMasterIdleUnplug, followMasterPlug, wakeMaster, tapWhileMasterIn, isMasterPluggedIn } from '../masterIdle';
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

/**
 * EFFECT-CHAIN-COST 2026-12-29: a scope or meter has no way out, so Chrome renders it by itself with the whole
 * strip in front of it, also behind the master cut. Its feed follows the master (tapWhileMasterIn).
 */
describe('a tap without a way out (channel scope, group meter)', () => {
  beforeEach(() => { vi.useFakeTimers(); _setSignalWatchedForTest(true); _setSoundingForTest(false); });
  afterEach(() => { vi.useRealTimers(); _setSignalWatchedForTest(false); _setSoundingForTest(false); });

  /** A strip and its scope: `fed` is whether the strip feeds the scope right now. */
  function strip(log: string[] = []) {
    const scope = {};
    let fed = false;
    const channel = {
      connect: (to: object) => { expect(to).toBe(scope); fed = true; log.push('scope+'); },
      disconnect: (to: object) => { expect(to).toBe(scope); fed = false; log.push('scope-'); },
    };
    return { channel, scope, get fed() { return fed; } };
  }

  it('sleep: leaves the strip when the master leaves, a minute after the last sound', () => {
    const master = installMasterIdleUnplug(() => undefined, () => undefined, () => false);
    const s = strip();
    const untap = tapWhileMasterIn(s.channel, s.scope);
    expect(s.fed, 'listens from the start').toBe(true);
    vi.advanceTimersByTime(MASTER_IDLE_MS - 1);
    expect(s.fed).toBe(true);
    vi.advanceTimersByTime(1);
    expect(isMasterPluggedIn()).toBe(false);
    expect(s.fed, 'nothing pulls the strip through its scope').toBe(false);
    untap();
    master.dispose();
  });

  it('wake: is back on the strip before the caller starts its note', () => {
    const log: string[] = [];
    const master = installMasterIdleUnplug(() => log.push('master+'), () => log.push('master-'), () => false);
    const s = strip(log);
    const untap = tapWhileMasterIn(s.channel, s.scope);
    vi.advanceTimersByTime(MASTER_IDLE_MS);
    log.length = 0;
    wakeMaster();
    log.push('note');
    expect(log).toEqual(['master+', 'scope+', 'note']);
    expect(s.fed).toBe(true);
    untap();
    master.dispose();
  });

  it('tail: stays while anything still sounds, and for the whole window after it ended', () => {
    const master = installMasterIdleUnplug(() => undefined, () => undefined, () => false);
    const s = strip();
    const untap = tapWhileMasterIn(s.channel, s.scope);
    _setSoundingForTest(true); // a reverb tail above -80 dBFS
    vi.advanceTimersByTime(MASTER_IDLE_MS * 3);
    expect(s.fed).toBe(true);
    _setSoundingForTest(false); // the tail has ended
    vi.advanceTimersByTime(MASTER_IDLE_MS - 1);
    expect(s.fed).toBe(true);
    vi.advanceTimersByTime(1);
    expect(s.fed).toBe(false);
    untap();
    master.dispose();
  });

  it('a held master (playing transport) keeps the tap in', async () => {
    const { holdMasterAwake } = await import('../masterIdle');
    const master = installMasterIdleUnplug(() => undefined, () => undefined, () => false);
    const s = strip();
    const untap = tapWhileMasterIn(s.channel, s.scope);
    holdMasterAwake('transport', true);
    vi.advanceTimersByTime(MASTER_IDLE_MS * 3);
    expect(s.fed).toBe(true);
    holdMasterAwake('transport', false);
    vi.advanceTimersByTime(MASTER_IDLE_MS);
    expect(s.fed).toBe(false);
    untap();
    master.dispose();
  });

  it('a tap taken off for good does not come back with the master', () => {
    const log: string[] = [];
    const master = installMasterIdleUnplug(() => undefined, () => undefined, () => false);
    const s = strip(log);
    const untap = tapWhileMasterIn(s.channel, s.scope);
    untap();
    expect(log).toEqual(['scope+', 'scope-']);
    vi.advanceTimersByTime(MASTER_IDLE_MS);
    wakeMaster();
    expect(log).toEqual(['scope+', 'scope-']);
    // Taken off while the master is out: nothing to cut, and nothing joins later.
    const late = strip(log);
    vi.advanceTimersByTime(MASTER_IDLE_MS);
    const untapLate = tapWhileMasterIn(late.channel, late.scope);
    expect(late.fed).toBe(false);
    untapLate();
    wakeMaster();
    expect(late.fed).toBe(false);
    master.dispose();
  });
});
