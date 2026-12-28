/**
 * Switch3Way - 3-position switch control styled like hardware toggles
 */

import React from 'react';
import { resolveControlTone, type ControlTone } from '@components/ui/controlColor';

interface Switch3WayProps<T extends string> {
  label: string;
  value: T;
  options: [T, T, T]; // [left, center, right]
  labels?: [string, string, string]; // Display labels for each position
  onChange: (value: T) => void;
  color?: string;
  /**
   * The control's colour, by NAME.
   *
   * Prefer this over `color`. A name follows the theme; a hex does not, and
   * 1,822 call sites passing raw hex is why these controls stopped matching
   * the rest of DEViLBOX. `tone` wins when both are given.
   */
  tone?: ControlTone;
  title?: string;
}

// PERFORMANCE: Memoize Switch3Way to prevent re-renders
const Switch3WayComponent = <T extends string>({
  label,
  value,
  options,
  labels,
  onChange,
  color: colorProp,
  tone,
  title,
}: Switch3WayProps<T>) => {
  const resolvedColor = resolveControlTone(tone, colorProp, '#00d4aa');
  const color = resolvedColor;
  const inactiveColor = 'var(--color-text-muted)';

  const currentIndex = options.indexOf(value);
  const position = currentIndex === -1 ? 1 : currentIndex; // Default to center

  return (
    <div className="switch3way-container" title={title}>
      <div className="switch3way-label">{label}</div>
      <div className="switch3way-track">
        {/* Option labels */}
        <div className="switch3way-options">
          {options.map((opt, idx) => (
            <button
              key={opt}
              className={`switch3way-option ${position === idx ? 'switch3way-option-active' : ''}`}
              onClick={() => onChange(opt)}
              style={{
                color: position === idx ? color : inactiveColor,
                textShadow: position === idx ? `0 0 4px ${color}80` : 'none',
              }}
            >
              {labels ? labels[idx] : opt}
            </button>
          ))}
        </div>
        {/* Slider indicator */}
        <div
          className="switch3way-indicator"
          style={{
            // The indicator is a third of the track wide: it stands under the chosen third (at position / 2 it left the track on the right).
            left: `${(position / 3) * 100}%`,
            backgroundColor: color,
            boxShadow: `0 0 6px ${color}`,
          }}
        />
      </div>
    </div>
  );
};

// Export memoized version with displayName
export const Switch3Way = React.memo(Switch3WayComponent, (prevProps, nextProps) => {
  return (
    prevProps.value === nextProps.value &&
    prevProps.label === nextProps.label &&
    prevProps.color === nextProps.color &&
    JSON.stringify(prevProps.options) === JSON.stringify(nextProps.options)
  );
}) as typeof Switch3WayComponent;

(Switch3Way as { displayName?: string }).displayName = 'Switch3Way';
