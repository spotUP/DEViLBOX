/**
 * ModalFooter - Standard modal footer with button alignment
 */

import React from 'react';

interface ModalFooterProps {
  children: React.ReactNode;
  theme?: 'modern' | 'retro';
  align?: 'left' | 'center' | 'right' | 'between';
}

export const ModalFooter: React.FC<ModalFooterProps> = ({
  children,
  theme = 'modern',
  align = 'right',
}) => {
  // Theme-based classes
  const themeClasses = theme === 'retro'
    ? 'bg-ft2-header border-ft2-border'
    : 'bg-dark-bgSecondary border-dark-border';

  const borderClasses = theme === 'retro' ? 'border-t-2' : 'border-t';

  // Alignment classes
  const alignmentMap = {
    left: 'justify-start',
    center: 'justify-center',
    right: 'justify-end',
    between: 'justify-between',
  };

  // The row wraps: on a phone four buttons are wider than the dialog, and the last one (Done) was cut off.
  return (
    <div data-ui="modal-footer" className={`flex flex-wrap shrink-0 gap-2 ${theme === 'retro' ? 'px-4 py-3' : 'px-3 py-2'} ${borderClasses} ${themeClasses} ${alignmentMap[align]}`}>
      {children}
    </div>
  );
};
