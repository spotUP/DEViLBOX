/**
 * What sits under a knob that macros and modulators can move: a bar with the travel and the value now, and the Add
 * button of the source being assigned. The knob itself stays where the hand left it (owner decision 2, plan
 * thoughts/shared/plans/2026-12-23-macros-modulators.md). The bar is written straight to the DOM: no render per tick.
 */
import React, { useEffect, useRef } from 'react';
import { Button } from '@components/ui/Button';
import { useInstrumentModulators, useModulationReading } from '@hooks/useInstrumentModulators';
import { setModulationRoute } from '@stores/instrumentModulators';
import { MACRO_PREFIX } from '@typedefs/instrument/modulators';
import type { ModulationReading } from '@engine/modulation/modulationState';
import { shownKey, useModulationAssign } from './modulationAssign';

/** A new connection starts at half the knob's travel, upwards. */
export const NEW_ROUTE_AMOUNT = 0.5;

interface KnobModulationProps {
  instrumentId: number;
  /** Lane name of the knob, or `macro.<id>`. */
  parameter: string;
  /** The knob's name, for the button and the bar. */
  name: string;
  /** A row of the panel's own list: it does not count as the knob being on screen. */
  listed?: boolean;
}

export const KnobModulation: React.FC<KnobModulationProps> = React.memo(({ instrumentId, parameter, name, listed = false }) => {
  const bar = useRef<HTMLDivElement>(null);
  const band = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);

  const draw = (reading: ModulationReading | null): void => {
    if (!bar.current || !band.current || !line.current) return;
    bar.current.dataset.modulated = reading ? 'true' : 'false';
    bar.current.setAttribute('aria-label', reading ? `${name} is at ${Math.round(reading.now * 100)} percent of its travel` : `${name} is not modulated`);
    band.current.hidden = line.current.hidden = !reading;
    if (!reading) return;
    band.current.style.left = `${reading.low * 100}%`;
    band.current.style.width = `${(reading.high - reading.low) * 100}%`;
    line.current.style.left = `${reading.now * 100}%`;
  };
  useModulationReading(instrumentId, parameter, draw);

  const show = useModulationAssign((s) => s.show);
  useEffect(() => {
    if (listed) return undefined;
    const key = shownKey(instrumentId, parameter);
    show(key, 1);
    return () => show(key, -1);
  }, [instrumentId, parameter, listed, show]);

  const sourceId = useModulationAssign((s) => (s.assigning?.instrumentId === instrumentId ? s.assigning.sourceId : null));
  const { sources, routes } = useInstrumentModulators(instrumentId);
  const source = sources.find((s) => s.id === sourceId);
  // A macro may not move a macro, and nothing moves itself.
  const canAdd = source !== undefined && !(parameter.startsWith(MACRO_PREFIX) && source.kind === 'macro');
  const added = routes.some((r) => r.sourceId === sourceId && r.parameter === parameter);

  return (
    <div className="w-full min-w-[48px] flex flex-col items-stretch gap-1">
      <div ref={bar} role="img" aria-label={`${name} is not modulated`} data-modulated="false" data-modulation-bar={parameter}
        className="relative w-full h-1.5 rounded-sm bg-dark-bgTertiary border border-dark-borderLight overflow-hidden">
        <div ref={band} hidden className="absolute inset-y-0 bg-accent-primary/40" />
        <div ref={line} hidden className="absolute inset-y-0 w-0.5 -ml-px bg-accent-highlight" />
      </div>
      {source && canAdd && (
        <Button size="sm" fullWidth className="font-normal" disabled={added} title={`Let ${source.name} move ${name}`}
          aria-label={added ? `${source.name} already moves ${name}` : `Add ${name} to ${source.name}`}
          onClick={() => setModulationRoute(instrumentId, source.id, parameter, NEW_ROUTE_AMOUNT)}>
          {added ? 'Added' : 'Add'}
        </Button>
      )}
    </div>
  );
});
KnobModulation.displayName = 'KnobModulation';
