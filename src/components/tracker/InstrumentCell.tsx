/**
 * InstrumentCell - Displays and edits instrument number (01-80 hex, 01-128 decimal)
 * XM-compatible: 0 = no instrument, 1-128 = valid instruments
 */

import React from 'react';
import { useUIStore } from '@stores/useUIStore';
import type { InstrumentValue } from '@typedefs';

interface InstrumentCellProps {
  value: InstrumentValue;
  isActive: boolean;
  isEmpty: boolean;
  digitIndex?: number; // FT2: Which character is under cursor (0-1)
}

export const InstrumentCell: React.FC<InstrumentCellProps> = React.memo(
  ({ value, isActive, isEmpty, digitIndex = 0 }) => {
    const useHexNumbers = useUIStore((state) => state.useHexNumbers);

    // XM format: 0 = no instrument, 1-128 = valid
    const displayValue = value !== null && value !== 0
      ? useHexNumbers
        ? value.toString(16).toUpperCase().padStart(2, '0')
        : value.toString(10).padStart(2, '0')
      : '..';

    const colorClass = isEmpty ? 'text-text-muted' : 'text-accent-warning';

    const cellStyle = {
      width: '28px',
      minWidth: '28px',
      maxWidth: '28px',
      display: 'inline-block' as const,
      textAlign: 'left' as const,
      overflow: 'hidden' as const,
      whiteSpace: 'nowrap' as const,
    };

    // FT2-style: Highlight only the character under the cursor
    if (isActive && displayValue !== '..') {
      const chars = displayValue.split('');
      return (
        <span className={`tracker-cell ${colorClass}`} style={cellStyle}>
          {chars.map((char, i) => (
            <span
              key={i}
              className={
                i === digitIndex
                  ? 'bg-accent-primary font-bold rounded-sm'
                  : ''
              }
              style={{
                color: i === digitIndex ? 'var(--color-text)' : undefined
              }}
            >
              {char}
            </span>
          ))}
        </span>
      );
    }

    return (
      <span
        className={`tracker-cell ${colorClass} ${
          isActive ? 'bg-accent-primary font-bold rounded-sm' : ''
        }`}
        style={{
          ...cellStyle,
          color: isActive ? 'var(--color-text)' : undefined
        }}
      >
        {displayValue}
      </span>
    );
  }
);

InstrumentCell.displayName = 'InstrumentCell';
