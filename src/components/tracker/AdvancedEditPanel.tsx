/**
 * AdvancedEditPanel - FastTracker II Advanced Editing Tools
 * Volume operations, instrument remapping, macro slots
 */

import React, { useState } from 'react';
import { useCursorStore } from '@stores';
import { MacroSlotsPanel } from './MacroSlotsPanel';
import { Sliders, Shuffle, Download, ArrowUpDown, Maximize2, Minimize2, Copy, Calculator } from 'lucide-react';
import { CustomSelect } from '@components/common/CustomSelect';
import { Button } from '../ui/Button';

interface AdvancedEditPanelProps {
  onShowScaleVolume?: (scope: 'block' | 'track' | 'pattern') => void;
  onShowFadeVolume?: (scope: 'block' | 'track' | 'pattern') => void;
  onShowRemapInstrument?: (scope: 'block' | 'track' | 'pattern' | 'song') => void;
  onExportPattern?: () => void;
  onExportTrack?: () => void;
  onReverse?: () => void;
  onExpand?: () => void;
  onShrink?: () => void;
  onDuplicate?: () => void;
  onMath?: (op: 'add' | 'sub' | 'mul' | 'div', value: number, column: 'volume' | 'eff') => void;
}

export const AdvancedEditPanel: React.FC<AdvancedEditPanelProps> = ({
  onShowScaleVolume,
  onShowFadeVolume,
  onShowRemapInstrument,
  onExportPattern,
  onExportTrack,
  onReverse,
  onExpand,
  onShrink,
  onDuplicate,
  onMath,
}) => {
  const selection = useCursorStore((s) => s.selection);
  const [expandedSection, setExpandedSection] = useState<string | null>('macros');
  const [mathValue, setMathValue] = useState(1);
  const [mathColumn, setMathColumn] = useState<'volume' | 'eff'>('volume');

  const hasSelection = selection !== null;

  const toggleSection = (section: string) => {
    setExpandedSection(expandedSection === section ? null : section);
  };

  return (
    <div className="p-4 bg-dark-bgSecondary border border-dark-border rounded space-y-4 max-h-[600px] overflow-y-auto">
      <h3 className="text-text-primary font-bold mb-2 flex items-center gap-2">
        <Sliders size={16} />
        Advanced Edit
      </h3>

      {/* Volume Operations */}
      <div className="border border-dark-border rounded">
        <Button variant="default" size="sm"
          onClick={() => toggleSection('volume')}
          className="w-full px-3 py-2 bg-dark-bg hover:bg-dark-bgSecondary text-left text-sm font-medium text-text-primary flex items-center justify-between transition-colors"
        >
          <span>Volume Operations</span>
          <span>{expandedSection === 'volume' ? '▼' : '▶'}</span>
        </Button>
        {expandedSection === 'volume' && (
          <div className="p-3 space-y-2">
            <div className="text-xs text-text-secondary mb-2">
              Transform volume values across selection, track, or pattern
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" size="sm"
                onClick={() => onShowScaleVolume?.('block')}
                disabled={!hasSelection}
                className="px-3 py-1.5 text-xs bg-accent-primary hover:bg-accent-primary/80 text-text-primary rounded disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              >
                Scale Block
              </Button>
              <Button variant="ghost" size="sm"
                onClick={() => onShowFadeVolume?.('block')}
                disabled={!hasSelection}
                className="px-3 py-1.5 text-xs bg-accent-primary hover:bg-accent-primary/80 text-text-primary rounded disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              >
                Fade Block
              </Button>
              <Button variant="ghost" size="sm"
                onClick={() => onShowScaleVolume?.('track')}
                className="px-3 py-1.5 text-xs bg-accent-primary hover:bg-accent-primary/80 text-text-primary rounded transition-colors"
              >
                Scale Track
              </Button>
              <Button variant="ghost" size="sm"
                onClick={() => onShowFadeVolume?.('track')}
                className="px-3 py-1.5 text-xs bg-accent-primary hover:bg-accent-primary/80 text-text-primary rounded transition-colors"
              >
                Fade Track
              </Button>
              <Button variant="ghost" size="sm"
                onClick={() => onShowScaleVolume?.('pattern')}
                className="px-3 py-1.5 text-xs bg-accent-primary hover:bg-accent-primary/80 text-text-primary rounded transition-colors"
              >
                Scale Pattern
              </Button>
              <Button variant="ghost" size="sm"
                onClick={() => onShowFadeVolume?.('pattern')}
                className="px-3 py-1.5 text-xs bg-accent-primary hover:bg-accent-primary/80 text-text-primary rounded transition-colors"
              >
                Fade Pattern
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Block Operations */}
      <div className="border border-dark-border rounded">
        <Button variant="default" size="sm"
          onClick={() => toggleSection('blockops')}
          className="w-full px-3 py-2 bg-dark-bg hover:bg-dark-bgSecondary text-left text-sm font-medium text-text-primary flex items-center justify-between transition-colors"
        >
          <span className="flex items-center gap-2">
            <ArrowUpDown size={14} />
            Block Operations
          </span>
          <span>{expandedSection === 'blockops' ? '▼' : '▶'}</span>
        </Button>
        {expandedSection === 'blockops' && (
          <div className="p-3 space-y-2">
            <div className="text-xs text-text-secondary mb-2">
              Transform selected block content
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" size="sm"
                onClick={onReverse}
                disabled={!hasSelection}
                className="px-3 py-1.5 text-xs bg-accent-warning hover:bg-accent-warning/80 text-text-primary rounded disabled:opacity-30 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-1"
              >
                <ArrowUpDown size={12} />
                Reverse
              </Button>
              <Button variant="ghost" size="sm"
                onClick={onDuplicate}
                disabled={!hasSelection}
                className="px-3 py-1.5 text-xs bg-accent-warning hover:bg-accent-warning/80 text-text-primary rounded disabled:opacity-30 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-1"
              >
                <Copy size={12} />
                Duplicate
              </Button>
              <Button variant="ghost" size="sm"
                onClick={onExpand}
                disabled={!hasSelection}
                className="px-3 py-1.5 text-xs bg-accent-warning hover:bg-accent-warning/80 text-text-primary rounded disabled:opacity-30 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-1"
              >
                <Maximize2 size={12} />
                Expand 2x
              </Button>
              <Button variant="ghost" size="sm"
                onClick={onShrink}
                disabled={!hasSelection}
                className="px-3 py-1.5 text-xs bg-accent-warning hover:bg-accent-warning/80 text-text-primary rounded disabled:opacity-30 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-1"
              >
                <Minimize2 size={12} />
                Shrink 2x
              </Button>
            </div>

            {/* Math Operations */}
            <div className="mt-3 pt-2 border-t border-dark-border">
              <div className="text-xs text-text-secondary mb-2 flex items-center gap-1">
                <Calculator size={12} />
                Math Operations
              </div>
              <div className="flex items-center gap-1 mb-2">
                <CustomSelect
                  value={mathColumn}
                  onChange={(v) => setMathColumn(v as 'volume' | 'eff')}
                  options={[
                    { value: 'volume', label: 'Volume' },
                    { value: 'eff', label: 'Effect' },
                  ]}
                  className="bg-dark-bg border border-dark-border rounded px-2 py-1 text-xs text-text-primary"
                />
                <input
                  type="number"
                  value={mathValue}
                  onChange={(e) => { const v = Number(e.target.value); if (!isNaN(v)) setMathValue(Math.max(0, Math.min(255, v))); }}
                  className="bg-dark-bg border border-dark-border rounded px-2 py-1 text-xs text-text-primary w-16"
                  min={0}
                  max={255}
                />
              </div>
              <div className="grid grid-cols-4 gap-1">
                <Button variant="ghost" size="sm"
                  onClick={() => onMath?.('add', mathValue, mathColumn)}
                  disabled={!hasSelection}
                  className="px-2 py-1 text-xs bg-accent-primary hover:bg-accent-primary/80 text-text-primary rounded disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                >
                  +
                </Button>
                <Button variant="ghost" size="sm"
                  onClick={() => onMath?.('sub', mathValue, mathColumn)}
                  disabled={!hasSelection}
                  className="px-2 py-1 text-xs bg-accent-primary hover:bg-accent-primary/80 text-text-primary rounded disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                >
                  −
                </Button>
                <Button variant="ghost" size="sm"
                  onClick={() => onMath?.('mul', mathValue, mathColumn)}
                  disabled={!hasSelection}
                  className="px-2 py-1 text-xs bg-accent-primary hover:bg-accent-primary/80 text-text-primary rounded disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                >
                  ×
                </Button>
                <Button variant="ghost" size="sm"
                  onClick={() => onMath?.('div', mathValue, mathColumn)}
                  disabled={!hasSelection}
                  className="px-2 py-1 text-xs bg-accent-primary hover:bg-accent-primary/80 text-text-primary rounded disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                >
                  ÷
                </Button>
              </div>
            </div>

            <div className="text-[10px] text-text-muted mt-1">
              Alt+R = Reverse | Alt+D = Duplicate
            </div>
          </div>
        )}
      </div>

      {/* Instrument Remapping */}
      <div className="border border-dark-border rounded">
        <Button variant="default" size="sm"
          onClick={() => toggleSection('remap')}
          className="w-full px-3 py-2 bg-dark-bg hover:bg-dark-bgSecondary text-left text-sm font-medium text-text-primary flex items-center justify-between transition-colors"
        >
          <span className="flex items-center gap-2">
            <Shuffle size={14} />
            Instrument Remap
          </span>
          <span>{expandedSection === 'remap' ? '▼' : '▶'}</span>
        </Button>
        {expandedSection === 'remap' && (
          <div className="p-3 space-y-2">
            <div className="text-xs text-text-secondary mb-2">
              Find and replace instrument IDs
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" size="sm"
                onClick={() => onShowRemapInstrument?.('block')}
                disabled={!hasSelection}
                className="px-3 py-1.5 text-xs bg-accent-secondary hover:bg-accent-secondary/80 text-text-primary rounded disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              >
                Remap Block
              </Button>
              <Button variant="ghost" size="sm"
                onClick={() => onShowRemapInstrument?.('track')}
                className="px-3 py-1.5 text-xs bg-accent-secondary hover:bg-accent-secondary/80 text-text-primary rounded transition-colors"
              >
                Remap Track
              </Button>
              <Button variant="ghost" size="sm"
                onClick={() => onShowRemapInstrument?.('pattern')}
                className="px-3 py-1.5 text-xs bg-accent-secondary hover:bg-accent-secondary/80 text-text-primary rounded transition-colors"
              >
                Remap Pattern
              </Button>
              <Button variant="ghost" size="sm"
                onClick={() => onShowRemapInstrument?.('song')}
                className="px-3 py-1.5 text-xs bg-accent-secondary hover:bg-accent-secondary/80 text-text-primary rounded transition-colors"
              >
                Remap Song
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Export/Import */}
      <div className="border border-dark-border rounded">
        <Button variant="default" size="sm"
          onClick={() => toggleSection('export')}
          className="w-full px-3 py-2 bg-dark-bg hover:bg-dark-bgSecondary text-left text-sm font-medium text-text-primary flex items-center justify-between transition-colors"
        >
          <span className="flex items-center gap-2">
            <Download size={14} />
            Export/Import
          </span>
          <span>{expandedSection === 'export' ? '▼' : '▶'}</span>
        </Button>
        {expandedSection === 'export' && (
          <div className="p-3 space-y-2">
            <div className="text-xs text-text-secondary mb-2">
              Export patterns and tracks as FT2-compatible files
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" size="sm"
                onClick={onExportPattern}
                className="px-3 py-1.5 text-xs bg-accent-success hover:bg-accent-success/80 text-text-primary rounded flex items-center justify-center gap-1 transition-colors"
              >
                <Download size={12} />
                Pattern (.xp)
              </Button>
              <Button variant="ghost" size="sm"
                onClick={onExportTrack}
                className="px-3 py-1.5 text-xs bg-accent-success hover:bg-accent-success/80 text-text-primary rounded flex items-center justify-center gap-1 transition-colors"
              >
                <Download size={12} />
                Track (.xt)
              </Button>
            </div>

            <div className="text-xs text-text-muted mt-2">
              Import: Use File → Open Module
            </div>
          </div>
        )}
      </div>

      {/* Macro Slots */}
      <div className="border border-dark-border rounded">
        <Button variant="default" size="sm"
          onClick={() => toggleSection('macros')}
          className="w-full px-3 py-2 bg-dark-bg hover:bg-dark-bgSecondary text-left text-sm font-medium text-text-primary flex items-center justify-between transition-colors"
        >
          <span>Macro Slots</span>
          <span>{expandedSection === 'macros' ? '▼' : '▶'}</span>
        </Button>
        {expandedSection === 'macros' && (
          <div className="p-3">
            <MacroSlotsPanel />
          </div>
        )}
      </div>
    </div>
  );
};
