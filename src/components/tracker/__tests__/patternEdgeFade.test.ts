import { describe, it, expect } from 'vitest';
import { patternEdgeFadeStyle } from '../patternEdgeFade';
import { useSettingsStore } from '@stores/useSettingsStore';

describe('patternEdgeFadeStyle', () => {
  it('adds no overlay when off or at zero', () => {
    expect(patternEdgeFadeStyle(false, 0.35, { color: '#000', blend: 'normal' })).toBeUndefined();
    expect(patternEdgeFadeStyle(true, 0, { color: '#000', blend: 'normal' })).toBeUndefined();
  });

  it('fades to the grid background colour, split across top and bottom', () => {
    expect(patternEdgeFadeStyle(true, 0.35, { color: '#123456', blend: 'normal' })).toEqual({
      background: 'linear-gradient(to bottom, #123456, transparent 17.5%, transparent 82.5%, #123456)',
    });
  });

  it('multiplies the shadow of a light grid into the rows', () => {
    expect(patternEdgeFadeStyle(true, 0.35, { color: '#808080', blend: 'multiply' })).toEqual({
      background: 'linear-gradient(to bottom, #808080, transparent 17.5%, transparent 82.5%, #808080)',
      mixBlendMode: 'multiply',
    });
  });

  it('adds no overlay before the grid has drawn a frame', () => {
    expect(patternEdgeFadeStyle(true, 0.35, undefined)).toBeUndefined();
  });

  it('clamps the amount to 0..1', () => {
    expect(patternEdgeFadeStyle(true, 3, { color: '#000', blend: 'normal' })?.background).toContain('transparent 50%, transparent 50%');
  });

  it('defaults to off at 0.58', () => {
    const s = useSettingsStore.getState();
    expect(s.patternEdgeFade).toBe(false);
    expect(s.patternEdgeFadeAmount).toBe(0.58);
  });
});
