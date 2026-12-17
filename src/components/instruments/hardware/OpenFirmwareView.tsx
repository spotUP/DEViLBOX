/**
 * OpenFirmwareView.tsx - an open-firmware synth (hasVibeView) in the view the View select chose: Editor shows the
 * knob panel passed as children, Full / Rack / Display the hardware panel. Used by the instrument editor
 * (SynthTypeDispatcher, select in its header) and the tracker's expanded synth panel (SynthControlsRouter, `compact`:
 * select on top, hardware panel in a box of fixed height so VibePanel scales it to fit).
 */
import React from 'react';
import type { InstrumentConfig } from '@typedefs/instrument';
import { HardwareUIWrapper } from './HardwareUIWrapper';
import { VibeViewSelect, useVibeView } from './vibeView';

/** the tracker panel is capped at 50vh (InstrumentKnobPanel); this leaves room for its section header and the select row */
const COMPACT_HARDWARE_HEIGHT = 'calc(50vh - 64px)';

export interface OpenFirmwareViewProps {
  instrument: InstrumentConfig;
  /** the Editor view: the synth's knob panel */
  children: React.ReactNode;
  /** tracker panel: draw the View select above and give the hardware panel a bounded height */
  compact?: boolean;
}

export const OpenFirmwareView: React.FC<OpenFirmwareViewProps> = ({ instrument, children, compact = false }) => {
  const hardware = useVibeView() !== 'editor';
  const body = hardware ? (
    <HardwareUIWrapper
      synthType={instrument.synthType}
      parameters={(instrument.parameters || {}) as Record<string, number>}
      onParamChange={() => undefined}
      instrumentId={instrument.id}
    />
  ) : children;
  if (!compact) return <>{body}</>;
  return (
    <div className="flex flex-col min-w-0">
      <div className="flex items-center justify-end px-2 py-1 border-b border-dark-border">
        <VibeViewSelect synthType={instrument.synthType} />
      </div>
      {hardware ? <div className="flex flex-col min-h-0 min-w-0" style={{ height: COMPACT_HARDWARE_HEIGHT }}>{body}</div> : body}
    </div>
  );
};
