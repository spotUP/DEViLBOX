/**
 * CategorizedSynthSelector - Grouped synth picker with descriptions and guidance
 * Replaces the flat grid with organized categories
 */

import { useAllowedSynthTypes } from '@hooks/useAllowedSynthTypes';
import { useSynthThumbs } from '@hooks/useSynthThumbs';
import { synthCardStyle, useSynthTypeColor } from '@hooks/useInstrumentCategoryColor';
import { synthTypeCategory } from '@stores/instrumentCategoryColors';
import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { SYNTH_CATEGORIES, getSynthInfo, type SynthInfo } from '@constants/synthCategories';
import type { SynthType, InstrumentConfig } from '@typedefs/instrument';

// localStorage keys for persisting UI state
const STORAGE_KEY_CATEGORY = 'devilbox-synth-selector-category';
const STORAGE_KEY_SEARCH = 'devilbox-synth-selector-search';
const STORAGE_KEY_SCROLL = 'devilbox-synth-selector-scroll';
/** The Category menu's value for no filter. */
const ALL_CATEGORIES = 'all';
import {
  DEFAULT_TB303,
  DEFAULT_DRUM_MACHINE,
  DEFAULT_CHIP_SYNTH,
  DEFAULT_PWM_SYNTH,
  DEFAULT_WAVETABLE,
  DEFAULT_GRANULAR,
  DEFAULT_SUPERSAW,
  DEFAULT_POLYSYNTH,
  DEFAULT_ORGAN,
  DEFAULT_STRING_MACHINE,
  DEFAULT_FORMANT_SYNTH,
  DEFAULT_FURNACE,
  DEFAULT_CHIPTUNE_MODULE,
  DEFAULT_WOBBLE_BASS,
  DEFAULT_DRUMKIT,
} from '@typedefs/instrument';
import * as LucideIcons from 'lucide-react';
import { Check, ChevronRight, Search, X } from 'lucide-react';
import { ToneEngine } from '@engine/ToneEngine';

import { Button } from '../../ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';
interface CategorizedSynthSelectorProps {
  /** Callback when synth type is selected */
  onSelect?: (synthType: SynthType) => void;
  /** Show compact grid instead of full list */
  compact?: boolean;
  /** Create mode: just fire onSelect without updating existing instrument */
  createMode?: boolean;
}

export const CategorizedSynthSelector: React.FC<CategorizedSynthSelectorProps> = ({
  onSelect,
  compact = false,
  createMode = false,
}) => {
  const synthLock = useAllowedSynthTypes();
  // A phone, upright or sideways: synths as rows and the categories in one menu (owner 2026-12-28).
  const { isPhone } = useResponsiveSafe();
  const thumbs = useSynthThumbs();
  const synthColor = useSynthTypeColor();
  // Use selectors for proper reactivity - don't use the getter!
  const currentInstrumentId = useInstrumentStore(state => state.currentInstrumentId);
  const instruments = useInstrumentStore(state => state.instruments);
  const updateInstrument = useInstrumentStore(state => state.updateInstrument);

  // Derive currentInstrument from state for proper re-renders
  const currentInstrument = instruments.find(inst => inst.id === currentInstrumentId) || null;
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null);

  // Initialize state from localStorage for persistence
  const [searchQuery, setSearchQuery] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY_SEARCH) || '';
    } catch {
      return '';
    }
  });
  const [selectedCategory, setSelectedCategory] = useState<string | null>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY_CATEGORY) || null;
    } catch {
      return null;
    }
  });

  // Ref for scroll container
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const isRestoringScroll = useRef(false);

  // Persist filter state to localStorage
  useEffect(() => {
    try {
      if (selectedCategory) {
        localStorage.setItem(STORAGE_KEY_CATEGORY, selectedCategory);
      } else {
        localStorage.removeItem(STORAGE_KEY_CATEGORY);
      }
    } catch {
      // Ignore storage errors
    }
  }, [selectedCategory]);

  useEffect(() => {
    try {
      if (searchQuery) {
        localStorage.setItem(STORAGE_KEY_SEARCH, searchQuery);
      } else {
        localStorage.removeItem(STORAGE_KEY_SEARCH);
      }
    } catch {
      // Ignore storage errors
    }
  }, [searchQuery]);

  // Save scroll position on scroll (debounced)
  const handleScroll = useCallback(() => {
    if (isRestoringScroll.current) return;
    const container = scrollContainerRef.current;
    if (container) {
      try {
        localStorage.setItem(STORAGE_KEY_SCROLL, String(container.scrollTop));
      } catch {
        // Ignore storage errors
      }
    }
  }, []);

  // Restore scroll position on mount, or scroll to selected synth
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    // Use requestAnimationFrame to ensure DOM is ready
    requestAnimationFrame(() => {
      isRestoringScroll.current = true;

      // Add Instrument on a phone opens at the top of the list (owner 2026-12-29): the search field, the Category
      // menu and the first synths. Scrolled to the synth in use, a row stood half under the Category button.
      if (isPhone && createMode) {
        container.scrollTop = 0;
        setTimeout(() => { isRestoringScroll.current = false; }, 100);
        return;
      }

      // First priority: scroll to currently selected synth
      if (currentInstrument?.synthType) {
        const selectedElement = container.querySelector(
          `[data-synth-type="${currentInstrument.synthType}"]`
        );
        if (selectedElement) {
          // Phone: the row goes right below the search field and the Category menu, which stay at the top (scroll-mt on the row).
          selectedElement.scrollIntoView({ block: isPhone ? 'start' : 'center', behavior: 'instant' });
          setTimeout(() => {
            isRestoringScroll.current = false;
          }, 100);
          return;
        }
      }

      // Fallback: restore saved scroll position
      try {
        const savedScroll = localStorage.getItem(STORAGE_KEY_SCROLL);
        if (savedScroll) {
          container.scrollTop = parseInt(savedScroll, 10) || 0;
        }
      } catch {
        // Ignore storage errors
      }

      setTimeout(() => {
        isRestoringScroll.current = false;
      }, 100);
    });
  }, []); // Only run on mount

  // Filter categories and synths based on search and category selection
  const filteredCategories = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();

    return SYNTH_CATEGORIES
      .filter(cat => !selectedCategory || cat.id === selectedCategory)
      .map(cat => ({
        ...cat,
        synths: cat.synths.filter(synth => {
          if (!synth || !synth.icon) return false;
          if (!query) return true;
          // Search in name, shortName, description, bestFor tags, and synthType
          // Also match with spaces removed so "am synth" finds "amsynth"
          const queryNoSpaces = query.replace(/\s+/g, '');
          const name = synth.name.toLowerCase();
          const shortName = synth.shortName.toLowerCase();
          return (
            name.includes(query) || name.replace(/\s+/g, '').includes(queryNoSpaces) ||
            shortName.includes(query) || shortName.replace(/\s+/g, '').includes(queryNoSpaces) ||
            synth.description.toLowerCase().includes(query) ||
            synth.bestFor.some(tag => tag.toLowerCase().includes(query)) ||
            synth.type.toLowerCase().includes(queryNoSpaces)
          );
        })
      }))
      .filter(cat => cat.synths.length > 0);
  }, [searchQuery, selectedCategory]);

  // Count total visible synths
  const totalVisibleSynths = useMemo(() =>
    filteredCategories.reduce((sum, cat) => sum + cat.synths.length, 0),
    [filteredCategories]
  );

  // Get icon component dynamically (with full error handling)
  const getIcon = (iconName: string | undefined): typeof LucideIcons.Music2 => {
    if (!iconName) return LucideIcons.Music2;
    try {
      const icons = LucideIcons as unknown as Record<string, typeof LucideIcons.Music2>;
      const Icon = icons[iconName];
      return Icon || LucideIcons.Music2;
    } catch (error) {
      console.warn('[CategorizedSynthSelector] Failed to load icon:', iconName, error);
      return LucideIcons.Music2;
    }
  };

  // Handle synth selection
  const handleSelectSynth = (synthType: SynthType) => {
    if (!synthLock.isAllowed(synthType)) return;
    // In create mode, just fire callback — caller handles instrument creation
    if (createMode) {
      onSelect?.(synthType);
      return;
    }

    if (!currentInstrument) return;

    // Invalidate cached instrument so ToneEngine recreates it
    ToneEngine.getInstance().invalidateInstrument(currentInstrument.id);

    // Build the update with new synth type and appropriate config
    const synthInfo = getSynthInfo(synthType);
    const updates: Partial<InstrumentConfig> = {
      synthType,
      name: synthInfo.name, // Update name to match new synth type
      // Clear all synth-specific configs
      tb303: undefined,
      drumMachine: undefined,
      chipSynth: undefined,
      pwmSynth: undefined,
      wavetable: undefined,
      granular: undefined,
      superSaw: undefined,
      polySynth: undefined,
      organ: undefined,
      stringMachine: undefined,
      formantSynth: undefined,
      furnace: undefined,
      chiptuneModule: undefined,
      wobbleBass: undefined,
      drumKit: undefined,
    };

    // Initialize the appropriate synth-specific config
    switch (synthType) {
      case 'TB303':
        updates.tb303 = { ...DEFAULT_TB303 };
        break;
      case 'DrumMachine':
        updates.drumMachine = { ...DEFAULT_DRUM_MACHINE };
        break;
      case 'ChipSynth':
        updates.chipSynth = { ...DEFAULT_CHIP_SYNTH };
        break;
      case 'PWMSynth':
        updates.pwmSynth = { ...DEFAULT_PWM_SYNTH };
        break;
      case 'Wavetable':
        updates.wavetable = { ...DEFAULT_WAVETABLE };
        break;
      case 'GranularSynth':
        updates.granular = { ...DEFAULT_GRANULAR };
        break;
      case 'SuperSaw':
        updates.superSaw = { ...DEFAULT_SUPERSAW };
        break;
      case 'PolySynth':
        updates.polySynth = { ...DEFAULT_POLYSYNTH };
        break;
      case 'Organ':
        updates.organ = { ...DEFAULT_ORGAN };
        break;
      case 'StringMachine':
        updates.stringMachine = { ...DEFAULT_STRING_MACHINE };
        break;
      case 'FormantSynth':
        updates.formantSynth = { ...DEFAULT_FORMANT_SYNTH };
        break;
      case 'Furnace':
        updates.furnace = { ...DEFAULT_FURNACE };
        break;
      case 'ChiptuneModule':
        updates.chiptuneModule = { ...DEFAULT_CHIPTUNE_MODULE };
        break;
      case 'WobbleBass':
        updates.wobbleBass = { ...DEFAULT_WOBBLE_BASS };
        break;
      case 'DrumKit':
        updates.drumKit = { ...DEFAULT_DRUMKIT };
        break;
    }

    updateInstrument(currentInstrument.id, updates);
    onSelect?.(synthType);
  };

  // Render a single synth card
  const renderSynthCard = (synth: SynthInfo | undefined, isSelected: boolean) => {
    if (!synth || !synth.icon) return null;
    const IconComponent = getIcon(synth.icon);

    // Phone: one 48 px row per synth with icon, name and kind. Two columns of cards broke names inside a word
    // ("HivelyTr/acker") and made each card a screen high.
    if (isPhone) {
      return (
        <div
          key={synth.name}
          role="button"
          tabIndex={0}
          data-synth-type={synth.type}
          data-synth-row=""
          data-synth-card={isSelected ? undefined : ''}
          data-lamp={synthTypeCategory(synth.type)}
          data-lamp-selected={isSelected ? '' : undefined}
          onClick={() => handleSelectSynth(synth.type)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleSelectSynth(synth.type); } }}
          title={synthLock.disabledReason(synth.type) || undefined}
          aria-disabled={!synthLock.isAllowed(synth.type)}
          aria-current={isSelected ? 'true' : undefined}
          className={`
            min-w-0 min-h-[48px] scroll-mt-32 px-2 py-1 flex items-center gap-2.5 rounded-lg border cursor-pointer transition-all focus:outline-none focus-visible:ring-1 focus-visible:ring-accent-primary
            ${synthLock.isAllowed(synth.type) ? '' : 'opacity-40 cursor-not-allowed'}
            ${isSelected
              ? 'bg-accent-primary/15 border-accent-primary'
              : 'bg-dark-bgSecondary border-dark-border'
            }
          `}
          style={isSelected ? undefined : synthCardStyle(synthColor(synth.type))}
        >
          <span data-lamp-print className={`p-1.5 rounded-md bg-dark-bgTertiary shrink-0 ${synth.color}`} style={{ color: synthColor(synth.type) }}>
            <IconComponent size={16} />
          </span>
          {/* One line high and wrapping: the kind stands beside the name while both fit. Where they do not, it wraps
              to a second line that the box does not show, and the name has the whole row (owner 2026-12-29: "Drop
              the label"; about ten long names ended in dots beside it). */}
          <span data-synth-name-line="" className="flex-1 min-w-0 h-5 overflow-hidden flex flex-wrap items-baseline justify-between gap-x-2">
            <span data-lamp-print data-synth-name="" className="max-w-full truncate text-[13px] leading-5 text-text-primary" style={{ color: synthColor(synth.type) }}>{synth.name}</span>
            <span data-synth-kind="" className="shrink-0 ml-auto text-[11px] leading-5 text-text-muted">{synth.shortName}</span>
          </span>
          {isSelected && <Check size={14} className="shrink-0 text-accent-primary" />}
        </div>
      );
    }

    return (
      <div
        key={synth.name}
        data-synth-type={synth.type}
        data-synth-card={isSelected ? undefined : ''}
        data-lamp={synthTypeCategory(synth.type)}
        data-lamp-selected={isSelected ? '' : undefined}
        onClick={() => handleSelectSynth(synth.type)}
        title={synthLock.disabledReason(synth.type) || undefined}
        aria-disabled={!synthLock.isAllowed(synth.type)}
        className={`
          relative min-w-0 p-4 rounded-lg border cursor-pointer transition-all
          ${synthLock.isAllowed(synth.type) ? '' : 'opacity-40 cursor-not-allowed'}
          ${isSelected
            ? 'bg-accent-primary/15 border-accent-primary'
            : 'bg-dark-bgSecondary border-dark-border hover:brightness-110'
          }
        `}
        style={isSelected ? undefined : synthCardStyle(synthColor(synth.type))}
      >
        {/* Selected indicator */}
        {isSelected && (
          <div className="absolute top-2 right-2 w-5 h-5 rounded-full bg-accent-primary flex items-center justify-center">
            <Check size={12} className="text-dark-bg" />
          </div>
        )}

        {/* Screenshot of the synth's own UI, in a fixed box so the card does not jump when it loads */}
        {thumbs[synth.type] && (
          <div className="aspect-video mb-3 rounded-md overflow-hidden bg-dark-bgTertiary border border-dark-border">
            <img src={thumbs[synth.type]} alt={synth.name} loading="lazy" className="w-full h-full object-contain" />
          </div>
        )}

        {/* Icon + Name row */}
        <div className="flex items-center gap-3 mb-2">
          <div data-lamp-print className={`p-2 rounded-md bg-dark-bgTertiary ${synth.color}`} style={{ color: synthColor(synth.type) }}>
            <IconComponent size={18} />
          </div>
          <div className="min-w-0">
            <h4 data-lamp-print className="font-medium text-text-primary break-words" style={{ color: synthColor(synth.type) }}>{synth.name}</h4>
            <p className="text-xs text-text-muted break-words">{synth.shortName}</p>
          </div>
        </div>

        {/* Description */}
        {!compact && (
          <>
            <p className="text-sm text-text-secondary mb-2 break-words">{synth.description}</p>

            {/* Best for tags */}
            <div className="flex flex-wrap gap-1">
              {synth.bestFor.slice(0, 3).map((tag) => (
                <span
                  key={tag}
                  className="px-2 py-0.5 text-[10px] rounded-full bg-dark-bgTertiary text-text-muted"
                >
                  {tag}
                </span>
              ))}
            </div>
          </>
        )}
      </div>
    );
  };

  // Compact grid view
  if (compact) {
    const allSynths = filteredCategories.flatMap(cat => cat.synths);
    const uniqueSynths = Array.from(new Map(allSynths.map(s => [s.type, s])).values());

    return (
      <div className="space-y-3">
        {/* Search bar for compact view */}
        <div className="relative">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            type="text"
            placeholder="Search synths..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-8 pr-8 py-1.5 text-sm bg-dark-bgSecondary border border-dark-border rounded-lg text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent-primary"
          />
          {searchQuery && (
            <Button variant="ghost" size="sm"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary"
            >
              <X size={14} />
            </Button>
          )}
        </div>

        {/* Synth grid */}
        <div className="grid grid-cols-3 gap-2">
          {uniqueSynths.map((synth) => {
            const isSelected = currentInstrument?.synthType === synth.type;
            const IconComponent = getIcon(synth.icon);

            return (
              <Button variant="default" size="sm"
                key={synth.name}
                data-synth-type={synth.type}
                data-synth-card={isSelected ? undefined : ''}
                data-lamp={synthTypeCategory(synth.type)}
        data-lamp-selected={isSelected ? '' : undefined}
                onClick={() => handleSelectSynth(synth.type)}
                disabled={!synthLock.isAllowed(synth.type)}
                title={synthLock.disabledReason(synth.type) || undefined}
                className={`
                  disabled:opacity-40 disabled:cursor-not-allowed
                  flex items-center gap-2 p-2 rounded-lg border text-left transition-all
                  ${isSelected
                    ? 'bg-accent-primary/15 border-accent-primary'
                    : 'bg-dark-bgSecondary border-dark-border hover:brightness-110'
                  }
                `}
                style={isSelected ? undefined : synthCardStyle(synthColor(synth.type))}
              >
                {thumbs[synth.type] ? (
                  <img src={thumbs[synth.type]} alt={synth.name} loading="lazy" className="w-8 h-5 shrink-0 rounded-sm object-cover object-top bg-dark-bgTertiary" />
                ) : (
                  <IconComponent data-lamp-print size={14} className={synth.color} style={{ color: synthColor(synth.type) }} />
                )}
                <span data-lamp-print className={`text-sm truncate ${isSelected ? 'text-accent-primary' : 'text-text-secondary'}`} style={isSelected ? undefined : { color: synthColor(synth.type) }}>
                  {synth.shortName}
                </span>
              </Button>
            );
          })}
        </div>

        {/* No results */}
        {uniqueSynths.length === 0 && (
          <div className="text-center py-4 text-text-muted text-sm">
            No synths found for "{searchQuery}"
          </div>
        )}
      </div>
    );
  }

  // Full categorized view
  return (
    <div
      ref={scrollContainerRef}
      onScroll={handleScroll}
      className="space-y-4 max-h-full overflow-y-auto scroll-list overflow-x-hidden"
    >
      {/* Search and Filter Header */}
      <div data-synth-browser-ground className="space-y-3 sticky top-0 bg-dark-bg pb-3 z-10">
        {/* Search bar */}
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            type="text"
            placeholder="Search synths by name, description, or use case..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-10 py-2 text-sm bg-dark-bgSecondary border border-dark-border rounded-lg text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent-primary"
          />
          {searchQuery && (
            <Button variant="ghost" size="sm"
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary"
            >
              <X size={16} />
            </Button>
          )}
        </div>

        {/* Categories. Phone: one menu with the counts, so the synths start right below (the buttons filled a screen). */}
        {isPhone ? (
          <CustomSelect
            prefix="Category"
            title="Category"
            value={selectedCategory ?? ALL_CATEGORIES}
            onChange={(id) => setSelectedCategory(id === ALL_CATEGORIES ? null : id)}
            options={[
              { value: ALL_CATEGORIES, label: `All (${SYNTH_CATEGORIES.reduce((sum, cat) => sum + cat.synths.filter(s => s?.icon).length, 0)})` },
              ...SYNTH_CATEGORIES.map((cat) => ({ value: cat.id, label: `${cat.name} (${cat.synths.filter(s => s?.icon).length})` })),
            ]}
            zIndex={100000}
            className="w-full min-h-[44px] px-3 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-[11px] text-left"
          />
        ) : (
        <div className="flex flex-wrap gap-1.5">
          <Button variant="default" size="sm"
            onClick={() => setSelectedCategory(null)}
            aria-pressed={selectedCategory === null}
            className={`px-3 py-1 text-xs rounded-full border transition-all ${
              selectedCategory === null
                ? 'bg-accent-primary text-dark-bg border-accent-primary'
                : 'bg-dark-bgSecondary text-text-secondary border-dark-border hover:border-text-muted'
            }`}
          >
            All ({SYNTH_CATEGORIES.reduce((sum, cat) => sum + cat.synths.filter(s => s?.icon).length, 0)})
          </Button>
          {SYNTH_CATEGORIES.map(cat => {
            const count = cat.synths.filter(s => s?.icon).length;
            return (
              <Button variant="default" size="sm"
                key={cat.id}
                onClick={() => setSelectedCategory(selectedCategory === cat.id ? null : cat.id)}
                aria-pressed={selectedCategory === cat.id}
                className={`px-3 py-1 text-xs rounded-full border transition-all ${
                  selectedCategory === cat.id
                    ? 'bg-accent-primary text-dark-bg border-accent-primary'
                    : 'bg-dark-bgSecondary text-text-secondary border-dark-border hover:border-text-muted'
                }`}
              >
                {cat.name} ({count})
              </Button>
            );
          })}
        </div>
        )}

        {/* Results count */}
        {(searchQuery || selectedCategory) && !isPhone && (
          <div className="text-xs text-text-muted">
            Showing {totalVisibleSynths} synth{totalVisibleSynths !== 1 ? 's' : ''}
            {searchQuery && ` matching "${searchQuery}"`}
            {selectedCategory && ` in ${SYNTH_CATEGORIES.find(c => c.id === selectedCategory)?.name}`}
          </div>
        )}
      </div>

      {/* Categories and Synths */}
      {filteredCategories.map((category) => (
        <div key={category.id}>
          {/* Category Header */}
          <Button variant="ghost" size="sm"
            onClick={() => setExpandedCategory(
              expandedCategory === category.id ? null : category.id
            )}
            className="w-full flex items-center justify-between mb-3 group text-left"
          >
            <div>
              <h3 className="text-sm font-semibold text-text-primary">{category.name}</h3>
              {!isPhone && <p className="text-xs text-text-muted">{category.description}</p>}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-text-muted">{category.synths.length}</span>
              <ChevronRight
                size={16}
                className={`
                  text-text-muted transition-transform
                  ${expandedCategory === category.id ? 'rotate-90' : ''}
                `}
              />
            </div>
          </Button>

          {/* Category Synths */}
          {(expandedCategory === category.id || expandedCategory === null) && (
            <div className={isPhone ? 'grid grid-cols-1 sm:grid-cols-2 gap-1.5' : 'grid grid-cols-2 gap-3'}>
              {category.synths.map((synth) => {
                const isSelected = currentInstrument?.synthType === synth.type;
                return renderSynthCard(synth, isSelected);
              })}
            </div>
          )}
        </div>
      ))}

      {/* No results */}
      {filteredCategories.length === 0 && (
        <div className="text-center py-8 text-text-muted">
          <p className="text-sm">No synths found</p>
          <p className="text-xs mt-1">Try a different search term or category</p>
          <Button variant="default" size="sm" data-ui="button"
            onClick={() => { setSearchQuery(''); setSelectedCategory(null); }}
            className="mt-3 px-4 py-1.5 text-xs bg-dark-bgSecondary border border-dark-border rounded-lg hover:border-text-muted"
          >
            Clear filters
          </Button>
        </div>
      )}
    </div>
  );
};
