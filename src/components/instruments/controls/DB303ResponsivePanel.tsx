/**
 * The DB303 panel for the screen it is on: a phone in portrait gets the panel laid out for its width
 * (DB303PhonePanel), every other screen the desktop panel, as large as the editor shows it whole. Same hook, same props, same controls.
 * Every host of the DB303 panel uses this component, so the width rule is written once.
 * The desktop panel is the drawn hardware unit (TB303DevilFishPanel); the Silver 303 themes keep their own panel
 * (JC303StyledKnobPanel) exactly as it was.
 */
import React from 'react';
import { usePhonePortrait } from '@hooks/useBreakpoint';
import { PanelFill } from '../hardware/PanelFill';
import { JC303StyledKnobPanel } from './JC303StyledKnobPanel';
import { DB303PhonePanel } from './DB303PhonePanel';
import { TB303DevilFishPanel, TB303_HARDWARE_WIDTH, TB303_HARDWARE_HEIGHT } from '../hardware/TB303DevilFishPanel';
import { useThemeStore } from '@stores/useThemeStore';
import { SILVER_THEME_ID } from '@components/mobile-mock/mobileMockFlag';
import type { DB303PanelProps } from './useDB303Panel';

export const DB303ResponsivePanel: React.FC<DB303PanelProps> = (props) => {
  const silver = useThemeStore((s) => s.currentThemeId.startsWith(SILVER_THEME_ID));
  const phone = usePhonePortrait();
  if (phone) return <DB303PhonePanel {...props} />;
  if (silver) return <PanelFill width={775} height={560}><JC303StyledKnobPanel {...props} /></PanelFill>;
  return <PanelFill width={TB303_HARDWARE_WIDTH} height={TB303_HARDWARE_HEIGHT}><TB303DevilFishPanel {...props} /></PanelFill>;
};
