/**
 * A TFMX song that ends by itself stops the transport.
 *
 * Owner (2026-12-19, mdat.hbtitle): "now the song stopped but vu's keeps dancing". The worklet reported songEnd, the
 * engine only logged it, and the transport stayed playing: until the silence detector's 7 s, and for ever while a
 * channel is muted, because silence is then not the song's. Driven through `startNativeEngines` with the engine
 * stood in; a second test sends the worklet's message through the real engine.
 */
import { describe, it, expect, vi } from 'vitest';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const ends: Array<() => void> = [];
const engineStop = vi.fn();
const fakeEngine = (() => {
  const analyser = { fftSize: 2048, context: { state: 'running' }, getFloatTimeDomainData(buf: Float32Array) { buf.fill(0.1); }, connect() {}, disconnect() {} };
  const context = { sampleRate: 48000, createAnalyser: () => analyser, state: 'running', currentTime: 0 };
  const gain = { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} };
  return {
    output: { context, gain, connect() {}, disconnect() {} },
    ready: async () => {}, loadTune: async () => {}, play: vi.fn(), stop: engineStop, pause: vi.fn(),
    onPositionUpdate: () => () => {},
    onSongEnd: (cb: () => void) => { ends.push(cb); return () => { ends.splice(ends.indexOf(cb), 1); }; },
  };
})();

vi.mock('@/engine/tfmx/TFMXEngine', async (original) => ({
  ...(await original<object>()),
  TFMXEngine: { getInstance: () => fakeEngine, hasInstance: () => true },
}));
vi.mock('../ToneEngine', () => ({ getToneEngine: () => ({ getInstrument() {}, connectMeters() {} }) }));

const song = {
  name: 'hbtitle', format: 'TFMX', patterns: [], instruments: [], songPositions: [0], songLength: 1,
  restartPosition: 0, numChannels: 8, initialSpeed: 6, initialBPM: 125, linearPeriods: false,
  tfmxFileData: new ArrayBuffer(16), tfmxSmplData: new ArrayBuffer(16),
} as unknown as TrackerSong;

describe('a TFMX song that ends by itself', () => {
  it('stops the engine and the transport at once, while it still sounds', async () => {
    (await import('@/utils/audio-context')).setDevilboxAudioContext(fakeEngine.output.context as unknown as AudioContext);
    const { useTransportStore } = await import('@stores/useTransportStore');
    const transportStop = vi.fn();
    useTransportStore.setState({ isPlaying: true, stop: transportStop } as never);
    const routing = await import('../replayer/NativeEngineRouting');
    routing.clearRunningEngineKeys();
    await routing.startNativeEngines(song, {} as never, true, false, new Set());
    expect(ends).toHaveLength(1);
    expect(transportStop).not.toHaveBeenCalled();
    engineStop.mockClear();
    ends[0]();
    await vi.waitFor(() => expect(transportStop).toHaveBeenCalledTimes(1));
    expect(engineStop).toHaveBeenCalled();
  }, 60_000);

  it('the engine passes the worklet message on, and not after it was stopped', async () => {
    const { TFMXEngine } = await vi.importActual<typeof import('@/engine/tfmx/TFMXEngine')>('@/engine/tfmx/TFMXEngine');
    const port: { onmessage?: (e: { data: unknown }) => void; postMessage(): void } = { postMessage() {} };
    vi.stubGlobal('AudioWorkletNode', class { port = port; connect() {} disconnect() {} });
    const engine = Object.assign(Object.create(TFMXEngine.prototype), {
      _songEndCallbacks: [], _positionCallbacks: [], _playerHandleResolvers: [],
      audioContext: { sampleRate: 48000 }, output: {}, sendMessage() {},
    });
    try { engine.createNode(); } finally { vi.unstubAllGlobals(); }
    const ended = vi.fn();
    engine.onSongEnd(ended);
    port.onmessage!({ data: { type: 'songEnd' } });
    expect(ended).toHaveBeenCalledTimes(1);
    engine.stop();
    port.onmessage!({ data: { type: 'songEnd' } });
    expect(ended).toHaveBeenCalledTimes(1);
  });
});
