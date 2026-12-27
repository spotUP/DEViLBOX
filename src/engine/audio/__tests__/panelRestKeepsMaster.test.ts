/** PANEL-SEQUENCER-REST-GOES-QUIET: an instrument that plays by itself went quiet for good in the first rest over ~2 s.
 * The idle cut also stops the instrument (nothing pulls it), so its next hit never came to plug the master back in. */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { installMasterIdleUnplug, isMasterPluggedIn, wakeMaster, type IdleUnplug } from '../masterIdle';
import { _setSignalWatchedForTest, _setSoundingForTest } from '../signalPresence';
import { KWasubSynth } from '../../kwasub/KWasubSynth';
import { Fm1DubSynth } from '../../fm1dub/Fm1DubSynth';
import { VibeHostSynth } from '../../vibe/VibeHostSynth';

const bare = (prototype: object) => Object.assign(Object.create(prototype), { pendingNotes: [], disposed: false });

/** One hit, then the signal gate's report of silence about 2 s later. */
const hit = () => { _setSoundingForTest(true); vi.advanceTimersByTime(2000); _setSoundingForTest(false); };

const players: [string, () => void][] = [
  ['K-WASUB', () => bare(KWasubSynth.prototype).panelCommands([1])],
  ['DUB-1', () => bare(Fm1DubSynth.prototype).panelCommands([1])],
  ['Vibe firmware', () => bare(VibeHostSynth.prototype).sendEvent(3, 0, true)],
  ['WAM plugin, or a held arpeggio key', wakeMaster],
];

describe('an instrument whose own sequencer rests', () => {
  let idle: IdleUnplug;
  beforeEach(() => {
    vi.useFakeTimers();
    _setSignalWatchedForTest(true);
    _setSoundingForTest(false);
    idle = installMasterIdleUnplug(() => {}, () => {}, () => false);
    vi.advanceTimersByTime(120_000);
    expect(isMasterPluggedIn()).toBe(false);
  });
  afterEach(() => { idle.dispose(); _setSignalWatchedForTest(false); vi.useRealTimers(); });

  it.each(players)('%s: the hit after a 5 s rest is heard, and the one after a 30 s rest', (_name, play) => {
    play();
    hit();
    vi.advanceTimersByTime(5000);
    expect(isMasterPluggedIn()).toBe(true);
    hit();
    vi.advanceTimersByTime(30_000);
    expect(isMasterPluggedIn()).toBe(true);
  });

  it.each(players)('%s: a first hit that comes 5 s after Play is heard', (_name, play) => {
    play();
    vi.advanceTimersByTime(5000);
    expect(isMasterPluggedIn()).toBe(true);
  });

  it.each(players)('%s: the app still goes to sleep once it stays silent', (_name, play) => {
    play();
    hit();
    vi.advanceTimersByTime(60_000);
    expect(isMasterPluggedIn()).toBe(false);
  });
});
