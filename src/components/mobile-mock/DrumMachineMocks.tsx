/**
 * The drum machine faceplates for a phone and a tablet: TR-808 and TR-707, drawn from drumInventories.ts so no
 * control of the real panel can be left out. Each keeps the look of its own panel: the 808 its dark plate, the
 * cream name plates, the orange level knobs and the red, orange, yellow and white step keys; the 707 its grey
 * plate, the orange name strip, the level faders and the green display. Nothing is on a tab: a phone in portrait
 * turns the 808 columns into rows and scrolls them, with the step keys pinned. Mock code: demo state only.
 */
import React, { useState } from 'react';
import { DemoFader, DemoKnob, noise } from '@components/drafts/draftParts';
import { TopBar, TouchButton, useForm } from './mockParts';
import {
  TR707_FADERS, TR707_MENU, TR707_PANEL, TR707_PATTERNS, TR707_SHUFFLE, TR707_STEP_VOICES, TR808_COLUMNS, TR808_MASTER, TR808_PRINT, TR808_STEPS,
  tr808Knob, tr808Level, tr808Selector, type DrumControl, type Tr808Column,
} from './drumInventories';

/* ----------------------------------------------------------------- TR-808 */

const P = TR808_PRINT;
/** The panel prints its knob names in capitals; here they are written as words. */
const title = (print: string): string => print[0] + print.slice(1).toLowerCase();
const CELL = 'min-w-[44px] min-h-[44px] flex flex-col items-center justify-center';

const Tr808KnobCell: React.FC<{ control: DrumControl; seed: number; level?: boolean; size?: 'sm' | 'md' }> = ({ control, seed, level, size = 'sm' }) => (
  <div data-control={control.id} role="group" aria-label={control.label} className={CELL}>
    <DemoKnob initial={0.3 + noise(seed) * 0.6} min={0} max={1} label={control.print ? title(control.print) : control.label} color={level ? P.stencil : P.knob} size={size} hideValue />
  </div>
);

/** The two-position slide switch of a shared column, beside its two names: up is the upper name. The whole 44 px box moves it. */
const Tr808Selector: React.FC<{ control: DrumControl }> = ({ control }) => {
  const [upper, setUpper] = useState(false);
  const [top, bottom] = control.positions ?? ['', ''];
  return (
    <button type="button" role="switch" aria-checked={upper} aria-label={`${control.label}: ${upper ? top : bottom}`} data-control={control.id}
      onClick={() => setUpper((v) => !v)} className="min-w-[44px] min-h-[44px] flex items-center justify-center">
      <span className="block w-4 h-9 rounded-sm p-0.5" style={{ backgroundColor: P.track }}>
        <span className="block h-1/2 rounded-sm" style={{ backgroundColor: P.handle, transform: upper ? 'none' : 'translateY(100%)' }} />
      </span>
    </button>
  );
};

/** The cream name plate of a column; a shared column prints both names, the upper one first, as the panel does. */
const Tr808Name: React.FC<{ column: Tr808Column; className?: string }> = ({ column, className = '' }) => (
  <div className={`rounded-sm px-1 py-1 flex flex-col justify-center text-center text-[10px] leading-tight ${className}`} style={{ backgroundColor: P.label, color: P.panel }}>
    {column.alternate && <span>{column.alternate}</span>}
    <span>{column.name}</span>
  </div>
);

const Tr808Knobs: React.FC<{ column: Tr808Column; index: number; size?: 'sm' | 'md' }> = ({ column, index, size }) => (
  <>
    <Tr808KnobCell control={tr808Level(column)} seed={index * 5} level size={size} />
    {[0, 1].map((slot) => {
      const knob = column.knobs[slot];
      return knob
        ? <Tr808KnobCell key={slot} control={tr808Knob(column, knob)} seed={index * 5 + slot + 1} size={size} />
        : <span key={slot} aria-hidden="true" className="min-h-[44px]" />;
    })}
  </>
);

const Tr808Steps: React.FC<{ cols: string }> = ({ cols }) => {
  const [on, setOn] = useState<readonly boolean[]>(TR808_STEPS.map((_, i) => i % 4 === 0));
  return (
    <div className={`shrink-0 grid ${cols} gap-0.5 p-1`} style={{ backgroundColor: P.line }}>
      {TR808_STEPS.map((step, i) => (
        <button key={step.id} type="button" data-control={step.id} aria-label={step.label} aria-pressed={on[i]}
          onClick={() => setOn((list) => list.map((v, at) => (at === i ? !v : v)))}
          className="min-h-[48px] min-w-[44px] rounded flex flex-col items-center gap-1 pt-1.5 font-mono text-[10px]" style={{ backgroundColor: P.steps[i >> 2], color: P.panel }}>
          <span className="w-3 h-3 rounded-full" style={{ backgroundColor: on[i] ? P.lampOn : P.lampOff }} />
          {i + 1}
        </button>
      ))}
    </div>
  );
};

const Tr808Title: React.FC = () => (
  <div className="flex flex-col leading-tight" style={{ color: P.stencil }}>
    <span className="text-[11px]">Rhythm Composer</span>
    <span className="text-sm font-medium">TR-808</span>
  </div>
);

/** TR-808: 44 of 44 controls. Columns as on the panel; a phone in portrait lays each column on its side as a row. */
export const Tr808Mock: React.FC = () => {
  const form = useForm();
  const portrait = form === 'phonePortrait';
  const size = form === 'tabletLandscape' || form === 'tabletPortrait' ? 'md' : 'sm';
  const master = <Tr808KnobCell control={TR808_MASTER} seed={99} size="md" />;
  return (
    <div className="h-full flex flex-col" style={{ backgroundColor: P.panel }}>
      {form !== 'phoneLandscape' && <TopBar title="TR-808" />}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {portrait ? (
          <>
            <div className="flex items-center justify-between px-3 py-1 border-b" style={{ borderColor: P.line }}><Tr808Title />{master}</div>
            {TR808_COLUMNS.map((column, index) => {
              const selector = tr808Selector(column);
              return (
                <div key={column.type} className="grid grid-cols-[84px_44px_repeat(3,minmax(0,1fr))] items-center gap-1 px-2 py-1 border-b" style={{ borderColor: P.line }}>
                  <Tr808Name column={column} className="min-h-[36px]" />
                  {selector ? <Tr808Selector control={selector} /> : <span aria-hidden="true" />}
                  <Tr808Knobs column={column} index={index} />
                </div>
              );
            })}
          </>
        ) : (
          <div className="min-h-full grid grid-cols-[repeat(13,minmax(0,1fr))] border-t-2" style={{ borderColor: P.line }}>
            {TR808_COLUMNS.map((column, index) => {
              const selector = tr808Selector(column);
              return (
                <div key={column.type} className="flex flex-col items-stretch gap-1 px-0.5 py-2 border-r" style={{ borderColor: P.line }}>
                  <div className="flex flex-col items-center gap-1"><Tr808Knobs column={column} index={index} size={size} /></div>
                  <div className="flex-1 min-h-[52px] flex items-center justify-center">{selector && <Tr808Selector control={selector} />}</div>
                  <Tr808Name column={column} className="min-h-[40px]" />
                </div>
              );
            })}
            <div className="flex flex-col items-center justify-between gap-2 px-0.5 py-2">{master}<Tr808Title /></div>
          </div>
        )}
      </div>
      <Tr808Steps cols={portrait ? 'grid-cols-8' : 'grid-cols-[repeat(16,minmax(0,1fr))]'} />
    </div>
  );
};

/* ----------------------------------------------------------------- TR-707 */

const PRINT = 'text-[10px] text-text-muted text-center leading-tight';

const Tr707Fader: React.FC<{ control: (typeof TR707_FADERS)[number]; seed: number }> = ({ control, seed }) => (
  <div data-control={control.id} role="group" aria-label={`${control.label} Level`} className="min-w-[44px] flex flex-col items-center gap-1">
    <div className="h-[132px] flex"><DemoFader initial={0.5 + noise(seed) * 0.4} min={0} max={1} color="accent-error" fillHeight /></div>
    <span className="font-mono text-[10px] text-text-secondary">{control.code}</span>
    <span className={PRINT}>{control.label}</span>
  </div>
);

/** TR-707: 23 of 23 controls. The display, the pattern keys, the twelve level faders, Shuffle and the step row, all on one page. */
export const Tr707Mock: React.FC = () => {
  const form = useForm();
  const portrait = form === 'phonePortrait';
  const [pattern, setPattern] = useState('pattern-A');
  const memory = (
    <div className={`flex flex-col gap-2 ${portrait ? '' : 'w-[200px] shrink-0'}`}>
      <div role="img" aria-label="Display: memory pattern 01, kit Standard" className="rounded p-2 bg-dark-bgTertiary border border-dark-borderLight font-mono text-[11px] text-accent-success">
        <div>Memory Pattern</div>
        <div>Pattern: 01</div>
        <div>Kit: Standard</div>
      </div>
      <div className="grid grid-cols-4 gap-1">
        {TR707_PATTERNS.map((p) => (
          <TouchButton key={p.id} data-control={p.id} aria-label={p.label} latched={pattern === p.id} onClick={() => setPattern(p.id)} className="w-full">{p.print}</TouchButton>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-1">
        {TR707_MENU.map((m) => <TouchButton key={m.id} data-control={m.id} className="w-full">{m.label}</TouchButton>)}
      </div>
    </div>
  );
  return (
    <div className="h-full flex flex-col" style={{ background: `linear-gradient(180deg, ${TR707_PANEL.join(', ')})` }}>
      {form !== 'phoneLandscape' && <TopBar title="TR-707" />}
      <div className="shrink-0 px-3 py-1 flex items-center justify-between bg-accent-warning text-text-inverse">
        <span className="text-xs font-medium">Roland</span>
        <span className="text-[11px]">Rhythm Composer <span className="text-sm font-medium">TR-707</span></span>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-2 flex flex-col gap-2">
        <div className={`flex gap-3 ${portrait ? 'flex-col' : ''}`}>
          {memory}
          <div className="flex-1 min-w-0 flex flex-col gap-1">
            <div className={PRINT}>Level</div>
            <div className={`grid gap-y-3 ${portrait ? 'grid-cols-6' : 'grid-cols-[repeat(13,minmax(0,1fr))]'}`}>
              {TR707_FADERS.map((f, i) => <Tr707Fader key={f.id} control={f} seed={i * 3} />)}
              <div data-control={TR707_SHUFFLE.id} className={`min-w-[44px] flex flex-col items-center justify-center ${portrait ? 'col-span-6' : ''}`}>
                <DemoKnob initial={0.5} min={0} max={1} label={TR707_SHUFFLE.label} size="md" hideValue />
              </div>
            </div>
          </div>
        </div>
        <div role="img" aria-label="Step display, 16 steps" className="rounded p-2 bg-dark-bgHover border border-dark-borderLight">
          <div className={`grid gap-0.5 ${portrait ? 'grid-cols-8' : 'grid-cols-[repeat(16,minmax(0,1fr))]'}`}>
            {Array.from({ length: 16 }, (_, i) => (
              <span key={i} className="h-6 rounded-sm bg-dark-bgTertiary border border-dark-borderLight flex items-center justify-center font-mono text-[9px] text-text-secondary">{i + 1}</span>
            ))}
          </div>
          <div className="mt-1 flex flex-wrap justify-between gap-x-2 text-[9px] text-text-secondary">{TR707_STEP_VOICES.map((v) => <span key={v}>{v}</span>)}</div>
        </div>
      </div>
    </div>
  );
};
