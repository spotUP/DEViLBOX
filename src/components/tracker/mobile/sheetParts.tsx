/**
 * What the sheets of a phone held upright are made of (owner 2026-12-29, layout B: "everything on one sheet as large
 * buttons and steppers"): a section with a small heading, a button that is on or off, a stepper. Options, Order, Pitch
 * and Editor use them, so the four read as one.
 */
import React from 'react';
import { Button } from '@components/ui/Button';
import { useHoldRepeat } from '@hooks/useHoldRepeat';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';

/**
 * A phone in either hold: where the large-button body of a panel is drawn. Upright it is in a bottom sheet;
 * sideways in the panel at the right (ResponsivePanel, `phoneSideways="side"`), which is about as wide as the
 * phone held upright, so the same body fits (owner 2026-12-30, choice B).
 */
export function usePhonePanelBody(): boolean {
  return useResponsiveSafe().isPhone;
}

export const SheetBody: React.FC<{ name: string; children: React.ReactNode }> = ({ name, children }) => (
  <div data-phone-sheet={name} className="flex select-none flex-col gap-3 bg-dark-bgSecondary px-3 pb-3 pt-1">{children}</div>
);

export const SheetSection: React.FC<{ title: string; children: React.ReactNode; className?: string }> = ({ title, children, className = 'grid grid-cols-3 gap-1' }) => (
  <section className="flex flex-col gap-1">
    <h3 className="text-[11px] font-medium text-text-muted">{title}</h3>
    <div className={className}>{children}</div>
  </section>
);

/** On: tinted and outlined, not filled, so a sheet with nine of them on stays calm. */
const ON = '!border-accent-primary !bg-accent-primary/20 !text-accent-primary';

/** A 44 px button that shows a state: lit while on. */
export const SheetSwitch: React.FC<{ on: boolean; onClick: () => void; children: React.ReactNode; title?: string; disabled?: boolean; className?: string }> = ({ on, onClick, children, title, disabled, className = '' }) => (
  <Button variant="default" size="sm" className={`h-11 min-w-0 !px-1 text-[11px] ${on ? ON : ''} ${className}`} aria-pressed={on} title={title} disabled={disabled} onClick={onClick}>{children}</Button>
);

/** A 44 px button that does something. */
export const SheetAction: React.FC<{ onClick: () => void; children: React.ReactNode; title?: string; disabled?: boolean; danger?: boolean; className?: string }> = ({ onClick, children, title, disabled, danger, className = '' }) => (
  <Button variant="default" size="sm" className={`h-11 min-w-0 !px-1 text-[11px] ${danger ? '!border-accent-error/60 !text-accent-error' : ''} ${className}`} title={title} disabled={disabled} onClick={onClick}>{children}</Button>
);

/** Name over minus, value, plus. A held button repeats. */
export const SheetStepper: React.FC<{ name: string; value: string; onStep: (dir: 1 | -1) => void; canDown?: boolean; canUp?: boolean; alert?: boolean }> = ({ name, value, onStep, canDown = true, canUp = true, alert = false }) => {
  const hold = useHoldRepeat((dir) => onStep(dir));
  return (
    <div data-sheet-stepper={name} className="flex min-w-0 flex-col gap-1 max-[359px]:flex-row max-[359px]:items-center">
      <span className="text-center text-[11px] font-medium text-text-muted max-[359px]:w-16 max-[359px]:text-left">{name}</span>
      <div className="flex min-w-0 flex-1 items-center rounded border border-dark-borderLight bg-dark-bgTertiary">
        <Button variant="ghost" size="sm" className="h-11 w-11 shrink-0 !p-0 text-base" aria-label={`${name} down`} disabled={!canDown} {...hold(-1)}>−</Button>
        <span className={`min-w-0 flex-1 text-center font-mono text-sm ${alert ? 'text-accent-error' : 'text-accent-primary'}`}>{value}</span>
        <Button variant="ghost" size="sm" className="h-11 w-11 shrink-0 !p-0 text-base" aria-label={`${name} up`} disabled={!canUp} {...hold(1)}>+</Button>
      </div>
    </div>
  );
};
