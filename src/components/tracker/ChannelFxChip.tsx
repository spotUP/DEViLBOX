/**
 * ChannelFxChip - shown in a channel header while the channel has effects of its own
 * (an FX preset from the channel menu, or inserts from the mixer); its x removes them all.
 */

import React from 'react';
import { X } from 'lucide-react';
import { effectDisplayName } from '@constants/unifiedEffects';
import { useMixerStore } from '@stores/useMixerStore';
import { CHANNEL_FX_CHIP_PX } from './channelHeaderFit';

export const ChannelFxChip: React.FC<{ channelIndex: number }> = ({ channelIndex }) => {
  const effects = useMixerStore((s) => s.channels[channelIndex]?.insertEffects);
  if (!effects?.length) return null;
  const names = effects.map(effectDisplayName).join(', ');
  return (
    <span
      className="flex-shrink-0 h-4 flex items-center justify-between rounded bg-dark-bgActive text-[9px] leading-none text-text-primary"
      style={{ width: CHANNEL_FX_CHIP_PX }}
      title={`Channel effects: ${names}`}
    >
      <span className="pl-1">FX</span>
      <button data-ui="button"
        type="button"
        onClick={() => useMixerStore.getState().loadChannelInsertPreset(channelIndex, [])}
        className="h-4 w-4 flex items-center justify-center rounded text-text-muted hover:text-accent-error"
        aria-label={`Remove effects of channel ${channelIndex + 1}`}
        title={`Remove effects: ${names}`}
      >
        <X size={10} />
      </button>
    </span>
  );
};
