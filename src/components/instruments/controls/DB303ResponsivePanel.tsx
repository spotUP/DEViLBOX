/**
 * The DB303 panel for the screen it is on: a phone in portrait gets the panel laid out for its width
 * (DB303PhonePanel), every other screen the desktop panel, as large as the editor shows it whole. Same hook, same props, same controls.
 * Every host of the DB303 panel uses this component, so the width rule is written once.
 */
import React from 'react';
import { usePhonePortrait } from '@hooks/useBreakpoint';
import { PanelFill } from '../hardware/PanelFill';
import { JC303StyledKnobPanel } from './JC303StyledKnobPanel';
import { DB303PhonePanel } from './DB303PhonePanel';
import type { DB303PanelProps } from './useDB303Panel';

export const DB303ResponsivePanel: React.FC<DB303PanelProps> = (props) =>
  usePhonePortrait() ? <DB303PhonePanel {...props} /> : <PanelFill width={775} height={560}><JC303StyledKnobPanel {...props} /></PanelFill>;
