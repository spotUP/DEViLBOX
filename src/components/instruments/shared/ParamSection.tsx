/**
 * ParamSection / ParamKnobCell — the panel and the knob cell every descriptor-driven instrument
 * editor is laid out from (ProTrekkrControls, WasmParamEditor): a bordered panel with an accent
 * title and optional buttons on the title row, and a fixed-width cell that puts a wrapping label
 * under a knob so a wrapped row of knobs stays on one grid.
 */

import React from 'react';

export const PARAM_LABEL = 'text-[10px] text-text-secondary';

/** Grid of cards inside a section: as many across as the section's own width holds, never the window's.
 *  A plain panel sits in a column of a two-column flow, so a window breakpoint (`sm:grid-cols-3`) puts
 *  three cards in a column that holds two (Monique: LFO 3 Phase 65 px outside at 1440x900). */
export const PARAM_CARD_GRID = 'grid gap-2 grid-cols-[repeat(auto-fit,minmax(min(11rem,100%),1fr))]';

export interface ParamSectionProps {
  title?: string;
  /** Buttons at the right of the title row. */
  actions?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  children?: React.ReactNode;
}

export const ParamSection: React.FC<ParamSectionProps> = ({ title, actions, className = '', style, children }) => (
  <div className={`flex flex-col gap-2 p-2 rounded border border-dark-border bg-dark-bgSecondary ${className}`} style={style}>
    {title !== undefined && (
      <div className="flex items-center gap-1">
        <span data-section-title className="flex-1 text-[11px] font-medium text-text-secondary">{title}</span>
        {actions}
      </div>
    )}
    {children}
  </div>
);

export interface ParamKnobCellProps {
  label: string;
  children: React.ReactNode;
}

export const ParamKnobCell: React.FC<ParamKnobCellProps> = ({ label, children }) => (
  <div className="flex flex-col items-center w-[72px]">
    {children}
    <span className="text-[10px] text-text-secondary text-center leading-tight">{label}</span>
  </div>
);
