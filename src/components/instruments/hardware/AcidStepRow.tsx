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
 * `unit`: the row stands in the key section of the drawn TB-303 (TB303DevilFishPanel paints and places it as the unit's
 * keyboard) and gets the unit's own keys: Run / Stop, Pitch Mode, Back and Next.
 */
export const AcidStepRow: React.FC<{ instrumentId?: number; unit?: boolean }> = ({ instrumentId, unit = false }) => {
  const { hitAt, exists, write, clear, page, pageCount, setPage } = usePatternSteps(instrumentId, anyNote);
  const [step, setStep] = useState(0);
  const [baseC, setBaseC] = useState(BASS_C);
  const rootRef = useRef<HTMLDivElement>(null);
  useStepPlayhead(rootRef, page);
  // A note key plays the instrument like every panel piano, and in pitch mode also writes its note to the chosen step.
  const piano = usePanelKeys(instrumentId);
  const [pitchMode, setPitchMode] = useState(true);
  const running = useTransportStore((state) => state.isPlaying);

  const cell = hitAt(step)?.cell;
  const midi = cell ? noteValueToMidi(cell.note) : null;
  const choose = (next: number) => {
    setStep(next);
    const note = hitAt(next)?.cell.note;
    const chosen = note === undefined ? null : noteValueToMidi(note);
    if (chosen !== null) setBaseC(Math.max(LOWEST_C, Math.min(HIGHEST_C, chosen - (chosen % 12))));
  };
  const moveOctave = (by: number) => {
    const next = baseC + by;
    if (next < LOWEST_C || next > HIGHEST_C) return;
    setBaseC(next);
    if (midi !== null) write(step, { note: midiToNoteValue(midi + by) });
  };

  return (
    <div ref={rootRef} data-acid-steps className="flex shrink-0 flex-col gap-1 border-t border-dark-border bg-dark-bgSecondary p-2">
      <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${STEPS}, minmax(0, 1fr))` }}>
        {Array.from({ length: STEPS }, (_, i) => {
          const at = hitAt(i)?.cell;
          const accent = cellHasTd3Flag(at, TD3_FLAG_ACCENT);
          const slide = cellHasTd3Flag(at, TD3_FLAG_SLIDE);
          const print = at ? noteValueName(at.note) : exists(i) ? 'rest' : 'past the end of the pattern';
          return (
            <Button key={i} size="sm" variant={i === step ? 'primary' : 'default'} aria-pressed={i === step} disabled={!exists(i)} data-note={at ? '' : undefined}
              aria-label={`Step ${page * STEPS + i + 1}, ${print}${accent ? ', accent' : ''}${slide ? ', slide' : ''}`}
              className="relative h-10 min-w-0 flex-col gap-0 px-0" onClick={() => choose(i)}>
              <span className="text-[10px]">{page * STEPS + i + 1}</span>
              <span className="font-mono text-[10px]">{at ? `${print}${accent ? ' A' : ''}${slide ? ' S' : ''}` : '-'}</span>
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
              <Button key={i} size="sm" variant={midi === baseC + i ? 'primary' : 'default'} aria-pressed={midi === baseC + i || piano.down.has(baseC + i)} data-key={i}
                aria-label={`Note ${name}${i === 12 ? ' high' : ''}`} disabled={!unit && !exists(step)} className="min-w-8 px-1"
                onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerLeave={onPointerLeave} onPointerCancel={onPointerCancel} onPointerEnter={onPointerEnter}
                onClick={() => { if (pitchMode && exists(step)) write(step, { note: midiToNoteValue(baseC + i) }); }}>{name}</Button>
            );
          })}
        </div>
        <Button size="sm" data-k="down" onClick={() => moveOctave(-12)}>Octave Down</Button>
        <Button size="sm" data-k="up" onClick={() => moveOctave(12)}>Octave Up</Button>
        {([['Accent', TD3_FLAG_ACCENT, 'flag1'], ['Slide', TD3_FLAG_SLIDE, 'flag2']] as const).map(([name, flag, column]) => (
          <Button key={name} size="sm" data-k={name.toLowerCase()} disabled={!cell} aria-pressed={cellHasTd3Flag(cell, flag)} variant={cellHasTd3Flag(cell, flag) ? 'primary' : 'default'}
            onClick={() => { if (cell) write(step, td3FlagToggle(cell, flag, column)); }}>{name}</Button>
        ))}
        <Button size="sm" data-k="rest" disabled={!cell} onClick={() => clear(step)}>Rest</Button>
        {unit && <Button size="sm" data-k="back" disabled={step === 0} onClick={() => choose(step - 1)}>Back</Button>}
        {unit && <Button size="sm" data-k="next" disabled={step === STEPS - 1 || !exists(step + 1)} onClick={() => choose(step + 1)}>Next</Button>}
        <Button size="sm" data-k="pageback" className="ml-auto" disabled={page === 0} onClick={() => setPage(page - 1)}>Page Back</Button>
        <span data-k="page" className="font-mono text-[10px] text-text-secondary">{`${page + 1} / ${pageCount}`}</span>
        <Button size="sm" data-k="pageforward" disabled={page === pageCount - 1} onClick={() => setPage(page + 1)}>Page Forward</Button>
      </div>
    </div>
  );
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
