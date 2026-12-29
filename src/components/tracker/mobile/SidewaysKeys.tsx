/**
 * Two octaves of piano keys over the whole width, for both thumbs, under the grid of a phone held sideways. On a value
 * column the strip is the sixteen hex keys, as in MobilePatternInput.
 */
import React from 'react';
import { useCursorStore } from '@stores';
import { useEditorStore } from '@stores/useEditorStore';
import { haptics } from '@/utils/haptics';
import { Button } from '../../ui/Button';

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const HEX = '0123456789ABCDEF'.split('');
const SEMITONES = Array.from({ length: 24 }, (_, i) => i);
const isBlack = (semitone: number) => NAMES[semitone % 12].length > 1;
const WHITE = SEMITONES.filter((s) => !isBlack(s));
const KEY = '!p-0 font-normal text-[11px] active:!bg-accent-primary';

export const SidewaysKeys: React.FC<{ onNoteInput: (note: number) => void; onHexInput: (value: number) => void }> = ({ onNoteInput, onHexInput }) => {
  const hex = useCursorStore((s) => s.cursor.columnType !== 'note');
  const octave = useEditorStore((s) => s.currentOctave);
  const key = (semitone: number, className: string, style?: React.CSSProperties) => (
    // data-ft-free-height: a drawn key keeps its height in the pixel-grid faces, which make every button 24 px.
    <Button variant="ghost" size="sm" key={semitone} style={style} data-ft-free-height className={`${KEY} ${className}`}
      aria-label={`${NAMES[semitone % 12]}${octave + Math.floor(semitone / 12)}`}
      // XM note numbers: 1 is C-0.
      onClick={() => { haptics.light(); onNoteInput(octave * 12 + semitone + 1); }}>
      {!isBlack(semitone) && <>{NAMES[semitone % 12]}{semitone % 12 === 0 && <span className="font-mono">{octave + semitone / 12}</span>}</>}
    </Button>
  );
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
        <div data-piano className="relative h-[76px] overflow-hidden">
          <div className="absolute inset-0 flex gap-px">
            {WHITE.map((s) => key(s, '!h-full min-w-0 flex-1 !items-end !justify-center !rounded-none !bg-text-primary !pb-1.5 !text-text-inverse'))}
          </div>
          {SEMITONES.filter(isBlack).map((s) => key(s, 'absolute top-0 !h-11 !min-w-0 !rounded-t-none border border-dark-borderLight !bg-dark-bg',
            // Centred on the line between two white keys, 0.7 of a white key wide.
            { left: `${((WHITE.filter((w) => w < s).length - 0.35) * 100) / WHITE.length}%`, width: `${70 / WHITE.length}%` }))}
        </div>
      )}
    </div>
  );
};
