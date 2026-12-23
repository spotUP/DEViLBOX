/**
 * ArpeggioPresetBrowser - Modal browser for 40+ presets organized by chip era
 */

import React, { useState, useMemo } from 'react';
import { Search, Music, Gamepad2, Cpu, CheckCircle } from 'lucide-react';
import {
  ALL_PRESETS,
  PRESETS_BY_ERA,
  ERAS,
  presetToConfig,
  type ArpeggioPreset,
} from '@constants/arpeggioPresets';
import type { ArpeggioConfig } from '@typedefs/instrument';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';

import { Button } from '../../ui/Button';
interface ArpeggioPresetBrowserProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (config: ArpeggioConfig, presetName: string) => void;
  currentPresetId?: string;
}

// Era icons and colors
const ERA_STYLES: Record<string, { icon: React.ReactNode; color: string; description: string }> = {
  NES: {
    icon: <Gamepad2 size={14} />,
    color: 'text-accent-error border-accent-error/30 bg-accent-error/10',
    description: 'Nintendo Entertainment System era (1983-1990s)',
  },
  C64: {
    icon: <Cpu size={14} />,
    color: 'text-accent-primary border-accent-primary/30 bg-accent-primary/10',
    description: 'Commodore 64 SID chip (1982-1994)',
  },
  Gameboy: {
    icon: <Gamepad2 size={14} />,
    color: 'text-accent-success border-accent-success/30 bg-accent-success/10',
    description: 'Nintendo Gameboy (1989-2000s)',
  },
  Amiga: {
    icon: <Music size={14} />,
    color: 'text-accent-secondary border-accent-secondary/30 bg-accent-secondary/10',
    description: 'Amiga MOD tracker scene (1987-1995)',
  },
  Arcade: {
    icon: <Gamepad2 size={14} />,
    color: 'text-accent-warning border-accent-warning/30 bg-accent-warning/10',
    description: 'Arcade machines (1980s-1990s)',
  },
  Chords: {
    icon: <Music size={14} />,
    color: 'text-accent-highlight border-accent-highlight/30 bg-accent-highlight/10',
    description: 'Standard musical chord voicings',
  },
};

export const ArpeggioPresetBrowser: React.FC<ArpeggioPresetBrowserProps> = ({
  isOpen,
  onClose,
  onSelect,
  currentPresetId,
}) => {
  const [selectedEra, setSelectedEra] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [hoveredPreset, setHoveredPreset] = useState<ArpeggioPreset | null>(null);

  // Filter presets based on era and search
  const filteredPresets = useMemo(() => {
    let presets = selectedEra ? PRESETS_BY_ERA[selectedEra] || [] : ALL_PRESETS;

    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      presets = presets.filter(
        (preset) =>
          preset.name.toLowerCase().includes(query) ||
          preset.description.toLowerCase().includes(query) ||
          preset.tags.some((tag) => tag.toLowerCase().includes(query))
      );
    }

    return presets;
  }, [selectedEra, searchQuery]);

  const handleSelectPreset = (preset: ArpeggioPreset) => {
    onSelect(presetToConfig(preset), preset.name);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      closeOnEnter={false}
      size="lg"
      backdropOpacity="dark"
      className="max-h-[80vh]"
    >
        <ModalHeader title="Arpeggio Presets" onClose={onClose} />

        {/* Search */}
        <div className="px-4 py-3 border-b border-dark-border">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
            <input
              type="text"
              placeholder="Search presets by name or tag..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-dark-bgTertiary/50 border border-dark-borderLight rounded-lg text-sm text-text-primary placeholder-text-muted focus:outline-none focus:border-accent-primary"
            />
          </div>
        </div>

        {/* Era tabs */}
        <div className="flex items-center gap-1 px-4 py-2 border-b border-dark-border overflow-x-auto">
          <Button variant="default" size="sm" data-ui="button" aria-pressed={selectedEra === null}
            onClick={() => setSelectedEra(null)}
            className={`
              px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap
              ${selectedEra === null
                ? 'bg-dark-bgActive text-text-primary'
                : 'text-text-secondary hover:text-text-primary hover:bg-dark-bgHover'
              }
            `}
          >
            All ({ALL_PRESETS.length})
          </Button>
          {ERAS.map((era) => {
            const style = ERA_STYLES[era];
            const count = PRESETS_BY_ERA[era]?.length || 0;
            return (
              <Button variant="default" size="sm" data-ui="button"
                key={era}
                onClick={() => setSelectedEra(era)}
                className={`
                  flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium
                  transition-colors whitespace-nowrap border
                  ${selectedEra === era
                    ? style.color
                    : 'text-text-secondary border-transparent hover:text-text-primary hover:bg-dark-bgHover'
                  }
                `}
              >
                {style.icon}
                {era} ({count})
              </Button>
            );
          })}
        </div>

        {/* Era description */}
        {selectedEra && (
          <div className="px-4 py-2 text-xs text-text-muted bg-dark-bgTertiary/30">
            {ERA_STYLES[selectedEra]?.description}
          </div>
        )}

        {/* Preset list */}
        <div className="flex h-[400px]">
          {/* Main list */}
          <div className="flex-1 overflow-y-auto scroll-list p-2">
            {filteredPresets.length === 0 ? (
              <div className="flex items-center justify-center h-full text-text-muted">
                No presets found
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {filteredPresets.map((preset) => {
                  const style = ERA_STYLES[preset.era];
                  const isSelected = preset.id === currentPresetId;

                  return (
                    <Button variant="default" size="sm"
                      key={preset.id}
                      onClick={() => handleSelectPreset(preset)}
                      onMouseEnter={() => setHoveredPreset(preset)}
                      onMouseLeave={() => setHoveredPreset(null)}
                      className={`
                        relative flex flex-col items-start p-3 rounded-lg border text-left
                        transition-all group
                        ${isSelected
                          ? 'border-accent-success bg-accent-success/10'
                          : 'border-dark-border hover:border-dark-borderLight hover:bg-dark-bgTertiary/50'
                        }
                      `}
                    >
                      {/* Selected indicator */}
                      {isSelected && (
                        <CheckCircle
                          size={14}
                          className="absolute top-2 right-2 text-accent-success"
                        />
                      )}

                      {/* Era badge */}
                      <span
                        className={`
                          inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px]
                          font-medium border mb-1.5 ${style.color}
                        `}
                      >
                        {style.icon}
                        {preset.era}
                      </span>

                      {/* Name */}
                      <div className="font-medium text-sm text-text-primary group-hover:text-accent-primary transition-colors">
                        {preset.name}
                      </div>

                      {/* Tags */}
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {preset.tags.slice(0, 3).map((tag) => (
                          <span
                            key={tag}
                            className="px-1.5 py-0.5 text-[9px] rounded bg-dark-bgTertiary text-text-secondary"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>

                      {/* Pattern preview */}
                      <div className="flex items-center gap-0.5 mt-2">
                        {preset.steps.map((step, i) => (
                          <div
                            key={i}
                            className="w-1.5 bg-current opacity-60"
                            style={{
                              height: Math.max(4, Math.min(20, 10 + step.noteOffset * 0.5)),
                              backgroundColor: step.noteOffset >= 0 ? '#22c55e' : '#ef4444',
                            }}
                          />
                        ))}
                      </div>
                    </Button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Preview panel */}
          <div className="w-64 border-l border-dark-border p-4 bg-dark-bgTertiary/30">
            {hoveredPreset ? (
              <>
                <h3 className="font-semibold text-text-primary mb-2">{hoveredPreset.name}</h3>
                <p className="text-xs text-text-secondary mb-4">{hoveredPreset.description}</p>

                <div className="space-y-3">
                  {/* Settings */}
                  <div className="text-xs space-y-1">
                    <div className="flex justify-between">
                      <span className="text-text-muted">Speed</span>
                      <span className="text-text-primary">
                        {hoveredPreset.speed} {hoveredPreset.speedUnit}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-text-muted">Mode</span>
                      <span className="text-text-primary capitalize">{hoveredPreset.mode}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-text-muted">Steps</span>
                      <span className="text-text-primary">{hoveredPreset.steps.length}</span>
                    </div>
                  </div>

                  {/* Steps preview */}
                  <div className="bg-dark-bgSecondary/50 rounded-lg p-2">
                    <div className="text-[10px] text-text-muted uppercase mb-1">Pattern</div>
                    <div className="flex flex-wrap gap-1">
                      {hoveredPreset.steps.map((step, i) => (
                        <span
                          key={i}
                          className={`
                            px-1.5 py-0.5 rounded text-[10px] font-mono
                            ${step.noteOffset > 0
                              ? 'bg-accent-success/20 text-accent-success'
                              : step.noteOffset < 0
                                ? 'bg-accent-error/20 text-accent-error'
                                : 'bg-dark-bgTertiary text-text-secondary'
                            }
                            ${step.effect === 'accent' ? 'ring-1 ring-accent-warning' : ''}
                          `}
                        >
                          {step.noteOffset >= 0 ? '+' : ''}{step.noteOffset}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Tags */}
                  <div className="flex flex-wrap gap-1">
                    {hoveredPreset.tags.map((tag) => (
                      <span
                        key={tag}
                        className="px-1.5 py-0.5 text-[9px] rounded bg-dark-bgTertiary text-text-secondary"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <div className="flex flex-col items-center justify-center h-full text-text-muted">
                <Music size={24} className="mb-2 opacity-50" />
                <div className="text-xs text-center">
                  Hover over a preset<br />to see details
                </div>
              </div>
            )}
          </div>
        </div>
    </Modal>
  );
};
