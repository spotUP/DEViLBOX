/**
 * Which channels a master effect processes, and the key of a sidechain effect, at finger size: the same choices as
 * on the chain card of the desktop (EffectChainCard), through the same helpers. Shown in the "…" sheet of the
 * phone's effect page.
 */
import React from 'react';
import { CustomSelect } from '@components/common/CustomSelect';
import { Button } from '@components/ui/Button';
import { EffectRegistry } from '@engine/registry/EffectRegistry';
import { SIDECHAIN_KEY_DRUMS } from '@engine/tone/sidechainKey';
import { toggleChannelTarget } from '@/lib/masterFx/quantizedChannelRouting';
import type { EffectConfig } from '@typedefs/instrument';
import { effectRouteLine } from './effectRouteText';
import { sidechainKeyOptions } from './sidechainKeyOptions';
import { useDetectedDrumChannels } from './useDetectedDrumChannels';

export interface PhoneEffectRoutingProps {
  effect: EffectConfig;
  onChannelSelect: (channels: number[] | undefined) => void;
  onChannelRole: (role: EffectConfig['channelRole']) => void;
  onKeyChange: (source: number) => void;
  numChannels: number;
  channelNames: string[];
  channelLabels?: readonly string[];
  isolationSupported: boolean;
  isolationReason?: string | null;
}

const PICK = 'min-h-[44px] min-w-[44px] px-2 justify-center text-[11px] font-normal disabled:opacity-40 disabled:cursor-not-allowed';

export const PhoneEffectRouting: React.FC<PhoneEffectRoutingProps> = ({
  effect, onChannelSelect, onChannelRole, onKeyChange, numChannels, channelNames, channelLabels, isolationSupported, isolationReason = null,
}) => {
  const sidechainKeyed = EffectRegistry.get(effect.type)?.sidechainKeyed === true;
  const nonDrums = effect.channelRole === 'nonDrums';
  const allChannels = !nonDrums && !Array.isArray(effect.selectedChannels);
  const keySource = Math.round(Number(effect.parameters?.sidechainSource ?? -1));
  const detected = useDetectedDrumChannels(nonDrums, sidechainKeyed && keySource === SIDECHAIN_KEY_DRUMS);
  // "No drums" lights the channels the classifier left in; a tap turns that set into a chosen one.
  const sel = nonDrums ? (detected.nonDrumChannels ?? undefined) : effect.selectedChannels;
  return (
    <div data-phone-effect-routing="" className="space-y-2">
      {sidechainKeyed && (
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-text-secondary" title="The channel that triggers this effect: every hit on it ducks the channels below">Key</span>
          <CustomSelect
            value={String(keySource)}
            onChange={(v) => onKeyChange(Number(v))}
            options={sidechainKeyOptions(numChannels, channelNames, detected.drumKey)}
            zIndex={100000}
            className="flex-1 min-h-[44px] px-3 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-[11px] text-left"
          />
        </div>
      )}
      <div className="flex items-center gap-1.5">
        <span className="text-[11px] text-text-secondary mr-1">Apply to</span>
        <Button variant="default" size="sm" disabled={!isolationSupported} aria-pressed={allChannels}
          onClick={() => onChannelSelect(undefined)} className={`${PICK} ${allChannels ? 'btn-selected' : ''}`}>All</Button>
        <Button variant="default" size="sm" disabled={!isolationSupported} aria-pressed={nonDrums}
          onClick={() => onChannelRole(nonDrums ? undefined : 'nonDrums')} title="Every channel except the drums, found for each song"
          className={`${PICK} ${nonDrums ? 'btn-selected' : ''}`}>No drums</Button>
        <span className="ml-auto min-w-0 truncate text-[11px] text-text-muted">{effectRouteLine(effect)}</span>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-1">
        {Array.from({ length: numChannels }, (_, i) => {
          const isOn = Array.isArray(sel) && sel.includes(i);
          return (
            <Button variant="default" size="sm" key={i} disabled={!isolationSupported} aria-pressed={isOn}
              onClick={() => onChannelSelect(toggleChannelTarget(sel, i, numChannels))}
              title={`Channel ${channelLabels?.[i] ?? i + 1}`}
              className={`${PICK} min-w-0 ${isOn ? 'btn-selected' : ''}`}>
              <span className="min-w-0 truncate">{channelLabels?.[i] ?? i + 1}</span>
            </Button>
          );
        })}
      </div>
      {!isolationSupported && isolationReason && <p className="text-[11px] text-accent-warning">{isolationReason}</p>}
    </div>
  );
};
