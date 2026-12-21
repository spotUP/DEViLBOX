/**
 * Channel header button sizing and the overflow rule: when a header is too
 * narrow for its row of buttons, the buttons fold into one menu button.
 */

/** Every channel header button is this square (px), icon centred. */
export const CHANNEL_HEADER_BUTTON_PX = 20;
/** Gap between channel header buttons (px), Tailwind gap-1. */
export const CHANNEL_HEADER_BUTTON_GAP_PX = 4;
/** One class for every channel header button: one height, one width. */
export const CHANNEL_HEADER_BUTTON_CLASS =
  'w-5 h-5 flex-shrink-0 flex items-center justify-center rounded transition-colors';

/** Header chrome around the two groups: px-2 padding (16), gap-1 (4), ml-1 (4). */
const HEADER_CHROME_PX = 24;

/** Width a row of `count` buttons takes, gaps included. */
export function channelHeaderButtonsWidth(count: number): number {
  return count <= 0 ? 0 : count * CHANNEL_HEADER_BUTTON_PX + (count - 1) * CHANNEL_HEADER_BUTTON_GAP_PX;
}

/**
 * True when `count` buttons fit in a header `headerWidth` px wide while the
 * label group (channel number, VU meter, role chip) keeps `labelMinPx`.
 */
export function channelHeaderButtonsFit(headerWidth: number, count: number, labelMinPx: number): boolean {
  return headerWidth >= HEADER_CHROME_PX + labelMinPx + channelHeaderButtonsWidth(count);
}
