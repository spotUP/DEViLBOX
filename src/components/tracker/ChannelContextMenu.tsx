/**
 * ChannelContextMenu - Dropdown (dots) button for channel operations.
 * Items come from useChannelMenuItems, shared with the right-click menus.
 */

import React from 'react';
import { Menu } from 'lucide-react';
import { DropdownButton, type MenuItemType } from '@components/common/ContextMenu';
import { CHANNEL_HEADER_BUTTON_CLASS } from './channelHeaderFit';
import { useLiveModeStore } from '@stores/useLiveModeStore';
import type { ChannelData } from '@typedefs/tracker';
import { useChannelMenuItems, type ChannelMenuHandlers } from './useChannelMenuItems';

interface ChannelContextMenuProps extends ChannelMenuHandlers {
  channelIndex: number;
  channel: ChannelData;
  patternId: string;
  patternLength: number;
  /** Header too narrow: this is the one menu button, a hamburger with `extraItems` on top. */
  compact?: boolean;
  /** The header buttons folded into this menu (colour, automation lanes), shown first. */
  extraItems?: MenuItemType[];
}

export const ChannelContextMenu: React.FC<ChannelContextMenuProps> = ({
  channelIndex,
  channel,
  patternId,
  patternLength: _patternLength,
  compact = false,
  extraItems,
  ...handlers
}) => {
  const isLiveMode = useLiveModeStore((s) => s.isLiveMode);
  const buildMenuItems = useChannelMenuItems(channelIndex, channel, patternId, handlers);
  return (
    <DropdownButton
      items={extraItems?.length ? () => [...extraItems, { type: 'divider' }, ...buildMenuItems()] : buildMenuItems}
      dataUi="button"
      title={compact ? 'Channel Actions' : 'Channel Menu'}
      className={`
        ${CHANNEL_HEADER_BUTTON_CLASS}
        ${isLiveMode
          ? 'text-accent-error hover:bg-accent-error/20'
          : 'text-text-muted hover:text-text-primary hover:bg-dark-bgHover'
        }
      `}
    >
      {compact ? <Menu size={12} /> : (
      <svg
        width="12"
        height="12"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="12" cy="12" r="1" />
        <circle cx="12" cy="5" r="1" />
        <circle cx="12" cy="19" r="1" />
      </svg>
      )}
    </DropdownButton>
  );
};

