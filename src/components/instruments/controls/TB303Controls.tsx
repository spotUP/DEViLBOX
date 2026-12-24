/**
 * TB303Controls - Control panel for TB-303 acid bass synthesizer
 *
 * Extracted from VisualTB303Editor for use in the unified editor.
 * Contains filter, oscillator, slide, and Devil Fish modification controls.
 */

import React from 'react';
import type { TB303Config } from '@typedefs/instrument';
import { JC303StyledKnobPanel } from './JC303StyledKnobPanel';
import { DB303PhonePanel } from './DB303PhonePanel';
import { useBreakpoint } from '@hooks/useBreakpoint';
import { BUZZ3O3_PARAMS } from '@engine/buzzmachines/buzz3o3Params';

interface TB303ControlsProps {
  config: TB303Config;
  onChange: (updates: Partial<TB303Config>) => void;
  onPresetLoad?: (preset: Partial<TB303Config>) => void;
  /** Show the filter curve visualization at top */
  showFilterCurve?: boolean;
  /** Show the TB303 branding header */
  showHeader?: boolean;
  /** Use the JC303 styled panel */
  isJC303?: boolean;
  /** Oomek Aggressor 3o3: enables only the controls the machine has (BUZZ3O3_PARAMS). */
  isBuzz3o3?: boolean;
  /** Panel title; hides the DB-303/JC-303 engine pick. */
  title?: string;
}

export const TB303Controls: React.FC<TB303ControlsProps> = ({
  config,
  onChange,
  onPresetLoad,
  isBuzz3o3 = false,
  title,
}) => {
  // A phone in portrait gets the panel laid out for its width; same hook, same controls (DB303PhonePanel).
  const { isPhone, width, height } = useBreakpoint();
  const Panel = isPhone && height >= width ? DB303PhonePanel : JC303StyledKnobPanel;
  return (
        <Panel
          config={config}
          onChange={onChange}
          onPresetLoad={onPresetLoad}
          isBuzz3o3={isBuzz3o3}
          enabledParams={isBuzz3o3 ? BUZZ3O3_PARAMS : undefined}
          waveformSwitch={isBuzz3o3}
          title={title}
        />  );
};

export default TB303Controls;
