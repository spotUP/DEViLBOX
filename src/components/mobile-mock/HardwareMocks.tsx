/**
 * Hardware panels redrawn for a phone: the DB303 and one Eurorack faceplate (Elements).
 * Both are built from the control lists in mockInventories.ts, so a control cannot be left out by accident.
 * Mock code: demo state only.
 */
import React, { createContext, useContext, useState } from 'react';
import { Zap } from 'lucide-react';
import { TabStrip } from '@components/ui/TabStrip';
import { DemoKnob, noise } from '@components/drafts/draftParts';
import { EurorackKnob } from '@components/instruments/hardware/eurorack/EurorackKnob';
import { Jack, Led, ModulePanel, PANEL_INK, PanelLabel, PushButton } from '@components/instruments/hardware/eurorack/ModulePanel';
import { LabeledSelect, TopBar, TouchButton, TouchToggle, Waveform, useForm, type Form } from './mockParts';
import {
  DB303_CONTROLS, ELEMENTS_BUTTONS, ELEMENTS_EXCITER, ELEMENTS_JACKS, ELEMENTS_LEDS, ELEMENTS_MODELS, ELEMENTS_RESONATOR, ELEMENTS_SETTINGS,
  db303Section, type Db303Control, type Db303Section, type ElementsColumn,
} from './mockInventories';

/* ------------------------------------------------------------------ DB303 */

/** The five tabs of the real panel, in its order and with its tab colours. */
const DB303_TABS: ReadonlyArray<{ id: Db303Section; label: string; bar: string }> = [
  { id: 'oscillator', label: 'Oscillator', bar: 'bg-accent-highlight' },
  { id: 'mojo', label: 'Mojo', bar: 'bg-accent-warning' },
  { id: 'lfo', label: 'Low Frequency Oscillator', bar: 'bg-accent-secondary' },
  { id: 'devilFish', label: 'Devil Fish', bar: 'bg-accent-error' },
  { id: 'effects', label: 'Effects', bar: 'bg-accent-success' },
];

type Db303Look = 'silver' | 'theme';

/**
 * The silver TB-303 faceplate: the colour tokens redefined for everything inside the panel, so every
 * shared control (knob, toggle, drop-down, button) turns silver with dark ink without its own variant.
 * Decorative hardware palette, like PANEL_INK on the Eurorack faceplates.
 */
const DB303_SILVER = {
  '--color-bg': '#babcc0',
  '--color-bg-secondary': '#c9cbce',
  '--color-bg-tertiary': '#dedfe2',
  '--color-bg-hover': '#e8e9eb',
  '--color-bg-active': '#a0a2a7',
  '--color-border': '#8f9196',
  '--color-border-light': '#7d7f84',
  '--color-text': '#1b1c1f',
  '--color-text-secondary': '#303236',
  '--color-text-muted': '#3f4146',
  '--color-text-inverse': '#f6f6f7',
  '--color-accent': '#b0281f',
  '--color-accent-secondary': '#8a4b12',
  '--color-accent-highlight': '#1f5f8f',
  '--color-warning': '#8a6a00',
  '--color-error': '#a3201a',
  '--color-success': '#23683a',
} as React.CSSProperties;

/** True inside the silver panel: knobs and switches are then drawn as hardware parts. */
const Db303Silver = createContext(false);

/**
 * The hardware depth of the silver look, scoped to `.db303s` so the theme look and every shared component stay untouched.
 * Gradients and one-pixel shadows only: no filters, no animation. Decorative hardware palette.
 */
const DB303_SILVER_CSS = `
.db303s{background-image:repeating-linear-gradient(0deg,rgba(255,255,255,.06) 0 1px,rgba(0,0,0,.03) 1px 2px,transparent 2px 3px),linear-gradient(180deg,#d9dbde 0%,#c4c6ca 50%,#adafb4 100%);box-shadow:inset 0 2px 0 #f6f7f8,inset 0 -3px 0 #77797e,inset 2px 0 0 rgba(255,255,255,.45),inset -2px 0 0 rgba(0,0,0,.2)}
.db303s .db303-groove{background-color:transparent;border-color:#63656a;box-shadow:0 1px 0 rgba(255,255,255,.7),inset 0 1px 0 rgba(255,255,255,.35)}
.db303s .db303-plate{background-color:#1c1d20;background-image:linear-gradient(180deg,#34353a,#131417);color:#eceded;padding:0 10px 0 4px;height:44px;border-radius:3px;box-shadow:0 1px 0 rgba(255,255,255,.75),inset 0 1px 0 rgba(255,255,255,.18)}
.db303s .db303-plate span{color:#eceded}
.db303s .db303-plate span:first-child{background-color:#b0281f;background-image:linear-gradient(180deg,#d8372c,#8f1d16);box-shadow:inset 0 1px 0 rgba(255,255,255,.35)}
.db303s .db303-scope{--color-accent:#ff5a4d;background-color:#111215;border-color:#08080a;box-shadow:inset 0 2px 4px #000,0 1px 0 rgba(255,255,255,.75)}
.db303s button{background-color:#e4e5e3;background-image:linear-gradient(180deg,#f6f6f4,#d2d3d1);border:1px solid #55575c;border-bottom-color:#35363a;border-radius:3px;color:#1b1c1f;box-shadow:0 2px 0 #74767b,0 3px 3px rgba(0,0,0,.3),inset 0 1px 0 #fff}
.db303s button[aria-pressed=true],.db303s button[aria-selected=true]{background-image:linear-gradient(180deg,#bfc0be,#d9dad8);box-shadow:0 1px 0 #74767b,inset 0 2px 3px rgba(0,0,0,.4);transform:translateY(1px)}
.db303s [role=tablist]{background-color:#111215;border-color:#08080a;padding:5px;gap:5px;box-shadow:inset 0 2px 4px #000,0 1px 0 rgba(255,255,255,.75)}
.db303s [role=tab]::before,.db303s .db303-led{content:'';display:block;flex:none;width:8px;height:8px;margin:0 auto 3px;border-radius:50%;background:#5c1612;box-shadow:inset 0 1px 1px rgba(0,0,0,.6),0 1px 0 rgba(255,255,255,.5)}
.db303s [role=tab][aria-selected=true]::before,.db303s [aria-checked=true] .db303-led{background:radial-gradient(circle at 35% 30%,#ffb3ab,#ff2d20 55%,#c2160c);box-shadow:0 0 5px #ff3a2e}
.db303s .db303-slot{display:block;position:relative;width:38px;height:16px;border-radius:3px;background:#111215;box-shadow:inset 0 2px 3px #000,0 1px 0 rgba(255,255,255,.75)}
.db303s .db303-slot::after{content:'';position:absolute;top:-2px;left:2px;width:16px;height:20px;border-radius:2px;background:linear-gradient(90deg,#8d8f94,#f2f3f4 35%,#c8cacd 60%,#77797e);box-shadow:0 2px 2px rgba(0,0,0,.55)}
.db303s [aria-checked=true] .db303-slot::after{left:20px}
`;

/** The style sheet and the knob gradients of the silver look, mounted once per panel. */
const Db303SilverDefs: React.FC = () => (
  <>
    <style>{DB303_SILVER_CSS}</style>
    <svg width={0} height={0} aria-hidden className="absolute">
      <defs>
        <linearGradient id="db303-skirt" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f4f5f6" /><stop offset="1" stopColor="#7d7f84" /></linearGradient>
        <linearGradient id="db303-shade" x1="0.15" y1="0" x2="0.85" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity={0.6} /><stop offset="0.45" stopColor="#b9bec6" stopOpacity={0.12} /><stop offset="1" stopColor="#23262d" stopOpacity={0.45} />
        </linearGradient>
      </defs>
    </svg>
  </>
);

const KNOB_TICKS = Array.from({ length: 11 }, (_, i) => -150 + i * 30);

/**
 * A silver panel knob: the drawn hardware pot (EurorackKnob: drag, arrow keys, slider role) on a skirt with
 * scale marks, a contact shadow below and a highlight above. The pot's own 44 px disc is the finger target.
 */
const Db303Knob: React.FC<{ label: string; initial: number; size: 'md' | 'lg' }> = ({ label, initial, size }) => {
  const [value, setValue] = useState(initial);
  const r = size === 'lg' ? 24 : 20;
  const half = r + 9;
  return (
    <div className="flex flex-col items-center">
      <svg width={half * 2} height={half * 2} viewBox={`${-half} ${-half} ${half * 2} ${half * 2}`} className="shrink-0">
        {KNOB_TICKS.map((a) => <line key={a} y1={-r - 6.5} y2={-r - 9} stroke={PANEL_INK} strokeWidth={1.2} transform={`rotate(${a})`} />)}
        <ellipse cy={4} rx={r + 5.5} ry={r + 4.5} fill="#000" opacity={0.36} />
        <circle r={r + 5} fill="url(#db303-skirt)" stroke="#4c4e53" strokeWidth={1} />
        <EurorackKnob cx={0} cy={0} radius={r} value={value} onChange={setValue} label={label} />
        <circle r={r + 2} fill="url(#db303-shade)" pointerEvents="none" />
      </svg>
      <span className="knob-label text-[10px] text-text-primary">{label}</span>
      <span className="font-mono text-[10px] leading-tight text-text-secondary">{Math.round(value * 100)}</span>
    </div>
  );
};

/** A silver panel slide switch with its red lamp, in the same 60 x 44 finger target as TouchToggle. */
const Db303Switch: React.FC<{ label: string; value: boolean; onChange: (value: boolean) => void }> = ({ label, value, onChange }) => (
  <div role="switch" aria-checked={value} aria-label={label} tabIndex={0} onClick={() => onChange(!value)}
    onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); onChange(!value); } }}
    className="shrink-0 min-w-[60px] min-h-[44px] flex flex-col items-center justify-center cursor-pointer rounded focus:outline-none focus:ring-1 focus:ring-accent-primary">
    <span className="db303-led" /><span className="db303-slot" />
  </div>
);

const Db303LookSwitch: React.FC<{ look: Db303Look; onChange: (look: Db303Look) => void }> = ({ look, onChange }) => (
  <div role="group" aria-label="Panel look" className="shrink-0 flex gap-1">
    <TouchButton selected={look === 'silver'} onClick={() => onChange('silver')}>Silver</TouchButton>
    <TouchButton selected={look === 'theme'} onClick={() => onChange('theme')}>Theme</TouchButton>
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
      <div className="flex flex-col items-center gap-1">
        {silver ? <Db303Switch label={control.label} value={on} onChange={setOn} /> : <TouchToggle label={control.label} value={on} onChange={setOn} />}
        <span className="text-[10px] text-text-secondary text-center leading-tight">{control.label}</span>
      </div>
    );
  }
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

const Db303Grid: React.FC<{ section: Db303Section; cols: string; size?: 'md' | 'lg'; className?: string }> = ({ section, cols, size, className = '' }) => (
  // Long full-word labels wrap inside their column instead of running into the next knob.
  <div className={`grid ${cols} gap-x-1 gap-y-3 justify-items-center items-end [&>*]:!w-full [&>*]:!min-w-0 [&_.knob-label]:whitespace-normal [&_.knob-label]:text-center [&_.knob-label]:leading-tight ${className}`}>
    {db303Section(section).map((c) => <Db303ControlView key={c.id} control={c} size={size} />)}
  </div>
);

const Db303NamePlate: React.FC = () => (
  <div className="db303-plate shrink-0 flex items-center gap-2">
    <span className="w-9 h-9 rounded bg-accent-primary text-text-inverse flex items-center justify-center"><Zap size={18} /></span>
    <span className="text-sm font-medium text-text-primary">DB-303</span>
  </div>
);

const Db303HeaderSelects: React.FC = () => (
  <>{db303Section('header').map((c) => <LabeledSelect key={c.id} label={c.label} options={c.options ?? []} className="flex-1" />)}</>
);

/** The section tabs with the open section's colour as a bar under the strip, as on the real panel. */
const Db303Tabs: React.FC<{ cols: string; twoRows?: boolean }> = ({ cols, twoRows = false }) => {
  const [tab, setTab] = useState<Db303Section>('oscillator');
  const active = DB303_TABS.find((t) => t.id === tab) ?? DB303_TABS[0];
  return (
    <div className="flex-1 min-w-0 min-h-0 flex flex-col">
      <div className="shrink-0">
        <TabStrip tabs={DB303_TABS.map(({ id, label }) => ({ id, label }))} active={tab} onChange={(id) => setTab(id as Db303Section)} ariaLabel="DB303 sections" tabHeight={44}
          className={twoRows ? '!grid grid-cols-6 [&>button]:col-span-2 [&>button:nth-child(-n+2)]:col-span-3 [&>button:nth-child(-n+2)]:border-b [&>button]:whitespace-normal [&>button]:leading-tight' : ''} />
      </div>
      <div className={`shrink-0 h-1 ${active.bar}`} />
      <div className="flex-1 min-h-0 overflow-y-auto p-2"><Db303Grid section={tab} cols={cols} /></div>
    </div>
  );
};

/**
 * DB303 for a phone. The classic TB-303 row (the knobs a player rides) never leaves the screen;
 * the five sections are tabs on a phone and all open at once on a tablet. The real panel has no
 * sequencer: accent and slide are typed per note in the pattern grid, so none is drawn here.
 */
export const Db303Mock: React.FC = () => {
  const form = useForm();
  const [look, setLook] = useState<Db303Look>(() => (new URLSearchParams(window.location.search).get('look') === 'theme' ? 'theme' : 'silver'));
  const panelStyle = look === 'silver' ? DB303_SILVER : undefined;
  const lookSwitch = <Db303LookSwitch look={look} onChange={setLook} />;
  const scope = <Waveform seed={5} played={1} className="db303-scope h-9" />;
  return <Db303Silver.Provider value={look === 'silver'}>{look === 'silver' && <Db303SilverDefs />}{db303Layout(form, panelStyle, lookSwitch, scope)}</Db303Silver.Provider>;
};

const db303Layout = (form: Form, panelStyle: React.CSSProperties | undefined, lookSwitch: React.ReactNode, scope: React.ReactNode): React.ReactElement => {
  const panel = `${panelStyle ? 'db303s ' : ''}bg-dark-bg text-text-primary`;
  if (form === 'phonePortrait') {
    return (
      <div className="h-full flex flex-col">
        <TopBar title="04 Acid bass">{lookSwitch}</TopBar>
        <div style={panelStyle} className={`flex-1 min-h-0 flex flex-col ${panel}`}>
          <div className="shrink-0 px-2 pt-2 flex items-end gap-2"><Db303NamePlate /><Db303HeaderSelects /></div>
          <div className="shrink-0 px-2 pt-2">{scope}</div>
          <Db303Grid section="classic" cols="grid-cols-4" className="shrink-0 m-2 p-2 db303-groove rounded bg-dark-bgSecondary border border-dark-border" />
          <Db303Tabs cols="grid-cols-4" twoRows />
        </div>
      </div>
    );
  }
  if (form === 'phoneLandscape') {
    return (
      <div style={panelStyle} className={`h-full flex flex-col ${panel}`}>
        <div className="shrink-0 px-2 py-1 db303-groove flex items-end gap-2 bg-dark-bgSecondary border-b border-dark-border pl-[max(8px,env(safe-area-inset-left))]">
          <Db303NamePlate /><Db303HeaderSelects /><div className="flex-1 min-w-0">{scope}</div>{lookSwitch}
        </div>
        <div className="flex-1 min-h-0 flex">
          <div className="shrink-0 w-[300px] db303-groove overflow-y-auto p-2 bg-dark-bgSecondary border-r border-dark-border"><Db303Grid section="classic" cols="grid-cols-3" /></div>
          <Db303Tabs cols="grid-cols-6" />
        </div>
      </div>
    );
  }
  return (
    <div className="h-full flex flex-col">
      <TopBar title="04 Acid bass">{lookSwitch}</TopBar>
      <div style={panelStyle} className={`flex-1 min-h-0 flex flex-col ${panel}`}>
      <div className="shrink-0 px-3 pt-3 flex items-end gap-3"><Db303NamePlate /><Db303HeaderSelects /><div className="flex-[2] min-w-0">{scope}</div></div>
      <Db303Grid section="classic" cols="grid-cols-9" size="lg" className="shrink-0 m-3 p-3 db303-groove rounded bg-dark-bgSecondary border border-dark-border" />
      <div className={`flex-1 min-h-0 overflow-y-auto px-3 pb-3 grid gap-3 content-start items-start auto-rows-max ${form === 'tabletLandscape' ? 'grid-cols-3' : 'grid-cols-2'}`}>
        {DB303_TABS.map((t) => (
          <section key={t.id} aria-label={t.label} className="db303-groove rounded bg-dark-bgSecondary border border-dark-border overflow-hidden">
            <div className={`h-1 ${t.bar}`} />
            <h2 className="px-3 pt-2 text-[11px] font-normal text-text-secondary">{t.label}</h2>
            <Db303Grid section={t.id} cols="grid-cols-4" className="p-2" />
          </section>
        ))}
      </div>
      </div>
    </div>
  );
};

/* --------------------------------------------------------------- Elements */

const JACK_SOURCES = ['Unpatched', 'Velocity', 'Low Frequency Oscillator', 'Random per Note'];
const FACEPLATE_WIDTH: Record<Form, number> = { phonePortrait: 390, phoneLandscape: 844, tabletPortrait: 820, tabletLandscape: 1180 };

/** Demo state of the whole module, shared by its pages so a value survives a page change. */
interface PlateState {
  value: (key: string) => number;
  setValue: (key: string, v: number) => void;
  source: (jack: string) => number;
  repatch: (jack: string) => void;
}

/** A jack at finger size: the drawn part is 30 units across, so it is scaled to 45. Click steps through the sources. */
const TouchJack: React.FC<{ x: number; y: number; name: string; plate: PlateState }> = ({ x, y, name, plate }) => {
  const source = plate.source(name);
  return (
    <g transform={`translate(${x} ${y}) scale(1.5)`}>
      <Jack cx={0} cy={0} label={`${name} Jack`} patched={source > 0} detail={JACK_SOURCES[source]} onClick={() => plate.repatch(name)} />
    </g>
  );
};

const PlateKnob: React.FC<{ x: number; y: number; radius: number; name: string; plate: PlateState; trimmer?: boolean }> = ({ x, y, radius, name, plate, trimmer }) => (
  <EurorackKnob cx={x} cy={y} radius={radius} value={plate.value(name)} onChange={(v) => plate.setValue(name, v)} label={name} variant={trimmer ? 'trimmer' : 'cap'} />
);

/**
 * One printed section of knob columns. Each column is a knob and, where the module has them, its
 * attenuverter and CV jack straight under it, joined by a printed line. `stacked` (phone portrait)
 * puts the columns without CV on a first row so the others get the full width.
 */
const ColumnPage: React.FC<{ title: string; columns: ElementsColumn[]; width: number; stacked: boolean; plate: PlateState }> = ({ title, columns, width, stacked, plate }) => {
  const plain = columns.filter((c) => !c.cv);
  const rows = stacked ? [plain, columns.filter((c) => c.cv)] : [columns];
  const top = 104;
  const second = stacked ? 108 : 0;
  return (
    <ModulePanel width={width} height={top + second + 196} title={title} subtitle="Elements, modal synthesizer">
      {rows.map((row, r) => row.map((c, i) => {
        const x = (width * (i + 0.5)) / row.length;
        const y = top + r * second;
        return (
          <g key={c.knob}>
            {c.cv && <line x1={x} x2={x} y1={y + 52} y2={y + 148} stroke={PANEL_INK} strokeOpacity={0.35} />}
            <PlateKnob x={x} y={y} radius={26} name={c.knob} plate={plate} />
            <PanelLabel x={x} y={y + 44} text={c.knob} />
            {c.cv && <PlateKnob x={x} y={y + 88} radius={22} name={`${c.knob} Amount`} plate={plate} trimmer />}
            {c.cv && <TouchJack x={x} y={y + 150} name={`${c.knob} CV`} plate={plate} />}
          </g>
        );
      }))}
    </ModulePanel>
  );
};

/** The LED colours of the desktop faceplate: exciter green, resonator red, gate green. */
const LED_COLOURS = ['#5fd07a', '#e0574f', '#5fd07a'];

/** The third section: the buttons, the LEDs, the settings and the eight signal jacks. */
const PlayPage: React.FC<{ width: number; stacked: boolean; plate: PlateState }> = ({ width, stacked, plate }) => {
  const [model, setModel] = useState(0);
  const [ominous, setOminous] = useState(false);
  const [gate, setGate] = useState(false);
  const slots = stacked ? 3 : 9;
  const at = (i: number): number => (width * (i + 0.5)) / slots;
  const row = (group: number): number => (stacked ? 104 + group * 84 : 104);
  const col = (group: number, i: number): number => at(stacked ? i : group * 3 + i);
  const press = [() => undefined, () => setModel((m) => (m + 1) % ELEMENTS_MODELS.length), () => setOminous((o) => !o)];
  const buttonText = ['Play', ELEMENTS_MODELS[model], ominous ? 'Ominous Voice on' : 'Ominous Voice'];
  const lit = [true, true, gate];
  const jackTop = stacked ? 372 : 214;
  const perRow = stacked ? 4 : 8;
  return (
    <ModulePanel width={width} height={stacked ? 520 : 276} title="Play and patch" subtitle="Elements, modal synthesizer">
      {ELEMENTS_BUTTONS.map((b, i) => (
        <g key={b}>
          <g transform={`translate(${col(0, i)} ${row(0)}) scale(1.75)`}>
            <PushButton cx={0} cy={0} label={b} detail={buttonText[i]} onClick={press[i]} onPress={i === 0 ? () => setGate(true) : undefined} onRelease={i === 0 ? () => setGate(false) : undefined} />
          </g>
          <PanelLabel x={col(0, i)} y={row(0) + 40} text={buttonText[i]} />
        </g>
      ))}
      {ELEMENTS_LEDS.map((l, i) => (
        <g key={l}>
          <Led cx={col(1, i)} cy={row(1) - 4} r={7} color={lit[i] ? LED_COLOURS[i] : undefined} />
          <PanelLabel x={col(1, i)} y={row(1) + 24} text={`${l} light`} />
        </g>
      ))}
      {ELEMENTS_SETTINGS.map((s, i) => (
        <g key={s}>
          <PlateKnob x={col(2, i)} y={row(2)} radius={22} name={s} plate={plate} trimmer />
          <PanelLabel x={col(2, i)} y={row(2) + 40} text={s} />
        </g>
      ))}
      {ELEMENTS_JACKS.map((j, i) => {
        const x = (width * ((i % perRow) + 0.5)) / perRow;
        const y = jackTop + Math.floor(i / perRow) * 76;
        return <g key={j}><TouchJack x={x} y={y} name={j} plate={plate} /><PanelLabel x={x} y={y + 38} text={j} /></g>;
      })}
    </ModulePanel>
  );
};

const PLATE_PAGES = [{ id: 'exciter', label: 'Exciter' }, { id: 'resonator', label: 'Resonator' }, { id: 'play', label: 'Play and patch' }];

/**
 * One Eurorack faceplate for a phone: Elements (50 controls and 3 lights). The printed sections of the
 * panel become pages, drawn with the same panel parts as the desktop faceplate, each control at finger size.
 * A tablet shows all three sections under each other.
 */
export const FaceplateMock: React.FC = () => {
  const form = useForm();
  const [page, setPage] = useState('exciter');
  const [values, setValues] = useState<Record<string, number>>({});
  const [sources, setSources] = useState<Record<string, number>>({ 'Gate': 1, 'Volt per Octave': 1, 'Left Output': 1, 'Right Output': 1 });
  const plate: PlateState = {
    value: (key) => values[key] ?? 0.5,
    setValue: (key, v) => setValues((s) => ({ ...s, [key]: v })),
    source: (jack) => sources[jack] ?? 0,
    repatch: (jack) => setSources((s) => ({ ...s, [jack]: ((s[jack] ?? 0) + 1) % JACK_SOURCES.length })),
  };
  const width = FACEPLATE_WIDTH[form];
  const stacked = form === 'phonePortrait';
  const pages: Record<string, React.ReactNode> = {
    exciter: <ColumnPage key="exciter" title="Exciter" columns={ELEMENTS_EXCITER} width={width} stacked={stacked} plate={plate} />,
    resonator: <ColumnPage key="resonator" title="Resonator" columns={ELEMENTS_RESONATOR} width={width} stacked={stacked} plate={plate} />,
    play: <PlayPage key="play" width={width} stacked={stacked} plate={plate} />,
  };
  const phone = form === 'phonePortrait' || form === 'phoneLandscape';
  return (
    <div className="h-full flex flex-col">
      {form !== 'phoneLandscape' && <TopBar title="07 Bowed plate (Elements)" />}
      {phone && <TabStrip tabs={PLATE_PAGES} active={page} onChange={setPage} ariaLabel="Panel sections" tabHeight={44} className="shrink-0" />}
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-2 [&>svg]:w-full [&>svg]:h-auto">
        {phone ? pages[page] : PLATE_PAGES.map((p) => pages[p.id])}
      </div>
    </div>
  );
};
