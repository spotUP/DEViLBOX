import { describe, it, expect } from 'vitest';
import { adscRouteFor } from '../adscRoute';

describe('adscRouteFor', () => {
  it('sends an Audio Sculpture module (.as companion) to UADE', () => {
    expect(adscRouteFor(['popelich-brutalo.adsc.as'])).toBe('uade');
  });

  it('keeps StarTrekker AM (.nt companion) on the native engine', () => {
    expect(adscRouteFor(['tune.adsc.nt'])).toBe('startrekker');
    expect(adscRouteFor(['tune.nt', 'other.as'])).toBe('startrekker');
  });

  it('treats a lone .adsc as Audio Sculpture: only a .nt makes it StarTrekker', () => {
    expect(adscRouteFor([])).toBe('uade');
    expect(adscRouteFor(['readme.txt'])).toBe('uade');
  });
});
