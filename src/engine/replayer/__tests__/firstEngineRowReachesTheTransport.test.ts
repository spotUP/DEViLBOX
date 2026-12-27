/**
 * HYBRID-MIDDLE-START-COUNTER: Play from the middle of awake.hyb. The engine catches up in silence and reports its row
 * once, before play() listens; the report was lost, so the row counter ran on the scheduler's clock and jumped back when
 * the song sounded. Whoever starts listening gets the row the running engine stands on. The engine is a recorder.
 */
import { describe, it, expect, vi } from 'vitest';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const engine = vi.hoisted(() => {
  const gain = { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} };
  const context = { sampleRate: 48000, state: 'running', currentTime: 0, destination: {}, createAnalyser: () => ({ fftSize: 2048, context: { state: 'running' }, getFloatTimeDomainData(b: Float32Array) { b.fill(0); }, connect() {}, disconnect() {} }), createGain: () => ({ connect() {}, disconnect() {}, gain }) };
  const listeners = new Set<(p: { row: number; songPos: number }) => void>();
  return {
    output: { context, gain, connect() {}, disconnect() {} },
    ready: async () => {}, loadTune: async () => {}, play() {}, stop() {}, pause() {}, setGrid() {}, setPatternLoop() {},
    onPositionUpdate: (cb: (p: { row: number; songPos: number }) => void) => { listeners.add(cb); return () => listeners.delete(cb); },
    report: (songPos: number, row: number) => listeners.forEach((cb) => cb({ songPos, row })),
  };
});
vi.mock('@/engine/nuade/NuadeEngine', () => ({ NuadeEngine: { getInstance: () => engine, hasInstance: () => true } }));
vi.mock('../../dub/DubBus', () => ({ getActiveDubBus: () => ({ registerWholeMixTap() {}, unregisterWholeMixTap() {}, setEngineIsolation() {} }) }));
vi.mock('../../ToneEngine', () => ({
  getToneEngine: () => ({ getInstrument() {}, connectMeters() {}, stopNativeEngine() {}, getNativeEngineOutput: () => null }),
}));
vi.mock('../editedModuleForPlay', () => ({ editedModuleForPlay: async () => null }));

const song = {
  name: 'wicked', format: 'NUADE', patterns: [], instruments: [], songPositions: [0], songLength: 1,
  restartPosition: 0, numChannels: 4, initialSpeed: 6, initialBPM: 125, linearPeriods: false,
  nuadeFileData: new Uint8Array([1, 2, 3, 4]).buffer, nuadePlayerId: 'wallybeben', nuadeFileName: 'wicked.wb', nuadeSubsong: 0,
} as unknown as TrackerSong;

describe('a row reported before play() listens', () => {
  it('is given to the listener, and never to a later play', { timeout: 60_000 }, async () => {
    const routing = await import('../NativeEngineRouting');
    const start = () => routing.startNativeEngines(song, {} as never, false, false, new Set());
    const heard: Array<[number | undefined, number]> = [];
    const listen = () => { heard.length = 0; routing.setEngineRowListener((row, songPos) => heard.push([songPos, row])); return [...heard]; };

    await start();
    engine.report(13, 0);
    expect(listen()).toEqual([[13, 0]]);
    engine.report(13, 1);
    expect(heard).toEqual([[13, 0], [13, 1]]);

    routing.stopNativeEngines(song, new Set(), null);
    expect(listen(), 'after a stop').toEqual([]);
    await start();
    engine.report(4, 7);
    routing.clearRunningEngineKeys(); // a second play without a stop loads the engine again
    await start();
    expect(listen(), 'a new play that has reported nothing').toEqual([]);
    routing.stopNativeEngines(song, new Set(), null);
    routing.setEngineRowListener(null);
  });
});
