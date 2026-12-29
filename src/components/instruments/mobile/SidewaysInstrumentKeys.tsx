/** The keys under the instrument editor of a phone held sideways: they play the instrument on screen, in the octave of the pattern. */
import React from 'react';
import type { InstrumentConfig } from '@typedefs/instrument';
import { useEditorStore } from '@stores/useEditorStore';
import { PianoStrip } from '@components/ui/PianoStrip';
import { useTestNotes } from '../shared/useTestNotes';

export const SidewaysInstrumentKeys: React.FC<{ instrument: InstrumentConfig }> = ({ instrument }) => {
  const octave = useEditorStore((s) => s.currentOctave);
  const { attackNote, releaseNote } = useTestNotes(instrument);
  return (
    <div data-sideways-instrument-keys className="shrink-0 border-t border-dark-border bg-dark-bgSecondary safe-area-bottom">
      <PianoStrip octave={octave} onPress={attackNote} onRelease={releaseNote} />
    </div>
  );
};
