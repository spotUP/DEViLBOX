/**
 * AcidStepRow.tsx - the step keys under a 303 panel. The steps are the current pattern's notes of this instrument
 * (usePanelSteps.ts): choose a step, then give it a pitch, accent, slide or a rest, as on the machine.
 */
import React, { createContext, useContext, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@components/ui/Button';
import { usePhonePortrait } from '@hooks/useBreakpoint';
import { cellHasTd3Flag, td3FlagToggle, TD3_FLAG_ACCENT, TD3_FLAG_SLIDE } from '@engine/td3Step';
import { midiToNoteValue, noteValueName, noteValueToMidi } from '@/lib/tracker/noteValue';
import { useTransportStore } from '@stores/useTransportStore';
import { playStopToggle } from '@engine/keyboard/commands/transport';
import { STEPS, usePatternSteps, useStepPlayhead } from './usePanelSteps';
import { usePanelKeys } from './usePanelKeys';

const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B', 'C'];
const anyNote = (): boolean => true;
/** Lowest C of the note keys, and its range in the pattern's octaves. */
const BASS_C = 36;
const LOWEST_C = 12;
const HIGHEST_C = 96;

/**
 * What the step keys show and do. AcidStepRow fills it from the notes of an instrument (usePanelSteps); the tracker's
 * grid view fills it from one channel (useGridPattern), so the same drawn keys serve both.
 */
export interface StepKeysModel {
  /** The instrument the note keys play. */
  instrumentId: number | undefined;
  page: number;
  pageCount: number;
  setPage: (page: number) => void;
  /** False past the end of the pattern. */
  exists: (step: number) => boolean;
  /** The step's note as printed, or undefined for a rest. `more`: further marks of the step, in full words. */
  at: (step: number) => { print: string | null; accent: boolean; slide: boolean; more?: readonly string[] } | undefined;
  /** MIDI note of the lowest note key. */
  baseC: number;
  /** The note key (0 to 12) the step's note lights, or null. */
  keyOf: (step: number) => number | null;
  /** -1 or 1 while Octave Down or Up is lit for the step. Left out where the keys move with the note instead. */
  octaveOf?: (step: number) => number;
  /** A note key outside the chosen scale. */
  keyOff?: (key: number) => boolean;
  setKey: (step: number, key: number) => void;
  moveOctave: (step: number, by: -1 | 1) => void;
  toggleAccent: (step: number) => void;
  toggleSlide: (step: number) => void;
  rest: (step: number) => void;
}

/**
 * The step keys. `unit`: the row stands in the key section of the drawn TB-303 (TB303DevilFishPanel paints and places
 * it as the unit's keyboard) and gets the unit's own keys: Run / Stop, Pitch Mode, Back and Next.
 */
export const StepKeys: React.FC<{ model: StepKeysModel; step: number; onStep: (step: number) => void; unit?: boolean }> = ({ model, step, onStep, unit = false }) => {
  const { page, pageCount, setPage, exists, at, baseC } = model;
  const rootRef = useRef<HTMLDivElement>(null);
  useStepPlayhead(rootRef, page);
  // A note key plays the instrument like every panel piano, and in pitch mode also writes its note to the chosen step.
  const piano = usePanelKeys(model.instrumentId);
  const [pitchMode, setPitchMode] = useState(true);
  const running = useTransportStore((state) => state.isPlaying);

  const chosen = at(step);
  const lit = model.keyOf(step);
  const octave = model.octaveOf?.(step);
  const flags = [['Accent', chosen?.accent, model.toggleAccent], ['Slide', chosen?.slide, model.toggleSlide]] as const;

  return (
    <div ref={rootRef} data-acid-steps className="flex shrink-0 flex-col gap-1 border-t border-dark-border bg-dark-bgSecondary p-2">
      <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${STEPS}, minmax(0, 1fr))` }}>
        {Array.from({ length: STEPS }, (_, i) => {
          const note = at(i);
          const print = note ? note.print : exists(i) ? 'rest' : 'past the end of the pattern';
          const more = note?.more ?? [];
          return (
            <Button key={i} size="sm" variant={i === step ? 'primary' : 'default'} aria-pressed={i === step} disabled={!exists(i)} data-note={note ? '' : undefined}
              aria-label={`Step ${page * STEPS + i + 1}, ${print}${note?.accent ? ', accent' : ''}${note?.slide ? ', slide' : ''}${more.map((word) => `, ${word}`).join('')}`}
              className="relative h-10 min-w-0 flex-col gap-0 px-0" onClick={() => onStep(i)}>
              <span className="text-[10px]">{page * STEPS + i + 1}</span>
              <span className="font-mono text-[10px]">{note ? `${print}${note.accent ? ' A' : ''}${note.slide ? ' S' : ''}${more.map((word) => ` ${word[0].toUpperCase()}`).join('')}` : '-'}</span>
              <span data-step-run={i} aria-hidden="true" className="absolute inset-x-1 bottom-0.5 h-1 rounded-sm bg-accent-highlight" style={{ opacity: 0 }} />
            </Button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {unit && <Button size="sm" data-k="run" aria-pressed={running} onClick={() => { playStopToggle(); }}>Run / Stop</Button>}
        {unit && <Button size="sm" data-k="pitch" aria-pressed={pitchMode} title="On: a note key writes its note to the chosen step. Off: the keys only play." onClick={() => setPitchMode(!pitchMode)}>Pitch Mode</Button>}
        <div data-keys className="contents">
          {KEYS.map((name, i) => {
            const { onPointerDown, onPointerUp, onPointerLeave, onPointerCancel, onPointerEnter } = piano.keyProps(baseC + i);
            return (
              <Button key={i} size="sm" variant={lit === i ? 'primary' : 'default'} aria-pressed={lit === i || piano.down.has(baseC + i)} data-key={i} disabled={model.keyOff?.(i)}
                aria-label={`Note ${name}${i === 12 ? ' high' : ''}`} className="min-w-8 px-1"
                onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerLeave={onPointerLeave} onPointerCancel={onPointerCancel} onPointerEnter={onPointerEnter}
                onClick={() => { if (pitchMode && exists(step)) model.setKey(step, i); }}>{name}</Button>
            );
          })}
        </div>
        <Button size="sm" data-k="down" aria-pressed={octave === undefined ? undefined : octave < 0} onClick={() => model.moveOctave(step, -1)}>Octave Down</Button>
        <Button size="sm" data-k="up" aria-pressed={octave === undefined ? undefined : octave > 0} onClick={() => model.moveOctave(step, 1)}>Octave Up</Button>
        {flags.map(([name, on, toggle]) => (
          <Button key={name} size="sm" data-k={name.toLowerCase()} disabled={!chosen} aria-pressed={!!on} variant={on ? 'primary' : 'default'}
            onClick={() => { if (chosen) toggle(step); }}>{name}</Button>
        ))}
        <Button size="sm" data-k="rest" disabled={!chosen} onClick={() => model.rest(step)}>Rest</Button>
        {unit && <Button size="sm" data-k="back" disabled={step === 0} onClick={() => onStep(step - 1)}>Back</Button>}
        {unit && <Button size="sm" data-k="next" disabled={step === STEPS - 1 || !exists(step + 1)} onClick={() => onStep(step + 1)}>Next</Button>}
        <Button size="sm" data-k="pageback" className="ml-auto" disabled={page === 0} onClick={() => setPage(page - 1)}>Page Back</Button>
        <span data-k="page" className="font-mono text-[10px] text-text-secondary">{`${page + 1} / ${pageCount}`}</span>
        <Button size="sm" data-k="pageforward" disabled={page === pageCount - 1} onClick={() => setPage(page + 1)}>Page Forward</Button>
      </div>
    </div>
  );
};

/** The step keys of an instrument: the steps are the current pattern's notes of it, in whatever channel they stand. */
export const AcidStepRow: React.FC<{ instrumentId?: number; unit?: boolean }> = ({ instrumentId, unit = false }) => {
  const { hitAt, exists, write, clear, page, pageCount, setPage } = usePatternSteps(instrumentId, anyNote);
  const [step, setStep] = useState(0);
  const [baseC, setBaseC] = useState(BASS_C);
  const midiOf = (at: number): number | null => { const cell = hitAt(at)?.cell; return cell ? noteValueToMidi(cell.note) : null; };
  const toggle = (at: number, flag: number, column: 'flag1' | 'flag2') => { const cell = hitAt(at)?.cell; if (cell) write(at, td3FlagToggle(cell, flag, column)); };
  const model: StepKeysModel = {
    instrumentId, page, pageCount, setPage, exists, baseC,
    at: (i) => { const cell = hitAt(i)?.cell; return cell && { print: noteValueName(cell.note), accent: cellHasTd3Flag(cell, TD3_FLAG_ACCENT), slide: cellHasTd3Flag(cell, TD3_FLAG_SLIDE) }; },
    keyOf: (i) => { const midi = midiOf(i); return midi !== null && midi >= baseC && midi <= baseC + 12 ? midi - baseC : null; },
    setKey: (i, key) => write(i, { note: midiToNoteValue(baseC + key) }),
    moveOctave: (i, by) => {
      const next = baseC + 12 * by;
      if (next < LOWEST_C || next > HIGHEST_C) return;
      setBaseC(next);
      const midi = midiOf(i);
      if (midi !== null) write(i, { note: midiToNoteValue(midi + 12 * by) });
    },
    toggleAccent: (i) => toggle(i, TD3_FLAG_ACCENT, 'flag1'),
    toggleSlide: (i) => toggle(i, TD3_FLAG_SLIDE, 'flag2'),
    rest: clear,
  };
  // Choosing a step brings the note keys to its octave.
  const choose = (next: number) => {
    setStep(next);
    const chosen = midiOf(next);
    if (chosen !== null) setBaseC(Math.max(LOWEST_C, Math.min(HIGHEST_C, chosen - (chosen % 12))));
  };
  return <StepKeys model={model} step={step} onStep={choose} unit={unit} />;
};

/** Set by WithAcidSteps: a panel that draws its own key section hands over the place for the step keys. */
const StepSlot = createContext<((place: HTMLElement | null) => void) | null>(null);

/**
 * The place of the step keys inside a drawn panel (the key section of the TB-303 unit). WithAcidSteps then shows its
 * one step row here and not under the panel. Outside WithAcidSteps it draws nothing.
 */
export const AcidStepSlot: React.FC<{ className?: string }> = ({ className }) => {
  const take = useContext(StepSlot);
  return take ? <div ref={take} data-acid-step-slot className={className} /> : null;
};

/**
 * A 303 panel with its step keys below. The panel's room is the height the keys leave, so the whole panel stays in view
 * and only shrinks. In a very low window the panel keeps a usable height and the two scroll. A phone in portrait has no
 * height to share: there the panel and the keys scroll as one page.
 */
export const WithAcidSteps: React.FC<{ instrumentId?: number; children: React.ReactNode }> = ({ instrumentId, children }) => {
  const onePage = usePhonePortrait();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const row = <AcidStepRow instrumentId={instrumentId} unit={slot !== null} />;
  return (
    <div className="[column-span:all] flex h-full min-h-0 w-full flex-col overflow-y-auto">
      <div data-panel-room={onePage ? undefined : ''} className={onePage ? 'flex-[1_0_auto]' : 'min-h-40 flex-1 overflow-auto'}>
        <StepSlot.Provider value={setSlot}>{children}</StepSlot.Provider>
      </div>
      {slot ? createPortal(row, slot) : row}
    </div>
  );
};
