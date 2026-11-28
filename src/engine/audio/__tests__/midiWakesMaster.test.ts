import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMasterIdleUnplug, isMasterPluggedIn, IDLE_RECHECK_MS } from '../masterIdle';
import { _setSignalWatchedForTest, _setSoundingForTest } from '../signalPresence';
import { getMIDIManager } from '@/midi/MIDIManager';
import type { MIDIMessage, MIDIMessageType } from '@/midi/types';

// Every MIDI input reaches handlers through MIDIManager's one emit; a hardware knob
// turned while the master is unplugged after silence must plug it back in.
const msg = (type: MIDIMessageType): MIDIMessage => ({ type, channel: 0, data: new Uint8Array([0xb0, 7, 64]), timestamp: 0, cc: 7, value: 64 });

describe('MIDI input wakes the unplugged master', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    _setSignalWatchedForTest(true);
    _setSoundingForTest(false);
    installMasterIdleUnplug(() => {}, () => {}, () => false);
    vi.advanceTimersByTime(IDLE_RECHECK_MS);
  });
  afterEach(() => { vi.useRealTimers(); });

  it('a CC re-plugs the master before the handlers run', () => {
    expect(isMasterPluggedIn()).toBe(false);
    const seen: boolean[] = [];
    const handler = () => { seen.push(isMasterPluggedIn()); };
    getMIDIManager().addMessageHandler(handler);
    getMIDIManager().dispatchMessage(msg('cc'));
    getMIDIManager().removeMessageHandler(handler);
    expect(seen).toEqual([true]);
  });

  it('a note-on re-plugs the master', () => {
    getMIDIManager().dispatchMessage(msg('noteOn'));
    expect(isMasterPluggedIn()).toBe(true);
  });

  it('clock bytes do not hold the master in', () => {
    getMIDIManager().dispatchMessage(msg('clock'));
    expect(isMasterPluggedIn()).toBe(false);
  });
});
