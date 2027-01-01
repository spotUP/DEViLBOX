/**
 * Piano keys over the whole width of a phone: two octaves for both thumbs held sideways, `keys` for fewer. `onKey` is a tap (entering
 * notes); `onPress` and `onRelease` hold a note for as long as the finger is down (playing).
 */
import React from 'react';
import { haptics } from '@/utils/haptics';
import { Button } from './Button';

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const isBlack = (semitone: number) => NAMES[semitone % 12].length > 1;
const KEY = '!p-0 font-normal text-[11px] active:!bg-accent-primary select-none touch-none';

interface PianoStripProps {
  /** The octave of the leftmost key. */
  octave: number;
  /** How many keys, from a C: 24, or 13 for one octave and the next C. */
  keys?: number;
  /** Room for a thumb that comes from below, on an upright phone. */
  tall?: boolean;
  /** The lowest strip that can still be played, under a picture that needs the height of a phone held sideways. */
  low?: boolean;
  /** A tap; the semitone counts from the leftmost key. */
  onKey?: (semitone: number) => void;
  onPress?: (note: string) => void;
  onRelease?: (note: string) => void;
}

export const PianoStrip: React.FC<PianoStripProps> = ({ octave, keys = 24, tall = false, low = false, onKey, onPress, onRelease }) => {
  const semitones = Array.from({ length: keys }, (_, i) => i);
  const white = semitones.filter((s) => !isBlack(s));
  const key = (semitone: number, className: string, style?: React.CSSProperties) => {
    const note = `${NAMES[semitone % 12]}${octave + Math.floor(semitone / 12)}`;
    const release = () => onRelease?.(note);
    return (
      // data-ft-free-height: a drawn key keeps its height in the pixel-grid faces, which make every button 24 px.
      <Button variant="ghost" size="sm" key={semitone} style={style} data-ft-free-height className={`${KEY} ${className}`} aria-label={note}
        onClick={onKey && (() => { haptics.light(); onKey(semitone); })}
        // The finger keeps its key until it is lifted, also when it slides off: no note is left sounding.
        onPointerDown={onPress && ((e) => { e.currentTarget.setPointerCapture?.(e.pointerId); haptics.light(); onPress(note); })}
        onPointerUp={release} onPointerCancel={release} onContextMenu={(e) => e.preventDefault()}>
        {!isBlack(semitone) && <>{NAMES[semitone % 12]}{semitone % 12 === 0 && <span className="font-mono">{octave + semitone / 12}</span>}</>}
      </Button>
    );
  };
  return (
    <div data-piano className={`relative overflow-hidden ${tall ? 'h-24' : low ? 'h-16' : 'h-[76px]'}`}>
      <div className="absolute inset-0 flex gap-px">
        {white.map((s) => key(s, '!h-full min-w-0 flex-1 !items-end !justify-center !rounded-none !bg-text-primary !pb-1.5 !text-text-inverse'))}
      </div>
      {semitones.filter(isBlack).map((s) => key(s, `absolute top-0 ${tall ? '!h-14' : low ? '!h-9' : '!h-11'} !min-w-0 !rounded-t-none border border-dark-borderLight !bg-dark-bg`,
        // Centred on the line between two white keys, 0.7 of a white key wide.
        { left: `${((white.filter((w) => w < s).length - 0.35) * 100) / white.length}%`, width: `${70 / white.length}%` }))}
    </div>
  );
};
