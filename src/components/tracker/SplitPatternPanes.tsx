/**
 * Two patterns side by side: the pattern editor shown twice, each with a header that picks its pattern.
 * The panes only choose which one is active; all state and rules are in useSplitPatternStore.
 */
import React, { useLayoutEffect, useMemo } from 'react';
import { X } from 'lucide-react';
import { useTrackerStore, useTransportStore } from '@stores';
import { useWasmPositionStore } from '@stores/useWasmPositionStore';
import {
  activatePane, closePane, setPanePattern, usePaneView, useSplitPatternStore, type PaneIndex,
} from '@stores/useSplitPatternStore';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';

const PANES: readonly PaneIndex[] = [0, 1];

const PatternPane: React.FC<{ pane: PaneIndex; children: React.ReactNode }> = ({ pane, children }) => {
  const active = useSplitPatternStore((s) => s.active === pane);
  const patternIndex = usePaneView(pane, (v) => v.patternIndex);
  const patterns = useTrackerStore((s) => s.patterns);
  const running = useTransportStore((s) => s.isPlaying);
  const engineRunning = useWasmPositionStore((s) => s.active);
  const playing = useSplitPatternStore((s) => s.playingPattern === patternIndex) && (running || engineRunning);
  const names = patterns.map((p) => p.name).join('\n');
  const options = useMemo(
    () => names.split('\n').map((name, i) => ({ value: String(i), label: `${String(i).padStart(2, '0')} ${name}` })),
    [names],
  );
  // Capture: the pane is active before the grid's own handlers read the cursor and selection.
  const activate = () => activatePane(pane);
  return (
    <div
      role="group"
      aria-label={pane === 0 ? 'First pattern pane' : 'Second pattern pane'}
      data-active={active}
      onPointerDownCapture={activate}
      onFocusCapture={activate}
      onDropCapture={activate}
      className={`flex-1 min-w-0 min-h-0 flex flex-col rounded border border-dark-border border-t-2 ${active ? 'border-t-accent-primary bg-dark-bgTertiary' : 'bg-dark-bgSecondary'}`}
    >
      <div className="h-8 flex-shrink-0 px-1.5 flex items-center gap-1.5 border-b border-dark-border">
        <CustomSelect
          value={String(patternIndex)}
          onChange={(v) => setPanePattern(pane, Number(v))}
          options={options}
          title="Pattern in this pane"
          className="h-6 w-40 min-w-0 bg-dark-bgTertiary text-text-primary text-[11px] border border-dark-borderLight rounded hover:bg-dark-bgHover"
        />
        {playing && <span className="inline-flex items-center h-4 px-1.5 rounded-sm text-[9px] text-text-inverse whitespace-nowrap bg-accent-success">Playing</span>}
        {active && <span className="text-[10px] text-text-secondary whitespace-nowrap">Keyboard here</span>}
        <Button size="sm" variant="ghost" className="ml-auto !px-1 font-normal" aria-label="Close pane" title="Close pane" icon={<X size={12} />} onClick={() => closePane(pane)} />
      </div>
      <div className="relative flex-1 min-h-0">{children}</div>
    </div>
  );
};

export const SplitPatternPanes: React.FC<{ renderGrid: (pane: PaneIndex) => React.ReactNode }> = ({ renderGrid }) => {
  const stacked = useSplitPatternStore((s) => s.stacked);
  const { isWide } = useResponsiveSafe();
  useLayoutEffect(() => {
    useSplitPatternStore.setState({ shown: true });
    return () => useSplitPatternStore.setState({ shown: false });
  }, []);
  return (
    <div className={`flex-1 min-h-0 flex gap-2 ${stacked || !isWide ? 'flex-col' : ''}`}>
      {PANES.map((pane) => <PatternPane key={pane} pane={pane}>{renderGrid(pane)}</PatternPane>)}
    </div>
  );
};
