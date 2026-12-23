/**
 * EffectPicker - Visual popup for selecting FT2 effect commands
 * Shows all effects organized by category with descriptions
 */

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { X } from 'lucide-react';
import {
  FT2_EFFECT_DESCRIPTIONS,
  FT2_E_COMMAND_DESCRIPTIONS,
  EFFECT_CATEGORY_COLORS,
  type EffectCategory,
  type EffectDescription,
} from '@utils/ft2EffectDescriptions';
import { hasFurnaceEffects, getAllFurnaceEffects } from '@utils/furnaceEffectDescriptions';
import { HelpCircle } from 'lucide-react';
import { useRegisterOpenModal } from '@components/ui/useRegisterOpenModal';

interface EffectPickerProps {
  isOpen: boolean;
  position?: { x: number; y: number };
  onSelect: (effTyp: number, eff: number) => void;
  onClose: () => void;
  /** Optional synth type to show platform-specific effects */
  synthType?: string;
  /** Effect codes the export target keeps on this channel; others are greyed out (still selectable). */
  allowedEffects?: ReadonlySet<number>;
  /** Song format check (caps.effectFits): effects the format cannot store are hidden. */
  effectFits?: (effTyp: number) => boolean;
  /** Sub-effects of 8xy the song's player has (ProTracker 4.1); they replace the panning entry. */
  subEffects?: readonly EffectDescription[];
}

/** Tooltip on effects outside `allowedEffects`. */
export const DROPPED_EFFECT_TOOLTIP = 'dropped by the Neo Geo compiler';

type ExtendedCategory = EffectCategory | 'chip';

const CATEGORY_LABELS: Record<ExtendedCategory, string> = {
  pitch: 'Pitch',
  volume: 'Volume',
  panning: 'Panning',
  timing: 'Timing',
  global: 'Global',
  sample: 'Sample',
  misc: 'Misc',
  chip: 'Chip',
  opl: 'OPL',
};

const CATEGORY_ORDER: EffectCategory[] = ['pitch', 'volume', 'panning', 'timing', 'global', 'sample', 'misc'];

// Add chip color to the color map
type PickerEffect = EffectDescription & { key: string; isExtended: boolean; isFurnace: boolean };

// The [effTyp, eff] an entry writes. Sub-effect "82": effTyp 8, eff = 2 << 4. E-command: effTyp 14 (E), eff = subcommand << 4;
// Furnace platform effect: the key is the hex code; FT2 effect: base-36 letter (G = 16).
const pickedEffect = (eff: PickerEffect): [number, number] =>
  eff.key.length === 2 && eff.key[0] === '8' && !eff.isFurnace ? [8, parseInt(eff.key[1], 16) << 4]
    : eff.isExtended ? [14, parseInt(eff.key.substring(1), 16) << 4] : [parseInt(eff.key, eff.isFurnace ? 16 : 36), 0];

const EXTENDED_CATEGORY_COLORS: Record<ExtendedCategory, string> = {
  ...EFFECT_CATEGORY_COLORS,
  chip: 'text-accent-secondary',
};

export const EffectPicker: React.FC<EffectPickerProps> = ({ isOpen, position, onSelect, onClose, synthType, allowedEffects, effectFits, subEffects }) => {
  useRegisterOpenModal(isOpen);
  const [filter, setFilter] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<ExtendedCategory | 'all'>('all');
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  // Check if we have a Furnace synth type
  const showFurnaceEffects = synthType && hasFurnaceEffects(synthType);

  // Collect all effects with their keys (memoized)
  const allEffects = useMemo(() => {
    const effects: PickerEffect[] = [];

    // Standard FT2 effects
    Object.entries(FT2_EFFECT_DESCRIPTIONS).forEach(([key, desc]) => {
      if (key === '8' && subEffects) subEffects.forEach((sub) => effects.push({ ...sub, key: sub.command.slice(0, 2), isExtended: false, isFurnace: false }));
      else effects.push({ ...desc, key, isExtended: false, isFurnace: false });
    });

    // Extended E-commands
    Object.entries(FT2_E_COMMAND_DESCRIPTIONS).forEach(([key, desc]) => {
      effects.push({ ...desc, key, isExtended: true, isFurnace: false });
    });

    // Furnace platform-specific effects (if applicable)
    if (showFurnaceEffects && synthType) {
      const furnaceEffects = getAllFurnaceEffects(synthType);
      furnaceEffects.forEach((desc) => {
        // Extract hex code from command (e.g., "10xx" -> "10")
        const hexCode = desc.command.substring(0, 2);
        effects.push({
          ...desc,
          key: hexCode,
          isExtended: false,
          isFurnace: true,
          category: 'misc' as EffectCategory, // Override for filtering - chip effects shown in "Chip" tab
        });
      });
    }

    return effectFits ? effects.filter((eff) => effectFits(pickedEffect(eff)[0])) : effects;
  }, [showFurnaceEffects, synthType, effectFits, subEffects]);

  // Filter effects (memoized on filter/category changes)
  const filtered = useMemo(() => {
    const lowerFilter = filter.toLowerCase();
    return allEffects.filter(eff => {
      // Special handling for "chip" category - show only Furnace effects
      if (selectedCategory === 'chip') {
        if (!eff.isFurnace) return false;
      } else if (selectedCategory !== 'all') {
        // For regular categories, exclude Furnace effects (they go in "Chip" tab)
        if (eff.isFurnace) return false;
        if (eff.category !== selectedCategory) return false;
      }
      if (!filter) return true;
      return (
        eff.name.toLowerCase().includes(lowerFilter) ||
        eff.command.toLowerCase().includes(lowerFilter) ||
        eff.description.toLowerCase().includes(lowerFilter)
      );
    });
  }, [allEffects, filter, selectedCategory]);

  if (!isOpen) return null;

  const handleSelect = (eff: PickerEffect) => {
    onSelect(...pickedEffect(eff));
    onClose();
  };

  const style: React.CSSProperties = position
    ? {
        position: 'fixed',
        left: Math.max(0, Math.min(position.x, window.innerWidth - 400)),
        top: Math.max(0, Math.min(position.y, window.innerHeight - 500)),
        zIndex: 60,
      }
    : {
        position: 'fixed',
        left: '50%',
        top: '50%',
        transform: 'translate(-50%, -50%)',
        zIndex: 60,
      };

  return (
    <>
      <div className="fixed inset-0 bg-dark-bg/40 z-[99990]" onClick={onClose} />
      <div
        ref={ref}
        className="bg-dark-bg border border-dark-border rounded-lg shadow-2xl w-[380px] max-h-[480px] flex flex-col z-[60]"
        style={style}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-3 py-2 border-b border-dark-border">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-text-primary">Effect Commands</h3>
            <button
              onClick={() => {
                onClose();
                // We don't have a direct way to open HelpModal from here without a store or prop
                // But we can trigger a global shortcut or use UIStore if we wire it up
                const event = new KeyboardEvent('keydown', { key: '?' });
                window.dispatchEvent(event);
              }}
              className="p-1 text-text-muted hover:text-accent-primary transition-colors"
              title="Open full reference"
            >
              <HelpCircle size={14} />
            </button>
          </div>
          <button onClick={onClose} className="text-text-secondary hover:text-text-primary" aria-label="Close effect picker">
            <X size={16} />
          </button>
        </div>

        {/* Search */}
        <div className="px-3 py-2 border-b border-dark-bgSecondary">
          <input
            ref={inputRef}
            type="text"
            placeholder="Search effects..."
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="w-full bg-dark-bgSecondary border border-dark-borderLight rounded px-2 py-1 text-xs text-text-primary focus:outline-none focus:border-accent-primary"
            aria-label="Search effects"
          />
        </div>

        {/* Category tabs */}
        <div className="flex flex-wrap gap-1 px-3 py-1.5 border-b border-dark-bgSecondary">
          <button data-ui="button"
            onClick={() => setSelectedCategory('all')}
            className={`px-2 py-0.5 text-[10px] rounded ${
              selectedCategory === 'all'
                ? 'bg-dark-bgTertiary text-text-primary'
                : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            All
          </button>
          {CATEGORY_ORDER.map(cat => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-2 py-0.5 text-[10px] rounded ${
                selectedCategory === cat
                  ? 'bg-dark-bgTertiary text-text-primary'
                  : `${EXTENDED_CATEGORY_COLORS[cat]} hover:opacity-80`
              }`}
            >
              {CATEGORY_LABELS[cat]}
            </button>
          ))}
          {/* Show Chip tab only when Furnace synth is selected */}
          {showFurnaceEffects && (
            <button
              onClick={() => setSelectedCategory('chip')}
              className={`px-2 py-0.5 text-[10px] rounded ${
                selectedCategory === 'chip'
                  ? 'bg-accent-secondary text-text-inverse'
                  : `${EXTENDED_CATEGORY_COLORS.chip} hover:opacity-80`
              }`}
            >
              {CATEGORY_LABELS.chip} ({synthType?.replace('Furnace', '')})
            </button>
          )}
        </div>

        {/* Effects list */}
        <div className="overflow-y-auto scroll-list flex-1 p-1">
          {filtered.length === 0 ? (
            <div className="text-center text-text-muted text-xs py-4">No effects match</div>
          ) : (
            filtered.map((eff) => {
              const colorClass = eff.isFurnace
                ? EXTENDED_CATEGORY_COLORS.chip
                : EXTENDED_CATEGORY_COLORS[eff.category];
              const dropped = allowedEffects !== undefined && !allowedEffects.has(pickedEffect(eff)[0]);
              return (
                <button
                  key={eff.isFurnace ? `f-${eff.key}-${eff.command}` : eff.isExtended ? `e-${eff.key}` : `n-${eff.key}`}
                  onClick={() => handleSelect(eff)}
                  title={dropped ? DROPPED_EFFECT_TOOLTIP : undefined}
                  data-dropped={dropped || undefined}
                  className={`w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-dark-bgSecondary transition-colors text-left group${dropped ? ' opacity-40' : ''}`}
                >
                  <span className={`font-mono text-xs font-bold w-8 ${colorClass}`}>
                    {eff.command.substring(0, 3)}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs text-text-primary truncate">
                      {eff.name}
                      {eff.isFurnace && <span className="ml-1 text-[9px] text-accent-secondary">(Chip)</span>}
                    </div>
                    <div className="text-[10px] text-text-muted truncate">{eff.description}</div>
                  </div>
                  <span className="text-[9px] text-text-muted group-hover:text-text-secondary">
                    {eff.tick === 'tick-0' ? 'T0' : eff.tick === 'tick-N' ? 'TN' : 'T*'}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </>
  );
};
