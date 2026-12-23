/**
 * Hardware panels redrawn for a phone: the DB303 and one Eurorack module (Elements), both in the silver 303 casing.
 * Both are built from the control lists in mockInventories.ts, so a control cannot be left out by accident.
 * Mock code: demo state only.
 */
import React, { createContext, useContext, useState } from 'react';
import { Waves, Zap } from 'lucide-react';
import { TabStrip } from '@components/ui/TabStrip';
import { DemoKnob, noise } from '@components/drafts/draftParts';
import type { ColourCategory } from '@stores/instrumentCategoryColors';
import { HardwareLight, LightPicker, useMockLight, type MockLight } from './hardwareLight';
import { DB303_SILVER, Db303Knob, Db303Selector, Db303SilverDefs, Db303Switch } from './Db303SilverLook';
import { FrameSize, LabeledSelect, TopBar, TouchButton, TouchToggle, Waveform, useForm, type Form } from './mockParts';
import {
  DB303_CONTROLS, ELEMENTS_BUTTONS, ELEMENTS_EXCITER, ELEMENTS_JACKS, ELEMENTS_LEDS, ELEMENTS_MODELS, ELEMENTS_RESONATOR, ELEMENTS_SETTINGS,
  db303Section, type Db303Control, type Db303Section, type ElementsColumn,
} from './mockInventories';
import { BRAIDS_MODULE, LACE_MODULE, PLAITS_MODULE, RINGS_MODULE, type ModuleControl, type ModuleFaceplate } from './moduleInventories';

/* ------------------------------------------------------------------ DB303 */

/** The five tabs of the real panel, in its order and with its tab colours. */
const DB303_TABS: ReadonlyArray<{ id: Db303Section; label: string; bar: string }> = [
  { id: 'oscillator', label: 'Oscillator', bar: 'bg-accent-highlight' },
  { id: 'mojo', label: 'Mojo', bar: 'bg-accent-warning' },
  { id: 'lfo', label: 'Low Frequency Oscillator', bar: 'bg-accent-secondary' },
  { id: 'devilFish', label: 'Devil Fish', bar: 'bg-accent-error' },
  { id: 'effects', label: 'Effects', bar: 'bg-accent-success' },
];

const NO_STYLE: React.CSSProperties = {};
type Db303Look = 'silver' | 'theme' | 'night';

/** True inside the silver panel: knobs and switches are then drawn as hardware parts (Db303SilverLook.tsx). */
const Db303Silver = createContext(false);

/** Night is offered only on a page opened with `&look=night`, so the plain silver page stays as approved. */
/** Solid fills only on the dark header: the chosen look is the solid accent, the other a borderless opaque fill. */
const Db303LookSwitch: React.FC<{ look: Db303Look; night: boolean; onChange: (look: Db303Look) => void }> = ({ look, night, onChange }) => (
  <div role="group" aria-label="Panel look" className="shrink-0 flex gap-1">
    <TouchButton latched={look === 'silver'} onClick={() => onChange('silver')} className="!border-transparent">Silver</TouchButton>
    <TouchButton latched={look === 'theme'} onClick={() => onChange('theme')} className="!border-transparent">Theme</TouchButton>
    {night && <TouchButton latched={look === 'night'} onClick={() => onChange('night')} className="!border-transparent">Night</TouchButton>}
  </div>
);

/** One control of the inventory, drawn by its kind. A drop-down takes two grid columns, a button row takes the whole line. */
const Db303ControlView: React.FC<{ control: Db303Control; size?: 'md' | 'lg' }> = ({ control, size = 'md' }) => {
  const seed = DB303_CONTROLS.indexOf(control);
  const [on, setOn] = useState(seed % 2 === 0);
  const [pick, setPick] = useState(control.options?.[0] ?? '');
  const silver = useContext(Db303Silver);
  if (control.kind === 'knob' && silver) return <Db303Knob initial={noise(seed * 7 + 3)} label={control.label} size={size} />;
  if (control.kind === 'knob') return <DemoKnob initial={noise(seed * 7 + 3)} min={0} max={1} label={control.label} size={size} />;
  if (control.kind === 'toggle') {
    return (
      <div className="db303-cell flex flex-col items-center gap-1">
        {silver ? <Db303Switch label={control.label} value={on} onChange={setOn} /> : <TouchToggle label={control.label} value={on} onChange={setOn} />}
        <span className="text-[10px] text-text-secondary text-center leading-tight">{control.label}</span>
      </div>
    );
  }
  // Silver: every fixed choice is a rotary selector; a long name takes a third column for its printed legend.
  if (silver) return <Db303Selector label={control.label} options={control.options ?? []} className={(control.options ?? []).some((o) => o.length > 12) ? 'col-span-3' : 'col-span-2'} />;
  if (control.kind === 'select') return <LabeledSelect label={control.label} options={control.options ?? []} className="col-span-2 w-full px-1" />;
  return (
    <div className="col-span-full w-full px-1 flex flex-col gap-1">
      <span className="text-[10px] text-text-secondary">{control.label}</span>
      <div className={(control.options ?? []).length > 5 ? 'grid grid-cols-3 gap-1' : 'flex gap-1'}>
        {(control.options ?? []).map((o) => <TouchButton key={o} selected={pick === o} onClick={() => setPick(o)} className="flex-1">{o}</TouchButton>)}
      </div>
    </div>
  );
};

/**
 * Every cell lays its three parts (label above, control, text below) on three row tracks shared by the whole grid
 * row, so a label that wraps grows away from the control and never moves it. Knobs and selectors sit in the middle
 * of the control track and a switch fills it, so all control tops of one row are level. The row gap is a cell
 * margin, because a gap would also open between the three parts. Every cell of a look has the same inner gap:
 * a cell with its own gap would sit half the difference lower than its neighbours. Both looks: the theme look reaches the parts of
 * the shared Knob by their class names, the Knob itself is unchanged.
 */
const DB303_ROWS_CSS = `
.db303-rows{row-gap:0;margin-top:-12px}
.db303-rows>*{margin-top:12px;grid-row:span 3}
.db303-rows>:is(.db303-cell,.knob-container){display:grid;grid-template-rows:subgrid;justify-items:center;row-gap:4px}
.db303s .db303-rows>.db303-cell{row-gap:0}
.db303-rows>:is(.db303-cell,.knob-container)>.knob-label{align-self:end}
.db303-rows>:is(.db303-cell,.knob-container)>:is(svg,.knob-body,.db303-dial){grid-row-start:2;align-self:center}
.db303-rows>.db303-cell>[role=switch]{grid-row-start:2;align-self:stretch}
.db303-rows>:is(.db303-cell,.knob-container)>:is(.knob-value,span:last-child){grid-row-start:3;align-self:start}
`;

const Db303Rows: React.FC<{ cols: string; className?: string; children: React.ReactNode }> = ({ cols, className = '', children }) => (
  // Long full-word labels wrap inside their column instead of running into the next knob.
  <div className={`flow-root ${className}`}>
    <div className={`db303-rows grid ${cols} gap-x-1 justify-items-center items-end [&>*]:!w-full [&>*]:!min-w-0 [&_.knob-label]:whitespace-normal [&_.knob-label]:text-center [&_.knob-label]:leading-tight`}>
      {children}
    </div>
  </div>
);

const Db303Grid: React.FC<{ section: Db303Section; cols: string; size?: 'md' | 'lg'; className?: string }> = ({ section, cols, size, className }) => (
  <Db303Rows cols={cols} className={className}>{db303Section(section).map((c) => <Db303ControlView key={c.id} control={c} size={size} />)}</Db303Rows>
);

const Db303NamePlate: React.FC<{ name?: string; children?: React.ReactNode }> = ({ name = 'DB-303', children = <Zap size={18} /> }) => (
  <div className="db303-plate shrink-0 flex items-center gap-2">
    <span className="w-9 h-9 rounded bg-accent-primary text-text-inverse flex items-center justify-center">{children}</span>
    <span className="text-sm font-medium text-text-primary">{name}</span>
  </div>
);

const Db303HeaderSelects: React.FC = () => (
  <>{db303Section('header').map((c) => <LabeledSelect key={c.id} label={c.label} options={c.options ?? []} className="flex-1" />)}</>
);

/** Section tabs; the open section's colour (if the panel prints one) is a bar under the strip, as on the real panel. */
interface PanelTab { id: string; label: string; bar?: string }
const Db303Tabs: React.FC<{ tabs: readonly PanelTab[]; render: (id: string, cols: string) => React.ReactNode; cols: string; twoRows?: boolean }> = ({ tabs, render, cols, twoRows = false }) => {
  const silver = useContext(Db303Silver);
  const [tab, setTab] = useState(tabs[0].id);
  const active = tabs.find((t) => t.id === tab) ?? tabs[0];
  return (
    <div className="db303-kb flex-1 min-w-0 min-h-0 flex flex-col">
      <div className="shrink-0">
        <TabStrip tabs={tabs.map(({ id, label }) => ({ id, label }))} active={tab} onChange={setTab} ariaLabel="Panel sections" tabHeight={44}
          className={twoRows ? '!grid grid-cols-6 [&>button]:col-span-2 [&>button:nth-child(-n+2)]:col-span-3 [&>button:nth-child(-n+2)]:border-b [&>button]:whitespace-normal [&>button]:leading-tight' : ''} />
      </div>
      {!silver && active.bar && <div className={`shrink-0 h-1 ${active.bar}`} />}
      <div className="db303-scroll flex-1 min-h-0 overflow-y-auto p-2">{render(tab, cols)}</div>
    </div>
  );
};

/** A panel that stands in a room with others: its light colour is fixed and its neighbours' colours spill onto it. */
export interface RoomPanelProps { light?: MockLight; spill?: readonly [left: string | null, right: string | null] }

/**
 * What one instrument puts into the shared 303 casing (db303Layout): the DB303 and Elements differ only here,
 * so every panel in a room has the same case, strip, tabs and section columns.
 */
interface CasingParts {
  title: string;
  /** Name plate and what stands beside it on the top plate. */
  head: React.ReactNode;
  scope: React.ReactNode;
  /** The strip of controls that never leaves the screen. */
  strip: (cols: string, className: string, size?: 'md' | 'lg') => React.ReactNode;
  stripCols: { portrait: string; side: string; tablet: string };
  tabs: readonly PanelTab[];
  twoRows?: boolean;
  /** One tab or section page; `cols` is the grid the DB303 lays its controls on. */
  page: (id: string, cols: string) => React.ReactNode;
}

/** Silver, Theme and (at night) Night: the look state and its switch, the same for every panel in the casing. */
const useCasingLook = (rig: ReturnType<typeof useMockLight>): { night: boolean; drawn: boolean; panelStyle: React.CSSProperties | undefined; lookSwitch: React.ReactNode } => {
  const [look, setLook] = useState<Db303Look>(() => (rig.night ? 'night' : new URLSearchParams(window.location.search).get('look') === 'theme' ? 'theme' : 'silver'));
  const night = look === 'night';
  // Night is the silver drawing under the light rig; the rig's own rules repaint it (hardwareLight.tsx).
  const drawn = look !== 'theme';
  return { night, drawn, panelStyle: night ? NO_STYLE : drawn ? DB303_SILVER : undefined, lookSwitch: <Db303LookSwitch look={look} night={rig.night} onChange={setLook} /> };
};

/** The casing with its light rig: shared by every panel so they read as one family in a room. */
const Db303Casing: React.FC<RoomPanelProps & { rig: ReturnType<typeof useMockLight>; parts: CasingParts }> = ({ light, spill, rig, parts }) => {
  const form = useForm();
  const { night, drawn, panelStyle, lookSwitch } = useCasingLook(rig);
  return (
    <HardwareLight on={night} color={rig.color} spill={spill} className="h-full flex flex-col">
      {night && !light && <LightPicker light={rig.light} colors={rig.colors} onChange={rig.setLight} />}
      <div className="flex-1 min-h-0">
        <Db303Silver.Provider value={drawn}><style>{DB303_ROWS_CSS}</style>{drawn && <Db303SilverDefs />}{db303Layout(form, panelStyle, lookSwitch, parts)}</Db303Silver.Provider>
      </div>
    </HardwareLight>
  );
};

/**
 * DB303 for a phone. The classic TB-303 row (the knobs a player rides) never leaves the screen;
 * the five sections are tabs on a phone and all open at once on a tablet. The real panel has no
 * sequencer: accent and slide are typed per note in the pattern grid, so none is drawn here.
 */
const DB303_PARTS: CasingParts = {
  title: '04 Acid bass',
  head: <><Db303NamePlate /><Db303HeaderSelects /></>,
  scope: <Waveform seed={5} played={1} className="db303-scope h-9" />,
  strip: (cols, className, size) => <Db303Grid section="classic" cols={cols} size={size} className={className} />,
  stripCols: { portrait: 'grid-cols-5', side: 'grid-cols-5', tablet: 'grid-cols-9' },
  tabs: DB303_TABS,
  twoRows: true,
  page: (id, cols) => <Db303Grid section={id as Db303Section} cols={cols} />,
};

export const Db303Mock: React.FC<RoomPanelProps> = ({ light, spill }) => <Db303Casing light={light} spill={spill} rig={useMockLight(light)} parts={DB303_PARTS} />;

const db303Layout = (form: Form, panelStyle: React.CSSProperties | undefined, lookSwitch: React.ReactNode, parts: CasingParts): React.ReactElement => {
  const silver = panelStyle !== undefined;
  const panel = `${silver ? 'db303s ' : ''}bg-dark-bg text-text-primary`;
  const { title, head, scope, strip, stripCols, tabs, twoRows, page } = parts;
  if (form === 'phonePortrait') {
    return (
      <div className="h-full flex flex-col">
        <TopBar title={title}>{lookSwitch}</TopBar>
        <div style={panelStyle} className={`flex-1 min-h-0 flex flex-col ${panel}`}>
          <div className="db303-case flex-1 min-h-0 flex flex-col">
            <div className="db303-top shrink-0">
              <div className={`flex items-end gap-2 ${silver ? '' : 'px-2 pt-2'}`}>{head}</div>
              <div className={silver ? 'pt-2' : 'px-2 pt-2'}>{scope}</div>
            </div>
            {strip(silver ? stripCols.portrait : 'grid-cols-4', 'shrink-0 m-2 p-2 db303-mid rounded bg-dark-bgSecondary border border-dark-border')}
            <Db303Tabs tabs={tabs} render={page} cols="grid-cols-4" twoRows={twoRows} />
          </div>
        </div>
      </div>
    );
  }
  if (form === 'phoneLandscape') {
    return (
      <div style={panelStyle} className={`h-full flex flex-col ${panel}`}>
        <div className="db303-case flex-1 min-h-0 flex flex-col">
          <div className="shrink-0 px-2 py-1 db303-top flex items-end gap-2 bg-dark-bgSecondary border-b border-dark-border pl-[max(8px,env(safe-area-inset-left))]">
            {head}<div className="flex-1 min-w-0">{scope}</div>{lookSwitch}
          </div>
          <div className="flex-1 min-h-0 flex">
            <div className={`shrink-0 ${silver ? 'w-[400px]' : 'w-[300px]'} db303-mid db303-side overflow-y-auto p-2 bg-dark-bgSecondary border-r border-dark-border`}>{strip(silver ? stripCols.side : 'grid-cols-3', '')}</div>
            <Db303Tabs tabs={tabs} render={page} cols="grid-cols-6" />
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="h-full flex flex-col">
      <TopBar title={title}>{lookSwitch}</TopBar>
      <div style={panelStyle} className={`flex-1 min-h-0 flex flex-col ${panel}`}>
      <div className="db303-case flex-1 min-h-0 flex flex-col">
      <div className={`db303-top shrink-0 flex items-end gap-3 ${silver ? '' : 'px-3 pt-3'}`}>{head}<div className="flex-[2] min-w-0">{scope}</div></div>
      {strip(stripCols.tablet, 'shrink-0 m-3 p-3 db303-mid rounded bg-dark-bgSecondary border border-dark-border', 'lg')}
      <div className={`db303-kb flex-1 min-h-0 overflow-y-auto px-3 pb-3 ${silver ? '' : `grid gap-3 content-start items-start auto-rows-max ${form === 'tabletLandscape' ? 'grid-cols-3' : 'grid-cols-2'}`}`}>
        {/* Silver: sections flow down columns, so a short section leaves no hole in the plate. */}
        <div className={silver ? `gap-3 [&>section]:break-inside-avoid [&>section]:mb-3 ${form === 'tabletLandscape' ? 'columns-3' : 'columns-2'}` : 'contents'}>
        {tabs.map((t) => (
          <section key={t.id} aria-label={t.label} className="db303-groove rounded bg-dark-bgSecondary border border-dark-border overflow-hidden">
            {!silver && t.bar && <div className={`h-1 ${t.bar}`} />}
            <h2 className="px-3 pt-2 text-[11px] font-normal text-text-secondary">{t.label}</h2>
            <div className="p-2">{page(t.id, 'grid-cols-4')}</div>
          </section>
        ))}
        </div>
      </div>
      </div>
      </div>
    </div>
  );
};

/* --------------------------------------------------------------- Elements */

const JACK_SOURCES = ['Unpatched', 'Velocity', 'Low Frequency Oscillator', 'Random per Note'];
/** The jacks a playing voice needs are patched from the start. */
const PATCHED = ['Gate', 'Volt per Octave', 'Left Output', 'Right Output'];
const CELL_TEXT = 'text-[10px] text-text-secondary text-center leading-tight';

/** A key with its printed name: a flat 303 key under its lamp in the silver casing, a toggle in the theme look. */
const ElementsKey: React.FC<{ label: string; name?: React.ReactNode; value: boolean; onChange: (value: boolean) => void }> = ({ label, name = label, value, onChange }) => (
  <div className="db303-cell flex flex-col items-center gap-1">
    {useContext(Db303Silver) ? <Db303Switch label={label} value={value} onChange={onChange} /> : <TouchToggle label={label} value={value} onChange={onChange} />}
    <span className={CELL_TEXT}>{name}</span>
  </div>
);

/** A jack as a key: its lamp is lit while a source is patched, a press steps through the sources. */
const ElementsJack: React.FC<{ name: string }> = ({ name }) => {
  const [source, setSource] = useState(PATCHED.includes(name) ? 1 : 0);
  return (
    <ElementsKey label={`${name} Jack: ${JACK_SOURCES[source]}`} value={source > 0} onChange={() => setSource((s) => (s + 1) % JACK_SOURCES.length)}
      name={<>{name}{source > 0 && <span className="block">{JACK_SOURCES[source]}</span>}</>} />
  );
};

const ElementsKnob: React.FC<{ label: string; seed: number; size?: 'md' | 'lg' }> = ({ label, seed, size = 'md' }) => (
  useContext(Db303Silver) ? <Db303Knob label={label} initial={noise(seed * 7 + 3)} size={size} /> : <DemoKnob initial={noise(seed * 7 + 3)} min={0} max={1} label={label} size={size} />
);

const ElementsModel: React.FC<{ cols: string }> = ({ cols }) => (
  useContext(Db303Silver)
    ? <Db303Selector label={ELEMENTS_BUTTONS[1]} options={ELEMENTS_MODELS} className={cols === 'grid-cols-3' ? 'col-span-2' : 'col-span-3'} />
    : <LabeledSelect label={ELEMENTS_BUTTONS[1]} options={ELEMENTS_MODELS} className="col-span-2 w-full px-1" />
);

/**
 * One section of knob columns. The knobs without CV stand on a first row; under it each knob with CV has its
 * attenuverter and its CV jack straight below, so a column of the grid is a column of the module.
 */
const ElementsColumns: React.FC<{ columns: ElementsColumn[]; seed: number }> = ({ columns, seed }) => {
  const plain = columns.filter((c) => !c.cv);
  const cv = columns.filter((c) => c.cv);
  return (
    <>
      <Db303Rows cols="grid-cols-5">{plain.map((c, i) => <ElementsKnob key={c.knob} label={c.knob} seed={seed + i} />)}</Db303Rows>
      <Db303Rows cols="grid-cols-5" className="mt-3">
        {cv.map((c, i) => <ElementsKnob key={c.knob} label={c.knob} seed={seed + 10 + i} />)}
        {cv.map((c, i) => <ElementsKnob key={`${c.knob} Amount`} label={`${c.knob} Amount`} seed={seed + 20 + i} />)}
        {cv.map((c) => <ElementsJack key={c.knob} name={`${c.knob} CV`} />)}
      </Db303Rows>
    </>
  );
};

/** The buttons, the model selector and the settings knobs: the strip of Elements that never leaves the screen. */
const ElementsStrip: React.FC<{ cols: string; className: string; size?: 'md' | 'lg'; gate: boolean; setGate: (on: boolean) => void }> = ({ cols, className, size, gate, setGate }) => {
  const [ominous, setOminous] = useState(false);
  return (
    <Db303Rows cols={cols} className={className}>
      <ElementsKey label={ELEMENTS_BUTTONS[0]} value={gate} onChange={setGate} />
      <ElementsModel cols={cols} />
      <ElementsKey label={ELEMENTS_BUTTONS[2]} value={ominous} onChange={setOminous} />
      {ELEMENTS_SETTINGS.map((s, i) => <ElementsKnob key={s} label={s} seed={80 + i} size={size} />)}
    </Db303Rows>
  );
};

const ELEMENTS_PAGES: Record<string, React.ReactNode> = {
  exciter: <ElementsColumns columns={ELEMENTS_EXCITER} seed={1} />,
  resonator: <ElementsColumns columns={ELEMENTS_RESONATOR} seed={40} />,
  patch: <Db303Rows cols="grid-cols-4">{ELEMENTS_JACKS.map((j) => <ElementsJack key={j} name={j} />)}</Db303Rows>,
};

/**
 * One Eurorack module for a phone: Elements (50 controls and 3 lights), in the same 303 casing as the DB303
 * (db303Layout) so panels side by side read as one family. The lights stand on the top plate, the buttons and
 * settings never leave the screen, and the printed sections of the module are tabs on a phone and all open on a tablet.
 */
export const FaceplateMock: React.FC<RoomPanelProps> = ({ light, spill }) => {
  const [gate, setGate] = useState(false);
  const lit = [true, true, gate];
  const parts: CasingParts = {
    title: '07 Bowed pad',
    head: (
      <>
        <Db303NamePlate name="Elements"><Waves size={18} /></Db303NamePlate>
        {ELEMENTS_LEDS.map((l, i) => (
          <div key={l} role="img" aria-label={`${l} light ${lit[i] ? 'on' : 'off'}`} aria-checked={lit[i]} className="flex-1 min-w-0 flex flex-col items-center">
            <span className="db303-led" /><span className={CELL_TEXT}>{l}</span>
          </div>
        ))}
      </>
    ),
    scope: <Waveform seed={7} played={1} className="db303-scope h-9" />,
    strip: (cols, className, size) => <ElementsStrip cols={cols} className={className} size={size} gate={gate} setGate={setGate} />,
    stripCols: { portrait: 'grid-cols-5', side: 'grid-cols-5', tablet: 'grid-cols-9' },
    tabs: [{ id: 'exciter', label: 'Exciter' }, { id: 'resonator', label: 'Resonator' }, { id: 'patch', label: 'Patch' }],
    page: (id) => ELEMENTS_PAGES[id],
  };
  return <Db303Casing light={light} spill={spill} rig={useMockLight(light)} parts={parts} />;
};

/* ------------------------------------------------ the other Eurorack modules */

/** One control of a module list (moduleInventories.ts), drawn with the parts of the Elements panel. */
const ModuleCell: React.FC<{ control: ModuleControl; seed: number; size?: 'md' | 'lg' }> = ({ control, seed, size }) => {
  const silver = useContext(Db303Silver);
  const [on, setOn] = useState(false);
  switch (control.kind) {
    case 'button': return <ElementsKey label={control.label} value={on} onChange={setOn} />;
    case 'jack': {
      const name = control.label.replace(/ Jack$/, '');
      if (!control.fixed) return <ElementsJack name={name} />;
      return (
        <div role="img" aria-label={control.label} className="db303-cell flex flex-col items-center gap-1">
          <span className="db303-led" /><span className={CELL_TEXT}>{name}</span>
        </div>
      );
    }
    case 'select': return silver
      ? <Db303Selector label={control.label} options={control.options ?? []} className="col-span-2" />
      : <LabeledSelect label={control.label} options={control.options ?? []} className="col-span-2 w-full px-1" />;
    default: return <ElementsKnob label={control.label} seed={seed} size={size} />;
  }
};

/**
 * Any Eurorack module by the Elements pattern, drawn from its control list so no control can be left out:
 * lights on the top plate, buttons and settings on the strip that never leaves the screen, one page per printed
 * section on a phone and every page open on a tablet.
 */
const ModuleFaceplateMock: React.FC<RoomPanelProps & { plate: ModuleFaceplate }> = ({ plate, light, spill }) => {
  const parts: CasingParts = {
    title: plate.patch,
    head: (
      <>
        <Db303NamePlate name={plate.name}><Waves size={18} /></Db303NamePlate>
        {plate.lights.map((l) => (
          <div key={l} role="img" aria-label={`${l} light on`} className="flex-1 min-w-0 flex flex-col items-center">
            <span className="db303-led" /><span className={CELL_TEXT}>{l}</span>
          </div>
        ))}
      </>
    ),
    scope: <Waveform seed={plate.name.length} played={1} className="db303-scope h-9" />,
    strip: (cols, className, size) => (
      <Db303Rows cols={cols} className={className}>{plate.strip.map((c, i) => <ModuleCell key={c.label} control={c} seed={90 + i} size={size} />)}</Db303Rows>
    ),
    stripCols: plate.stripCols,
    tabs: plate.pages,
    twoRows: plate.twoRows,
    page: (id) => plate.pages.filter((p) => p.id === id).flatMap((p) => p.sections).map((s, si) => (
      <React.Fragment key={s.title ?? si}>
        {s.title && <h3 className={`${CELL_TEXT} mt-3 mb-1`}>{s.title}</h3>}
        <Db303Rows cols={s.cols} className={si > 0 && !s.title ? 'mt-3' : ''}>
          {s.cells.map((c, i) => (c ? <ModuleCell key={`${c.label} ${i}`} control={c} seed={si * 20 + i} /> : <span key={i} aria-hidden="true" />))}
        </Db303Rows>
      </React.Fragment>
    )),
  };
  return <Db303Casing light={light} spill={spill} rig={useMockLight(light)} parts={parts} />;
};

export const RingsMock: React.FC<RoomPanelProps> = (props) => <ModuleFaceplateMock plate={RINGS_MODULE} {...props} />;
export const PlaitsMock: React.FC<RoomPanelProps> = (props) => <ModuleFaceplateMock plate={PLAITS_MODULE} {...props} />;
export const BraidsMock: React.FC<RoomPanelProps> = (props) => <ModuleFaceplateMock plate={BRAIDS_MODULE} {...props} />;
export const LaceMock: React.FC<RoomPanelProps> = (props) => <ModuleFaceplateMock plate={LACE_MODULE} {...props} />;

/* ------------------------------------------------------------------ one room */

const ROOM: ReadonlyArray<{ light: ColourCategory; Panel: React.FC<RoomPanelProps> }> = [
  { light: 'bass', Panel: Db303Mock }, { light: 'pad', Panel: FaceplateMock }, { light: 'kick', Panel: Db303Mock },
];

/**
 * Several instruments side by side at night. Each keeps the colour of its own instrument category; the lamp's
 * place, the darkness and the falloff belong to the room (`.hwl-room`, roomLight.ts), and each panel takes a
 * little of its neighbours' colour at the edge that faces them.
 */
export const RoomMock: React.FC<{ neutral?: boolean }> = ({ neutral = false }) => {
  const { colors } = useMockLight();
  const hex = (i: number): string | null => (ROOM[i] && !neutral ? colors[ROOM[i].light][0] : null);
  return (
    <div className="hwl-room h-full flex overflow-x-auto">
      {ROOM.map(({ light, Panel }, i) => (
        <div key={i} className="shrink-0 w-[390px] h-[844px]">
          {/* The phone height the panels are laid out for, so every casing ends on the same line. */}
          <FrameSize.Provider value={{ width: 390, height: 844 }}><Panel light={neutral ? 'neutral' : light} spill={[hex(i - 1), hex(i + 1)]} /></FrameSize.Provider>
        </div>
      ))}
    </div>
  );
};

/** The same room with the neutral night lamp on every panel: no instrument colour and no spill between neighbours. */
export const RoomNightMock: React.FC = () => <RoomMock neutral />;
