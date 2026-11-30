import { describe, it, expect, beforeEach } from 'vitest';
import { useGTUltraStore } from '../useGTUltraStore';
import type { GTUltraEngine } from '../../engine/gtultra/GTUltraEngine';

describe('GT Ultra mute / solo reach the engine mask', () => {
  let masks: number[];
  beforeEach(() => {
    masks = [];
    const engine = { setMuteMask: (m: number) => { masks.push(m); } } as unknown as GTUltraEngine;
    useGTUltraStore.setState({ mutedChannels: new Set(), sidCount: 2, engine: null });
    useGTUltraStore.getState().setEngine(engine);
  });

  it('mute toggles one bit per channel', () => {
    const s = useGTUltraStore.getState();
    s.toggleChannelMute(1);
    s.toggleChannelMute(4);
    s.toggleChannelMute(1);
    expect(masks).toEqual([0, 0b10, 0b10010, 0b10000]);
  });

  it('solo mutes every other channel; soloing again unmutes all', () => {
    const s = useGTUltraStore.getState();
    s.soloChannel(2);
    s.soloChannel(2);
    expect(masks.slice(1)).toEqual([0b111011, 0]);
  });
});
