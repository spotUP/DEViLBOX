/**
 * FlagCell - Flexible cell for TB-303/TT-303 articulation flags
 * Values: 0=empty, 1=accent, 2=slide, 3=mute, 4=hammer, 5=tie
 */

import React from 'react';

interface FlagCellProps {
  value?: number; // 0=empty, 1=accent, 2=slide, 3=mute, 4=hammer, 5=tie
  isActive: boolean;
}

export const FlagCell: React.FC<FlagCellProps> = ({ value, isActive }) => {
  const baseClasses = 'w-6 h-5 flex items-center justify-center rounded text-xs font-mono transition-colors';
  const activeClasses = isActive ? 'bg-accent-primary/30 ring-1 ring-accent-primary' : '';

  let displayText = '.';
  let valueClasses = 'text-text-muted/40';
  let title = 'Empty (A=accent, S=slide, M=mute, H=hammer, T=tie)';

  if (value === 1) {
    // Accent
    displayText = 'A';
    valueClasses = 'text-tracker-cell-accent bg-tracker-cell-accent/20';
    title = 'Accent ON';
  } else if (value === 2) {
    // Slide
    displayText = 'S';
    valueClasses = 'text-tracker-cell-slide bg-tracker-cell-slide/20';
    title = 'Slide ON';
  } else if (value === 3) {
    // Mute (TT-303 extension)
    displayText = 'M';
    valueClasses = 'text-accent-warning bg-accent-warning/20';
    title = 'Mute ON (TT-303: silent step)';
  } else if (value === 4) {
    // Hammer (TT-303 extension)
    displayText = 'H';
    valueClasses = 'text-accent-highlight bg-accent-highlight/20';
    title = 'Hammer ON (TT-303: legato without glide)';
  } else if (value === 5) {
    // Tie (TT-303 note held)
    displayText = 'T';
    valueClasses = 'text-accent-secondary bg-accent-secondary/20';
    title = 'Tie ON (TT-303: note held through the next step)';
  }

  return (
    <div
      className={`${baseClasses} ${activeClasses} ${valueClasses}`}
      title={title}
    >
      {displayText}
    </div>
  );
};
