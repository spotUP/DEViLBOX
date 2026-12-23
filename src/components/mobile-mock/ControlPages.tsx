/**
 * Draws a round 3 control list (round3Inventories.ts): one cell per row, so no listed control can be left out.
 * Every cell carries `data-control`, which the test reads back. Mock code: demo state only.
 */
import React, { useState } from 'react';
import { DEMO_CHANNELS, DemoFader, DemoKnob, noise } from '@components/drafts/draftParts';
import { LabeledSelect, TouchButton } from './mockParts';
import { drawnControls, type ViewControl } from './round3Inventories';

const CHANNELS = DEMO_CHANNELS.slice(0, 8);
const WIDE = 'col-span-full min-w-0';
const FIELD = 'w-full px-2 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-[11px] focus:outline-none focus:ring-1 focus:ring-accent-primary';
const FIELD_LABEL = 'flex flex-col gap-1 text-[10px] text-text-secondary';

const FaderRow: React.FC<{ label: string; seed: number }> = ({ label, seed }) => (
  <div className="min-h-[48px] flex items-center gap-2">
    <span className="w-28 shrink-0 text-[11px] text-text-secondary truncate">{label}</span>
    <div className="flex-1 min-w-0"><DemoFader initial={noise(seed) * 0.7} min={0} max={1} orientation="horizontal" fillWidth /></div>
  </div>
);

/** Presses a screen drives itself, by control id: the surface of the screen answers to them. */
export type WiredPresses = Readonly<Record<string, { on?: boolean; press: () => void }>>;

/** A press: a switch latches, a tap or a hold does not. */
const Press: React.FC<{ control: ViewControl; label?: string; wired?: WiredPresses[string] }> = ({ control, label = control.label, wired }) => {
  const [own, setOwn] = useState(false);
  const on = wired?.on ?? own;
  return (
    <TouchButton variant={control.danger ? 'danger' : undefined} latched={control.kind === 'toggle' && on} className="w-full min-h-[48px]"
      onClick={() => { if (wired) wired.press(); else if (control.kind === 'toggle') setOwn((v) => !v); }}>
      {label}
    </TouchButton>
  );
};

interface CellProps { control: ViewControl; seed: number; aimed: number; onAim: (channel: number) => void; wired?: WiredPresses }

const cellBody = ({ control, seed, aimed, onAim, wired }: CellProps): React.ReactNode => {
  const each = control.channel === 'each';
  switch (control.kind) {
    case 'gesture': return <p className="py-1 text-[11px] text-text-secondary">{control.label}</p>;
    case 'select': return <LabeledSelect label={control.label} options={control.options ?? ['Current setting']} />;
    case 'fader': return each
      ? CHANNELS.map((c, i) => <FaderRow key={c.name} label={`${control.label}: ${c.name}`} seed={seed + i * 5} />)
      : <FaderRow label={control.label} seed={seed} />;
    case 'knob': return <DemoKnob initial={noise(seed * 7 + 3)} min={0} max={1} label={control.label} size="md" />;
    case 'text': return <label className={FIELD_LABEL}>{control.label}<input className={`${FIELD} h-11`} defaultValue="" /></label>;
    case 'area': return <label className={FIELD_LABEL}>{control.label}<textarea className={`${FIELD} py-2`} rows={3} defaultValue="" /></label>;
    default:
      if (!each) return <Press control={control} wired={wired?.[control.id]} />;
      return (
        <div className="grid grid-cols-4 gap-1.5">
          {CHANNELS.map((c, i) => (control.kind === 'toggle'
            ? <Press key={c.name} control={control} label={c.name} />
            : <TouchButton key={c.name} selected={i === aimed} onClick={() => onAim(i)} className="w-full min-h-[48px]">{c.name}</TouchButton>))}
        </div>
      );
  }
};

const isWide = (c: ViewControl): boolean => c.channel === 'each' || ['gesture', 'select', 'fader', 'text', 'area'].includes(c.kind);

/** One page of a control list: its sections in list order, the presses on a grid, everything else full width. */
export const ControlPage: React.FC<{ controls: readonly ViewControl[]; page: string; cols?: string; className?: string; wired?: WiredPresses }> = ({ controls, page, cols = 'grid-cols-3', className = 'p-2', wired }) => {
  const [aimed, setAimed] = useState(0);
  const rows = drawnControls(controls, page);
  const sections = Array.from(new Set(rows.map((c) => c.section ?? '')));
  return (
    <div className={`flex flex-col gap-3 ${className}`}>
      {sections.map((s) => (
        <section key={s} aria-label={s || undefined}>
          {/* A card drawn for one channel says which: the aimed one. */}
          {s && <h3 className="mb-1.5 text-[11px] text-text-secondary">{rows.some((c) => c.section === s && c.channel === 'aimed') ? `${s}: ${CHANNELS[aimed].name}` : s}</h3>}
          <div className={`grid ${cols} gap-1.5 items-start`}>
            {rows.filter((c) => (c.section ?? '') === s).map((c) => (
              <div key={c.id} data-control={c.id} className={isWide(c) ? WIDE : 'min-w-0 flex justify-center'}>
                {cellBody({ control: c, seed: controls.indexOf(c), aimed, onAim: setAimed, wired })}
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
};
