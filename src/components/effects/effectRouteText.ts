/** Route text for a channel-scoped effect, e.g. "Bass - channels 1, 3" or "All channels". */
export function effectRouteText(selectedChannels: number[] | undefined, label?: string): string {
  const route = !Array.isArray(selectedChannels)
    ? 'All channels'
    : selectedChannels.length === 0
      ? 'No channels'
      : `${selectedChannels.length === 1 ? 'Channel' : 'Channels'} ${selectedChannels.map((c) => c + 1).join(', ')}`;
  return label ? `${label} - ${route.charAt(0).toLowerCase()}${route.slice(1)}` : route;
}

/** The route of an effect as a row says it: "All channels", "All but drums (auto)" or the chosen channels. */
export const effectRouteLine = (effect: { channelRole?: string; selectedChannels?: number[]; label?: string }): string =>
  effect.channelRole === 'nonDrums' ? 'All but drums (auto)' : effectRouteText(effect.selectedChannels, effect.label);
