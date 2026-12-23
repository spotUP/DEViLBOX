/**
 * PresetBrowser - Browse and load factory presets
 * Category tabs, grid layout, search/filter
 */

import React, { useState, useMemo } from 'react';
import { PRESET_CATEGORIES, type PresetCategory, factoryPresetsByName } from '@constants/factoryPresets';
import type { InstrumentPreset } from '@typedefs/instrument';
import { useInstrumentStore } from '@stores/useInstrumentStore';

import { Button } from '../../ui/Button';
interface PresetBrowserProps {
  instrumentId: number;
  onClose?: () => void;
}

export const PresetBrowser: React.FC<PresetBrowserProps> = ({ instrumentId, onClose }) => {
  const [activeCategory, setActiveCategory] = useState<PresetCategory>('Bass');
  const [searchQuery, setSearchQuery] = useState('');
  const [hoveredPreset, setHoveredPreset] = useState<string | null>(null);

  const updateInstrument = useInstrumentStore((s) => s.updateInstrument);

  const categories = Object.keys(PRESET_CATEGORIES) as PresetCategory[];

  // Filter presets based on search query
  const filteredPresets = useMemo(() => {
    const categoryPresets = factoryPresetsByName(activeCategory);

    if (!searchQuery.trim()) {
      return categoryPresets;
    }

    const query = searchQuery.toLowerCase();
    return categoryPresets.filter(
      (preset) =>
        preset.name?.toLowerCase().includes(query) ||
        preset.synthType?.toLowerCase().includes(query)
    );
  }, [activeCategory, searchQuery]);

  const handleLoadPreset = (preset: InstrumentPreset['config']) => {
    // Load preset into current instrument while preserving ID
    updateInstrument(instrumentId, preset);

    // Close browser if callback provided
    if (onClose) {
      onClose();
    }
  };

  const getCategoryColor = (category: PresetCategory): string => {
    switch (category) {
      case 'Bass':
        return 'text-accent-primary border-accent-primary';
      case 'Leads':
        return 'text-accent-warning border-accent-warning';
      case 'Pads':
        return 'text-accent-secondary border-accent-secondary';
      case 'Drums':
        return 'text-accent-error border-accent-error';
      case 'FX':
        return 'text-accent-success border-accent-success';
      case 'DubSiren':
        return 'text-accent-error border-accent-error';
      case 'SpaceLaser':
        return 'text-accent-success border-accent-success';
      case 'V2':
        return 'text-accent-warning border-accent-warning';
      case 'Synare':
        return 'text-accent-warning border-accent-warning';
      case 'Dub':
        return 'text-accent-success border-accent-success';
      default:
        return 'text-ft2-highlight border-ft2-highlight';
    }
  };

  const getSynthTypeColor = (synthType: string): string => {
    if (synthType === 'TB303') return 'text-accent-highlight';
    if (synthType === 'DubSiren') return 'text-accent-error';
    if (synthType === 'SpaceLaser') return 'text-accent-success';
    if (synthType === 'V2') return 'text-accent-warning';
    if (synthType === 'Synare') return 'text-accent-warning';
    if (synthType.includes('Synth')) return 'text-accent-warning';
    if (synthType.includes('Metal') || synthType.includes('Membrane')) return 'text-accent-error';
    if (synthType.includes('Noise')) return 'text-accent-secondary';
    return 'text-ft2-textDim';
  };

  return (
    <div className="p-4 bg-ft2-bg h-full flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between mb-3 pb-2 border-b border-ft2-border">
        <div className="text-ft2-highlight text-sm font-bold">FACTORY PRESETS</div>
        {onClose && (
          <Button variant="ghost" size="sm" data-ui="button"
            onClick={onClose}
            className="px-3 py-1 text-xs border border-ft2-border bg-ft2-header
                     hover:border-ft2-highlight hover:text-ft2-highlight transition-colors"
          >
            CLOSE
          </Button>
        )}
      </div>

      {/* Search Bar */}
      <div className="mb-3">
        <input
          type="text"
          placeholder="Search presets..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full px-3 py-2 bg-ft2-header border border-ft2-border
                   text-ft2-text text-sm font-mono
                   focus:outline-none focus:border-ft2-highlight
                   placeholder:text-ft2-textDim"
        />
      </div>

      {/* Category Tabs */}
      <div className="flex gap-1 mb-4 flex-wrap">
        {categories.map((category) => {
          const isActive = activeCategory === category;
          const categoryColor = getCategoryColor(category);

          return (
            <Button variant="ghost" size="sm" data-ui="button"
              key={category}
              onClick={() => setActiveCategory(category)}
              className={`
                px-3 py-1.5 text-xs font-mono transition-colors border
                ${
                  isActive
                    ? `bg-ft2-cursor text-ft2-bg ${categoryColor}`
                    : `bg-ft2-header text-ft2-text border-ft2-border hover:${categoryColor}`
                }
              `}
            >
              {category.toUpperCase()}
            </Button>
          );
        })}
      </div>

      {/* Preset Grid */}
      <div className="flex-1 overflow-y-auto scroll-list scrollbar-ft2 mb-4">
        {filteredPresets.length === 0 ? (
          <div className="flex items-center justify-center h-full text-ft2-textDim text-sm">
            No presets found matching "{searchQuery}"
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {filteredPresets.map((preset) => (
              <Button variant="ghost" size="sm"
                key={preset.name}
                onClick={() => handleLoadPreset(preset)}
                onMouseEnter={() => setHoveredPreset(preset.name || null)}
                onMouseLeave={() => setHoveredPreset(null)}
                className={`
                  p-3 border text-left transition-all
                  ${
                    hoveredPreset === preset.name
                      ? 'bg-ft2-cursor text-ft2-bg border-ft2-highlight scale-105 shadow-lg'
                      : 'bg-ft2-header text-ft2-text border-ft2-border hover:border-ft2-highlight'
                  }
                `}
              >

                {/* Preset Name */}
                <div
                  className={`
                  font-mono text-sm font-bold mb-1 truncate
                  ${hoveredPreset === preset.name ? 'text-ft2-bg' : 'text-ft2-text'}
                `}
                  title={preset.name}
                >
                  {preset.name}
                </div>

                {/* Synth Type + Devil Fish Badge */}
                <div className="flex items-center gap-2">
                  <span
                    className={`
                    text-xs font-mono
                    ${hoveredPreset === preset.name ? 'text-ft2-bg opacity-80' : getSynthTypeColor(preset.synthType || 'Synth')}
                  `}
                  >
                    {preset.synthType}
                  </span>
                  {/* Devil Fish Badge */}
                  {preset.synthType === 'TB303' && preset.tb303?.devilFish?.enabled && (
                    <span
                      className={`
                        px-1.5 py-0.5 text-[10px] font-bold rounded
                        ${hoveredPreset === preset.name
                          ? 'bg-ft2-bg text-accent-error'
                          : 'bg-accent-error text-text-inverse'}
                      `}
                    >
                      DF
                    </span>
                  )}
                </div>

                {/* Effects Badge */}
                {preset.effects && preset.effects.length > 0 && (
                  <div className="mt-2 flex items-center gap-1">
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 12 12"
                      fill="currentColor"
                      className={hoveredPreset === preset.name ? 'text-ft2-bg' : 'text-accent-success'}
                    >
                      <rect x="0" y="4" width="3" height="4" />
                      <rect x="4.5" y="2" width="3" height="8" />
                      <rect x="9" y="1" width="3" height="10" />
                    </svg>
                    <span
                      className={`
                      text-xs font-mono
                      ${hoveredPreset === preset.name ? 'text-ft2-bg' : 'text-accent-success'}
                    `}
                    >
                      {preset.effects.length} FX
                    </span>
                  </div>
                )}
              </Button>
            ))}
          </div>
        )}
      </div>

      {/* Info Footer */}
      <div className="space-y-2">
        {/* Stats */}
        <div className="p-2 bg-ft2-header border border-ft2-border text-xs text-ft2-textDim">
          <div className="flex items-center justify-between">
            <span>
              <span className="font-bold text-ft2-highlight">{filteredPresets.length}</span>{' '}
              {filteredPresets.length === 1 ? 'preset' : 'presets'} in{' '}
              <span className="font-bold">{activeCategory}</span>
            </span>
            {searchQuery && (
              <Button variant="ghost" size="sm"
                onClick={() => setSearchQuery('')}
                className="text-ft2-highlight hover:text-ft2-cursor transition-colors"
              >
                CLEAR
              </Button>
            )}
          </div>
        </div>

        {/* Tips */}
        <div className="p-2 bg-ft2-header border border-ft2-border text-xs text-ft2-textDim">
          <div className="font-bold mb-1 text-ft2-text">QUICK TIPS:</div>
          <ul className="space-y-0.5">
            <li>• Click any preset to load it into instrument {instrumentId.toString(16).toUpperCase().padStart(2, '0')}</li>
            <li>• Use search to filter by name or synth type</li>
            <li>• Hover to preview preset details</li>
          </ul>
        </div>

        {/* Category Legend */}
        <div className="flex flex-wrap gap-2 p-2 bg-ft2-header border border-ft2-border">
          {categories.map((cat) => (
            <div key={cat} className="flex items-center gap-1">
              <div className={`w-2 h-2 ${getCategoryColor(cat).split(' ')[0].replace('text-', 'bg-')}`} />
              <span className="text-xs font-mono text-ft2-textDim">{cat}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
