/**
 * Macro knobs and modulators of one instrument (plan thoughts/shared/plans/2026-12-23-macros-modulators.md, owner
 * decisions in section 9): press Assign on a source, then click the knob it should move. Every edit goes
 * through @stores/instrumentModulators; this file holds no copy of the data.
 */
import React, { useEffect, useRef } from 'react';
import { ChevronDown, ChevronRight, X } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useUIStore } from '@stores/useUIStore';
import { modulationTargets, useInstrumentModulators } from '@hooks/useInstrumentModulators';
import {
  addModulator, removeModulationRoute, removeModulator, renameModulationSource, setMacroValue, setModulationRoute, updateModulator,
} from '@stores/instrumentModulators';
import {
  MACRO_PREFIX, macroParameter, type ModulationRoute, type ModulationSource, type ModulatorShape, type ModulatorSource,
} from '@typedefs/instrument/modulators';
import type { WobbleLFOSync } from '@typedefs/instrument/tonejs';
import { WOBBLE_SYNC_STEPS } from '@/lib/automation/laneSteps';
import { KnobModulation } from './KnobModulation';
import { shownKey, useModulationAssign } from './modulationAssign';

const FIELD_CLASS = 'h-6 bg-dark-bgTertiary text-text-primary text-[11px] border border-dark-borderLight rounded';
const SHAPES: Array<{ value: ModulatorShape; label: string }> = [
  { value: 'sine', label: 'Sine' }, { value: 'triangle', label: 'Triangle' }, { value: 'saw', label: 'Saw' },
  { value: 'square', label: 'Square' }, { value: 'sampleHold', label: 'Sample and Hold' },
];
const SPEEDS = WOBBLE_SYNC_STEPS.map((step) => ({ value: step, label: step === 'free' ? 'Free (Rate knob)' : `${step} note` }));
const KINDS: Array<{ kind: ModulatorSource['kind']; label: string }> = [
  { kind: 'lfo', label: 'Add LFO' }, { kind: 'envelope', label: 'Add Envelope' }, { kind: 'steps', label: 'Add Step Sequencer' },
];
const GESTURE_PAUSE_MS = 600;

/**
 * One undo step per turn of a knob. Knob reports no start or end of a drag, so a turn is: from a press inside the
 * element that spreads `press`, or after a pause, until the next one.
 */
function useTurn(): { press: { onPointerDownCapture: () => void }; turn: () => string } {
  const state = useRef({ n: 0, at: 0 });
  return {
    press: { onPointerDownCapture: () => { state.current.n++; } },
    turn: () => {
      const now = performance.now();
      if (now - state.current.at > GESTURE_PAUSE_MS) state.current.n++;
      state.current.at = now;
      return String(state.current.n);
    },
  };
}

/** One connection of a source: the knob it moves, by how much, and the way to take it away. */
const RouteRow: React.FC<{ instrumentId: number; source: ModulationSource; route: ModulationRoute; target: string }> = React.memo(({ instrumentId, source, route, target }) => {
  const { press, turn } = useTurn();
  return (
    <li className="flex items-center gap-2" {...press}>
      <span className="flex-1 min-w-0 truncate text-[11px] text-text-primary">{target}</span>
      <Knob size="xs" tone="highlight" label="Amount" unit="%" bipolar step={1} min={-100} max={100} defaultValue={0} value={Math.round(route.amount * 100)}
        title={`How far ${source.name} moves ${target}. Left of centre pulls it down.`}
        onChange={(v) => setModulationRoute(instrumentId, source.id, route.parameter, v / 100, turn())} />
      <Button variant="icon" size="icon" aria-label={`Remove ${target} from ${source.name}`} title={`${source.name} no longer moves ${target}`}
        onClick={() => removeModulationRoute(instrumentId, source.id, route.parameter)}><X size={14} /></Button>
    </li>
  );
});
RouteRow.displayName = 'RouteRow';

/** The source's own knobs. All of them are always there: Rate stays when the speed follows the song. */
const SourceControls: React.FC<{ instrumentId: number; source: ModulationSource }> = ({ instrumentId, source }) => {
  const { press, turn } = useTurn();
  if (source.kind === 'macro') {
    return (
      <div className="flex flex-col items-center gap-1 w-16" {...press}>
        <Knob size="sm" tone="secondary" label="Value" unit="%" step={1} min={0} max={100} defaultValue={0} value={Math.round(source.value * 100)}
          paramKey={macroParameter(source.id)} onChange={(v) => setMacroValue(instrumentId, source.id, v / 100, turn())} />
        <KnobModulation instrumentId={instrumentId} parameter={macroParameter(source.id)} name={source.name} />
      </div>
    );
  }
  if (source.kind === 'envelope') {
    return (
      <div className="flex items-center gap-2" {...press}>
        <Knob size="sm" tone="secondary" label="Attack" unit=" ms" step={1} min={1} max={2000} value={source.attackMs}
          onChange={(attackMs) => updateModulator(instrumentId, source.id, 'envelope', { attackMs }, `attack:${turn()}`)} />
        <Knob size="sm" tone="secondary" label="Decay" unit=" ms" step={1} min={10} max={5000} value={source.decayMs}
          onChange={(decayMs) => updateModulator(instrumentId, source.id, 'envelope', { decayMs }, `decay:${turn()}`)} />
      </div>
    );
  }
  const speed = (
    <>
      <CustomSelect prefix={source.kind === 'lfo' ? 'Every' : 'Step'} value={source.sync} options={SPEEDS} className={FIELD_CLASS}
        title={source.kind === 'lfo' ? 'Length of one swing, in notes of the song tempo' : 'Length of one step, in notes of the song tempo'}
        onChange={(sync) => updateModulator(instrumentId, source.id, source.kind, { sync: sync as WobbleLFOSync })} />
      <Knob size="sm" tone="secondary" label="Rate" unit=" Hz" logarithmic min={0.05} max={30} value={source.rateHz} formatValue={(v) => v.toFixed(2)}
        title="Speed when the length is Free"
        onChange={(rateHz) => updateModulator(instrumentId, source.id, source.kind, { rateHz }, `rate:${turn()}`)} />
    </>
  );
  if (source.kind === 'lfo') {
    return (
      <div className="flex flex-wrap items-center gap-2" {...press}>
        <CustomSelect prefix="Shape" value={source.shape} options={SHAPES} className={FIELD_CLASS} title="Shape of the swing"
          onChange={(shape) => updateModulator(instrumentId, source.id, 'lfo', { shape: shape as ModulatorShape })} />
        {speed}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2" {...press}>
      <div className="flex flex-wrap items-center gap-2">{speed}</div>
      <div className="flex flex-wrap gap-1">
        {source.steps.map((level, i) => (
          <Knob key={i} size="xs" tone="secondary" label={`${i + 1}`} hideValue step={1} min={0} max={100} value={Math.round(level * 100)} title={`Level of step ${i + 1}`}
            onChange={(v) => updateModulator(instrumentId, source.id, 'steps', { steps: source.steps.map((old, j) => (j === i ? v / 100 : old)) }, `step${i}:${turn()}`)} />
        ))}
      </div>
    </div>
  );
};

interface SourceCardProps {
  instrumentId: number;
  source: ModulationSource;
  routes: ModulationRoute[];
  assigning: boolean;
  targetName: (parameter: string) => string;
}

const SourceCard: React.FC<SourceCardProps> = ({ instrumentId, source, routes, assigning, targetName }) => {
  const assign = useModulationAssign((s) => s.assign);
  const stopAssigning = useModulationAssign((s) => s.stopAssigning);
  return (
    <div data-source={source.id} className={`max-w-full p-2 flex gap-2 rounded border bg-dark-bgSecondary ${source.kind === 'macro' ? 'flex-1 min-w-[220px]' : `${source.kind === 'steps' ? 'w-[468px]' : 'w-[360px]'} flex-col`} ${assigning ? 'border-accent-primary' : 'border-dark-border'}`}>
      {/* A macro's one knob stands beside its name and connections: the panel must stay low. */}
      {source.kind === 'macro' && <SourceControls instrumentId={instrumentId} source={source} />}
      <div className="flex-1 min-w-0 flex flex-col gap-2">
      <div className="flex items-center gap-1">
        {/* The name is the key: a rename takes effect when the field is left, as one undo step. */}
        <input key={source.name} defaultValue={source.name} aria-label={`Name of ${source.name}`} maxLength={24}
          className={`flex-1 min-w-0 px-1 ${FIELD_CLASS} focus:outline-none focus:ring-1 focus:ring-accent-primary`}
          onBlur={(e) => { const name = e.target.value.trim(); if (name && name !== source.name) renameModulationSource(instrumentId, source.id, name); else e.target.value = source.name; }}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); e.stopPropagation(); }} />
        {/* A button says what a press does. While this source waits for its knob that is a state, so it is text; the one way to stop is in the bar above. */}
        {assigning
          ? <span className="px-1 text-[11px] text-accent-primary">Waiting for a knob</span>
          : <Button size="sm" className="font-normal" title={`Choose a knob for ${source.name} to move`} onClick={() => assign(instrumentId, source.id)}>Assign</Button>}
        {source.kind !== 'macro' && (
          <Button variant="icon" size="icon" aria-label={`Remove ${source.name}`} title={`Remove ${source.name} and its connections`}
            onClick={() => { if (assigning) stopAssigning(); removeModulator(instrumentId, source.id); }}><X size={14} /></Button>
        )}
      </div>
      {source.kind !== 'macro' && <SourceControls instrumentId={instrumentId} source={source} />}
      <ul className="flex flex-col gap-1 border-t border-dark-border pt-1.5">
        {routes.length === 0 && (
          <li className="text-[11px] text-text-muted">{assigning ? 'Moves no knob yet.' : 'Moves no knob yet. Press Assign, then click a knob.'}</li>
        )}
        {routes.map((route) => <RouteRow key={route.parameter} instrumentId={instrumentId} source={source} route={route} target={targetName(route.parameter)} />)}
      </ul>
      </div>
    </div>
  );
};

export interface ModulationPanelProps {
  instrumentId: number;
  /** Phone: the panel is a tab of its own, always unfolded and without its own heading (the tab has the name). */
  fixedOpen?: boolean;
}

export const ModulationPanel: React.FC<ModulationPanelProps> = ({ instrumentId, fixedOpen = false }) => {
  const instrument = useInstrumentStore((s) => s.instruments.find((i) => i.id === instrumentId));
  const { sources, routes } = useInstrumentModulators(instrumentId);
  const assigningId = useModulationAssign((s) => (s.assigning?.instrumentId === instrumentId ? s.assigning.sourceId : null));
  const shown = useModulationAssign((s) => s.shown);
  const stopAssigning = useModulationAssign((s) => s.stopAssigning);
  const assign = useModulationAssign((s) => s.assign);
  const storedOpen = useUIStore((s) => s.modulationPanelOpen);
  const open = fixedOpen || storedOpen;
  const setOpen = useUIStore((s) => s.setModulationPanelOpen);
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    // The editor also opens in a window of its own; the keys arrive there.
    const view = section.current?.ownerDocument.defaultView;
    if (assigningId === null || !view) return undefined;
    // On the window, before the dialog around the editor: Escape ends the assignment and leaves the dialog open.
    const cancel = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      stopAssigning();
    };
    view.addEventListener('keydown', cancel, { capture: true });
    return () => view.removeEventListener('keydown', cancel, { capture: true });
  }, [assigningId, stopAssigning]);
  // An editor that closes takes its question with it: nobody could cancel it any more.
  useEffect(() => () => {
    if (useModulationAssign.getState().assigning?.instrumentId === instrumentId) stopAssigning();
  }, [instrumentId, stopAssigning]);
  if (!instrument) return null;

  const targets = modulationTargets(instrument);
  const assigning = sources.find((s) => s.id === assigningId);
  const targetName = (parameter: string): string => (parameter.startsWith(MACRO_PREFIX)
    ? sources.find((s) => s.id === parameter.slice(MACRO_PREFIX.length))?.name
    : targets.find((t) => t.parameter === parameter)?.name) ?? parameter;
  // Knobs of another tab, or of an editor that does not name its knobs: they get an Add button here, never in both places.
  const isOnPage = (t: { parameter: string }): boolean => shownKey(instrumentId, t.parameter) in shown;
  const offScreen = assigning ? targets.filter((t) => !isOnPage(t)) : [];
  const marked = targets.some((t) => isOnPage(t) && !routes.some((r) => r.sourceId === assigningId && r.parameter === t.parameter));
  // On a phone (fixedOpen) this panel is a tab: the marked knobs are on the editor's other tabs.
  const nextStep = marked && fixedOpen ? `Now go to the sound tabs and tap a marked knob${offScreen.length ? ', or press Add in the list below' : ''}.`
    : marked ? (offScreen.length ? 'Now click a marked knob, or press Add in the list below.' : 'Now click a marked knob.')
    : offScreen.length ? 'Now press Add in the list below.' : 'No other knob on this page can be connected.';

  return (
    <section ref={section} aria-label="Macros and modulators" className="p-2 flex flex-col gap-2 rounded border border-dark-border bg-dark-bg">
      <div className="sticky top-0 z-10 bg-dark-bg flex flex-wrap items-center gap-2">
        {!fixedOpen && <h3>
          <Button size="sm" variant="ghost" className="font-normal" aria-expanded={open} icon={open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            title={open ? 'Fold macros and modulators' : 'Unfold macros and modulators'}
            onClick={() => { if (open && assigningId !== null) stopAssigning(); setOpen(!open); }}>Macros and modulators</Button>
        </h3>}
        {/* Folded, a knob that moves by itself still has its reason on the page. */}
        {!open && routes.length > 0 && <span className="text-[11px] text-text-secondary">{`${routes.length} ${routes.length === 1 ? 'knob' : 'knobs'} connected`}</span>}
        {/* Wide enough to stand on a line of its own in a narrow editor, never squeezed beside the buttons. */}
        {open && !assigning && (
          <span className="flex-1 basis-72 min-w-0 text-[11px] leading-normal text-text-secondary" role="status">
            {targets.length ? `A macro or modulator turns knobs for you. Press Assign on one, then ${fixedOpen ? 'tap the knob on the sound tabs' : 'click the knob it should move'}.`
              : 'This instrument has no knob that a macro or modulator can move yet.'}
          </span>
        )}
        {/* Folded too (owner 2026-12-26: "where is the add lfo button?"): the one line the folded panel takes holds them. */}
        <span className="ml-auto flex flex-wrap gap-2">
          {KINDS.map(({ kind, label }) => (
            // A new modulator moves nothing until it has a knob: it unfolds the panel and asks for one at once.
            <Button key={kind} size="sm" className="font-normal" title={`${label}, then click the knob it should move`}
              onClick={() => { const id = addModulator(instrumentId, kind); if (id) { setOpen(true); assign(instrumentId, id); } }}>{label}</Button>
          ))}
        </span>
        {/* The next step while assigning is the one sentence that must not be missed: a filled band across the whole panel, with the one way to stop in it. */}
        {open && assigning && (
          <div className="basis-full flex flex-wrap items-center gap-2 px-2 py-1 rounded bg-accent-primary text-text-inverse">
            <span className="flex-1 min-w-0 text-xs leading-normal" role="status">
              {marked || offScreen.length ? `${nextStep} ${assigning.name} will move it.` : nextStep}
            </span>
            <Button size="sm" className="font-normal" title="Stop without connecting a knob (Escape)" onClick={stopAssigning}>Stop assigning</Button>
          </div>
        )}
      </div>
      {open && offScreen.length > 0 && (
        <div className="flex flex-col gap-1">
          <div className="text-[10px] text-text-secondary">{`More knobs ${assigning?.name} can move`}</div>
          {/* A big synth lists a hundred knobs: the list scrolls in itself, so the cards and the editor stay in reach. */}
          <ul data-more-knobs className="flex flex-wrap gap-2 max-h-48 overflow-y-auto scrollbar-always">
            {offScreen.map((t) => (
              <li key={t.parameter} className="w-[128px] flex flex-col justify-between gap-1">
                {/* The whole name, on as many lines as it needs: cut short, "Pitch Envelope Time 1" to "4" read the same. */}
                <span className="text-[10px] leading-tight break-words text-text-primary">{t.name}</span>
                <KnobModulation listed instrumentId={instrumentId} parameter={t.parameter} name={t.name} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {/* Macros in one row, modulators in the next: a tall modulator must not stretch the low macro cards. */}
      {open && [sources.filter((s) => s.kind === 'macro'), sources.filter((s) => s.kind !== 'macro')].map((row, i) => row.length > 0 && (
        <div key={i} className="flex flex-wrap gap-2">
          {row.map((source) => (
            <SourceCard key={source.id} instrumentId={instrumentId} source={source} assigning={source.id === assigningId}
              routes={routes.filter((r) => r.sourceId === source.id)} targetName={targetName} />
          ))}
        </div>
      ))}
    </section>
  );
};
