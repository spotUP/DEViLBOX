/**
 * ParamSection / ParamKnobCell — the panel and the knob cell every descriptor-driven instrument
 * editor is laid out from (ProTrekkrControls, WasmParamEditor): a bordered panel with an accent
 * title and optional buttons on the title row, and a fixed-width cell that puts a wrapping label
 * under a knob so a wrapped row of knobs stays on one grid.
 */

import React from 'react';

export const PARAM_LABEL = 'text-[10px] font-mono text-text-secondary';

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
        <span className="flex-1 text-[10px] font-mono uppercase tracking-widest text-accent-primary">{title}</span>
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
    <span className="text-[9px] font-mono text-text-muted text-center leading-tight">{label}</span>
  </div>
);
