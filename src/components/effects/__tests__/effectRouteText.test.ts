import { describe, expect, it } from 'vitest';
import { effectRouteText } from '../effectRouteText';

describe('effectRouteText', () => {
  it('names the role and the 1-based channels', () => {
    expect(effectRouteText([0, 2], 'Bass')).toBe('Bass - channels 1, 3');
    expect(effectRouteText([3], 'Lead')).toBe('Lead - channel 4');
  });
  it('falls back to plain route text without a label', () => {
    expect(effectRouteText(undefined)).toBe('All channels');
    expect(effectRouteText([])).toBe('No channels');
    expect(effectRouteText([1, 2])).toBe('Channels 2, 3');
  });
});
