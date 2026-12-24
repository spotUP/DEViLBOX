/**
 * TB303Controls - Control panel for TB-303 acid bass synthesizer
 *
 * Extracted from VisualTB303Editor for use in the unified editor.
 * Contains filter, oscillator, slide, and Devil Fish modification controls.
 */

import React from 'react';
import type { TB303Config } from '@typedefs/instrument';
import { DB303ResponsivePanel } from './DB303ResponsivePanel';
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
  return (
        <DB303ResponsivePanel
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
