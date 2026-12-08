/**
 * InstrumentSelector - FT2-style instrument selector for toolbar
 * Matches the Position/Pattern selector styling with dropdown capability
 */

import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useUIStore } from '@stores/useUIStore';
import { useShallow } from 'zustand/react/shallow';
import { useInstrumentTypeStore } from '@stores/useInstrumentTypeStore';
import { instrumentTypeLabel, instrumentTypeColor } from '@/bridge/analysis/AudioSetInstrumentMap';
import { getInstrumentSynthInfo } from '@constants/synthCategories';
import * as LucideIcons from 'lucide-react';
import { useClickOutside } from '@hooks/useClickOutside';
import { instrumentDisplayName } from '@/lib/instruments/instrumentDisplayName';

type InstrumentSelectorProps = Record<string, never>;

export const InstrumentSelector: React.FC<InstrumentSelectorProps> = () => {
  const { instruments, currentInstrumentId, setCurrentInstrument } = useInstrumentStore(
    useShallow(s => ({
      instruments: s.instruments,
      currentInstrumentId: s.currentInstrumentId,
      setCurrentInstrument: s.setCurrentInstrument,
    }))
  );

  const cedResults = useInstrumentTypeStore(s => s.results);
  const useHexNumbers = useUIStore(s => s.useHexNumbers);

  const [showDropdown, setShowDropdown] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const valueRef = useRef(currentInstrumentId ?? 0);

  // Keep ref in sync
  useEffect(() => {
    valueRef.current = currentInstrumentId ?? 0;
  }, [currentInstrumentId]);

  const sortedInstruments = useMemo(
    () => [...instruments].sort((a, b) => a.id - b.id),
    [instruments]
  );

  // Close dropdown when clicking outside
  useClickOutside(dropdownRef, () => setShowDropdown(false), { enabled: showDropdown });

  // Navigate to next/prev instrument
  const navigateInstrument = useCallback((direction: 1 | -1) => {
    const currentIndex = sortedInstruments.findIndex((i) => i.id === valueRef.current);
    if (currentIndex === -1) return;

    const newIndex = currentIndex + direction;
    if (newIndex >= 0 && newIndex < sortedInstruments.length) {
      const newId = sortedInstruments[newIndex].id;
      valueRef.current = newId;
      setCurrentInstrument(newId);
    }
  }, [sortedInstruments, setCurrentInstrument]);

  // Hold-to-repeat refs
  const repeatIntervalRef = useRef<number | null>(null);
  const repeatTimeoutRef = useRef<number | null>(null);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (repeatIntervalRef.current) clearInterval(repeatIntervalRef.current);
      if (repeatTimeoutRef.current) clearTimeout(repeatTimeoutRef.current);
    };
  }, []);

  const startRepeat = useCallback((action: () => void) => {
    action();
    if (repeatTimeoutRef.current) clearTimeout(repeatTimeoutRef.current);
    if (repeatIntervalRef.current) clearInterval(repeatIntervalRef.current);
    repeatTimeoutRef.current = window.setTimeout(() => {
      repeatIntervalRef.current = window.setInterval(action, 80);
    }, 300);
  }, []);

  const stopRepeat = useCallback(() => {
    if (repeatTimeoutRef.current) {
      clearTimeout(repeatTimeoutRef.current);
      repeatTimeoutRef.current = null;
    }
    if (repeatIntervalRef.current) {
      clearInterval(repeatIntervalRef.current);
      repeatIntervalRef.current = null;
    }
  }, []);

  // Get icon component dynamically
  const getIcon = (iconName: string) => {
    const Icon = (LucideIcons as unknown as Record<string, LucideIcons.LucideIcon>)[iconName];
    return Icon || LucideIcons.Music2;
  };

  const handleSelect = (id: number) => {
    setCurrentInstrument(id);
    setShowDropdown(false);
  };

  const formatValue = (val: number): string => {
    return useHexNumbers
      ? val.toString(16).toUpperCase().padStart(2, '0')
      : val.toString(10).padStart(2, '0');
  };

  return (
    <div className="ft2-numeric-group relative" ref={dropdownRef}>
      <span className="ft2-numeric-label">Instr:</span>

      {/* Clickable value that opens dropdown */}
      {/* Same element and classes as FT2NumericInput's value, so every look styles it like its siblings */}
      <span
        role="button"
        tabIndex={0}
        className="ft2-numeric-value ft2-numeric-value-clickable"
        onClick={() => setShowDropdown(!showDropdown)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setShowDropdown(!showDropdown); } }}
        title="Select instrument"
      >
        {formatValue(currentInstrumentId ?? 0)}
      </span>

      {/* Up/Down arrows */}
      <div className="ft2-numeric-arrows">
        <button
          className="ft2-arrow ft2-arrow-up"
          onMouseDown={() => startRepeat(() => navigateInstrument(1))}
          onMouseUp={stopRepeat}
          onMouseLeave={stopRepeat}
          onTouchStart={() => startRepeat(() => navigateInstrument(1))}
          onTouchEnd={stopRepeat}
          title="Previous instrument"
        >
          <span className="ft2-arrow-icon">&#9650;</span>
        </button>
        <button
          className="ft2-arrow ft2-arrow-down"
          onMouseDown={() => startRepeat(() => navigateInstrument(-1))}
          onMouseUp={stopRepeat}
          onMouseLeave={stopRepeat}
          onTouchStart={() => startRepeat(() => navigateInstrument(1))}
          onTouchEnd={stopRepeat}
          title="Next instrument"
        >
          <span className="ft2-arrow-icon">&#9660;</span>
        </button>
      </div>

      {/* Dropdown list */}
      {showDropdown && (
        <div className="absolute top-full left-0 mt-1 w-56 max-h-64 overflow-y-auto bg-dark-bgTertiary border border-dark-border rounded shadow-xl z-[99990] scrollbar-modern">
          {sortedInstruments.map((instrument) => {
            const info = getInstrumentSynthInfo(instrument);
            const IconComponent = getIcon(info.icon);
            const isSelected = instrument.id === currentInstrumentId;

            return (
              <div
                key={instrument.id}
                onClick={() => handleSelect(instrument.id)}
                className={`
                  flex items-center gap-2 px-3 py-2 cursor-pointer transition-colors
                  ${isSelected
                    ? 'bg-accent-primary/20 text-text-primary'
                    : 'hover:bg-dark-bgHover text-text-secondary'
                  }
                `}
              >
                <span className="font-mono text-xs w-5 text-text-muted">
                  {formatValue(instrument.id)}
                </span>
                <IconComponent size={12} className={info.color} />
                <span className="flex-1 text-xs truncate">{instrumentDisplayName(instrument)}</span>
                {(() => {
                  const r = cedResults.get(instrument.id);
                  return r && r.instrumentType !== 'unknown' ? (
                    <span className={`text-[9px] font-mono ${instrumentTypeColor(r.instrumentType)}`}>
                      {instrumentTypeLabel(r.instrumentType)}
                    </span>
                  ) : null;
                })()}
                <span className="text-[10px] text-text-muted font-mono">
                  {info.shortName}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
