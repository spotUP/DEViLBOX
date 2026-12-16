import React, { useEffect } from 'react';
import { SectionLabel } from '@components/instruments/shared';
import { SID_VOICE_REGS, SID_FILTER_REGS, hex2 } from '@/lib/sid/sidConstants';

/** One register row: label + hex value. Zero values stay readable (text-secondary). */
const RegRow: React.FC<{ label: string; val: number; accentColor: string }> = ({ label, val, accentColor }) => (
  <>
    <span className="text-text-primary text-right">{label}</span>
    <span className={val > 0 ? undefined : 'text-text-secondary'} style={val > 0 ? { color: accentColor } : undefined}>
      {hex2(val)}
    </span>
  </>
);

interface PanelProps {
  regs: Uint8Array | null | undefined;
  label?: string;
  accentColor: string;
  panelBg: string;
  panelStyle: React.CSSProperties;
  /** Extra content beside each voice heading (e.g. gate / waveform badges). */
  voiceBadge?: (voice: number) => React.ReactNode;
  /** Extra rows appended to the filter column grid (label/value span pairs). */
  filterExtra?: React.ReactNode;
}

/**
 * One SID chip's register frame, shared by every SID editor's SID Monitor tab.
 * Columns wrap (flex-wrap) so the frame always encloses its content at any width.
 */
export const SIDRegisterPanel: React.FC<PanelProps> = ({
  regs, label, accentColor, panelBg, panelStyle, voiceBadge, filterExtra,
}) => (
  <div className={`rounded-lg border p-3 ${panelBg}`} style={panelStyle}>
    {label && <SectionLabel color={accentColor} label={label} />}
    <div className="font-mono text-xs flex flex-wrap gap-x-6 gap-y-3" style={{ lineHeight: '1.6' }}>
      {[0, 1, 2].map((voice) => {
        const base = voice * 7;
        return (
          <div key={voice}>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-xs" style={{ color: accentColor }}>Voice {voice + 1}</span>
              {voiceBadge?.(voice)}
            </div>
            <div className="grid gap-x-2" style={{ gridTemplateColumns: 'auto auto' }}>
              {SID_VOICE_REGS.map(({ offset, label: l }) => (
                <RegRow key={offset} label={l} val={regs?.[base + offset] ?? 0} accentColor={accentColor} />
              ))}
            </div>
          </div>
        );
      })}
      <div>
        <div className="text-xs mb-1" style={{ color: accentColor }}>Filter</div>
        <div className="grid gap-x-2" style={{ gridTemplateColumns: 'auto auto' }}>
          {SID_FILTER_REGS.map(({ offset, label: l }) => (
            <RegRow key={offset} label={l} val={regs?.[offset] ?? 0} accentColor={accentColor} />
          ))}
          {filterExtra}
        </div>
      </div>
    </div>
  </div>
);

/** Scroll wrapper for the SID Monitor tab. No synth-controls-flow: that splits into
 *  two CSS columns and squeezed the frame to half width while the grid overflowed it. */
export const SIDMonitorScroll: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex flex-col gap-3 p-3 overflow-y-auto" style={{ maxHeight: 'calc(var(--app-vh) - 280px)' }}>
    {children}
  </div>
);

interface Props {
  getSidRegisters: (chipIndex: number) => Uint8Array | null;
  getSidCount: () => number;
  refreshSidRegisters: () => void;
  accentColor: string;
  panelBg: string;
  panelStyle: React.CSSProperties;
  active: boolean;
}

export const SIDRegisterMonitor: React.FC<Props> = ({
  getSidRegisters, getSidCount, refreshSidRegisters,
  accentColor, panelBg, panelStyle, active,
}) => {
  useEffect(() => {
    if (!active) return;
    refreshSidRegisters();
    const id = setInterval(refreshSidRegisters, 66);
    return () => clearInterval(id);
  }, [active, refreshSidRegisters]);

  const chipCount = getSidCount();

  return (
    <SIDMonitorScroll>
      {Array.from({ length: chipCount }, (_, chipIdx) => (
        <SIDRegisterPanel key={chipIdx} regs={getSidRegisters(chipIdx)}
          label={chipCount > 1 ? `SID ${chipIdx + 1}` : undefined}
          accentColor={accentColor} panelBg={panelBg} panelStyle={panelStyle} />
      ))}
    </SIDMonitorScroll>
  );
};
