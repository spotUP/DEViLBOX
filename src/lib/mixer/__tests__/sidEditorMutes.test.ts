/**
 * Mixer mute / solo must reach the SID editors' own mute state - the only
 * state their WASM listens to (2026-12-14: "i cant solo/mute the sid").
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { forwardSidEditorMutes } from '../sidEditorMutes';
import { useGTUltraStore } from '@/stores/useGTUltraStore';
import { useSF2Store } from '@/stores/useSF2Store';
import { useCheeseCutterStore } from '@/stores/useCheeseCutterStore';
import type { GTUltraEngine } from '@/engine/gtultra/GTUltraEngine';

describe('forwardSidEditorMutes', () => {
  let masks: number[];
  beforeEach(() => {
    masks = [];
    const engine = { setMuteMask: (m: number) => { masks.push(m); } } as unknown as GTUltraEngine;
    useGTUltraStore.setState({ mutedChannels: new Set(), sidCount: 1, engine });
    useSF2Store.setState({ channelMutes: [false, false, false] });
    useCheeseCutterStore.setState({ channelMutes: [false, false, false] });
  });

  it('GT Ultra: audible mask becomes the engine mute mask, bounded to the song channels', () => {
    forwardSidEditorMutes('goattracker', 0b001); // solo ch0
    expect(masks).toEqual([0b110]);
    expect([...useGTUltraStore.getState().mutedChannels]).toEqual([1, 2]);
    forwardSidEditorMutes('goattracker', 0xffffffff);
    expect(masks[1]).toBe(0);
  });

  it('SF2 and CheeseCutter: audible mask becomes channelMutes', () => {
    forwardSidEditorMutes('sidfactory2', 0b101);
    expect(useSF2Store.getState().channelMutes).toEqual([false, true, false]);
    forwardSidEditorMutes('cheesecutter', 0b010);
    expect(useCheeseCutterStore.getState().channelMutes).toEqual([true, false, true]);
  });

  it('other editors leave the SID stores alone', () => {
    forwardSidEditorMutes('classic', 0);
    expect(masks).toEqual([]);
    expect(useSF2Store.getState().channelMutes).toEqual([false, false, false]);
  });
});
