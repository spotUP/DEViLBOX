/**
 * TFMXPatternPool — the whole TFMX pattern pool beside the matrix and pattern editor:
 * one row per pattern (commands, one-pass ticks, trackstep uses), then the selected
 * pattern's commands by their TFMX editor names. Data comes from tfmxAdapter.
 */

import React, { useMemo } from 'react';
import { ChevronRight } from 'lucide-react';
import { Button } from '@components/ui/Button';
import type { TFMXNativeData } from '@/types/tfmxNative';
import { tfmxPatternPool, tfmxPatternCommandText } from './tfmxAdapter';

export const TFMX_POOL_WIDTH = 240;
/** Width of the strip the folded pool leaves at the right edge. */
export const TFMX_POOL_STRIP_WIDTH = 32;

const hex2 = (v: number) => v.toString(16).toUpperCase().padStart(2, '0');

interface TFMXPatternPoolProps {
  native: TFMXNativeData;
  selectedPattern: number;
  /** firstStep is the first trackstep that starts the pattern, -1 when none does. */
  onSelect: (patternIdx: number, firstStep: number) => void;
  onCollapse: () => void;
}

export const TFMXPatternPool: React.FC<TFMXPatternPoolProps> = ({ native, selectedPattern, onSelect, onCollapse }) => {
  const pool = useMemo(() => tfmxPatternPool(native), [native]);
  const used = pool.filter(p => p.uses > 0).length;
  const commands = native.patterns[selectedPattern] ?? [];

  return (
    <div className="flex flex-col h-full min-h-0 bg-dark-bgSecondary border-l border-dark-border text-[10px] font-mono text-text-secondary">
      <div className="flex items-center gap-1 px-2 py-1 border-b border-dark-border text-text-primary">
        <span className="flex-1">Pattern Pool <span className="text-text-muted">{pool.length} patterns, {used} used</span></span>
        <Button variant="ghost" size="icon" className="p-0" onClick={onCollapse} title="Hide Pattern Pool" aria-label="Hide Pattern Pool">
          <ChevronRight size={14} />
        </Button>
      </div>
      <div className="grid grid-cols-[3ch_1fr_1fr_1fr] gap-x-2 px-2 py-0.5 text-text-muted border-b border-dark-border">
        <span>No.</span><span>Commands</span><span>Ticks</span><span>Uses</span>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto">
        {pool.map(p => (
          <Button
            key={p.index}
            variant="ghost"
            size="icon"
            title={p.uses > 0 ? `Pattern ${hex2(p.index)}: first used at trackstep ${hex2(p.firstStep)}` : `Pattern ${hex2(p.index)}: unused`}
            onClick={() => onSelect(p.index, p.firstStep)}
            className={`grid grid-cols-[3ch_1fr_1fr_1fr] gap-x-2 w-full px-2 py-0 rounded-none text-left text-[10px] font-mono font-normal ${
              p.index === selectedPattern ? 'bg-accent-primary/20 text-text-primary' : p.uses === 0 ? 'text-text-muted' : ''
            }`}
          >
            <span>{hex2(p.index)}</span>
            <span>{p.commands}</span>
            <span>{p.ticks}</span>
            <span>{p.uses > 0 ? p.uses : 'Unused'}</span>
          </Button>
        ))}
      </div>
      <div className="px-2 py-1 border-t border-b border-dark-border text-text-primary">
        Pattern {hex2(selectedPattern)} <span className="text-text-muted">{commands.length} commands</span>
      </div>
      <div className="h-2/5 min-h-0 overflow-y-auto px-2 py-0.5">
        {commands.map((c, i) => (
          <div key={i} className="flex gap-2 whitespace-nowrap">
            <span className="text-text-muted">{hex2(i)}</span>
            <span className="text-text-muted">{c.raw.toString(16).toUpperCase().padStart(8, '0')}</span>
            <span className={c.byte0 >= 0xF0 ? 'text-accent-highlight' : 'text-text-primary'}>{tfmxPatternCommandText(c)}</span>
          </div>
        ))}
      </div>
    </div>
  );
};
