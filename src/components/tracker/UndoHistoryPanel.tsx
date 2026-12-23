/**
 * UndoHistoryPanel - Shows undo/redo history with ability to step through
 */

import React from 'react';
import { History, Undo2, Redo2 } from 'lucide-react';
import {
  useHistoryStore,
  getActionTypeName,
  getActionTypeColor,
} from '@stores/useHistoryStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { Button } from '../ui/Button';
import { usePanelMoved } from '@stores/useDockLayoutStore';
import { PanelBarButtons } from '@components/layout/dock/PanelHeader';

interface UndoHistoryPanelProps {
  isOpen: boolean;
  onClose: () => void;
}

export const UndoHistoryPanel: React.FC<UndoHistoryPanelProps> = ({ isOpen, onClose }) => {
  const { undoStack, redoStack } = useHistoryStore();
  const { undoEdit, redoEdit } = useTrackerStore();

  const moved = usePanelMoved('tracker', 'undo-history');

  if (!isOpen) return null;

  const formatTime = (timestamp: number) => {
    const date = new Date(timestamp);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  };

  return (
    <div className={moved ? 'w-full h-full bg-dark-bg flex flex-col' : 'absolute right-0 top-0 w-64 h-full bg-dark-bg border-l border-dark-border flex flex-col z-30 shadow-xl'}>
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-dark-border">
        <div className="flex items-center gap-2">
          <History size={14} className="text-text-secondary" />
          <span className="text-xs font-semibold text-text-primary">History</span>
        </div>
        <div className="flex items-center gap-1">
          <PanelBarButtons />
          <Button variant="default" size="sm"
            onClick={() => undoEdit()}
            disabled={undoStack.length === 0}
            className="p-1 rounded hover:bg-dark-bgSecondary disabled:opacity-30 transition-colors"
            title="Undo"
            aria-label="Undo"
          >
            <Undo2 size={12} className="text-text-secondary" />
          </Button>
          <Button variant="default" size="sm"
            onClick={() => redoEdit()}
            disabled={redoStack.length === 0}
            className="p-1 rounded hover:bg-dark-bgSecondary disabled:opacity-30 transition-colors"
            title="Redo"
            aria-label="Redo"
          >
            <Redo2 size={12} className="text-text-secondary" />
          </Button>
          <Button variant="default" size="sm"
            onClick={onClose}
            className="p-1 rounded hover:bg-dark-bgSecondary text-text-muted hover:text-text-secondary transition-colors text-xs"
            aria-label="Close history panel"
          >
            x
          </Button>
        </div>
      </div>

      {/* History list */}
      <div className="flex-1 overflow-y-auto scroll-list">
        {/* Redo stack (future) - shown in reverse, dimmed */}
        {redoStack.length > 0 && (
          <div className="opacity-40">
            <div className="px-3 py-1 text-[9px] text-text-muted uppercase tracking-wider">
              Redo ({redoStack.length})
            </div>
            {[...redoStack].reverse().map((action, i) => (
              <div
                key={`redo-${action.id}-${i}`}
                className="flex items-center gap-2 px-3 py-1 hover:bg-dark-bgSecondary/50 cursor-pointer"
                onClick={() => redoEdit()}
                title="Redo one step"
              >
                <div className={`w-1.5 h-1.5 rounded-full bg-current ${getActionTypeColor(action.type)}`} />
                <div className="flex-1 min-w-0">
                  <div className="text-[10px] text-text-secondary truncate">
                    {getActionTypeName(action.type)}
                  </div>
                </div>
                <span className="text-[9px] text-text-muted">{formatTime(action.timestamp)}</span>
              </div>
            ))}
          </div>
        )}

        {/* Current position marker */}
        <div className="px-3 py-1 bg-accent-primary/30 border-y border-accent-primary/50">
          <span className="text-[10px] text-accent-primary font-medium">Current State</span>
        </div>

        {/* Undo stack (past) */}
        {undoStack.length > 0 ? (
          <div>
            <div className="px-3 py-1 text-[9px] text-text-muted uppercase tracking-wider">
              Undo ({undoStack.length})
            </div>
            {[...undoStack].reverse().map((action, i) => (
              <div
                key={`undo-${action.id}-${i}`}
                className="flex items-center gap-2 px-3 py-1 hover:bg-dark-bgSecondary/50 cursor-pointer"
                onClick={() => undoEdit()}
                title="Undo one step"
              >
                <div className={`w-1.5 h-1.5 rounded-full bg-current ${getActionTypeColor(action.type)}`} />
                <div className="flex-1 min-w-0">
                  <div className="text-[10px] text-text-secondary truncate">
                    {getActionTypeName(action.type)}
                  </div>
                  {action.description && (
                    <div className="text-[9px] text-text-muted truncate">{action.description}</div>
                  )}
                </div>
                <span className="text-[9px] text-text-muted">{formatTime(action.timestamp)}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-center text-text-muted text-xs py-8">No history yet</div>
        )}
      </div>

      {/* Footer */}
      <div className="px-3 py-1.5 border-t border-dark-border text-[9px] text-text-muted text-center">
        Ctrl+Z undo | Ctrl+Y redo
      </div>
    </div>
  );
};
