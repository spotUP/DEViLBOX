/** The icon tile and name in a synth panel's header, in the synth's NKS category colour (Silver Night Colour: in the lamp's colour, litPlateCss). */
import React from 'react';
import { useSynthTypeColor } from '@hooks/useInstrumentCategoryColor';
import type { SynthType } from '@typedefs/instrument';

interface SynthTypeProps {
  synthType: SynthType;
  children: React.ReactNode;
}

/** The colour is fitted for contrast on the panel, so the icon takes the panel's own colour. */
export const SynthTypeTile: React.FC<SynthTypeProps> = ({ synthType, children }) => {
  const color = useSynthTypeColor()(synthType);
  return (
    <div
      data-lamp-tile
      className="p-2 rounded-lg shadow-lg text-dark-bgSecondary"
      style={{ backgroundImage: `linear-gradient(to bottom right, ${color}, color-mix(in srgb, ${color} 75%, var(--color-text)))` }}
    >
      {children}
    </div>
  );
};

export const SynthTypeTitle: React.FC<SynthTypeProps & { className: string }> = ({ synthType, className, children }) => (
  <h2 data-lamp-print className={className} style={{ color: useSynthTypeColor()(synthType) }}>{children}</h2>
);
