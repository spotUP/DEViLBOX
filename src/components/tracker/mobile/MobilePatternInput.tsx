/**
 * MobilePatternInput - the input dock of the phone tracker: a drawn piano octave (black keys over
 * white keys, note names on the keys) that turns into the hex keys 0 to F by itself when the cursor
 * stands on a value column.
 *
 * Three heights, remembered: folded (one bar that opens it), keys (the default) and full (keys plus
 * the edit actions). Owner 2026-12-26: the grid of 12 equal buttons that could not fold "covers
 * almost the entire pattern view".
 *
 * In the layout flow, never over the grid: under the grid on a phone held upright, a column at the
 * right edge when held sideways (`side`, always full: the tracker keeps that width free anyway).
 */

import React, { useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Delete, MoreHorizontal } from 'lucide-react';
import { useCursorStore } from '@stores';
import { useEditorStore } from '@stores/useEditorStore';
import { useHoldRepeat } from '@hooks/useHoldRepeat';
import { haptics } from '@/utils/haptics';
import { TYPING_OCTAVE_HIGHEST, TYPING_OCTAVE_LOWEST } from '@/lib/tracker/noteValue';
import { useSongCapabilities } from '@/hooks/useSongCapabilities';
import { undo } from '@engine/keyboard/commands/history';
import { deleteAndPull, insertRow } from '@engine/keyboard/commands/edit';
import { transposeDown, transposeUp } from '@engine/keyboard/commands/transpose';
import { Button } from '../../ui/Button';

interface MobilePatternInputProps {
  onNoteInput: (note: number) => void;
  onHexInput: (value: number) => void;
  onDelete: () => void;
  onCopy: () => void;
  onCut: () => void;
  onPaste: () => void;
  /** A column at the right edge (phone held sideways) in place of a row under the grid. */
  side?: boolean;
}

export type DockHeight = 'folded' | 'keys' | 'full';
export const DOCK_HEIGHT_KEY = 'devilbox-phone-input-dock-v1';
const savedHeight = (): DockHeight => {
  const saved = localStorage.getItem(DOCK_HEIGHT_KEY);
  return saved === 'folded' || saved === 'full' ? saved : 'keys';
};

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const HEX_KEYS = '0123456789ABCDEF'.split('');
const BLACK_KEYS = [1, 3, 6, 8, 10];
const PIANO_KEYS = NOTE_NAMES.map((_, semitone) => semitone);
const WHITE_KEYS = PIANO_KEYS.filter((semitone) => !BLACK_KEYS.includes(semitone));
/** Every control of the dock is a touch target: 44 px or more each way. */
const KEY = 'min-h-[44px] min-w-[44px] !px-1';
const PIANO_KEY = 'min-h-[44px] !p-0 !pb-1 !items-end !justify-center font-mono text-[11px] font-normal active:!bg-accent-primary';

export const MobilePatternInput: React.FC<MobilePatternInputProps> = ({
  onNoteInput,
  onHexInput,
  onDelete,
  onCopy,
  onCut,
  onPaste,
  side = false,
}) => {
  const hex = useCursorStore((s) => s.cursor.columnType !== 'note');
  const currentOctave = useEditorStore((s) => s.currentOctave);
  const hasNoteOff = useSongCapabilities().has('note-off');
  const [chosen, setChosen] = useState<DockHeight>(savedHeight);
  const height: DockHeight = side ? 'full' : chosen;
  const choose = (next: DockHeight) => {
    haptics.light();
    localStorage.setItem(DOCK_HEIGHT_KEY, next);
    setChosen(next);
  };

  const holdOctave = useHoldRepeat((dir) => {
    const { currentOctave: octave, setCurrentOctave } = useEditorStore.getState();
    const next = octave + dir;
    if (next < TYPING_OCTAVE_LOWEST || next > TYPING_OCTAVE_HIGHEST) return;
    haptics.light();
    setCurrentOctave(next);
  });

  const editKeys: ReadonlyArray<{ label: string; run: () => void }> = [
    { label: 'Undo', run: undo },
    { label: 'Copy', run: onCopy },
    { label: 'Cut', run: onCut },
    { label: 'Paste', run: onPaste },
    { label: 'Insert row', run: insertRow },
    { label: 'Delete row', run: deleteAndPull },
    { label: 'Transpose up', run: transposeUp },
    { label: 'Transpose down', run: transposeDown },
  ];

  if (height === 'folded') {
    return (
      <Button variant="default" size="sm" data-input-dock="bottom" data-dock-height="folded" aria-label="Show keys"
        className="shrink-0 w-full min-h-[44px] !rounded-none gap-2" onClick={() => choose('keys')}>
        <ChevronUp size={18} />
        Keys
      </Button>
    );
  }

  // The piano key of a semitone: a note of the current octave, or on a value column the hex digit 0 to B.
  const pianoKey = (semitone: number, className: string, style?: React.CSSProperties) => (
    // data-ft-free-height: a drawn key keeps its height in the pixel-grid faces, which make every button 24 px.
    <Button variant="ghost" size="sm" key={semitone} style={style} className={`${PIANO_KEY} ${className}`} data-ft-free-height
      aria-label={hex ? `Hex ${HEX_KEYS[semitone]}` : `${NOTE_NAMES[semitone]}${currentOctave}`}
      // XM note numbers: 1 is C-0.
      onClick={() => { haptics.light(); if (hex) onHexInput(semitone); else onNoteInput(currentOctave * 12 + semitone + 1); }}>
      {hex ? HEX_KEYS[semitone] : <>{NOTE_NAMES[semitone]}<span className="text-[9px]">{currentOctave}</span></>}
    </Button>
  );

  return (
    <div
      data-input-dock={side ? 'side' : 'bottom'}
      data-dock-height={height}
      className={`shrink-0 p-1 flex flex-col gap-1 bg-dark-bgSecondary border-dark-border ${
        side ? 'absolute top-0 right-0 bottom-0 w-[330px] border-l overflow-y-auto' : 'border-t'
      }`}
    >
      <div className="flex items-center gap-1">
        {!side && (
          <Button variant="default" size="sm" className={KEY} aria-label="Hide keys" onClick={() => choose('folded')}>
            <ChevronDown size={18} />
          </Button>
        )}
        {hex ? (
          // The four hex digits the twelve piano keys do not hold.
          HEX_KEYS.slice(12).map((key, i) => (
            <Button variant="default" size="sm" key={key} className={`${KEY} font-mono`} aria-label={`Hex ${key}`}
              onClick={() => { haptics.light(); onHexInput(12 + i); }}>
              {key}
            </Button>
          ))
        ) : (
          <>
            <Button variant="default" size="sm" className={KEY} aria-label="Octave down" disabled={currentOctave <= TYPING_OCTAVE_LOWEST} {...holdOctave(-1)}>
              <ChevronLeft size={18} />
            </Button>
            <span className="w-11 text-center text-[10px] leading-tight text-text-secondary">
              Octave <span className="block font-mono text-xs text-text-primary">{currentOctave}</span>
            </span>
            <Button variant="default" size="sm" className={KEY} aria-label="Octave up" disabled={currentOctave >= TYPING_OCTAVE_HIGHEST} {...holdOctave(1)}>
              <ChevronRight size={18} />
            </Button>
          </>
        )}
        <span className="flex-1" />
        {!hex && hasNoteOff && (
          // 97 is the XM note-off value.
          <Button variant="default" size="sm" className={`${KEY} !px-2`} onClick={() => { haptics.medium(); onNoteInput(97); }}>
            Note off
          </Button>
        )}
        <Button variant="default" size="sm" className={KEY} aria-label="Clear cell" onClick={() => { haptics.medium(); onDelete(); }}>
          <Delete size={18} />
        </Button>
        {!side && (
          <Button variant="default" size="sm" className={`${KEY} ${height === 'full' ? '!bg-accent-primary !text-text-inverse' : ''}`}
            aria-label="Edit actions" aria-pressed={height === 'full'} onClick={() => choose(height === 'full' ? 'keys' : 'full')}>
            <MoreHorizontal size={18} />
          </Button>
        )}
      </div>

      <div data-piano className="relative h-20 shrink-0 rounded overflow-hidden bg-dark-bg">
        <div className="absolute inset-0 flex gap-px">
          {WHITE_KEYS.map((semitone) => pianoKey(semitone, 'flex-1 min-w-0 !h-full !rounded-none !bg-text-primary !text-text-inverse'))}
        </div>
        {BLACK_KEYS.map((semitone) => pianoKey(
          semitone,
          'absolute top-0 !h-11 !min-w-0 !rounded-t-none !bg-dark-bg !text-text-primary border border-dark-borderLight',
          // Centred on the line between two white keys, 0.8 of a white key wide.
          { left: `${((WHITE_KEYS.filter((white) => white < semitone).length - 0.4) * 100) / 7}%`, width: `${80 / 7}%` },
        ))}
      </div>

      {height === 'full' && (
        <div className="grid grid-cols-4 gap-1">
          {editKeys.map(({ label, run }) => (
            <Button variant="default" size="sm" key={label} className={`${KEY} !whitespace-normal`} onClick={() => { haptics.success(); run(); }}>
              {label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
};

export default MobilePatternInput;
