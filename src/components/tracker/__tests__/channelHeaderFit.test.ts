import { describe, it, expect } from 'vitest';
import { channelHeaderButtonsFit, channelHeaderButtonsWidth } from '../channelHeaderFit';

describe('channel header overflow switch', () => {
  it('measures a button row with its gaps', () => {
    expect(channelHeaderButtonsWidth(0)).toBe(0);
    expect(channelHeaderButtonsWidth(1)).toBe(20);
    expect(channelHeaderButtonsWidth(5)).toBe(5 * 20 + 4 * 4);
  });

  it('keeps the buttons when the header holds them and the label', () => {
    // 24 chrome + 36 label + 116 buttons = 176
    expect(channelHeaderButtonsFit(176, 5, 36)).toBe(true);
    expect(channelHeaderButtonsFit(400, 6, 60)).toBe(true);
  });

  it('switches to the menu button one pixel short', () => {
    expect(channelHeaderButtonsFit(175, 5, 36)).toBe(false);
    expect(channelHeaderButtonsFit(90, 5, 36)).toBe(false);
  });

  it('an extra button needs more room', () => {
    expect(channelHeaderButtonsFit(176, 6, 36)).toBe(false);
  });
});
