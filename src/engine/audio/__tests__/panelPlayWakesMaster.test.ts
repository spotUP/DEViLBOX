/** KWASUB-PLAY-SILENT: PLAY on a firmware panel keys no note, so nothing plugged the idle master back in: the
 * sequencer ran, its light was on, and nothing reached the speakers. */
import { describe, it, expect } from 'vitest';
import { installMasterIdleUnplug, isMasterPluggedIn } from '../masterIdle';
import { _setSignalWatchedForTest, _setSoundingForTest } from '../signalPresence';
import { KWasubSynth } from '../../kwasub/KWasubSynth';
import { Fm1DubSynth } from '../../fm1dub/Fm1DubSynth';
import { VibeHostSynth } from '../../vibe/VibeHostSynth';
import { Fm1AmbSynth } from '../../fm1amb/Fm1AmbSynth';
import { GTUltraEngine } from '../../gtultra/GTUltraEngine';
import { PinkTromboneSynth } from '../../pinktrombone/PinkTromboneSynth';

const bare = (prototype: object) => Object.assign(Object.create(prototype), { pendingNotes: [], disposed: false });
const running = { _worklet: { port: { postMessage: () => {} } }, isInitialized: true };
const amb = (): Fm1AmbSynth => Object.assign(bare(Fm1AmbSynth.prototype), running);

/** Two silent minutes later: the idle check runs with every wake window over. */
const afterSilence = (idle: { recheck(): void }) => {
  const realNow = Date.now;
  Date.now = () => realNow() + 120_000;
  try { idle.recheck(); } finally { Date.now = realNow; }
};

describe('a panel that plays by itself', () => {
  it.each<[string, () => void]>([
    ['K-WASUB', () => bare(KWasubSynth.prototype).panelCommands([1])],
    ['FM-1 DUB', () => bare(Fm1DubSynth.prototype).panelCommands([1])],
    ['VIBE firmware', () => bare(VibeHostSynth.prototype).sendEvent(0, 0, true)],
    ['AMB-1 Next', () => amb().transport('next')],
    ['GoatTracker jam key', () => bare(GTUltraEngine.prototype).jamNoteOn(0, 0x60, 1)],
    ['Pink Trombone Speak', () => { bare(PinkTromboneSynth.prototype).speak('hello').catch(() => {}); }],
  ])('%s plugs the idle master back in', (_name, press) => {
    _setSignalWatchedForTest(true);
    _setSoundingForTest(false);
    const idle = installMasterIdleUnplug(() => {}, () => {}, () => false);
    afterSilence(idle);
    if (isMasterPluggedIn()) throw new Error('the master did not go idle: the test proves nothing');
    press();
    expect(isMasterPluggedIn()).toBe(true);
    idle.dispose();
    _setSignalWatchedForTest(false);
  });

  // An unplugged master cannot hear the next note, so a player that runs by itself holds it through its rests
  it.each<[string, () => { play: () => void; stop: () => void }]>([
    ['AMB-1', () => { const s = amb(); return { play: () => s.transport('play', true), stop: () => s.transport('play', false) }; }],
    ['AMB-1, stopped by the tracker', () => { const s = amb(); return { play: () => s.transport('play', true), stop: () => s.triggerRelease() }; }],
    ['GoatTracker', () => { const e = bare(GTUltraEngine.prototype); return { play: () => e.play(0), stop: () => e.stop() }; }],
  ])('%s: play wakes the master and keeps it in through a long rest, stop lets it go', (_name, make) => {
    _setSignalWatchedForTest(true);
    _setSoundingForTest(false);
    const idle = installMasterIdleUnplug(() => {}, () => {}, () => false);
    const source = make();
    afterSilence(idle);
    if (isMasterPluggedIn()) throw new Error('the master did not go idle: the test proves nothing');
    source.play();
    expect(isMasterPluggedIn()).toBe(true);
    afterSilence(idle);
    expect(isMasterPluggedIn()).toBe(true);
    source.stop();
    afterSilence(idle);
    expect(isMasterPluggedIn()).toBe(false);
    idle.dispose();
    _setSignalWatchedForTest(false);
  });
});
