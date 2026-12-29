/** The parts of the mixer that its desktop panel and the phone held sideways share. */
import React, { useEffect, useRef } from 'react';
import { Fader } from '@components/controls/Fader';
import { percent, type MeterRegistry, type MeterSource } from './mixerMeters';

/** The send levels of a channel strip, drawn beside its fader. */
export interface SendRows { levels: readonly number[]; onChange: (send: number, level: number) => void }

/** The six sends of a channel: a letter in the send colour, its level fader and the level in percent. */
export const SendList: React.FC<SendRows & { owner: string; disabled?: boolean; touch?: boolean }> = ({ owner, levels, onChange, disabled, touch }) => (
  <div data-testid="mixer-send-list" className={`shrink-0 flex flex-col ${touch ? 'gap-1' : 'gap-px'}`}>
    <span className="text-[10px] text-text-secondary">Sends</span>
    {levels.map((level, i) => {
      const letter = String.fromCharCode(65 + i);
      return (
        <div key={letter} className="flex items-center gap-1 text-[10px]">
          <span className="w-2 shrink-0 text-accent-highlight" title={`Send ${letter}`}>{letter}</span>
          <div className={`flex-1 min-w-0 ${touch ? 'px-3' : ''}`}>
            <Fader orientation="horizontal" fillWidth size={touch ? 'touch' : 'sm'} value={level} min={0} max={1} disabled={disabled} title={`${owner}, send ${letter}: ${percent(level)}`} onChange={(v) => onChange(i, v)} />
          </div>
          <span className="w-6 shrink-0 text-right font-mono text-text-primary">{Math.round(level * 100)}</span>
        </div>
      );
    })}
  </div>
);

/** color: the channel's own colour for a channel strip; without one the meter keeps the theme colour. */
export const Meter: React.FC<{ source: MeterSource; meters: MeterRegistry; color?: string; fill?: boolean }> = ({ source, meters, color, fill }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    meters.set(el, source);
    return () => { meters.delete(el); };
  }, [meters, source]);
  return (
    <div className={`relative w-1.5 rounded-sm bg-dark-bg overflow-hidden ${fill ? '' : 'h-[120px]'}`} aria-hidden="true">
      <div ref={ref} data-testid="mixer-meter" className={`absolute inset-0 origin-bottom ${color ? '' : 'bg-accent-success'}`} style={{ transform: 'scaleY(0)', backgroundColor: color }} />
    </div>
  );
};
