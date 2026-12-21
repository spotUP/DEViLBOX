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

/** The section tabs with the open section's colour as a bar under the strip, as on the real panel. */
const Db303Tabs: React.FC<{ cols: string; twoRows?: boolean }> = ({ cols, twoRows = false }) => {
  const silver = useContext(Db303Silver);
  const [tab, setTab] = useState<Db303Section>('oscillator');
  const active = DB303_TABS.find((t) => t.id === tab) ?? DB303_TABS[0];
  return (
    <div className="db303-kb flex-1 min-w-0 min-h-0 flex flex-col">
      <div className="shrink-0">
        <TabStrip tabs={DB303_TABS.map(({ id, label }) => ({ id, label }))} active={tab} onChange={(id) => setTab(id as Db303Section)} ariaLabel="DB303 sections" tabHeight={44}
          className={twoRows ? '!grid grid-cols-6 [&>button]:col-span-2 [&>button:nth-child(-n+2)]:col-span-3 [&>button:nth-child(-n+2)]:border-b [&>button]:whitespace-normal [&>button]:leading-tight' : ''} />
      </div>
      {!silver && <div className={`shrink-0 h-1 ${active.bar}`} />}
      <div className="db303-scroll flex-1 min-h-0 overflow-y-auto p-2"><Db303Grid section={tab} cols={cols} /></div>
    </div>
  );
};

/** A panel that stands in a room with others: its light colour is fixed and its neighbours' colours spill onto it. */
export interface RoomPanelProps { light?: MockLight; spill?: readonly [left: string | null, right: string | null] }

/**
 * DB303 for a phone. The classic TB-303 row (the knobs a player rides) never leaves the screen;
 * the five sections are tabs on a phone and all open at once on a tablet. The real panel has no
 * sequencer: accent and slide are typed per note in the pattern grid, so none is drawn here.
 */
export const Db303Mock: React.FC<RoomPanelProps> = ({ light, spill }) => {
  const form = useForm();
  const rig = useMockLight(light);
  const [look, setLook] = useState<Db303Look>(() => (rig.night ? 'night' : new URLSearchParams(window.location.search).get('look') === 'theme' ? 'theme' : 'silver'));
  const night = look === 'night';
  // Night is the silver drawing under the light rig; the rig's own rules repaint it (hardwareLight.tsx).
  const drawn = look !== 'theme';
  const panelStyle = night ? NO_STYLE : drawn ? DB303_SILVER : undefined;
  const lookSwitch = <Db303LookSwitch look={look} night={rig.night} onChange={setLook} />;
  const scope = <Waveform seed={5} played={1} className="db303-scope h-9" />;
  return (
    <HardwareLight on={night} color={rig.color} spill={spill} className="h-full flex flex-col">
      {night && !light && <LightPicker light={rig.light} colors={rig.colors} onChange={rig.setLight} />}
      <div className="flex-1 min-h-0">
        <Db303Silver.Provider value={drawn}><style>{DB303_ROWS_CSS}</style>{drawn && <Db303SilverDefs />}{db303Layout(form, panelStyle, lookSwitch, scope)}</Db303Silver.Provider>
      </div>
    </HardwareLight>
  );
};

const db303Layout = (form: Form, panelStyle: React.CSSProperties | undefined, lookSwitch: React.ReactNode, scope: React.ReactNode): React.ReactElement => {
  const silver = panelStyle !== undefined;
  const panel = `${silver ? 'db303s ' : ''}bg-dark-bg text-text-primary`;
  if (form === 'phonePortrait') {
    return (
      <div className="h-full flex flex-col">
        <TopBar title="04 Acid bass">{lookSwitch}</TopBar>
        <div style={panelStyle} className={`flex-1 min-h-0 flex flex-col ${panel}`}>
          <div className="db303-case flex-1 min-h-0 flex flex-col">
            <div className="db303-top shrink-0">
              <div className={`flex items-end gap-2 ${silver ? '' : 'px-2 pt-2'}`}><Db303NamePlate /><Db303HeaderSelects /></div>
              <div className={silver ? 'pt-2' : 'px-2 pt-2'}>{scope}</div>
            </div>
            <Db303Grid section="classic" cols={silver ? 'grid-cols-5' : 'grid-cols-4'} className="shrink-0 m-2 p-2 db303-mid rounded bg-dark-bgSecondary border border-dark-border" />
            <Db303Tabs cols="grid-cols-4" twoRows />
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
            <Db303NamePlate /><Db303HeaderSelects /><div className="flex-1 min-w-0">{scope}</div>{lookSwitch}
          </div>
          <div className="flex-1 min-h-0 flex">
            <div className={`shrink-0 ${silver ? 'w-[400px]' : 'w-[300px]'} db303-mid db303-side overflow-y-auto p-2 bg-dark-bgSecondary border-r border-dark-border`}><Db303Grid section="classic" cols={silver ? 'grid-cols-5' : 'grid-cols-3'} /></div>
            <Db303Tabs cols="grid-cols-6" />
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="h-full flex flex-col">
      <TopBar title="04 Acid bass">{lookSwitch}</TopBar>
      <div style={panelStyle} className={`flex-1 min-h-0 flex flex-col ${panel}`}>
      <div className="db303-case flex-1 min-h-0 flex flex-col">
      <div className={`db303-top shrink-0 flex items-end gap-3 ${silver ? '' : 'px-3 pt-3'}`}><Db303NamePlate /><Db303HeaderSelects /><div className="flex-[2] min-w-0">{scope}</div></div>
      <Db303Grid section="classic" cols="grid-cols-9" size="lg" className="shrink-0 m-3 p-3 db303-mid rounded bg-dark-bgSecondary border border-dark-border" />
      <div className={`db303-kb flex-1 min-h-0 overflow-y-auto px-3 pb-3 ${silver ? '' : `grid gap-3 content-start items-start auto-rows-max ${form === 'tabletLandscape' ? 'grid-cols-3' : 'grid-cols-2'}`}`}>
        {/* Silver: sections flow down columns, so a short section leaves no hole in the plate. */}
        <div className={silver ? `gap-3 [&>section]:break-inside-avoid [&>section]:mb-3 ${form === 'tabletLandscape' ? 'columns-3' : 'columns-2'}` : 'contents'}>
        {DB303_TABS.map((t) => (
          <section key={t.id} aria-label={t.label} className="db303-groove rounded bg-dark-bgSecondary border border-dark-border overflow-hidden">
            {!silver && <div className={`h-1 ${t.bar}`} />}
            <h2 className="px-3 pt-2 text-[11px] font-normal text-text-secondary">{t.label}</h2>
            <Db303Grid section={t.id} cols="grid-cols-4" className="p-2" />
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

/** A jack as a flat 303 key under its lamp: the lamp is lit while a source is patched, a press steps through the sources. */
const ElementsJack: React.FC<{ name: string }> = ({ name }) => {
  const [source, setSource] = useState(PATCHED.includes(name) ? 1 : 0);
  return (
    <div className="db303-cell flex flex-col items-center">
      <Db303Switch label={`${name} Jack: ${JACK_SOURCES[source]}`} value={source > 0} onChange={() => setSource((s) => (s + 1) % JACK_SOURCES.length)} />
      <span className={CELL_TEXT}>{name}{source > 0 && <span className="block">{JACK_SOURCES[source]}</span>}</span>
    </div>
  );
};

const ElementsKey: React.FC<{ label: string; value: boolean; onChange: (value: boolean) => void }> = ({ label, value, onChange }) => (
  <div className="db303-cell flex flex-col items-center">
    <Db303Switch label={label} value={value} onChange={onChange} />
    <span className={CELL_TEXT}>{label}</span>
  </div>
);

const elementsKnob = (label: string, seed: number, size: 'md' | 'lg'): React.ReactElement => <Db303Knob key={label} label={label} initial={noise(seed * 7 + 3)} size={size} />;

/**
 * One section of knob columns. The knobs without CV stand on a first row; under it each knob with CV has its
 * attenuverter and its CV jack straight below, so a column of the grid is a column of the module.
 */
const ElementsColumns: React.FC<{ columns: ElementsColumn[]; seed: number }> = ({ columns, seed }) => {
  const plain = columns.filter((c) => !c.cv);
  const cv = columns.filter((c) => c.cv);
  return (
    <>
      <Db303Rows cols="grid-cols-5">{plain.map((c, i) => elementsKnob(c.knob, seed + i, 'md'))}</Db303Rows>
      <Db303Rows cols="grid-cols-5" className="mt-3">
        {cv.map((c, i) => elementsKnob(c.knob, seed + 10 + i, 'md'))}
        {cv.map((c, i) => elementsKnob(`${c.knob} Amount`, seed + 20 + i, 'md'))}
        {cv.map((c) => <ElementsJack key={c.knob} name={`${c.knob} CV`} />)}
      </Db303Rows>
    </>
  );
};

const PLATE_PAGES = [{ id: 'exciter', label: 'Exciter' }, { id: 'resonator', label: 'Resonator' }, { id: 'patch', label: 'Patch' }];

/**
 * One Eurorack module for a phone: Elements (50 controls and 3 lights), in the same silver 303 casing as the DB303
 * so panels side by side read as one family. The lights stand on the top plate, the buttons and settings never
 * leave the screen, and the printed sections of the module are tabs on a phone and all open on a tablet.
 */
export const FaceplateMock: React.FC<RoomPanelProps> = ({ light, spill }) => {
  const form = useForm();
  const [page, setPage] = useState('exciter');
  const [gate, setGate] = useState(false);
  const [ominous, setOminous] = useState(false);
  const rig = useMockLight(light);
  const phone = form === 'phonePortrait' || form === 'phoneLandscape';
  const landscape = form === 'phoneLandscape';
  const lit = [true, true, gate];
  const pages: Record<string, React.ReactNode> = {
    exciter: <ElementsColumns columns={ELEMENTS_EXCITER} seed={1} />,
    resonator: <ElementsColumns columns={ELEMENTS_RESONATOR} seed={40} />,
    patch: <Db303Rows cols="grid-cols-4">{ELEMENTS_JACKS.map((j) => <ElementsJack key={j} name={j} />)}</Db303Rows>,
  };
  return (
    <HardwareLight on={rig.night} color={rig.color} spill={spill} className="h-full flex flex-col">
      {!landscape && <TopBar title="07 Bowed plate (Elements)" />}
      {rig.night && !light && <LightPicker light={rig.light} colors={rig.colors} onChange={rig.setLight} />}
      <style>{DB303_ROWS_CSS}</style><Db303SilverDefs />
      {/* A phone on its side is lower than the casing: the whole casing scrolls there. */}
      <div style={rig.night ? NO_STYLE : DB303_SILVER} className={`flex-1 min-h-0 flex flex-col db303s bg-dark-bg text-text-primary ${landscape ? 'overflow-y-auto' : ''}`}>
        <div className={`db303-case flex-1 min-h-0 flex flex-col ${landscape ? '!shrink-0' : ''}`}>
          <div className="db303-top shrink-0">
            <div className="flex items-end gap-2">
              <Db303NamePlate name="Elements"><Waves size={18} /></Db303NamePlate>
              {ELEMENTS_LEDS.map((l, i) => (
                <div key={l} role="img" aria-label={`${l} light ${lit[i] ? 'on' : 'off'}`} aria-checked={lit[i]} className="flex-1 min-w-0 flex flex-col items-center">
                  <span className="db303-led" /><span className={CELL_TEXT}>{l}</span>
                </div>
              ))}
            </div>
            <div className="pt-2"><Waveform seed={7} played={1} className="db303-scope h-9" /></div>
          </div>
          <Db303Rows cols={phone && !landscape ? 'grid-cols-5' : 'grid-cols-8'} className="shrink-0 m-2 p-2 db303-mid rounded bg-dark-bgSecondary border border-dark-border">
            <ElementsKey label={ELEMENTS_BUTTONS[0]} value={gate} onChange={setGate} />
            <Db303Selector label={ELEMENTS_BUTTONS[1]} options={ELEMENTS_MODELS} className="col-span-3" />
            <ElementsKey label={ELEMENTS_BUTTONS[2]} value={ominous} onChange={setOminous} />
            {ELEMENTS_SETTINGS.map((s, i) => elementsKnob(s, 80 + i, 'md'))}
          </Db303Rows>
          {phone ? (
            <div className="db303-kb flex-1 min-w-0 min-h-0 flex flex-col">
              <div className="shrink-0"><TabStrip tabs={PLATE_PAGES} active={page} onChange={setPage} ariaLabel="Panel sections" tabHeight={44} /></div>
              <div className="db303-scroll flex-1 min-h-0 overflow-y-auto p-2">{pages[page]}</div>
            </div>
          ) : (
            <div className="db303-kb flex-1 min-h-0 overflow-y-auto px-3 pb-3 flex flex-col gap-3">
              {PLATE_PAGES.map((p) => (
                <section key={p.id} aria-label={p.label} className="db303-groove shrink-0 rounded bg-dark-bgSecondary border border-dark-border overflow-hidden">
                  <h2 className="px-3 pt-2 text-[11px] font-normal text-text-secondary">{p.label}</h2>
                  <div className="p-2">{pages[p.id]}</div>
                </section>
              ))}
            </div>
          )}
        </div>
      </div>
    </HardwareLight>
  );
};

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
        <div key={i} className="shrink-0 w-[390px] h-full">
          <FrameSize.Provider value={{ width: 390, height: 844 }}><Panel light={neutral ? 'neutral' : light} spill={[hex(i - 1), hex(i + 1)]} /></FrameSize.Provider>
        </div>
      ))}
    </div>
  );
};

/** The same room with the neutral night lamp on every panel: no instrument colour and no spill between neighbours. */
export const RoomNightMock: React.FC = () => <RoomMock neutral />;
