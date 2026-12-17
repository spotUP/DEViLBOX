import { describe, it, expect } from 'vitest';
import { patternEdgeFadeStyle } from '../patternEdgeFade';
import { useSettingsStore } from '@stores/useSettingsStore';

describe('patternEdgeFadeStyle', () => {
  it('adds no mask when off or at zero', () => {
    expect(patternEdgeFadeStyle(false, 0.35)).toBeUndefined();
    expect(patternEdgeFadeStyle(true, 0)).toBeUndefined();
  });

  it('splits the amount across top and bottom', () => {
    const mask = 'linear-gradient(to bottom, transparent, black 17.5%, black 82.5%, transparent)';
    expect(patternEdgeFadeStyle(true, 0.35)).toEqual({ maskImage: mask, WebkitMaskImage: mask });
  });

  it('clamps the amount to 0..1', () => {
    expect(patternEdgeFadeStyle(true, 3)?.maskImage).toContain('black 50%, black 50%');
  });

  it('defaults to off at 0.35', () => {
    const s = useSettingsStore.getState();
    expect(s.patternEdgeFade).toBe(false);
    expect(s.patternEdgeFadeAmount).toBe(0.35);
  });
});
