/**
 * The synth editors' module panels lost their translucency: the panel
 * background was the opaque darkened brand colour, so the editor background
 * no longer showed through (owner, on the Fred Editor synth modules).
 */
import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useInstrumentColors } from '../useInstrumentColors';
import { useThemeStore } from '@stores/useThemeStore';

describe('synth module panels', () => {
  it('paint a translucent wash of the accent, not an opaque colour', () => {
    const { result } = renderHook(() => useInstrumentColors('#ff8800'));
    const bg = String(result.current.panelStyle.backgroundColor);
    expect(bg).toMatch(/^#[0-9a-f]{8}$/i);
    expect(parseInt(bg.slice(7, 9), 16)).toBeLessThan(0x40);
  });

  // Owner 2026-12-07: the ProTracker synth editor kept each synth's brand colours.
  it('take the colours and panel tokens of an active format look', () => {
    const state = useThemeStore.getState();
    const base = state.getCurrentTheme();
    const spy = vi.spyOn(state, 'getCurrentTheme').mockReturnValue({
      ...base,
      colors: { ...base.colors, text: '#000000', border: '#555555' },
      layers: { ...base.layers, treatments: ['panelBevel'] },
    });
    const { result } = renderHook(() => useInstrumentColors('#ff8800'));
    spy.mockRestore();
    expect(result.current.accent).toBe('#000000');
    expect(result.current.dim).toBe('#555555');
    expect(String(result.current.panelStyle.background)).toContain('--ft-panel-bg');
    expect(result.current.panelStyle.backgroundColor).toBeUndefined();
  });
});
