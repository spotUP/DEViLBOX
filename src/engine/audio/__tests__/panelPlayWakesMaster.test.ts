/** KWASUB-PLAY-SILENT: PLAY on a firmware panel keys no note, so nothing plugged the idle master back in: the
 * sequencer ran, its light was on, and nothing reached the speakers. */
import { describe, it, expect } from 'vitest';
import { installMasterIdleUnplug, isMasterPluggedIn } from '../masterIdle';
import { _setSignalWatchedForTest, _setSoundingForTest } from '../signalPresence';
import { KWasubSynth } from '../../kwasub/KWasubSynth';
import { Fm1DubSynth } from '../../fm1dub/Fm1DubSynth';
import { VibeHostSynth } from '../../vibe/VibeHostSynth';

const bare = (prototype: object) => Object.assign(Object.create(prototype), { pendingNotes: [], disposed: false });

describe('a panel that plays by itself', () => {
  it.each<[string, () => void]>([
    ['K-WASUB', () => bare(KWasubSynth.prototype).panelCommands([1])],
    ['FM-1 DUB', () => bare(Fm1DubSynth.prototype).panelCommands([1])],
    ['VIBE firmware', () => bare(VibeHostSynth.prototype).sendEvent(0, 0, true)],
  ])('%s plugs the idle master back in', (_name, press) => {
    _setSignalWatchedForTest(true);
    _setSoundingForTest(false);
    const idle = installMasterIdleUnplug(() => {}, () => {}, () => false);
    // the state after two silent seconds
    const realNow = Date.now;
    Date.now = () => realNow() + 60_000;
    try { idle.recheck(); } finally { Date.now = realNow; }
    if (isMasterPluggedIn()) throw new Error('the master did not go idle: the test proves nothing');
    press();
    expect(isMasterPluggedIn()).toBe(true);
    idle.dispose();
    _setSignalWatchedForTest(false);
  });
});
