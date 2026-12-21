import { describe, it, expect } from 'vitest';
import { channelHeaderButtonsFit, channelHeaderButtonsWidth, channelHeaderMinPx, HEADER_LABEL_MIN_PX, COLLAPSED_CHANNEL_HEADER_MIN_PX } from '../channelHeaderFit';
import { fitAndStretchChannelWidths, MIN_FIT_SCALE, MIN_FIT_FONT_PX, PATTERN_FONT_PX } from '../channelLayout';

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

describe('channel minimum width keeps the folded header inside the channel', () => {
  it('the minimum holds label, mute, solo and the menu button', () => {
    // 24 chrome + 48 label + 3 buttons (68)
    expect(channelHeaderMinPx(HEADER_LABEL_MIN_PX)).toBe(140);
    expect(channelHeaderButtonsFit(channelHeaderMinPx(HEADER_LABEL_MIN_PX), 3, HEADER_LABEL_MIN_PX)).toBe(true);
  });

  it('26 channels in a 1100 px view no longer shrink to 38 px headers: they hold the minimum and scroll', () => {
    const mins = Array(26).fill(150);
    const headerMin = channelHeaderMinPx(HEADER_LABEL_MIN_PX);
    const out = fitAndStretchChannelWidths(mins, 40, 1100, true, 1, 1, Array(26).fill(headerMin));
    for (const w of out.widths) expect(w).toBeGreaterThanOrEqual(headerMin);
    expect(out.widths.reduce((a, b) => a + b, 0)).toBeGreaterThan(1100); // wider than the view: scrolls
  });

  it('a collapsed channel keeps room for its number and three buttons', () => {
    const out = fitAndStretchChannelWidths([60, 150], 40, 100, false, 0.25, 1, [COLLAPSED_CHANNEL_HEADER_MIN_PX, 140]);
    expect(out.widths).toEqual([COLLAPSED_CHANNEL_HEADER_MIN_PX, 140]);
  });
});

describe('fit keeps pattern text readable', () => {
  it('fit never shrinks the pattern font below MIN_FIT_FONT_PX', () => {
    const out = fitAndStretchChannelWidths(Array(64).fill(200), 40, 1000, true);
    expect(out.scale).toBe(MIN_FIT_SCALE);
    expect(out.scale * PATTERN_FONT_PX).toBe(MIN_FIT_FONT_PX);
  });

  it('a hand-set zoom below the floor is allowed', () => {
    const out = fitAndStretchChannelWidths(Array(64).fill(200), 40, 1000, false, 0.5);
    expect(out.scale).toBe(0.5);
  });
});
