/**
 * The parts of the old `MobileTrackerView` that were genuinely about a phone
 * and not about forking the tree: the input dock, note and hex entry
 * through it. (The channel is stepped in the grid's own header; the canvas never read a
 * channel window from here.)
 *
 * Phase 3 of thoughts/shared/plans/2026-09-22-responsive-mobile.md moved this
 * out of the second tree and into a hook the ONE tree calls. The surfaces it
 * drives — `MobileTransportBar`, `MobilePatternInput` — stay as components,
 * because a phone genuinely needs note keys and a desktop does not. Only the
 * fork is gone.
 */
import { useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useTransportStore, useTrackerStore, useCursorStore, useInstrumentStore, useEditorStore } from '@stores';
import { useFormatStore } from '@stores/useFormatStore';
import { haptics } from '@/utils/haptics';
import { refuseEffect, limitedEntry } from '@/hooks/tracker/input/useEffectInput';

export interface MobileTrackerInput {
  /** The input dock is on screen: always, except while a song plays without record mode. */
  inputShown: boolean;
  handleNoteInput: (note: number) => void;
  handleHexInput: (value: number) => void;
  handleDelete: () => void;
  handleCopy: () => void;
  handleCut: () => void;
  handlePaste: () => void;
  handlePatternSwipeLeft: () => void;
  handlePatternSwipeRight: () => void;
}

export function useMobileTrackerInput(): MobileTrackerInput {

  const isPlaying = useTransportStore((s) => s.isPlaying);
  // The cursor is read when a key is pressed, not subscribed: it follows the
  // playback row, and TrackerView (which mounts this hook on every screen)
  // re-rendered with it ~33 times a second while a song played.
  const moveCursor = useCursorStore((s) => s.moveCursor);
  const moveCursorToRow = useCursorStore((s) => s.moveCursorToRow);
  const { patterns, currentPatternIndex, setCell, copySelection, cutSelection, paste } = useTrackerStore(
    useShallow((s) => ({
      patterns: s.patterns,
      currentPatternIndex: s.currentPatternIndex,
      setCell: s.setCell,
      copySelection: s.copySelection,
      cutSelection: s.cutSelection,
      paste: s.paste,
    }))
  );
  const { recordMode, editStep } = useEditorStore(
    useShallow((s) => ({ recordMode: s.recordMode, editStep: s.editStep }))
  );
  const currentInstrumentId = useInstrumentStore((s) => s.currentInstrumentId);
  const handleNoteInput = useCallback((note: number) => {
    haptics.medium();
    const { cursor } = useCursorStore.getState();
    if (limitedEntry('note', note) === null) return;
    setCell(cursor.channelIndex, cursor.rowIndex, useFormatStore.getState().uadePatternLayout?.instrumentRows ? { note } : { note, instrument: currentInstrumentId ?? 1 });
    // With Record off too: the key writes the note, so the next key must not overwrite it (owner 2026-12-29).
    if (editStep > 0) {
      const patternLength = patterns[currentPatternIndex]?.length ?? 64;
      moveCursorToRow((cursor.rowIndex + editStep) % patternLength);
    }
  }, [setCell, currentInstrumentId, editStep, patterns, currentPatternIndex, moveCursorToRow]);

  const handleHexInput = useCallback((value: number) => {
    haptics.medium();
    const { channelIndex, rowIndex, columnType } = useCursorStore.getState().cursor;
    const onlyEffect = useFormatStore.getState().uadePatternLayout?.onlyEffect;
    switch (columnType) {
      case 'instrument': setCell(channelIndex, rowIndex, { instrument: limitedEntry('instrument', value) ?? value }); break;
      case 'volume': { const v = limitedEntry('volumeColumn', value); if (v === null) return; setCell(channelIndex, rowIndex, { volume: v }); break; }
      case 'effTyp': if (!onlyEffect && refuseEffect(value)) return; setCell(channelIndex, rowIndex, { effTyp: onlyEffect ?? value }); break;
      case 'effParam': {
        const cell = useTrackerStore.getState().patterns[useTrackerStore.getState().currentPatternIndex]?.channels[channelIndex]?.rows[rowIndex];
        setCell(channelIndex, rowIndex, { ...(onlyEffect ? { effTyp: onlyEffect } : {}), eff: limitedEntry('effectParam', value, cell?.effTyp ?? 0) ?? value });
        break;
      }
    }
    moveCursor('right');
  }, [setCell, moveCursor]);

  const handleDelete = useCallback(() => {
    haptics.rigid();
    const { channelIndex, rowIndex } = useCursorStore.getState().cursor;
    setCell(channelIndex, rowIndex, { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0 });
  }, [setCell]);

  const handleCopy = useCallback(() => { haptics.success(); copySelection(); }, [copySelection]);
  const handleCut = useCallback(() => { haptics.success(); cutSelection(); }, [cutSelection]);
  const handlePaste = useCallback(() => { haptics.success(); paste(); }, [paste]);

  const handlePatternSwipeLeft = useCallback(() => { moveCursor('left'); }, [moveCursor]);
  const handlePatternSwipeRight = useCallback(() => { moveCursor('right'); }, [moveCursor]);

  return {
    inputShown: !isPlaying || recordMode,
    handleNoteInput,
    handleHexInput,
    handleDelete,
    handleCopy,
    handleCut,
    handlePaste,
    handlePatternSwipeLeft,
    handlePatternSwipeRight,
  };
}
