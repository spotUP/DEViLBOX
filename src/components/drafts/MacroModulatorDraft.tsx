/**
 * Draft: macro knobs and modulators (plan: thoughts/shared/plans/2026-12-23-macros-modulators.md).
 * Four macro knobs, an LFO, an envelope and a step sequencer, each assignable to any knob of Wobble Bass.
 * Two layouts of the same thing: assign from the source (A) or from the knob (B). Fake clock, no sound.
 */
import React, { useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { TabStrip } from '@components/ui/TabStrip';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { DraftNotes, DraftSection, SELECT_CLASS, useDemoTick } from './draftParts';
import {
  DIVISION_OPTIONS, DRAFT_PARAMS, DRAFT_SOURCES, INITIAL_ASSIGNMENTS, INITIAL_SETTINGS, SHAPE_OPTIONS,
  fromNorm, modulation, showValue, sourceFloor, sourceOutput,
  type Assignment, type DraftParam, type DraftSource, type SourceSettings,
} from './macroModulatorDraftState';

type Layout = 'source' | 'knob';
type Size = 'desktop' | 'phone';

const LAYOUTS: Record<Layout, { tab: string; title: string; tradeOff: string }> = {
  source: { tab: 'A. From the source', title: 'A. Pick a source, then press Add under each knob', tradeOff: 'One press per knob, so a macro gets its four or five knobs fast. You must pick the source first.' },
  knob: { tab: 'B. From the knob', title: 'B. Open a knob, then add sources to it', tradeOff: 'You start at the knob you want to move. Two presses per assignment, and one more panel on screen.' },
};
const SIZES: { id: Size; label: string; width: number }[] = [{ id: 'desktop', label: 'Desktop', width: 940 }, { id: 'phone', label: 'Phone', width: 390 }];
const TICK_MS = 50;
const signed = (amount: number) => `${amount > 0 ? '+' : ''}${Math.round(amount)}%`;
const paramLabel = (id: string) => DRAFT_PARAMS.find((p) => p.id === id)?.label ?? id;
const sourceName = (id: string) => DRAFT_SOURCES.find((s) => s.id === id)?.name ?? id;

/** A track the width of the knob's travel: the band is how far the sources can take it, the line is where it is now. */
const TravelBar: React.FC<{ low: number; high: number; now: number; active: boolean; label: string }> = ({ low, high, now, active, label }) => (
  <div role="img" aria-label={label} className="relative w-full h-2 rounded-sm bg-dark-bgTertiary border border-dark-borderLight overflow-hidden">
    {active && <div className="absolute inset-y-0 bg-accent-primary/40" style={{ left: `${low * 100}%`, width: `${(high - low) * 100}%` }} />}
    {active && <div className="absolute inset-y-0 w-0.5 bg-accent-highlight" style={{ left: `calc(${now * 100}% - 1px)` }} />}
  </div>
);

interface ParamKnobProps {
  param: DraftParam;
  value: number;
  onChange: (v: number) => void;
  assignments: Assignment[];
  settings: SourceSettings;
  seconds: number;
  children: React.ReactNode;
}

/** A Wobble Bass knob. The knob stays where the hand left it; the bar and the number under it show the modulation. */
const ParamKnob: React.FC<ParamKnobProps> = ({ param, value, onChange, assignments, settings, seconds, children }) => {
  const mine = assignments.filter((a) => a.param === param.id);
  const { now, low, high } = modulation(param, value, assignments, settings, seconds);
  return (
    <div className="w-[104px] p-1.5 flex flex-col items-center gap-1 rounded border border-dark-border bg-dark-bgSecondary">
      <Knob size="md" tone="primary" label={param.label} min={param.min} max={param.max} logarithmic={param.log} value={value} onChange={onChange} formatValue={(v) => showValue(param, v)} />
      <TravelBar low={low} high={high} now={now} active={mine.length > 0} label={mine.length ? `${param.label} is modulated` : `${param.label} is not modulated`} />
      <div className="h-4 font-mono text-[10px] text-text-primary">{mine.length ? showValue(param, fromNorm(param, now)) : ''}</div>
      <ul className="w-full min-h-[30px] text-[10px] text-text-secondary">
        {mine.length === 0 && <li>Not modulated</li>}
        {mine.map((a) => <li key={a.source} className="flex justify-between gap-1"><span className="truncate">{sourceName(a.source)}</span><span className="font-mono">{signed(a.amount)}</span></li>)}
      </ul>
      {children}
    </div>
  );
};

/** One assignment: what it is, how much, and the way to remove it. */
const AssignmentRow: React.FC<{ label: string; amount: number; onAmount: (v: number) => void; onRemove: () => void }> = ({ label, amount, onAmount, onRemove }) => (
  <li className="flex items-center gap-2">
    <span className="flex-1 min-w-0 truncate text-[11px] text-text-primary">{label}</span>
    <Knob size="xs" tone="highlight" label="Amount" unit="%" bipolar step={1} min={-100} max={100} defaultValue={0} value={amount} onChange={onAmount} />
    <Button variant="icon" size="icon" aria-label={`Remove ${label}`} title={`Remove ${label}`} onClick={onRemove}><X size={14} /></Button>
  </li>
);

/** The source's own controls. Every knob is always there: Rate stays when Tempo sync is on. */
const SourceControls: React.FC<{ source: DraftSource; settings: SourceSettings; change: (edit: Partial<SourceSettings>) => void }> = ({ source, settings: s, change }) => {
  const [learned, setLearned] = useState(false);
  if (source.kind === 'macro') {
    return (
      <div className="flex items-center gap-2">
        <Knob size="sm" tone="secondary" label="Value" unit="%" step={1} min={0} max={100} value={s.macros[source.id]} onChange={(v) => change({ macros: { ...s.macros, [source.id]: v } })} />
        <Button size="sm" className="font-normal" aria-pressed={learned} title="Turn a knob on your MIDI controller to bind it" onClick={() => setLearned(!learned)}>{learned ? 'MIDI knob 21' : 'Learn MIDI'}</Button>
      </div>
    );
  }
  if (source.kind === 'lfo') {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <CustomSelect prefix="Shape" value={s.shape} onChange={(shape) => change({ shape })} options={SHAPE_OPTIONS} title="Shape of the swing" className={SELECT_CLASS} />
        <Toggle label="Tempo sync" size="sm" value={s.sync} onChange={(sync) => change({ sync })} />
        <CustomSelect prefix="Every" value={s.division} onChange={(division) => change({ division })} options={DIVISION_OPTIONS} title="Length of one swing with Tempo sync on" className={SELECT_CLASS} />
        <Knob size="xs" tone="secondary" label="Rate" unit=" Hz" logarithmic min={0.05} max={20} value={s.rate} onChange={(rate) => change({ rate })} formatValue={(v) => v.toFixed(2)} title="Speed with Tempo sync off" />
      </div>
    );
  }
  if (source.kind === 'envelope') {
    return (
      <div className="flex items-center gap-2">
        <Knob size="xs" tone="secondary" label="Attack" unit=" ms" step={1} min={1} max={250} value={s.attack} onChange={(attack) => change({ attack })} />
        <Knob size="xs" tone="secondary" label="Decay" unit=" ms" step={1} min={10} max={500} value={s.decay} onChange={(decay) => change({ decay })} />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <CustomSelect prefix="Step" value={s.stepDivision} onChange={(stepDivision) => change({ stepDivision })} options={DIVISION_OPTIONS} title="Length of one step" className={SELECT_CLASS} />
      <div className="flex flex-wrap gap-1">
        {s.steps.map((level, i) => (
          <Knob key={i} size="xs" tone="secondary" label={`${i + 1}`} hideValue step={1} min={0} max={100} value={level}
            onChange={(v) => change({ steps: s.steps.map((old, j) => (j === i ? v : old)) })} />
        ))}
      </div>
    </div>
  );
};

const MacroModulatorDraft: React.FC = () => {
  const [layout, setLayout] = useState<Layout>('source');
  const [sizeId, setSizeId] = useState<Size>('desktop');
  const [running, setRunning] = useState(true);
  const [values, setValues] = useState<Record<string, number>>(() => Object.fromEntries(DRAFT_PARAMS.map((p) => [p.id, p.initial])));
  const [settings, setSettings] = useState(INITIAL_SETTINGS);
  const [assignments, setAssignments] = useState(INITIAL_ASSIGNMENTS);
  const [sourceId, setSourceId] = useState('macro1');
  const [paramId, setParamId] = useState('cutoff');
  const seconds = (useDemoTick(running, TICK_MS) * TICK_MS) / 1000;

  const change = (edit: Partial<SourceSettings>) => setSettings((s) => ({ ...s, ...edit }));
  const has = (source: string, param: string) => assignments.some((a) => a.source === source && a.param === param);
  const add = (source: string, param: string) => { if (!has(source, param)) setAssignments((list) => [...list, { source, param, amount: 50 }]); };
  const remove = (a: Assignment) => setAssignments((list) => list.filter((x) => x !== a));
  const setAmount = (a: Assignment, amount: number) => setAssignments((list) => list.map((x) => (x === a ? { ...x, amount } : x)));

  const bySource = layout === 'source';
  const size = SIZES.find((s) => s.id === sizeId) ?? SIZES[0];
  const openParam = DRAFT_PARAMS.find((p) => p.id === paramId) ?? DRAFT_PARAMS[0];
  const free = DRAFT_SOURCES.filter((s) => !has(s.id, openParam.id));

  const knobs = (
    <div className="flex flex-wrap gap-2">
      {DRAFT_PARAMS.map((p) => (
        <ParamKnob key={p.id} param={p} value={values[p.id]} onChange={(v) => setValues((all) => ({ ...all, [p.id]: v }))} assignments={assignments} settings={settings} seconds={seconds}>
          {bySource ? (
            <Button size="sm" fullWidth className="font-normal" disabled={has(sourceId, p.id)} title={`Let ${sourceName(sourceId)} move ${p.label}`} onClick={() => add(sourceId, p.id)}>
              {has(sourceId, p.id) ? 'Added' : 'Add'}
            </Button>
          ) : (
            <Button size="sm" fullWidth className="font-normal" variant={p.id === paramId ? 'primary' : 'default'} aria-pressed={p.id === paramId} onClick={() => setParamId(p.id)}>Sources</Button>
          )}
        </ParamKnob>
      ))}
    </div>
  );

  const sources = (
    <div className="flex flex-wrap gap-2">
      {DRAFT_SOURCES.map((source) => {
        const mine = assignments.filter((a) => a.source === source.id);
        const out = sourceOutput(source, settings, seconds);
        const floor = sourceFloor(source.kind);
        return (
          <div key={source.id} className={`w-[296px] max-w-full p-2 flex flex-col gap-2 rounded border bg-dark-bgSecondary ${bySource && source.id === sourceId ? 'border-accent-primary' : 'border-dark-border'}`}>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-medium text-text-primary">{source.name}</span>
              <span className="flex-1 min-w-0 text-[10px] text-text-secondary">{source.about}</span>
              {bySource && (
                <Button size="sm" className="font-normal" variant={source.id === sourceId ? 'primary' : 'default'} aria-pressed={source.id === sourceId} onClick={() => setSourceId(source.id)}>
                  {source.id === sourceId ? 'Assigning' : 'Assign'}
                </Button>
              )}
            </div>
            <TravelBar low={0} high={1} now={(out - floor) / (1 - floor)} active label={`Output of ${source.name}`} />
            <SourceControls source={source} settings={settings} change={change} />
            {bySource && (
              <ul className="flex flex-col gap-1 border-t border-dark-border pt-1.5">
                {mine.length === 0 && <li className="text-[11px] text-text-muted">Moves no knob yet.</li>}
                {mine.map((a) => <AssignmentRow key={a.param} label={paramLabel(a.param)} amount={a.amount} onAmount={(v) => setAmount(a, v)} onRemove={() => remove(a)} />)}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <TabStrip tabs={(Object.keys(LAYOUTS) as Layout[]).map((id) => ({ id, label: LAYOUTS[id].tab }))} active={layout} onChange={setLayout} ariaLabel="Layout" />
        <TabStrip tabs={SIZES.map(({ id, label }) => ({ id, label }))} active={sizeId} onChange={setSizeId} ariaLabel="Width" />
        <Toggle label="Demo clock" size="sm" value={running} onChange={setRunning} />
      </div>
      <p className="text-[11px] text-text-secondary">
        Try it: turn Macro 1 and watch Wobble Rate and Distortion. Turn an Amount knob left of centre to make a source pull a knob down.
        The band under a knob is how far its sources can take it, the line is where it is now, and the number is the value that plays.
        The demo clock runs at 120 beats per minute with a note on every beat.
      </p>
      <DraftSection title={LAYOUTS[layout].title} tradeOff={LAYOUTS[layout].tradeOff} recommended={bySource}>
        <div data-layout={layout} className="max-w-full p-2 flex flex-col gap-3 rounded border border-dark-border bg-dark-bg" style={{ width: size.width }}>
          <div className="text-[11px] font-medium text-text-primary">Wobble Bass</div>
          {bySource && <div className="text-[11px] text-text-secondary">Assigning {sourceName(sourceId)}. Press Add under a knob.</div>}
          {knobs}
          {!bySource && (
            <div className="p-2 flex flex-col gap-2 rounded border border-accent-primary bg-dark-bgSecondary">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-medium text-text-primary">Sources of {openParam.label}</span>
                <CustomSelect value="" placeholder={free.length ? 'Add a source' : 'Every source is added'} disabled={free.length === 0} onChange={(id) => add(id, openParam.id)}
                  options={free.map((s) => ({ value: s.id, label: s.name }))} title={`Add a source to ${openParam.label}`} className={`${SELECT_CLASS} min-w-[160px]`} />
              </div>
              <ul className="flex flex-col gap-1">
                {assignments.every((a) => a.param !== openParam.id) && <li className="text-[11px] text-text-muted">Nothing moves this knob yet.</li>}
                {assignments.filter((a) => a.param === openParam.id).map((a) => (
                  <AssignmentRow key={a.source} label={sourceName(a.source)} amount={a.amount} onAmount={(v) => setAmount(a, v)} onRemove={() => remove(a)} />
                ))}
              </ul>
            </div>
          )}
          <div className="text-[11px] font-medium text-text-primary">Macro knobs and modulators</div>
          {sources}
        </div>
      </DraftSection>
      <DraftNotes
        exists={[
          'Turning a knob while recording writes a lane on every channel that plays the instrument.',
          'Lanes already drive Wobble Rate, Wobble Depth, Cutoff, Resonance and Distortion of Wobble Bass.',
          'Lanes have Replace, Add and Multiply. A modulator is an Add that makes its own values.',
          'MIDI learn binds a controller knob to one parameter. A macro would be one more thing to bind.',
          'The X/Y effect pad already moves several values from one hand movement, with a range for each.',
        ]}
        questions={[
          'A or B for assigning?',
          'Knob stays at your value with the bar under it, as drawn, or does the knob itself turn with the modulation?',
          'One Amount per assignment, as drawn, or a From and a To value for each?',
          'Macros and modulators per instrument, or one set for the whole song?',
          'How many macros: four, eight, or as many as you add?',
          'Modulators run only while the song plays, or also when you play notes by hand?',
        ]}
      />
    </>
  );
};

export default MacroModulatorDraft;
