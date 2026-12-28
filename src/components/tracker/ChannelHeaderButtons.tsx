/**
 * ChannelHeaderButtons - the button row of an expanded channel header, one
 * copy for the pattern and format headers. When the header is too narrow
 * the colour, automation and collapse buttons fold into one menu button; mute
 * and solo stay. Channels never get narrower than the folded header
 * (channelHeaderMinPx); past that the pattern scrolls.
 */

import React from 'react';
import { Volume2, VolumeX, Headphones, ChevronLeft, Columns, Columns3 } from 'lucide-react';
import { useAutomationStore } from '@stores';
import { useCursorStore } from '@stores/useCursorStore';
import { CHANNEL_COLORS, type ChannelData } from '@typedefs/tracker';
import { DropdownButton, type MenuItemType } from '@components/common/ContextMenu';
import { AutomationParameterPicker } from '@components/automation/AutomationParameterPicker';
import {
  useChannelAutomationParams,
  isChannelAutomationParamActive,
  toggleChannelAutomationParam,
} from '@hooks/useChannelAutomationParams';
import { ChannelContextMenu } from './ChannelContextMenu';
import { ChannelFxChip } from './ChannelFxChip';
import { ChannelLaneReadout } from './ChannelLaneReadout';
import { ChannelColorPicker } from './ChannelColorPicker';
import { effectColumnChoices, hasEffectColumnsButton, type ChannelMenuHandlers } from './useChannelMenuItems';
import { CHANNEL_HEADER_BUTTON_CLASS, channelHeaderShowsAllButtons } from './channelHeaderFit';

/** Names of CHANNEL_COLORS, same order. */
const COLOR_NAMES = ['No Color', 'Red', 'Orange', 'Yellow', 'Green', 'Teal', 'Cyan', 'Blue', 'Purple', 'Pink', 'Gray'];

const IDLE = 'text-text-muted hover:text-text-primary hover:bg-dark-bgHover';

export interface ChannelHeaderButtonsProps {
  channelIndex: number;
  channel: ChannelData;
  patternId: string;
  patternLength: number;
  /** Width of the whole header (px): decides between the button row and the menu button. */
  headerWidth: number;
  /** Room the label group needs (channel number, VU meter, role chip), FX chip included. */
  labelMinPx: number;
  /** Show the "+" automation lane picker; its channel index is offset for format headers. */
  automationChannelIndex: number | null;
  /** Show the channel focus button (this channel alone with its automation lanes beside it). */
  canFocusLanes?: boolean;
  menuHandlers: ChannelMenuHandlers;
  onColor: (color: string | null) => void;
  onMute: () => void;
  onSolo: () => void;
  onCollapse: () => void;
}

/** Focus this channel with its lanes, or return to all channels. The cursor goes along, so typing stays in view. */
function toggleChannelFocus(automationChannelIndex: number, channelIndex: number): void {
  const store = useAutomationStore.getState();
  const on = store.focusChannel === automationChannelIndex;
  store.setFocusChannel(on ? null : automationChannelIndex);
  if (!on) useCursorStore.getState().moveCursorToChannel(channelIndex);
}

/** Colour and automation-lane entries: the buttons that have no item in the channel menu yet. */
const OverflowMenu: React.FC<ChannelHeaderButtonsProps> = (p) => {
  const autoIndex = p.automationChannelIndex ?? -1;
  const { params } = useChannelAutomationParams(autoIndex);
  const focused = useAutomationStore((s) => s.focusChannel === autoIndex);
  const extra: MenuItemType[] = [
    {
      id: 'color',
      label: 'Color',
      submenu: CHANNEL_COLORS.map((color, i) => ({
        id: `color-${i}`,
        label: COLOR_NAMES[i] ?? color ?? 'No Color',
        radio: true,
        checked: (p.channel.color ?? null) === color,
        onClick: () => p.onColor(color),
      })),
    },
  ];
  if (hasEffectColumnsButton(p.channel)) extra.push({ id: 'effect-columns', label: 'Effect Columns', submenu: effectColumnChoices(p.channelIndex, p.channel) });
  if (p.automationChannelIndex !== null && params.length > 0) {
    extra.push({
      id: 'automation-lanes',
      label: 'Add Automation Lane',
      submenu: params.map((param) => ({
        id: `lane-${param.key}`,
        label: param.name,
        checked: isChannelAutomationParamActive(autoIndex, p.patternId, param.key),
        onClick: () => toggleChannelAutomationParam(autoIndex, p.patternId, param.key),
      })),
    });
  }
  if (p.canFocusLanes && p.automationChannelIndex !== null) {
    extra.push({
      id: 'focus-lanes',
      label: focused ? 'Show All Channels' : 'Focus Channel Lanes',
      onClick: () => toggleChannelFocus(autoIndex, p.channelIndex),
    });
  }
  return (
    <ChannelContextMenu
      compact
      extraItems={extra}
      channelIndex={p.channelIndex}
      channel={p.channel}
      patternId={p.patternId}
      patternLength={p.patternLength}
      {...p.menuHandlers}
    />
  );
};

export const ChannelHeaderButtons: React.FC<ChannelHeaderButtonsProps> = (p) => {
  const { channel } = p;
  const focusIndex = p.canFocusLanes ? p.automationChannelIndex : null;
  const focused = useAutomationStore((s) => focusIndex !== null && s.focusChannel === focusIndex);
  const muteButton = (
    <button data-ui="button"
      onClick={p.onMute}
      className={`${CHANNEL_HEADER_BUTTON_CLASS} ${channel.muted ? 'bg-accent-error/20 text-accent-error' : IDLE}`}
      title={channel.muted ? 'Unmute' : 'Mute'}
    >
      {channel.muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
    </button>
  );
  const soloButton = (
    <button data-ui="button"
      onClick={p.onSolo}
      className={`${CHANNEL_HEADER_BUTTON_CLASS} ${channel.solo ? 'bg-accent-primary/20 text-accent-primary' : IDLE}`}
      title={channel.solo ? 'Unsolo' : 'Solo'}
    >
      <Headphones size={12} />
    </button>
  );
  // The channel's lanes by name and value; it gives way (truncates) before the buttons do.
  const lanes = (
    <>
      {p.automationChannelIndex !== null && (
        <ChannelLaneReadout channelIndex={p.automationChannelIndex} patternId={p.patternId || undefined} patternLength={p.patternLength} />
      )}
      <ChannelFxChip channelIndex={p.channelIndex} />
    </>
  );
  const effectColumns = hasEffectColumnsButton(channel);
  if (!channelHeaderShowsAllButtons(p.headerWidth, p.labelMinPx, p.automationChannelIndex !== null, focusIndex !== null, effectColumns)) {
    return (
      <>
        {lanes}
        <div className="flex items-center gap-1 flex-shrink-0 ml-1">
          {muteButton}
          {soloButton}
          <OverflowMenu {...p} />
        </div>
      </>
    );
  }
  return (
    <>
    {lanes}
    <div className="flex items-center gap-1 flex-shrink-0 ml-1">
      {p.automationChannelIndex !== null && (
        <AutomationParameterPicker inline channelIndex={p.automationChannelIndex} patternId={p.patternId || undefined} buttonTitle="Add automation lane" />
      )}
      {focusIndex !== null && (
        <button data-ui="button"
          onClick={() => toggleChannelFocus(focusIndex, p.channelIndex)}
          className={`${CHANNEL_HEADER_BUTTON_CLASS} ${focused ? 'bg-accent-primary/20 text-accent-primary' : IDLE}`}
          title={focused ? 'Show All Channels' : 'Focus Channel Lanes'}
          aria-label={focused ? 'Show All Channels' : 'Focus Channel Lanes'}
          aria-pressed={focused}
        >
          <Columns3 size={12} />
        </button>
      )}
      {effectColumns && (
        <DropdownButton
          items={() => effectColumnChoices(p.channelIndex, channel)}
          dataUi="button"
          title="Effect Columns"
          className={`${CHANNEL_HEADER_BUTTON_CLASS} ${IDLE}`}
        >
          <Columns size={12} />
        </DropdownButton>
      )}
      <ChannelContextMenu
        channelIndex={p.channelIndex}
        channel={channel}
        patternId={p.patternId}
        patternLength={p.patternLength}
        {...p.menuHandlers}
      />
      <ChannelColorPicker currentColor={channel.color} onColorSelect={p.onColor} />
      {muteButton}
      {soloButton}
      <button data-ui="button"
        onClick={p.onCollapse}
        className={`${CHANNEL_HEADER_BUTTON_CLASS} ${IDLE}`}
        title="Collapse Channel"
      >
        <ChevronLeft size={12} />
      </button>
    </div>
    </>
  );
};
