/** A dub control for a channel the song does not have changes nothing, whoever sends it. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { routeParameterToEngine } from '../performance/parameterRouter';
import { fire, setDubBusForRouter, subscribeDubRouter } from '../../engine/dub/DubRouter';
import type { DubBus } from '../../engine/dub/DubBus';
import { useDubStore } from '../../stores/useDubStore';
import { useMixerStore } from '../../stores/useMixerStore';
import { useTrackerStore } from '../../stores/useTrackerStore';

type Patterns = ReturnType<typeof useTrackerStore.getState>['patterns'];
const song = (channels: number) => useTrackerStore.setState({
  patterns: (channels ? [{ channels: Array.from({ length: channels }, () => ({ rows: [] })) }] : []) as unknown as Patterns,
  currentPatternIndex: 0,
});
const send = (ch: number) => useMixerStore.getState().channels[ch].dubSend;
const shape = (ch: number) => useMixerStore.getState().channels[ch].dubShape;

// Any method or node the move asks for exists and does nothing.
const anything: unknown = new Proxy(function () { /* no-op */ }, {
  get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : anything),
  apply: () => anything,
});
const bus = new Proxy({}, {
  get: (_t, k) => (k === 'getSettings' ? () => ({ throwQuantize: 'off' }) : anything),
}) as unknown as DubBus;

describe('dub controls stay inside the song', () => {
  const fired: (number | undefined)[] = [];
  let unsubscribe = () => { /* set below */ };

  beforeEach(() => {
    song(4);
    const { channels, loadMixerState } = useMixerStore.getState();
    loadMixerState({ channels: channels.map(() => ({ dubSend: 0, dubShape: 'off' as const })) });
    useDubStore.getState().clearOpTarget();
    fired.length = 0;
    setDubBusForRouter(bus);
    unsubscribe = subscribeDubRouter((e) => { fired.push(e.channelId); });
  });
  afterEach(() => { unsubscribe(); setDubBusForRouter(null); });

  it.each(['live', 'lane'] as const)('a %s send for channel 5 of a 4 channel song changes nothing, channel 4 works', async (source) => {
    routeParameterToEngine('dub.channelSend.ch4', 0.7, undefined, source);
    routeParameterToEngine('dub.channelSend.ch3', 0.7, undefined, source);
    await vi.waitFor(() => expect(send(3)).toBeCloseTo(0.7));
    expect(send(4)).toBe(0);
  });

  // Lane first: right after a live press the router drops the same lane move as its echo.
  it.each(['lane', 'live'] as const)('a %s move for channel 5 does not fire, channel 4 does', async (source) => {
    for (const ch of [4, 3]) {
      routeParameterToEngine(`dub.echoThrow.ch${ch}`, 0, undefined, source);
      routeParameterToEngine(`dub.echoThrow.ch${ch}`, 1, undefined, source);
    }
    await vi.waitFor(() => expect(fired).toContain(3));
    expect(fired).toEqual([3]);
  });

  it('a touch on fader 5 does not aim the op panel', async () => {
    routeParameterToEngine('dub.channelTouch.ch3', 1);
    await vi.waitFor(() => expect(useDubStore.getState().opTarget?.channelId).toBe(3));
    routeParameterToEngine('dub.channelTouch.ch4', 1);
    await new Promise((r) => setTimeout(r, 30));
    expect(useDubStore.getState().opTarget?.channelId).toBe(3);
  });

  it('the sound shape and the master send stop at the last channel', async () => {
    useMixerStore.getState().setChannelDubShape(4, 'hpf');
    useMixerStore.getState().setChannelDubShape(3, 'hpf');
    expect([shape(3), shape(4)]).toEqual(['hpf', 'off']);
    useMixerStore.getState().setAllChannelDubSends(0.5);
    await vi.waitFor(() => expect(send(3)).toBeCloseTo(0.5));
    expect(send(4)).toBe(0);
  });

  it('a stored setting from a shared session still reaches a channel outside this pattern', async () => {
    useMixerStore.getState().setChannelDubSend(4, 0.4, { stored: true });
    await vi.waitFor(() => expect(send(4)).toBeCloseTo(0.4));
  });

  it('a DJ deck plays its own song, so its channel 5 still fires', () => {
    fire('echoThrow', 4, {}, 'live', { deckId: 'A' });
    expect(fired).toEqual([4]);
  });

  it('with no song loaded nothing throws and the first four channels work', async () => {
    song(0);
    expect(() => {
      routeParameterToEngine('dub.channelSend.ch4', 0.7);
      routeParameterToEngine('dub.channelSend.ch3', 0.7);
      fire('echoThrow', 4);
    }).not.toThrow();
    await vi.waitFor(() => expect(send(3)).toBeCloseTo(0.7));
    expect(send(4)).toBe(0);
    expect(fired).toEqual([]);
  });
});
