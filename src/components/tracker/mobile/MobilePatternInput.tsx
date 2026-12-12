/**
 * MobilePatternInput - Context-aware bottom input panel for mobile tracker
 * Switches between piano keyboard (notes) and hex grid (effects/volume/instrument)
 * Vivid Tracker-inspired mobile input system
 */

import React, { useState, useCallback, useMemo } from 'react';
import { useCursorStore } from '@stores';
import { useEditorStore } from '@stores/useEditorStore';
import { Piano, Delete, ChevronLeft, ChevronRight, Copy, Scissors, ChevronDown, ChevronUp } from 'lucide-react';
import { useHoldRepeat } from '@hooks/useHoldRepeat';
import { haptics } from '@/utils/haptics';
import { TYPING_OCTAVE_HIGHEST, TYPING_OCTAVE_LOWEST } from '@/lib/tracker/noteValue';
import { useSongCapabilities } from '@/hooks/useSongCapabilities';
import { Button } from '../../ui/Button';

interface MobilePatternInputProps {
  onNoteInput: (note: number) => void;
  onHexInput: (value: number) => void;
  onDelete: () => void;
  onCopy?: () => void;
  onCut?: () => void;
  onPaste?: () => void;
  onCollapseChange?: (isCollapsed: boolean) => void;
  /** Compact mode: just piano keys, no octave/mode bars. Tap to expand. */
  compact?: boolean;
  /** Toggle between compact and full */
  onExpandToggle?: () => void;
}

// Note names for the piano keyboard
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const BLACK_KEYS = [1, 3, 6, 8, 10]; // Indices of black keys (sharps)

export const MobilePatternInput: React.FC<MobilePatternInputProps> = ({
  onNoteInput,
  onHexInput,
  onDelete,
  onCopy,
  onCut,
  onPaste,
  onCollapseChange: _onCollapseChange,
  compact = false,
  onExpandToggle,
}) => {
  const cursor = useCursorStore((s) => s.cursor);
  const { currentOctave, setCurrentOctave } = useEditorStore();
  const [showContextMenu, setShowContextMenu] = useState(false);

  // Determine input mode based on cursor column
  const inputMode = useMemo(() => {
    if (cursor.columnType === 'note') return 'piano';
    if (cursor.columnType === 'instrument' ||
        cursor.columnType === 'volume' ||
        cursor.columnType === 'effTyp' ||
        cursor.columnType === 'effParam') return 'hex';
    return 'piano'; // Default
  }, [cursor.columnType]);

  // Handle piano key press
  const handleNotePress = useCallback((semitone: number) => {
    const xmNote = (currentOctave * 12) + semitone + 1; // XM format: 1-96
    haptics.light();
    onNoteInput(xmNote);
  }, [currentOctave, onNoteInput]);

  // Handle note-off
  const handleNoteOff = useCallback(() => {
    haptics.medium();
    onNoteInput(97); // XM note-off value
  }, [onNoteInput]);

  // Handle octave change
  const handleOctaveDown = useCallback(() => {
    if (currentOctave > TYPING_OCTAVE_LOWEST) {
      haptics.light();
      setCurrentOctave(currentOctave - 1);
    }
  }, [currentOctave, setCurrentOctave]);

  const handleOctaveUp = useCallback(() => {
    if (currentOctave < TYPING_OCTAVE_HIGHEST) {
      haptics.light();
      setCurrentOctave(currentOctave + 1);
    }
  }, [currentOctave, setCurrentOctave]);

  // Handle hex button press
  const handleHexPress = useCallback((value: number) => {
    haptics.light();
    onHexInput(value);
  }, [onHexInput]);

  // Handle delete with haptic feedback
  const handleDeletePress = useCallback(() => {
    haptics.medium();
    onDelete();
  }, [onDelete]);

  // Note: collapse state is now managed by parent via compact/onExpandToggle props

  // Long-press context menu handlers
  const handleLongPressStart = useCallback(() => {
    haptics.heavy();
    setShowContextMenu(true);
  }, []);

  const handleContextAction = useCallback((action: () => void) => {
    haptics.success();
    action();
    setShowContextMenu(false);
  }, []);

  // ── Compact mode: just piano keys with a thin expand handle ──────────────
  if (compact) {
    return (
      <div className="mobile-pattern-input" style={{ paddingBottom: 'calc(56px + env(safe-area-inset-bottom, 0px))' }}>
        {/* Thin expand handle — tap to go full */}
        <Button variant="default" size="sm"
          onClick={onExpandToggle}
          className="w-full flex items-center justify-center py-0.5 bg-dark-bgTertiary border-t border-dark-border active:bg-dark-bgHover"
        >
          <ChevronUp size={12} className="text-text-muted" />
        </Button>
        {/* Piano keys only — no octave bar, no mode bar */}
        <div className="px-1 pb-1 bg-dark-bgSecondary">
          <PianoKeyboard
            mode={inputMode}
            currentOctave={currentOctave}
            onNotePress={handleNotePress}
            onHexPress={handleHexPress}
            onNoteOff={handleNoteOff}
            onOctaveDown={handleOctaveDown}
            onOctaveUp={handleOctaveUp}
            onDelete={handleDeletePress}
            compactMode
          />
        </div>
        {showContextMenu && (
          <ContextMenu
            onCopy={onCopy ? () => handleContextAction(onCopy) : undefined}
            onCut={onCut ? () => handleContextAction(onCut) : undefined}
            onPaste={onPaste ? () => handleContextAction(onPaste) : undefined}
            onClose={() => setShowContextMenu(false)}
          />
        )}
      </div>
    );
  }

  // ── Full mode: mode bar + octave controls + piano ──────────────────────
  return (
    <div className="mobile-pattern-input" style={{ paddingBottom: 'calc(56px + env(safe-area-inset-bottom, 0px))' }}>
      {/* Mode indicator bar */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-dark-bgTertiary border-t border-dark-border">
        <div className="flex items-center gap-2">
          <Piano size={14} className="text-accent-primary" />
          <span className="text-[10px] font-mono text-text-secondary">
            {inputMode === 'piano' ? 'NOTE' : cursor.columnType.toUpperCase()}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <Button variant="default" size="sm"
            onClick={handleLongPressStart}
            className="p-1.5 rounded bg-dark-bgSecondary hover:bg-dark-bgHover transition-colors active:scale-90"
            aria-label="Show context menu"
          >
            <Copy size={14} className="text-text-muted" />
          </Button>
          <Button variant="default" size="sm"
            onClick={onExpandToggle}
            className="p-1.5 rounded bg-dark-bgSecondary hover:bg-dark-bgHover transition-colors active:scale-90"
            aria-label="Collapse input"
          >
            <ChevronDown size={14} className="text-text-muted" />
          </Button>
        </div>
      </div>

      {/* Input area */}
      {(
        <div className="p-2 bg-dark-bgSecondary">
          <PianoKeyboard
            mode={inputMode}
            currentOctave={currentOctave}
            onNotePress={handleNotePress}
            onHexPress={handleHexPress}
            onNoteOff={handleNoteOff}
            onOctaveDown={handleOctaveDown}
            onOctaveUp={handleOctaveUp}
            onDelete={handleDeletePress}
          />
        </div>
      )}

      {/* Context menu overlay */}
      {showContextMenu && (
        <ContextMenu
          onCopy={onCopy ? () => handleContextAction(onCopy) : undefined}
          onCut={onCut ? () => handleContextAction(onCut) : undefined}
          onPaste={onPaste ? () => handleContextAction(onPaste) : undefined}
          onClose={() => setShowContextMenu(false)}
        />
      )}
    </div>
  );
};

/**
 * PianoKeyboard - Horizontal scrollable piano with octave controls
 * Supports both Note input and Hex (0-F) input modes
 */
interface PianoKeyboardProps {
  mode: 'piano' | 'hex';
  currentOctave: number;
  onNotePress: (semitone: number) => void;
  onHexPress: (value: number) => void;
  onNoteOff: () => void;
  onOctaveDown: () => void;
  onOctaveUp: () => void;
  /** In compact mode, hide octave/hex controls — just show the 12 keys */
  compactMode?: boolean;
  onDelete: () => void;
}

// Hex labels mapped to each of the 12 piano key positions (semitone 0-11)
const HEX_PIANO_LABELS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'A', 'B'];
// Extra hex values that don't fit on the 12-key piano
const HEX_EXTRA = [
  { label: 'C', value: 12 },
  { label: 'D', value: 13 },
  { label: 'E', value: 14 },
  { label: 'F', value: 15 },
];

const PianoKeyboard: React.FC<PianoKeyboardProps> = ({
  mode,
  currentOctave,
  onNotePress,
  onHexPress,
  onNoteOff,
  onOctaveDown,
  onOctaveUp,
  onDelete,
  compactMode = false,
}) => {
  const hasNoteOff = useSongCapabilities().has('note-off');
  const holdOctave = useHoldRepeat((dir) => (dir > 0 ? onOctaveUp() : onOctaveDown()));
  // Handle touch with pressure sensitivity (iOS 3D Touch / Force Touch)
  const handleKeyTouch = useCallback((semitone: number, _e: React.TouchEvent) => {
    if (mode === 'piano') {
      onNotePress(semitone);
    } else {
      onHexPress(semitone);
    }
  }, [mode, onNotePress, onHexPress]);

  const handleKeyClick = useCallback((semitone: number) => {
    if (mode === 'piano') {
      onNotePress(semitone);
    } else {
      onHexPress(semitone);
    }
  }, [mode, onNotePress, onHexPress]);

  // Always 12 keys (one octave), labels change based on mode
  const semitones = Array.from({ length: 12 }, (_, i) => i);

  return (
    <div className={`flex flex-col ${compactMode ? 'gap-0' : 'gap-2'}`}>
      {/* Octave / hex-extra controls and utility buttons — hidden in compact mode */}
      {!compactMode && <div className="flex items-center gap-2 h-[56px]">
        {mode === 'piano' ? (
          /* Octave controls for note mode */
          <div className="flex items-center gap-1 bg-dark-bgTertiary rounded-lg p-1 h-full">
            <Button variant="ghost" size="sm"
              {...holdOctave(-1)}
              disabled={currentOctave === 0}
              className="piano-octave-btn h-full"
              aria-label="Octave down"
            >
              <ChevronLeft size={18} />
            </Button>
            <div className="px-3 py-1 min-w-[48px] text-center flex flex-col justify-center">
              <span className="text-[10px] text-text-muted font-mono leading-none mb-1">OCT</span>
              <div className="text-lg font-bold text-accent-primary font-mono leading-none">
                {currentOctave}
              </div>
            </div>
            <Button variant="ghost" size="sm"
              {...holdOctave(1)}
              disabled={currentOctave === 7}
              className="piano-octave-btn h-full"
              aria-label="Octave up"
            >
              <ChevronRight size={18} />
            </Button>
          </div>
        ) : (
          /* Extra hex buttons C-F for hex mode */
          <div className="flex items-center gap-1 bg-dark-bgTertiary rounded-lg p-1 h-full">
            {HEX_EXTRA.map(({ label, value }) => (
              <Button variant="ghost" size="sm"
                key={label}
                onClick={() => onHexPress(value)}
                onTouchStart={() => onHexPress(value)}
                className="flex-1 h-full min-w-[40px] rounded-md bg-accent-secondary/20 hover:bg-accent-secondary/40 active:bg-accent-secondary/60 transition-colors flex items-center justify-center"
                aria-label={`Hex ${label}`}
              >
                <span className="text-base font-bold font-mono text-accent-secondary">{label}</span>
              </Button>
            ))}
          </div>
        )}

        {/* Note-off (formats that store one) and delete buttons */}
        {hasNoteOff && (
          <Button variant="ghost" size="sm"
            onClick={onNoteOff}
            className="flex-1 piano-utility-btn h-full"
          >
            <span className="font-mono text-sm">---</span>
            <span className="text-[10px] text-text-muted">OFF</span>
          </Button>
        )}

        <Button variant="ghost" size="sm"
          onClick={onDelete}
          className="flex-1 piano-utility-btn h-full"
        >
          <Delete size={18} />
          <span className="text-[10px] text-text-muted">DEL</span>
        </Button>
      </div>}

      {/* Piano keys - always 12 keys in standard piano layout */}
      <div className={`relative ${compactMode ? 'h-[72px]' : 'h-[120px]'} bg-dark-bg rounded-lg overflow-hidden`}>
        {/* White keys layer (flex) */}
        <div className="absolute inset-0 flex">
          {semitones.map((semitone) => {
            const isBlack = BLACK_KEYS.includes(semitone);
            if (isBlack) return null;
            
            const label = mode === 'hex' ? HEX_PIANO_LABELS[semitone] : NOTE_NAMES[semitone];
            const octave = mode === 'hex' ? '' : currentOctave;

            return (
              <Button variant="ghost" size="sm"
                key={semitone}
                onTouchStart={(e) => handleKeyTouch(semitone, e)}
                onClick={() => handleKeyClick(semitone)}
                className="piano-key piano-key-white"
                aria-label={mode === 'hex' ? `Hex ${label}` : `${label}${octave}`}
              >
                <span className="piano-key-label">
                  {label}
                  <span className="text-[10px] opacity-60">{octave}</span>
                </span>
              </Button>
            );
          })}
        </div>
        
        {/* Black keys layer (absolute) */}
        <div className="absolute inset-0 pointer-events-none">
          {semitones.map((semitone) => {
            const isBlack = BLACK_KEYS.includes(semitone);
            if (!isBlack) return null;

            // Calculate position based on white key positions
            const whiteKeysBeforeInOctave = NOTE_NAMES.slice(0, semitone).filter((_, i) => !BLACK_KEYS.includes(i)).length;
            const whiteKeyWidth = 100 / 7; // always 7 white keys
            const leftPos = (whiteKeysBeforeInOctave * whiteKeyWidth) - (whiteKeyWidth * 0.25);
            
            const label = mode === 'hex' ? HEX_PIANO_LABELS[semitone] : NOTE_NAMES[semitone];
            const octave = mode === 'hex' ? '' : currentOctave;

            return (
              <Button variant="ghost" size="sm"
                key={semitone}
                onTouchStart={(e) => handleKeyTouch(semitone, e)}
                onClick={() => handleKeyClick(semitone)}
                className="piano-key-black pointer-events-auto"
                style={{
                  left: `${leftPos - whiteKeyWidth * 0.1}%`,
                  width: `${whiteKeyWidth * 0.8}%`,
                  padding: '0 8%', // Extend invisible hit zone beyond visual bounds
                  backgroundClip: 'content-box',
                }}
                aria-label={mode === 'hex' ? `Hex ${label}` : `${label}${octave}`}
              >
                <span className="piano-key-label">
                  {label}
                  <span className="text-[10px] opacity-60">{octave}</span>
                </span>
              </Button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/**
 * ContextMenu - Quick actions overlay
 */
interface ContextMenuProps {
  onCopy?: () => void;
  onCut?: () => void;
  onPaste?: () => void;
  onClose: () => void;
}

const ContextMenu: React.FC<ContextMenuProps> = ({
  onCopy,
  onCut,
  onPaste,
  onClose,
}) => {
  return (
    <div
      className="fixed inset-0 z-[99990] bg-dark-bg/50 flex items-end"
      onClick={onClose}
    >
      <div
        className="w-full bg-dark-bgSecondary rounded-t-2xl p-4 safe-area-bottom"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-col gap-2">
          <div className="text-xs font-mono text-text-muted text-center mb-2">
            QUICK ACTIONS
          </div>

          {onCopy && (
            <Button variant="ghost" size="sm" onClick={onCopy} className="context-menu-btn">
              <Copy size={18} />
              <span>Copy</span>
            </Button>
          )}

          {onCut && (
            <Button variant="ghost" size="sm" onClick={onCut} className="context-menu-btn">
              <Scissors size={18} />
              <span>Cut</span>
            </Button>
          )}

          {onPaste && (
            <Button variant="ghost" size="sm" onClick={onPaste} className="context-menu-btn">
              <Copy size={18} className="rotate-180" />
              <span>Paste</span>
            </Button>
          )}

          <Button variant="ghost" size="sm" onClick={onClose} className="context-menu-btn context-menu-btn-cancel">
            Cancel
          </Button>
        </div>
      </div>
    </div>
  );
};

export default MobilePatternInput;
