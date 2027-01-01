/**
 * The keys under the instrument editor of a phone: they play the instrument on screen, in the octave of the pattern, whatever
 * its panel draws, because the keys on a panel are too narrow for a finger. Held sideways: two octaves, moved from the menu.
 * Upright: one octave with the octave buttons above it, and it folds away.
 */
import React, { useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react';
import type { InstrumentConfig } from '@typedefs/instrument';
import { useEditorStore } from '@stores/useEditorStore';
import { TYPING_OCTAVE_HIGHEST, TYPING_OCTAVE_LOWEST } from '@/lib/tracker/noteValue';
import { Button } from '@components/ui/Button';
import { PianoStrip } from '@components/ui/PianoStrip';
import { useTestNotes } from '../shared/useTestNotes';
import { usePictureHidesKeys, usePictureShown } from './pluginPicture';

const KEYS = 'shrink-0 border-t border-dark-border bg-dark-bgSecondary';
const BAR_BUTTON = '!min-h-[44px] !min-w-[44px] !p-0 font-normal';

export const SidewaysInstrumentKeys: React.FC<{ instrument: InstrumentConfig }> = ({ instrument }) => {
  const octave = useEditorStore((s) => s.currentOctave);
  const { attackNote, releaseNote } = useTestNotes(instrument);
  // Under the window of a plugin the keys are the low ones, and its Keys button hides them (FaceplateTouchFrame)
  const underPicture = usePictureShown();
  if (usePictureHidesKeys()) return null;
  return (
    <div data-sideways-instrument-keys className={`${KEYS} safe-area-bottom`}>
      <PianoStrip octave={octave} low={underPicture} onPress={attackNote} onRelease={releaseNote} />
    </div>
  );
};

/** Folded or not, for as long as the app is open: every instrument opens the way the last one was left. */
let folded = false;

export const UprightInstrumentKeys: React.FC<{ instrument: InstrumentConfig }> = ({ instrument }) => {
  const hiddenByPicture = usePictureHidesKeys();
  const octave = useEditorStore((s) => s.currentOctave);
  const setOctave = useEditorStore((s) => s.setCurrentOctave);
  const { attackNote, releaseNote } = useTestNotes(instrument);
  const [open, setOpen] = useState(!folded);
  const fold = () => { folded = open; setOpen(!open); };
  if (hiddenByPicture) return null;
  return (
    <div data-upright-instrument-keys className={KEYS}>
      <div className="flex items-center gap-1 px-1 py-1">
        <Button variant="ghost" size="sm" aria-expanded={open} className={`${BAR_BUTTON} flex-1 !justify-start gap-2 !px-2 text-[11px]`} onClick={fold}>
          {open ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
          Keyboard
        </Button>
        {open && <>
          <Button variant="default" size="sm" className={BAR_BUTTON} aria-label="Octave down" disabled={octave <= TYPING_OCTAVE_LOWEST} onClick={() => setOctave(octave - 1)}>
            <ChevronLeft size={18} />
          </Button>
          <span className="w-11 text-center text-[10px] leading-tight text-text-secondary">
            Octave <span className="block font-mono text-xs text-text-primary">{octave}</span>
          </span>
          <Button variant="default" size="sm" className={BAR_BUTTON} aria-label="Octave up" disabled={octave >= TYPING_OCTAVE_HIGHEST} onClick={() => setOctave(octave + 1)}>
            <ChevronRight size={18} />
          </Button>
        </>}
      </div>
      {open && <PianoStrip octave={octave} keys={13} tall onPress={attackNote} onRelease={releaseNote} />}
    </div>
  );
};
