/**
 * ModalHeader - Standard modal header with title, icon, and close button
 */

import React from 'react';
import { X } from 'lucide-react';

interface ModalHeaderProps {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  onClose?: () => void;
  theme?: 'modern' | 'retro';
  showCloseButton?: boolean;
  className?: string;
  /** Header actions (toolbars, switches), shown between the title and the close button. */
  children?: React.ReactNode;
}

export const ModalHeader: React.FC<ModalHeaderProps> = ({
  title,
  subtitle,
  icon,
  onClose,
  theme = 'modern',
  showCloseButton = true,
  className = '',
  children,
}) => {
  // Theme-based classes
  const themeClasses = theme === 'retro'
    ? 'bg-ft2-header border-ft2-border text-ft2-highlight'
    : 'bg-dark-bgSecondary border-dark-border text-text-primary';

  const borderClasses = theme === 'retro' ? 'border-b-2' : 'border-b';

  const closeButtonClasses = theme === 'retro'
    ? 'p-1 shrink-0 hover:bg-ft2-border transition-colors text-ft2-text hover:text-ft2-highlight focus:outline-none'
    : 'w-6 h-6 shrink-0 inline-flex items-center justify-center rounded text-text-secondary hover:bg-dark-bgHover hover:text-text-primary transition-colors focus:outline-none';

  return (
    <div data-ui="modal-header" className={`flex items-center justify-between ${theme === 'retro' ? 'px-4 py-3' : 'min-h-9 pl-3 pr-1.5 py-1'} ${borderClasses} ${themeClasses} ${className}`}>
      <div className="flex items-center gap-2 min-w-0 sm:shrink-0">
        {icon && (
          <div className={theme === 'retro' ? 'text-accent-primary' : 'text-text-secondary'}>
            {icon}
          </div>
        )}
        <div className="flex flex-col">
          <h2 className={theme === 'retro' ? 'font-bold tracking-wide text-sm' : 'text-xs font-medium text-text-primary'}>
            {title}
          </h2>
          {subtitle && (
            <p className={theme === 'retro' ? 'text-text-secondary text-xs' : 'text-[11px] text-text-muted'}>
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {children && <div className="flex flex-1 flex-wrap min-w-0 items-center justify-between gap-x-4 gap-y-1 mx-4">{children}</div>}
      {showCloseButton && onClose && (
        <button
          onClick={onClose}
          data-ui="modal-close"
          className={closeButtonClasses}
          aria-label="Close"
          title="Close (Esc)"
        >
          <X size={16} />
        </button>
      )}
    </div>
  );
};
