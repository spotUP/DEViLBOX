/**
 * While a macro or modulator of this instrument is being assigned, the knobs in here that it can move are marked and
 * one click connects one and ends the assignment. Knobs name themselves in several ways (lane, bare name, engine name),
 * so the lanes are looked up under every name the MIDI router knows for them.
 */
import React, { useCallback, useMemo } from 'react';
import { KnobChooserContext, type KnobChooser } from '@components/controls/knobChoice';
import { modulationTargets, useInstrumentModulators } from '@hooks/useInstrumentModulators';
import { knobNamesOfLane, knobsOnValueOfLane, storedPathOfLane } from '@/midi/performance/parameterRouter';
import { knobPageOf } from '@/midi/performance/synthParameterMaps';
import { connectAssigned } from './KnobModulation';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { macroParameter } from '@typedefs/instrument/modulators';
import { shownKey, useModulationAssign } from './modulationAssign';

export const AssignableKnobs: React.FC<{ instrumentId: number; children: React.ReactNode }> = ({ instrumentId, children }) => {
  const sourceId = useModulationAssign((s) => (s.assigning?.instrumentId === instrumentId ? s.assigning.sourceId : null));
  const show = useModulationAssign((s) => s.show);
  // Read only while assigning: an editor must not render again for every change of its instrument.
  const instrument = useInstrumentStore((s) => (sourceId === null ? undefined : s.instruments.find((i) => i.id === instrumentId)));
  const { sources, routes } = useInstrumentModulators(instrumentId);

  const onPage = useCallback((parameter: string) => {
    const key = shownKey(instrumentId, parameter);
    show(key, 1);
    return () => show(key, -1);
  }, [instrumentId, show]);

  const chooser = useMemo<KnobChooser | null>(() => {
    const source = sources.find((s) => s.id === sourceId);
    if (!instrument || !source) return null;
    const page = knobPageOf(instrument);
    const targets = modulationTargets(instrument);
    const byName = new Map(targets.map((t) => [t.parameter, t]));
    for (const target of targets) {
      for (const name of knobNamesOfLane(page, target.parameter)) if (!byName.has(name)) byName.set(name, target);
    }
    // After every lane's own names, so that another name never takes a knob from its own lane.
    for (const target of targets) {
      for (const name of knobsOnValueOfLane(target.parameter, instrument)) if (!byName.has(name)) byName.set(name, target);
    }
    // Last, the place the value is stored: a panel knob without a lane name of its own gives that as its `modulationLane`.
    for (const target of targets) {
      const path = storedPathOfLane(target.parameter, instrument);
      if (path && !byName.has(path)) byName.set(path, target);
    }
    // A macro may not move a macro.
    if (source.kind !== 'macro') {
      for (const s of sources) if (s.kind === 'macro') byName.set(macroParameter(s.id), { parameter: macroParameter(s.id), name: s.name });
    }
    return {
      onPage,
      find: (key) => {
        const target = byName.get(key);
        if (!target) return null;
        const connected = routes.some((r) => r.sourceId === source.id && r.parameter === target.parameter);
        return {
          parameter: target.parameter,
          label: `Add ${target.name} to ${source.name}`,
          choose: connected ? null : () => connectAssigned(instrumentId, source.id, target.parameter),
        };
      },
    };
  }, [instrument, instrumentId, sourceId, sources, routes, onPage]);

  return <KnobChooserContext.Provider value={chooser}>{children}</KnobChooserContext.Provider>;
};
