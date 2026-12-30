/**
 * PatternOrderSidebar — Renoise-style vertical pattern order list.
 * Always visible on the left of the pattern editor. Click to navigate,
 * shift-click to multi-select, right-click for context menu, drag to reorder.
 * Data from useTrackerStore (single source of truth).
 */

import React, { useRef, useEffect, useState, useCallback } from 'react';
import { useTrackerStore } from '@stores';
import type { Pattern } from '@typedefs';
import { useTransportStore } from '@stores/useTransportStore';
import { ContextMenu, type MenuItemType } from '@components/common/ContextMenu';
import { Copy, Trash2, Plus, ArrowUpDown, Search, FileDown, FileUp, MoreHorizontal } from 'lucide-react';
import { useUIStore, type DialogCommand } from '@stores/useUIStore';
import { useCursorStore } from '@stores/useCursorStore';
import { useSongCapabilities } from '@hooks/useSongCapabilities';
import { advancedEditFits } from '@lib/formats/songCapabilities';
import { downloadPattern, placeXP, readXP } from '@lib/export/PatternExport';
import { downloadTrack, placeXT, readXT } from '@lib/export/TrackExport';
import { pickFileBytes } from '@utils/pickFileBytes';
import { notify } from '@stores/useNotificationStore';
import { Button } from '@components/ui/Button';
import { SheetAction, SheetBody, usePhonePanelBody } from '@components/tracker/mobile/sheetParts';

/** The list scrollTop that brings an item [itemTop, itemTop + itemHeight) into view with the least movement (block 'nearest'). */
export function nearestScrollTop(scrollTop: number, viewHeight: number, itemTop: number, itemHeight: number): number {
  if (itemTop < scrollTop) return itemTop;
  if (itemTop + itemHeight > scrollTop + viewHeight) return itemTop + itemHeight - viewHeight;
  return scrollTop;
}

export const PatternOrderSidebar: React.FC = () => {
  const patternOrder = useTrackerStore(s => s.patternOrder);
  const patterns = useTrackerStore(s => s.patterns);
  const currentPositionIndex = useTrackerStore(s => s.currentPositionIndex);
  const setCurrentPosition = useTrackerStore(s => s.setCurrentPosition);
  const addToOrder = useTrackerStore(s => s.addToOrder);
  const removeFromOrder = useTrackerStore(s => s.removeFromOrder);
  const duplicatePosition = useTrackerStore(s => s.duplicatePosition);
  const reorderPositions = useTrackerStore(s => s.reorderPositions);
  const insertInOrder = useTrackerStore(s => s.insertInOrder);

  const isPlaying = useTransportStore(s => s.isPlaying);

  const listRef = useRef<HTMLDivElement>(null);
  const currentRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLDivElement>(null);

  // Selection state
  const [selection, setSelection] = useState<Set<number>>(new Set());
  const anchorRef = useRef<number>(0);

  // Context menu state
  const [ctxMenu, setCtxMenu] = useState<{ pos: { x: number; y: number }; posIdx: number } | null>(null);

  // Drag state
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  // Keep the current position visible by scrolling the list alone, at once. A smooth scrollIntoView restarted its
  // animation on every position change and scrolled the ancestors too, so a fast-changing position jittered.
  useEffect(() => {
    const list = listRef.current, item = currentRef.current;
    if (!list || !item) return;
    const itemTop = item.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
    list.scrollTop = nearestScrollTop(list.scrollTop, list.clientHeight, itemTop, item.offsetHeight);
  }, [currentPositionIndex]);

  // Click handler with shift/cmd multi-select
  const handleClick = useCallback((e: React.MouseEvent, posIdx: number) => {
    if (e.shiftKey) {
      const lo = Math.min(anchorRef.current, posIdx);
      const hi = Math.max(anchorRef.current, posIdx);
      const next = new Set<number>();
      for (let i = lo; i <= hi; i++) next.add(i);
      setSelection(next);
    } else if (e.metaKey || e.ctrlKey) {
      setSelection(prev => {
        const next = new Set(prev);
        if (next.has(posIdx)) next.delete(posIdx);
        else next.add(posIdx);
        return next;
      });
      anchorRef.current = posIdx;
    } else {
      setSelection(new Set());
      anchorRef.current = posIdx;
    }
    // A plain click plays on from there; picking several positions leaves the playback alone.
    setCurrentPosition(posIdx, e.shiftKey || e.metaKey || e.ctrlKey);
  }, [setCurrentPosition]);

  // Keyboard navigation with shift-extend
  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    const pos = currentPositionIndex;
    switch (e.key) {
      case 'ArrowUp':
        e.preventDefault();
        if (pos > 0) {
          const next = pos - 1;
          if (e.shiftKey) {
            const lo = Math.min(anchorRef.current, next);
            const hi = Math.max(anchorRef.current, next);
            const sel = new Set<number>();
            for (let i = lo; i <= hi; i++) sel.add(i);
            setSelection(sel);
          } else {
            setSelection(new Set());
            anchorRef.current = next;
          }
          setCurrentPosition(next, e.shiftKey);
        }
        break;
      case 'ArrowDown':
        e.preventDefault();
        if (pos < patternOrder.length - 1) {
          const next = pos + 1;
          if (e.shiftKey) {
            const lo = Math.min(anchorRef.current, next);
            const hi = Math.max(anchorRef.current, next);
            const sel = new Set<number>();
            for (let i = lo; i <= hi; i++) sel.add(i);
            setSelection(sel);
          } else {
            setSelection(new Set());
            anchorRef.current = next;
          }
          setCurrentPosition(next, e.shiftKey);
        }
        break;
      case 'Delete':
      case 'Backspace':
        e.preventDefault();
        if (selection.size > 0) {
          const sorted = [...selection].sort((a, b) => b - a);
          const store = useTrackerStore.getState();
          for (const idx of sorted) {
            if (store.patternOrder.length > 1) store.removeFromOrder(idx);
          }
          setSelection(new Set());
        } else if (patternOrder.length > 1) {
          removeFromOrder(pos);
        }
        break;
      case 'd':
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          if (selection.size > 0) {
            const sorted = [...selection].sort((a, b) => a - b);
            const store = useTrackerStore.getState();
            let offset = 0;
            for (const idx of sorted) {
              store.duplicatePosition(idx + offset);
              offset++;
            }
            setSelection(new Set());
          } else {
            duplicatePosition(pos);
          }
        }
        break;
      case 'a':
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          const all = new Set<number>();
          for (let i = 0; i < patternOrder.length; i++) all.add(i);
          setSelection(all);
        }
        break;
      case 'Escape':
        setSelection(new Set());
        break;
    }
  }, [currentPositionIndex, patternOrder.length, setCurrentPosition, removeFromOrder, duplicatePosition, selection]);

  const handleContextMenu = useCallback((e: React.MouseEvent, posIdx: number) => {
    e.preventDefault();
    if (!selection.has(posIdx)) {
      setSelection(new Set());
    }
    setCtxMenu({ pos: { x: e.clientX, y: e.clientY }, posIdx });
  }, [selection]);

  const handleDoubleClick = useCallback((posIdx: number) => {
    const currentPat = patternOrder[posIdx];
    const nextPat = (currentPat + 1) % patterns.length;
    const store = useTrackerStore.getState();
    store.removeFromOrder(posIdx);
    store.insertInOrder(nextPat, posIdx);
    store.setCurrentPosition(posIdx, true);
  }, [patternOrder, patterns.length]);

  // Drag handlers
  const handleDragStart = useCallback((e: React.DragEvent, posIdx: number) => {
    setDragIdx(posIdx);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(posIdx));
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent, posIdx: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDragOverIdx(posIdx);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent, posIdx: number) => {
    e.preventDefault();
    if (dragIdx !== null && dragIdx !== posIdx) {
      reorderPositions(dragIdx, posIdx);
    }
    setDragIdx(null);
    setDragOverIdx(null);
  }, [dragIdx, reorderPositions]);

  const handleDragEnd = useCallback(() => {
    setDragIdx(null);
    setDragOverIdx(null);
  }, []);

  // Effective selection for context menu
  const effectiveSelection = selection.size > 1 ? selection : (ctxMenu ? new Set([ctxMenu.posIdx]) : new Set<number>());
  const multiSelected = effectiveSelection.size > 1;

  const caps = useSongCapabilities();
  const upright = usePhonePanelBody();

  // Pattern-scope ops act on the current pattern: select the clicked position first.
  const runOnPosition = (posIdx: number, run: () => void) => {
    useTrackerStore.getState().setCurrentPosition(posIdx, true);
    run();
    setCtxMenu(null);
  };
  const openOnPosition = (posIdx: number, cmd: DialogCommand) => runOnPosition(posIdx, () => useUIStore.getState().openDialogCommand(cmd));
  const currentPattern = () => { const s = useTrackerStore.getState(); return s.patterns[s.currentPatternIndex]; };

  /** Read a file and put it into the pattern on screen when the menu item ran, as one undo step. */
  const importInto = (accept: string, label: string, read: (bytes: ArrayBuffer) => (pattern: Pattern) => void) => {
    const id = currentPattern()?.id;
    pickFileBytes(accept, (bytes) => {
      try {
        const place = read(bytes);
        useTrackerStore.getState().multiPatternEdit(label, (song) => {
          const pattern = song.patterns.find((p) => p.id === id);
          if (pattern) place(pattern);
        });
      } catch (err) {
        notify.error(err instanceof Error ? err.message : String(err));
      }
    });
  };
  const importPattern = () => importInto('.xp', 'Import pattern', (bytes) => {
    const cells = readXP(bytes);
    return (pattern) => placeXP(pattern, cells, caps.formatId === 'mod');
  });
  const importTrack = () => {
    const channel = useCursorStore.getState().cursor.channelIndex;
    importInto('.xt', 'Import track', (bytes) => {
      const cells = readXT(bytes);
      return (pattern) => placeXT(pattern, channel, cells);
    });
  };

  // Build context menu items
  const ctxMenuItems: MenuItemType[] = ctxMenu ? [
    ...(multiSelected ? [
      {
        id: 'duplicate-sel',
        label: `Duplicate ${effectiveSelection.size} positions`,
        icon: <Copy size={12} />,
        onClick: () => {
          const sorted = [...effectiveSelection].sort((a, b) => a - b);
          const store = useTrackerStore.getState();
          let offset = 0;
          for (const idx of sorted) {
            store.duplicatePosition(idx + offset);
            offset++;
          }
          setSelection(new Set());
          setCtxMenu(null);
        },
      },
      { type: 'divider' as const },
      {
        id: 'delete-sel',
        label: `Remove ${effectiveSelection.size} positions`,
        icon: <Trash2 size={12} />,
        danger: true,
        disabled: patternOrder.length <= effectiveSelection.size,
        onClick: () => {
          const sorted = [...effectiveSelection].sort((a, b) => b - a);
          const store = useTrackerStore.getState();
          for (const idx of sorted) {
            if (store.patternOrder.length > 1) store.removeFromOrder(idx);
          }
          setSelection(new Set());
          setCtxMenu(null);
        },
      },
    ] : [
      {
        id: 'duplicate',
        label: 'Duplicate position',
        icon: <Copy size={12} />,
        shortcut: '⌘D',
        onClick: () => { duplicatePosition(ctxMenu.posIdx); setCtxMenu(null); },
      },
      {
        id: 'insert',
        label: 'Insert empty pattern',
        icon: <Plus size={12} />,
        onClick: () => {
          insertInOrder(0, ctxMenu.posIdx + 1);
          setCtxMenu(null);
        },
      },
      { type: 'divider' as const },
      {
        id: 'set-pattern',
        label: 'Set pattern...',
        icon: <ArrowUpDown size={12} />,
        submenu: patterns.slice(0, 32).map((_, patIdx) => ({
          id: `set-pat-${patIdx}`,
          label: `Pattern ${String(patIdx).padStart(2, '0')}`,
          checked: patternOrder[ctxMenu.posIdx] === patIdx,
          onClick: () => {
            const store = useTrackerStore.getState();
            store.removeFromOrder(ctxMenu.posIdx);
            store.insertInOrder(patIdx, ctxMenu.posIdx);
            store.setCurrentPosition(ctxMenu.posIdx, true);
            setCtxMenu(null);
          },
        })),
      },
      { type: 'divider' as const },
      // Advanced Edit items: one per-format gate (advancedEditFits) shared with the block and channel menus.
      ...([
        { item: 'scale-volume', id: 'pattern-scale-volume', label: 'Scale Pattern Volume...', onClick: () => openOnPosition(ctxMenu.posIdx, 'scale-volume-pattern') },
        { item: 'fade-volume', id: 'pattern-fade-volume', label: 'Fade Pattern Volume...', onClick: () => openOnPosition(ctxMenu.posIdx, 'fade-volume-pattern') },
        { item: 'remap-instrument', id: 'pattern-remap-instrument', label: 'Remap Instrument in Pattern...', onClick: () => openOnPosition(ctxMenu.posIdx, 'remap-instrument-pattern') },
        { item: 'remap-instrument', id: 'song-remap-instrument', label: 'Remap Instrument in Song...', onClick: () => openOnPosition(ctxMenu.posIdx, 'remap-instrument-song') },
        { item: 'find-replace', id: 'find-replace', label: 'Find and Replace...', icon: <Search size={12} />, shortcut: 'Ctrl+F', onClick: () => openOnPosition(ctxMenu.posIdx, 'find-replace') },
        { item: 'song-cleanup', id: 'song-cleanup', label: 'Song Cleanup...', onClick: () => openOnPosition(ctxMenu.posIdx, 'song-cleanup') },
        { item: 'export-xp-xt', id: 'export-pattern-xp', label: 'Export Pattern (.xp)', icon: <FileUp size={12} />, onClick: () => runOnPosition(ctxMenu.posIdx, () => downloadPattern(currentPattern())) },
        { item: 'export-xp-xt', id: 'export-track-xt', label: 'Export Cursor Channel (.xt)', icon: <FileUp size={12} />, onClick: () => runOnPosition(ctxMenu.posIdx, () => downloadTrack(useCursorStore.getState().cursor.channelIndex, currentPattern())) },
        { item: 'export-xp-xt', id: 'import-pattern-xp', label: 'Import Pattern (.xp)', icon: <FileDown size={12} />, onClick: () => runOnPosition(ctxMenu.posIdx, importPattern) },
        { item: 'export-xp-xt', id: 'import-track-xt', label: 'Import into Cursor Channel (.xt)', icon: <FileDown size={12} />, onClick: () => runOnPosition(ctxMenu.posIdx, importTrack) },
      ] as const).filter((e) => advancedEditFits(caps, e.item)).map(({ item: _item, ...entry }) => entry),
      ...(caps.has('pattern-edit') ? [{ type: 'divider' as const }] : []),
      {
        id: 'delete',
        label: 'Remove position',
        icon: <Trash2 size={12} />,
        shortcut: 'Del',
        danger: true,
        disabled: patternOrder.length <= 1,
        onClick: () => { removeFromOrder(ctxMenu.posIdx); setCtxMenu(null); },
      },
    ]),
  ] : [];

  // A phone held upright: a list as wide as the sheet with the names of the patterns, a row for a finger, and what the
  // keyboard and the right button do as buttons under it and behind the "..." of a row.
  if (upright) {
    const last = patternOrder.length - 1;
    const here = currentPositionIndex;
    return (
      <SheetBody name="order">
        <div ref={listRef} data-order-rows className="flex max-h-[45vh] flex-col overflow-y-auto rounded border border-dark-borderLight bg-dark-bgTertiary">
          {patternOrder.map((patIdx, posIdx) => {
            const isCurrent = posIdx === here;
            return (
              <div key={posIdx} data-current={isCurrent || undefined} className={`flex shrink-0 items-stretch border-b border-dark-border last:border-b-0 ${isCurrent ? 'bg-accent-primary/20' : ''}`}>
                <Button variant="ghost" size="sm" ref={isCurrent ? currentRef : undefined} aria-current={isCurrent || undefined}
                  className="h-11 min-w-0 flex-1 !justify-start gap-3 !px-3 text-left" onClick={() => { setSelection(new Set()); setCurrentPosition(posIdx); }}>
                  <span className="w-6 shrink-0 font-mono text-[11px] text-text-muted">{String(posIdx).padStart(2, '0')}</span>
                  <span className={`w-6 shrink-0 font-mono text-sm ${isCurrent ? 'text-accent-primary' : 'text-text-primary'}`}>{String(patIdx).padStart(2, '0')}</span>
                  <span className="min-w-0 flex-1 truncate text-[11px] text-text-secondary">{patterns[patIdx]?.name || `Pattern ${patIdx}`}</span>
                  {isCurrent && isPlaying && <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-accent-primary" />}
                </Button>
                <Button variant="ghost" size="sm" className="h-11 w-11 shrink-0 !p-0" aria-label={`More for position ${posIdx}`}
                  onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); setSelection(new Set()); setCtxMenu({ pos: { x: box.left, y: box.top }, posIdx }); }}>
                  <MoreHorizontal size={16} />
                </Button>
              </div>
            );
          })}
        </div>
        <div className="grid grid-cols-3 gap-1">
          <SheetAction onClick={() => addToOrder(patternOrder[here] ?? 0)} title="Add this pattern at the end of the order">Add at the end</SheetAction>
          <SheetAction onClick={() => duplicatePosition(here)}>Duplicate</SheetAction>
          <SheetAction onClick={() => insertInOrder(0, here + 1)}>Insert empty</SheetAction>
          <SheetAction disabled={here <= 0} onClick={() => { reorderPositions(here, here - 1); setCurrentPosition(here - 1, true); }}>Move up</SheetAction>
          <SheetAction disabled={here >= last} onClick={() => { reorderPositions(here, here + 1); setCurrentPosition(here + 1, true); }}>Move down</SheetAction>
          <SheetAction danger disabled={patternOrder.length <= 1} onClick={() => removeFromOrder(here)}>Remove</SheetAction>
          <SheetAction className="col-span-3" disabled={patterns.length < 2} onClick={() => handleDoubleClick(here)} title="This position plays the next pattern">Play the next pattern at this position</SheetAction>
        </div>
        {ctxMenu && <ContextMenu items={ctxMenuItems} position={ctxMenu.pos} onClose={() => setCtxMenu(null)} />}
      </SheetBody>
    );
  }

  return (
    <div
      ref={sidebarRef}
      data-order-list
      className="flex flex-col bg-ft2-bg border-r border-dark-border h-full focus:outline-none"
      style={{ width: 56 }}
      tabIndex={0}
      onKeyDown={handleKeyDown}
    >
      {/* Header */}
      <div className="text-[9px] font-mono text-ft2-textDim uppercase tracking-wider px-1.5 py-1 border-b border-dark-border bg-ft2-header text-center flex-shrink-0 select-none">
        {selection.size > 1 ? `${selection.size} sel` : 'SEQ'}
      </div>

      {/* Scrollable position list */}
      <div ref={listRef} data-order-rows className="flex-1 overflow-y-auto scrollbar-hidden">
        {patternOrder.map((patIdx, posIdx) => {
          const isCurrent = posIdx === currentPositionIndex;
          const isSelected = selection.has(posIdx);
          const isDragging = posIdx === dragIdx;
          const isDragOver = posIdx === dragOverIdx && dragIdx !== null && dragIdx !== posIdx;
          return (
            <button
              key={posIdx}
              ref={isCurrent ? currentRef : undefined}
              onClick={(e) => handleClick(e, posIdx)}
              onDoubleClick={() => handleDoubleClick(posIdx)}
              onContextMenu={(e) => handleContextMenu(e, posIdx)}
              draggable
              onDragStart={(e) => handleDragStart(e, posIdx)}
              onDragOver={(e) => handleDragOver(e, posIdx)}
              onDrop={(e) => handleDrop(e, posIdx)}
              onDragEnd={handleDragEnd}
              data-current={isCurrent || undefined}
              className={`w-full font-mono text-center transition-colors relative select-none
                ${isDragOver ? 'border-t-2 border-t-accent-primary border-b border-b-transparent' : 'border-b border-dark-border'}
                ${isDragging ? 'opacity-30' : ''}
                ${isSelected && !isCurrent ? 'bg-accent-primary/10 text-accent-primary/80' : ''}
                ${isCurrent
                  ? 'bg-accent-primary/20 text-accent-primary'
                  : isSelected ? '' : 'text-ft2-textDim hover:bg-ft2-highlight hover:text-text-primary'
                }`}
              style={{ padding: '3px 4px' }}
              title={`Pos ${posIdx} → Pattern ${patIdx}${patterns[patIdx]?.name ? ` (${patterns[patIdx].name})` : ''}\nShift-click to select range · ⌘-click to toggle`}
            >
              {/* Playback indicator bar */}
              {isCurrent && isPlaying && (
                <div className="absolute left-0 top-0 bottom-0 w-[2px] bg-accent-primary animate-pulse" />
              )}
              {/* Selection indicator */}
              {isSelected && !isCurrent && (
                <div className="absolute right-0 top-0 bottom-0 w-[2px] bg-accent-primary/40" />
              )}
              {/* One line per position, like FT2's order list: dim position index, then the pattern it plays */}
              <span className="flex items-baseline justify-center gap-1 leading-tight">
                <span className={`text-[9px] ${isCurrent || isSelected ? 'text-accent-primary/60' : 'text-ft2-textDim'}`}>
                  {String(posIdx).padStart(2, '0')}
                </span>
                <span className={`text-[11px] font-bold ${isCurrent || isSelected ? 'text-accent-primary' : ''}`}>
                  {String(patIdx).padStart(2, '0')}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {/* Add button */}
      <button
        onClick={() => {
          const currentPat = patternOrder[currentPositionIndex] ?? 0;
          addToOrder(currentPat);
        }}
        className="flex-shrink-0 w-full text-[10px] font-mono text-ft2-textDim hover:text-accent-primary py-1.5 hover:bg-ft2-highlight transition-colors border-t border-dark-border"
        title="Add current pattern to order"
      >
        +
      </button>

      {/* Context menu */}
      {ctxMenu && (
        <ContextMenu
          items={ctxMenuItems}
          position={ctxMenu.pos}
          onClose={() => setCtxMenu(null)}
        />
      )}
    </div>
  );
};
