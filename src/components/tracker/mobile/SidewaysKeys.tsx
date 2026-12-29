/**
 * Two octaves of piano keys over the whole width, for both thumbs, under the grid of a phone held sideways. On a value
 * column the strip is the sixteen hex keys, as in MobilePatternInput.
 */
import React from 'react';
import { PianoStrip } from '@components/ui/PianoStrip';
import { useCursorStore } from '@stores';
import { useEditorStore } from '@stores/useEditorStore';
import { haptics } from '@/utils/haptics';
import { Button } from '../../ui/Button';

const HEX = '0123456789ABCDEF'.split('');
const KEY = '!p-0 font-normal text-[11px] active:!bg-accent-primary';

export const SidewaysKeys: React.FC<{ onNoteInput: (note: number) => void; onHexInput: (value: number) => void }> = ({ onNoteInput, onHexInput }) => {
  const hex = useCursorStore((s) => s.cursor.columnType !== 'note');
  const octave = useEditorStore((s) => s.currentOctave);
  return (
    <div data-sideways-keys className="shrink-0 border-t border-dark-border bg-dark-bgSecondary safe-area-bottom">
      {hex ? (
        <div className="flex h-[76px] gap-1 p-1">
          {HEX.map((digit, value) => (
            <Button variant="default" size="sm" key={digit} data-ft-free-height className={`${KEY} !h-full min-w-0 flex-1 font-mono text-sm`} aria-label={`Hex ${digit}`}
              onClick={() => { haptics.light(); onHexInput(value); }}>{digit}</Button>
          ))}
        </div>
      ) : (
        // XM note numbers: 1 is C-0.
        <PianoStrip octave={octave} onKey={(semitone) => onNoteInput(octave * 12 + semitone + 1)} />
      )}
    </div>
  );
};
