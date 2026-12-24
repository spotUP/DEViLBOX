/**
 * Toggle - On/Off switch: a flat rectangular track, colours from the theme tokens
 */

import React from 'react';
import { resolveControlTone, type ControlTone } from '@components/ui/controlColor';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';

/** Finger size (phones and tablets): the track, and the smallest box the switch may be hit in. */
export const TOUCH_TOGGLE = { width: 52, height: 28, target: 44 } as const;

interface ToggleProps {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
  color?: string;
  /**
   * The control's colour, by NAME.
   *
   * Prefer this over `color`. A name follows the theme; a hex does not, and
   * 1,822 call sites passing raw hex is why these controls stopped matching
   * the rest of DEViLBOX. `tone` wins when both are given.
   */
  tone?: ControlTone;
  size?: 'sm' | 'md';
  /**
   * Draw only the switch; the caller lays the label out itself (a form row
   * with the label beside the switch). `label` still names the button for
   * assistive tech.
   */
  hideLabel?: boolean;
  disabled?: boolean;
  title?: string;
}

// PERFORMANCE: Memoize Toggle to prevent re-renders
export const Toggle: React.FC<ToggleProps> = React.memo(({
  label,
  value,
  onChange,
  color: colorProp,
  tone,
  size = 'md',
  hideLabel = false,
  disabled = false,
  title,
}) => {
  const resolvedColor = resolveControlTone(tone, colorProp, 'var(--color-accent)');
  const color = resolvedColor;
  const offBgColor = 'var(--color-bg)';
  const offBorderColor = 'var(--color-border-light)';
  const thumbOffColor = 'var(--color-text-muted)';

  const sizes = {
    sm: { width: 28, height: 14 },
    md: { width: 34, height: 16 },
  };
  // A finger gets one size, whatever `size` says: 34 x 16 cannot be hit (measured 2026-12-20).
  const { isCoarsePointer: touch } = useResponsiveSafe();
  const { width, height } = touch ? TOUCH_TOGGLE : sizes[size];

  return (
    <div className="toggle-container" data-disabled={disabled || undefined} style={{ minWidth: hideLabel ? width + 4 : width + 10, minHeight: touch ? TOUCH_TOGGLE.target : undefined, justifyContent: touch ? 'center' : undefined, opacity: disabled ? 0.4 : 1 }}>
      {!hideLabel && (
        <div className="toggle-label" style={{ fontSize: 10 }}>
          {label}
        </div>
      )}
      <button
        className={`toggle-switch ${touch ? 'toggle-touch ' : ''}${value ? 'toggle-on' : 'toggle-off'}`}
        onClick={() => !disabled && onChange(!value)}
        disabled={disabled}
        title={title}
        aria-label={label}
        aria-pressed={value}
        style={{
          width,
          height,
          borderRadius: 3,
          padding: 1,
          backgroundColor: value ? color : offBgColor,
          border: `1px solid ${value ? color : offBorderColor}`,
          cursor: disabled ? 'not-allowed' : 'pointer',
        }}
      >
        <div
          className="toggle-thumb"
          style={{
            width: height - 4,
            height: height - 4,
            borderRadius: 2,
            backgroundColor: value ? 'var(--color-text-inverse)' : thumbOffColor,
            // Track inner width = width - 4 (1px border + 1px padding each side); thumb = height - 4.
            transform: `translateX(${value ? width - height : 0}px)`,
            transition: 'transform 120ms ease-out, background-color 120ms',
          }}
        />
      </button>
    </div>
  );
}, (prevProps, nextProps) => {
  return (
    prevProps.value === nextProps.value &&
    prevProps.label === nextProps.label &&
    prevProps.disabled === nextProps.disabled &&
    prevProps.color === nextProps.color &&
    prevProps.size === nextProps.size &&
    prevProps.hideLabel === nextProps.hideLabel
  );
});

Toggle.displayName = 'Toggle';
