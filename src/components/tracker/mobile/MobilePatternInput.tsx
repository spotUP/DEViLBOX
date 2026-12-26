/**
 * MobilePatternInput - the input dock of the phone tracker (design tracker-a,
 * thoughts/shared/design/mobile-tablet/inventory-2026-12-20.md): Notes, Values or Edit, one tab at a
 * time, with Undo and Clear cell always in reach. The tab follows the cursor column (note column:
 * Notes, any other column: Values) until the user picks one.
 *
 * In the layout flow, never over the grid: under the grid on a phone held upright, a column at the
 * right edge when held sideways (`side`).
 */

import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Delete, Undo2 } from 'lucide-react';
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
import { TabStrip } from '../../ui/TabStrip';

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

type InputTab = 'notes' | 'values' | 'edit';
const INPUT_TABS: ReadonlyArray<{ id: InputTab; label: string }> = [
  { id: 'notes', label: 'Notes' },
  { id: 'values', label: 'Values' },
  { id: 'edit', label: 'Edit' },
];
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const HEX_KEYS = '0123456789ABCDEF'.split('');
/** Every key of the dock is a touch target: 44 px or more each way. */
const KEY = 'min-h-[44px] min-w-[44px] !px-1';

export const MobilePatternInput: React.FC<MobilePatternInputProps> = ({
  onNoteInput,
  onHexInput,
  onDelete,
  onCopy,
  onCut,
  onPaste,
  side = false,
}) => {
  const onNoteColumn = useCursorStore((s) => s.cursor.columnType === 'note');
  const currentOctave = useEditorStore((s) => s.currentOctave);
  const hasNoteOff = useSongCapabilities().has('note-off');
  const [tab, setTab] = useState<InputTab>(onNoteColumn ? 'notes' : 'values');
  useEffect(() => setTab(onNoteColumn ? 'notes' : 'values'), [onNoteColumn]);

  const holdOctave = useHoldRepeat((dir) => {
    const { currentOctave: octave, setCurrentOctave } = useEditorStore.getState();
    const next = octave + dir;
    if (next < TYPING_OCTAVE_LOWEST || next > TYPING_OCTAVE_HIGHEST) return;
    haptics.light();
    setCurrentOctave(next);
  });

  const editKeys: ReadonlyArray<{ label: string; run: () => void }> = [
    { label: 'Copy', run: onCopy },
    { label: 'Cut', run: onCut },
    { label: 'Paste', run: onPaste },
    { label: 'Insert row', run: insertRow },
    { label: 'Delete row', run: deleteAndPull },
    { label: 'Transpose up', run: transposeUp },
    { label: 'Transpose down', run: transposeDown },
  ];

  return (
    <div
      data-input-dock={side ? 'side' : 'bottom'}
      className={`shrink-0 p-2 flex flex-col gap-2 bg-dark-bgSecondary border-dark-border ${
        side ? 'absolute top-0 right-0 bottom-0 w-[330px] border-l overflow-y-auto' : 'border-t'
      }`}
    >
      <div className="flex items-center gap-2">
        <TabStrip tabs={INPUT_TABS} active={tab} onChange={setTab} ariaLabel="Input" tabHeight={44} className="flex-1" />
        <Button variant="default" size="sm" className={KEY} aria-label="Undo" onClick={() => { haptics.medium(); undo(); }}>
          <Undo2 size={18} />
        </Button>
        <Button variant="default" size="sm" className={KEY} aria-label="Clear cell" onClick={() => { haptics.medium(); onDelete(); }}>
          <Delete size={18} />
        </Button>
      </div>

      {tab === 'notes' && (
        <>
          <div className="grid grid-cols-6 gap-1">
            {NOTE_NAMES.map((name, semitone) => (
              <Button variant="default" size="sm" key={name} className={`${KEY} font-mono`} aria-label={`${name}${currentOctave}`}
                // XM note numbers: 1 is C-0.
                onClick={() => { haptics.light(); onNoteInput(currentOctave * 12 + semitone + 1); }}>
                {name}
              </Button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            <Button variant="default" size="sm" className={KEY} aria-label="Octave down" disabled={currentOctave <= TYPING_OCTAVE_LOWEST} {...holdOctave(-1)}>
              <ChevronLeft size={18} />
            </Button>
            <span className="w-20 text-center text-[11px] text-text-secondary">
              Octave <span className="font-mono text-text-primary">{currentOctave}</span>
            </span>
            <Button variant="default" size="sm" className={KEY} aria-label="Octave up" disabled={currentOctave >= TYPING_OCTAVE_HIGHEST} {...holdOctave(1)}>
              <ChevronRight size={18} />
            </Button>
            {hasNoteOff && (
              // 97 is the XM note-off value.
              <Button variant="default" size="sm" className={`${KEY} !px-3 ml-auto`} onClick={() => { haptics.medium(); onNoteInput(97); }}>
                Note off
              </Button>
            )}
          </div>
        </>
      )}

      {tab === 'values' && (
        <div className="grid grid-cols-8 gap-1">
          {HEX_KEYS.map((key, value) => (
            <Button variant="default" size="sm" key={key} className={`${KEY} font-mono`} aria-label={`Hex ${key}`}
              onClick={() => { haptics.light(); onHexInput(value); }}>
              {key}
            </Button>
          ))}
        </div>
      )}

      {tab === 'edit' && (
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
