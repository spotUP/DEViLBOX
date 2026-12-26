/**
 * ChannelColorPicker - Popup for selecting channel background colors
 * Uses portal to render popup outside overflow containers
 */

import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Palette, X } from 'lucide-react';
import { CHANNEL_COLORS } from '@typedefs';
import { CHANNEL_HEADER_BUTTON_CLASS } from './channelHeaderFit';
import { Button } from '../ui/Button';

interface ChannelColorPickerProps {
  currentColor: string | null;
  onColorSelect: (color: string | null) => void;
  title?: string;
  /** With it, "no colour" is a labelled action under the swatches instead of the X swatch. */
  resetLabel?: string;
  /** Extra classes for the trigger button (the phone header makes it a 44 px target). */
  buttonClassName?: string;
}

export const ChannelColorPicker: React.FC<ChannelColorPickerProps> = ({
  currentColor,
  onColorSelect,
  title = 'Channel Color',
  resetLabel,
  buttonClassName = '',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [popupPosition, setPopupPosition] = useState({ top: 0, left: 0 });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);

  // Update popup position when opened
  useEffect(() => {
    if (isOpen && buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      setPopupPosition({
        top: rect.bottom + 4,
        left: rect.left,
      });
    }
  }, [isOpen]);

  // Close popup when clicking outside (pointerdown for touch device compat)
  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (e: PointerEvent) => {
      if (
        popupRef.current &&
        !popupRef.current.contains(e.target as Node) &&
        buttonRef.current &&
        !buttonRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    document.addEventListener('pointerdown', handleClickOutside);
    return () => {
      document.removeEventListener('pointerdown', handleClickOutside);
    };
  }, [isOpen]);

  // Close on escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('keydown', handleKeyDown);
      return () => document.removeEventListener('keydown', handleKeyDown);
    }
  }, [isOpen]);

  const handleButtonClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setIsOpen(!isOpen);
  };

  const handleColorClick = (color: string | null, e: React.MouseEvent) => {
    e.stopPropagation();
    onColorSelect(color);
    setIsOpen(false);
  };

  const popup = isOpen ? (
    <div
      ref={popupRef}
      className="fixed bg-dark-bgSecondary border border-dark-border rounded-lg shadow-xl p-2 animate-fade-in"
      style={{
        top: popupPosition.top,
        left: popupPosition.left,
        zIndex: 9999,
        minWidth: '140px',
      }}
    >
      <div className="text-xs text-text-muted mb-2 px-1">{title}</div>
      <div className="grid grid-cols-4 gap-1">
        {CHANNEL_COLORS.filter((color) => color !== null || !resetLabel).map((color, idx) => (
          <Button variant="default" size="sm"
            key={idx}
            type="button"
            onClick={(e) => handleColorClick(color, e)}
            className={`w-7 h-7 rounded border-2 transition-all flex items-center justify-center ${
              currentColor === color
                ? 'border-accent-primary scale-110'
                : 'border-transparent hover:border-dark-borderLight hover:scale-105'
            }`}
            style={{
              backgroundColor: color || 'transparent',
            }}
            title={color ? color : 'No color'}
          >
            {color === null && (
              <X size={14} className="text-text-muted" />
            )}
          </Button>
        ))}
      </div>
      {resetLabel && (
        <Button variant="ghost" size="sm" type="button" className="mt-2 w-full text-[10px] font-mono" onClick={(e) => handleColorClick(null, e)}>
          {resetLabel}
        </Button>
      )}
    </div>
  ) : null;

  return (
    <>
      <button data-ui="button"
        ref={buttonRef}
        type="button"
        onClick={handleButtonClick}
        className={`${CHANNEL_HEADER_BUTTON_CLASS} ${buttonClassName} ${
          currentColor
            ? 'text-text-primary'
            : 'text-text-muted hover:text-text-primary hover:bg-dark-bgHover'
        }`}
        style={currentColor ? { color: currentColor } : undefined}
        title={title}
      >
        <Palette size={12} />
      </button>
      {popup && createPortal(popup, document.body)}
    </>
  );
};
