/** Count-in: one bar of clicks before the song starts, only while record mode is armed. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const engine = vi.hoisted(() => ({
  startCountIn: vi.fn(() => 2), cancelCountIn: vi.fn(), connectMeters: vi.fn(), disconnectMeters: vi.fn(),
}));
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => engine }));

import { useTransportStore } from '../useTransportStore';
import { useEditorStore } from '../useEditorStore';
import { resetStore } from './_harness';
import { registerInstrumentStore } from '../storeAccess';

registerInstrumentStore({ getState: () => ({ autoBakeInstruments: () => {} }) });

const playing = () => useTransportStore.getState().isPlaying;

describe('count-in', () => {
  beforeEach(() => {
    resetStore(useTransportStore);
    engine.startCountIn.mockClear();
    engine.cancelCountIn.mockClear();
    useTransportStore.setState({ countInEnabled: true, bpm: 120 });
    useEditorStore.setState({ recordMode: true });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });
  afterEach(() => {
    useTransportStore.getState().stop();
    useEditorStore.setState({ recordMode: false });
    vi.useRealTimers();
  });

  it('starts the song when the bar has passed', async () => {
    const started = useTransportStore.getState().play();
    await vi.waitFor(() => expect(engine.startCountIn).toHaveBeenCalledWith(4, 120, expect.any(Number)));
    await vi.advanceTimersByTimeAsync(1900);
    expect(playing()).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    await started;
    expect(playing()).toBe(true);
  });

  it('stop during the bar calls it off', async () => {
    const started = useTransportStore.getState().play();
    await vi.waitFor(() => expect(engine.startCountIn).toHaveBeenCalled());
    useTransportStore.getState().stop();
    await vi.advanceTimersByTimeAsync(3000);
    await started;
    expect(playing()).toBe(false);
    expect(engine.cancelCountIn).toHaveBeenCalled();
  });

  it('does not count in when not recording, or when the start was not the user', async () => {
    await useTransportStore.getState().play({ countIn: false });
    expect(playing()).toBe(true);
    useTransportStore.getState().stop();
    useEditorStore.setState({ recordMode: false });
    await useTransportStore.getState().play();
    expect(playing()).toBe(true);
    expect(engine.startCountIn).not.toHaveBeenCalled();
  });
});

describe('multi-channel record command', () => {
  it('switches the flag note entry reads', () => {
    const before = useEditorStore.getState().multiRecEnabled;
    useEditorStore.setState({ multiChannelRecord: before });
    useEditorStore.getState().toggleMultiChannelRecord();
    expect(useEditorStore.getState().multiRecEnabled).toBe(!before);
    useEditorStore.getState().toggleMultiChannelRecord();
    expect(useEditorStore.getState().multiRecEnabled).toBe(before);
  });
});
