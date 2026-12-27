/**
 * GridHardwareView - the grid sequencer's second view: the key section of the drawn TB-303 (TB303KeySection with the
 * step keys of AcidStepRow). It holds no data and no logic of its own: every key calls the same useGridPattern
 * functions as the grid, on the same channel, so a step typed here is the cell the grid shows and the other way round.
 *
 * How the unit's keys map to the stored step (useGridPattern):
 * - a note key writes the note in the base octave (the Octave control above), keeping the step's octave shift;
 *   the high C key is C with the shift up, which is how the data holds it, so it then shows as C with Octave Up lit;
 * - Octave Down / Up move the step's shift by one, within the grid's -1 to +1;
 * - Accent, Slide: the step's flags; Rest clears the step; tie, mute, hammer and velocity are on no real key
 *   and stand in the strip under the unit.
 */
import React, { useState } from 'react';
import { Button } from '@components/ui/Button';
import { TabStrip } from '@components/ui/TabStrip';
import { Knob } from '@components/controls/Knob';
import { StepKeys, type StepKeysModel } from '@components/instruments/hardware/AcidStepRow';
import { TB303KeySection } from '@components/instruments/hardware/TB303DevilFishPanel';
import { STEPS } from '@components/instruments/hardware/usePanelSteps';
import { gridStepKey, type GridPatternApi } from '../../hooks/useGridPattern';
import { useTrackerStore } from '../../stores/useTrackerStore';
import { SCALES, isNoteInScale } from '../../lib/scales';
import { keyNoteValue, noteValueName, noteValueToMidi } from '@/lib/tracker/noteValue';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

export type GridView = 'grid' | 'hardware';
const VIEW_KEY = 'devilbox.gridSequencer.view.v1';

/** The view of the grid sequencer: the grid, until the user chose the drawn unit (kept in this browser). */
// eslint-disable-next-line react-refresh/only-export-components
export function useGridView(): [GridView, (view: GridView) => void] {
  const [view, setView] = useState<GridView>(() => (localStorage.getItem(VIEW_KEY) === 'hardware' ? 'hardware' : 'grid'));
  return [view, (next) => { localStorage.setItem(VIEW_KEY, next); setView(next); }];
}

export const GridViewSwitch: React.FC<{ view: GridView; onView: (view: GridView) => void }> = ({ view, onView }) => (
  <div className="flex bg-dark-bgSecondary px-2 pt-2">
    <TabStrip<GridView> ariaLabel="View of the grid sequencer" active={view} onChange={onView}
      tabs={[{ id: 'grid', label: 'Grid view' }, { id: 'hardware', label: 'Hardware view' }]} />
  </div>
);

interface GridHardwareViewProps {
  grid: GridPatternApi;
  channelIndex: number;
  scaleKey: string;
  rootNote: number;
}

export const GridHardwareView: React.FC<GridHardwareViewProps> = ({ grid, channelIndex, scaleKey, rootNote }) => {
  const { gridPattern, baseOctave, maxSteps } = grid;
  const instrumentId = useTrackerStore((s) => s.patterns[s.currentPatternIndex]?.channels[channelIndex]?.instrumentId ?? 1);
  const [wantedPage, setPage] = useState(0);
  const [wantedStep, setStep] = useState(0);
  const pageCount = Math.max(1, Math.ceil(maxSteps / STEPS));
  const page = Math.min(wantedPage, pageCount - 1);
  const index = (at: number): number => page * STEPS + at;
  const exists = (at: number): boolean => index(at) < maxSteps;
  const step = exists(wantedStep) ? wantedStep : 0;
  const noteAt = (at: number) => { const s = gridPattern.steps[index(at)]; return s && s.noteIndex !== null ? { ...s, noteIndex: s.noteIndex } : undefined; };
  const scale = scaleKey === 'chromatic' ? undefined : SCALES[scaleKey];

  const model: StepKeysModel = {
    instrumentId, page, pageCount, exists,
    setPage: (next) => setPage(Math.max(0, Math.min(pageCount - 1, next))),
    baseC: noteValueToMidi(keyNoteValue('C', baseOctave)) ?? 0,
    at: (i) => {
      const s = noteAt(i);
      return s && {
        print: noteValueName(keyNoteValue(NOTE_NAMES[s.noteIndex], baseOctave + s.octaveShift)), accent: s.accent, slide: s.slide,
        more: [s.tie && 'tie', s.mute && 'mute', s.hammer && 'hammer'].filter((word): word is string => !!word),
      };
    },
    keyOf: (i) => noteAt(i)?.noteIndex ?? null,
    octaveOf: (i) => noteAt(i)?.octaveShift ?? 0,
    keyOff: scale && ((key) => !isNoteInScale(key % 12, rootNote, scale)),
    setKey: (i, key) => grid.setNote(index(i), key % 12, key === 12 ? 1 : noteAt(i)?.octaveShift ?? 0),
    moveOctave: (i, by) => { const s = noteAt(i); if (s) grid.setOctaveShift(index(i), Math.max(-1, Math.min(1, s.octaveShift + by))); },
    toggleAccent: (i) => grid.toggleAccent(index(i)),
    toggleSlide: (i) => grid.toggleSlide(index(i)),
    rest: (i) => grid.clearStep(index(i)),
  };

  const chosen = noteAt(step);
  const at = index(step);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft' && step > 0) setStep(step - 1);
    else if (e.key === 'ArrowRight' && step < STEPS - 1 && exists(step + 1)) setStep(step + 1);
    else if (!(chosen && gridStepKey(e.key, at, chosen, grid))) return;
    e.preventDefault();
  };
  const extra = [['Tie', chosen?.tie, grid.toggleTie, at < 1], ['Mute', chosen?.mute, grid.toggleMute, false], ['Hammer', chosen?.hammer, grid.toggleHammer, false]] as const;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto p-2" role="group" aria-label="TB-303 step keys" tabIndex={0} onKeyDown={onKeyDown}>
      <TB303KeySection>
        <StepKeys model={model} step={step} onStep={setStep} unit />
      </TB303KeySection>
      <div className="mt-2 flex flex-wrap items-center gap-2 rounded border border-dark-border bg-dark-bgSecondary p-2" data-section="not-on-unit">
        <span className="text-[11px] text-text-secondary">{`Step ${at + 1}, on no key of the real unit:`}</span>
        {extra.map(([name, on, toggle, never]) => (
          <Button key={name} size="sm" disabled={!chosen || never} aria-pressed={!!on} variant={on ? 'primary' : 'default'} onClick={() => toggle(at)}>{name}</Button>
        ))}
        <Knob value={chosen?.velocity ?? 100} min={0} max={127} step={1} defaultValue={100} disabled={!chosen} label="Velocity" size="sm"
          onChange={(v) => grid.setVelocity(at, Math.round(v))} formatValue={(v) => String(Math.round(v))} />
        <span className="text-[10px] text-text-muted">
          Keyboard: Left and Right choose a step. A accent, S slide, T tie, M mute, H hammer, O octave, V velocity back to 100, + and - velocity by 10.
        </span>
      </div>
    </div>
  );
};
