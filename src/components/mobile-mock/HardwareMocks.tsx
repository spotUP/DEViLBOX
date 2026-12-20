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

const Db303Grid: React.FC<{ section: Db303Section; cols: string; size?: 'md' | 'lg'; className?: string }> = ({ section, cols, size, className = '' }) => (
  // Long full-word labels wrap inside their column instead of running into the next knob.
  <div className={`flow-root ${className}`}>
    <div className={`db303-rows grid ${cols} gap-x-1 justify-items-center items-end [&>*]:!w-full [&>*]:!min-w-0 [&_.knob-label]:whitespace-normal [&_.knob-label]:text-center [&_.knob-label]:leading-tight`}>
      {db303Section(section).map((c) => <Db303ControlView key={c.id} control={c} size={size} />)}
    </div>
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
        // A long name takes two lines where four jacks share a phone's width, so neighbours do not run into each other.
        const cut = stacked && j.length > 16 ? j.lastIndexOf(' ') : -1;
        return (
          <g key={j}>
            <TouchJack x={x} y={y} name={j} plate={plate} />
            <PanelLabel x={x} y={y + 38} text={cut < 0 ? j : j.slice(0, cut)} />
            {cut >= 0 && <PanelLabel x={x} y={y + 50} text={j.slice(cut + 1)} />}
          </g>
        );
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
export const FaceplateMock: React.FC<RoomPanelProps> = ({ light, spill }) => {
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
  const rig = useMockLight(light);
  return (
    <HardwareLight on={rig.night} color={rig.color} spill={spill} className={`h-full flex flex-col${rig.night ? ' hwl-stage' : ''}`}>
      {form !== 'phoneLandscape' && <TopBar title="07 Bowed plate (Elements)" />}
      {rig.night && !light && <LightPicker light={rig.light} colors={rig.colors} onChange={rig.setLight} />}
      {phone && <TabStrip tabs={PLATE_PAGES} active={page} onChange={setPage} ariaLabel="Panel sections" tabHeight={44} className="shrink-0" />}
      <div className="hwl-rack flex-1 min-h-0 overflow-y-auto flex flex-col gap-2 [&>svg]:w-full [&>svg]:h-auto">
        {phone ? pages[page] : PLATE_PAGES.map((p) => pages[p.id])}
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
