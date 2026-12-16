/**
 * Every SID engine (C64SIDEngine, CheeseCutterEngine, GT Ultra bridge) follows SID Hardware
 * Output through followSIDHardware: current state at subscribe, then each real change only.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('../SIDHardwareManager', () => ({ getSIDHardwareManager: () => { throw new Error('fake source expected'); } }));

import { followSIDHardware } from '../followSIDHardware';
import type { SIDHardwareStatus } from '../SIDHardwareManager';

function fakeSource(active: boolean) {
  const listeners = new Set<(s: SIDHardwareStatus) => void>();
  return {
    isActive: active,
    onStatusChange(cb: (s: SIDHardwareStatus) => void) { listeners.add(cb); return () => listeners.delete(cb); },
    emit(connected: boolean) { listeners.forEach((cb) => cb({ connected } as SIDHardwareStatus)); },
    get count() { return listeners.size; },
  };
}

describe('followSIDHardware', () => {
  it('reports the current state at subscribe, then only real changes, and unsubscribes', () => {
    const src = fakeSource(false);
    const calls: boolean[] = [];
    const unsub = followSIDHardware((on) => calls.push(on), src);
    src.emit(false);
    src.emit(true);
    src.emit(true);
    src.emit(false);
    expect(calls).toEqual([false, true, false]);
    unsub();
    expect(src.count).toBe(0);
    src.emit(true);
    expect(calls).toEqual([false, true, false]);
  });

  it('turns on at once when a device is already connected', () => {
    const calls: boolean[] = [];
    followSIDHardware((on) => calls.push(on), fakeSource(true));
    expect(calls).toEqual([true]);
  });
});
