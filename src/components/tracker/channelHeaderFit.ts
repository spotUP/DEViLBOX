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

/** Label group room in a pattern header: channel number, a short name, VU meter. */
export const HEADER_LABEL_MIN_PX = 48;
/** Label group room in a format header: channel number, a short name, role chip, VU meter. */
export const FORMAT_HEADER_LABEL_MIN_PX = 72;
/** Width of the FX chip a header shows while its channel has effects (ChannelFxChip). */
export const CHANNEL_FX_CHIP_PX = 34;
/** Room the chip takes in a header, gap included; 0 without effects. */
export const channelFxChipRoom = (hasEffects: boolean): number => (hasEffects ? CHANNEL_FX_CHIP_PX + CHANNEL_HEADER_BUTTON_GAP_PX : 0);
/** Buttons a folded header keeps: mute, solo and the menu button holding the rest. */
const FOLDED_BUTTON_COUNT = 3;

/**
 * Narrowest an expanded channel may be: its folded header (label, mute, solo,
 * menu) must fit. Below this the channels stop shrinking and the pattern scrolls.
 */
export function channelHeaderMinPx(labelMinPx: number): number {
  return HEADER_CHROME_PX + labelMinPx + channelHeaderButtonsWidth(FOLDED_BUTTON_COUNT);
}

/** Narrowest a collapsed channel may be: px-1 (8), number (~12), gap 2, three 16 px buttons with 2 px gaps. */
export const COLLAPSED_CHANNEL_HEADER_MIN_PX = 80;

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

/** True when a header `headerWidth` px wide holds the full button row; otherwise it folds to mute, solo and the menu. */
export function channelHeaderShowsAllButtons(headerWidth: number, labelMinPx: number, hasAutomationPicker: boolean, hasFocusButton = false, hasEffectColumnsButton = false): boolean {
  return channelHeaderButtonsFit(headerWidth, 5 + (hasAutomationPicker ? 1 : 0) + (hasFocusButton ? 1 : 0) + (hasEffectColumnsButton ? 1 : 0), labelMinPx);
}
