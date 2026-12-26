/**
 * Two plays that overlap start the song's engine once.
 *
 * The playback effect runs again when song state settles just after a load, so a second start arrives while the first
 * is still loading the module. The first was in no running list yet: both loaded the module and both played it (an
 * AProSys song was heard to start twice). A start that a newer play or a stop replaced must not play either.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const log: string[] = [];
let finishLoad: Array<() => void> = [];

const fakeEngine = (() => {
  const gain = { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} };
  const context = { sampleRate: 48000, state: 'running', currentTime: 0, destination: {}, createAnalyser: () => ({ fftSize: 2048, context: { state: 'running' }, getFloatTimeDomainData(b: Float32Array) { b.fill(0); }, connect() {}, disconnect() {} }), createGain: () => ({ connect() {}, disconnect() {}, gain }) };
  return {
    output: { context, gain, connect() {}, disconnect() {} },
    ready: async () => {},
    loadTune: () => { log.push('load'); return new Promise<void>((done) => { finishLoad.push(done); }); },
    play: () => { log.push('play'); }, stop: vi.fn(), pause: vi.fn(), setGrid: vi.fn(), setPatternLoop: vi.fn(), onPositionUpdate: () => () => {},
  };
})();

vi.mock('@/engine/nuade/NuadeEngine', () => ({ NuadeEngine: { getInstance: () => fakeEngine, hasInstance: () => true } }));
vi.mock('../../dub/DubBus', () => ({ getActiveDubBus: () => ({ registerWholeMixTap() {}, unregisterWholeMixTap() {}, setEngineIsolation() {} }) }));
vi.mock('../../ToneEngine', () => ({
  getToneEngine: () => ({ getInstrument() {}, connectMeters() {}, stopNativeEngine() {}, getNativeEngineOutput: () => null }),
}));
vi.mock('../editedModuleForPlay', () => ({ editedModuleForPlay: async () => null }));

const song = {
  name: 'cmolviolin', format: 'NUADE', patterns: [], instruments: [], songPositions: [0], songLength: 1,
  restartPosition: 0, numChannels: 4, initialSpeed: 6, initialBPM: 125, linearPeriods: false,
  nuadeFileData: new Uint8Array([1, 2, 3, 4]).buffer, nuadePlayerId: 'aprosys', nuadeFileName: 'cmolviolin.aps', nuadeSubsong: 0,
} as unknown as TrackerSong;

describe('overlapping starts of one engine', () => {
  let routing: typeof import('../NativeEngineRouting');
  beforeAll(async () => { routing = await import('../NativeEngineRouting'); }, 60_000);
  beforeEach(() => { routing.stopNativeEngines(song, new Set(), null); log.length = 0; finishLoad = []; });

  const start = (isCurrent?: () => boolean) => routing.startNativeEngines(song, {} as never, false, false, new Set(), undefined, isCurrent);
  const loads = (n: number) => vi.waitFor(() => { expect(finishLoad).toHaveLength(n); });
  const settle = () => new Promise((r) => setTimeout(r, 50));

  it('loads and plays the module once when a second start arrives during the load', async () => {
    const first = start();
    await loads(1);
    const second = start();
    await settle();
    for (const done of finishLoad) done();
    const results = await Promise.all([first, second]);
    expect(log).toEqual(['load', 'play']);
    expect(results.map((r) => r.suppressNotes)).toEqual([true, true]);
  });

  it('plays only for the newest play', async () => {
    let newest = 1;
    const first = start(() => newest === 1);
    await loads(1);
    newest = 2;
    const second = start(() => newest === 2);
    finishLoad[0]!();
    await loads(2);
    expect(log).toEqual(['load', 'load']);
    finishLoad[1]!();
    await Promise.all([first, second]);
    expect(log).toEqual(['load', 'load', 'play']);
  });

  it('stays silent when the song was stopped during the load', async () => {
    let current = true;
    const only = start(() => current);
    await loads(1);
    current = false;
    routing.stopNativeEngines(song, new Set(), null);
    fakeEngine.stop.mockClear();
    finishLoad[0]!();
    await only;
    expect(log).toEqual(['load']);
    // A player that starts on load is told to stop once the song is there (Amiga Hybrid played on under a stopped transport).
    expect(fakeEngine.stop).toHaveBeenCalledTimes(1);
  });
});
