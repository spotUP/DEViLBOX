/**
 * Silver 303 look, round 1: drawn mockups of every component family DEViLBOX uses, in day, night and colour.
 * Pictures only: nothing here is wired to a store.
 *
 * The casing, keys, tabs, knobs and the night light come from Db303SilverLook and hardwareLight (imported, not
 * changed). The parts those files do not have yet (display window, plate, fader, toggle, scroll bar and so on)
 * are drawn here under the `.scm` scope, and take their night print and edge light from the light rig variables,
 * so the colour variant tints them without a second set of rules.
 *
 * Owner direction 2026-12-21: the pattern grid and every visualizer sit in the display window of the 303 select
 * buttons (`.scm-lcd`, the same paint as `.db303s label button`, day and night), and every button is the flat 303
 * key (SILVER_KEY / NIGHT_KEY), the virtual keyboard included.
 */
import React, { useState } from 'react';
import {
  AlertTriangle, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Circle, Download, Folder, GripHorizontal,
  GripVertical, Info, Menu, Music, Play, Repeat, Save, Search, Settings, Square, X,
} from 'lucide-react';
import { DB303_SILVER, Db303Knob, Db303SilverDefs, SILVER_KEY, SILVER_KEY_DOWN, SILVER_LAMP_ON } from './Db303SilverLook';
import { HardwareLight, NIGHT_DISPLAY, NIGHT_KEY, NIGHT_KEY_DOWN } from './hardwareLight';
import { SILVER_LIGHTS, type SilverLight } from './mobileMockFlag';

/** The lamp colour of the colour variant. One fixed lamp is enough to show that the parts follow the rig. */
export const SILVER_COLOUR_LIGHT = '#4f8cff';

/** Day print on the display window, and the night cell colours on the dark window. The test measures these. */
export const SILVER_DISPLAY = {
  day: { window: '#bcc4ba', windowShade: '#a3aba2', print: '#1c2a1e', instrument: '#5a2a00', volume: '#123a20', effect: '#10345a' },
  // night.window is neutral glass: the dark red of the 303's own select-button window (hardwareLight.tsx) reads as brown on a field or a whole screen.
  night: { window: '#0d0d0e', glassTop: '#050506', display: NIGHT_DISPLAY, instrument: '#ffd36b', volume: '#7fe0a0', effect: '#8fc7ff' },
} as const;
/** Solid blocks with white print: label block, primary key, badges and toast flags. */
export const SILVER_BLOCKS = { charcoal: '#38383b', error: '#a3160f', success: '#1d5a31', warning: '#6b4f00', info: '#1f4f7a', print: '#f4f4f6' } as const;
/** Print that sits on the chrome key (its lightest and darkest face) in daylight. */
export const SILVER_KEY_PRINT = { faceLight: '#f4f4f6', faceDark: '#b9b9c0', print: '#232126', danger: '#8a120c' } as const;

const D = SILVER_DISPLAY.day;
const N = SILVER_DISPLAY.night;
const B = SILVER_BLOCKS;
const DAY = '.db303s.scm';
const NIGHT = '.hwl .db303s.scm';
const CAP_DAY = 'linear-gradient(180deg,#fafafb 0,#c9c9cf 44%,#55555c 50%,#c9c9cf 56%,#8d8d95 100%)';
const CAP_NIGHT = 'linear-gradient(180deg,var(--hwl-rim) 0,#4c4c56 14%,#26262c 44%,var(--hwl-ink) 50%,#26262c 56%,#141418 100%)';

const SCM_CSS = `
${DAY}{--scm-print:#232126;--scm-dim:#38383c;--scm-lcd:${D.window};--scm-lcd-print:${D.print};--scm-danger:${SILVER_KEY_PRINT.danger};--scm-inst:${D.instrument};--scm-vol:${D.volume};--scm-fx:${D.effect};--scm-trace:#ff4a3a;--scm-lamp:#ff3b2a;--scm-cap:${CAP_DAY}}
${NIGHT}{--scm-print:var(--hwl-ink);--scm-dim:var(--hwl-ink-dim);--scm-lcd:${N.window};--scm-lcd-print:${N.display};--scm-danger:#ff7a70;--scm-inst:${N.instrument};--scm-vol:${N.volume};--scm-fx:${N.effect};--scm-trace:var(--hwl-key);--scm-lamp:var(--hwl-key);--scm-cap:${CAP_NIGHT}}
${DAY} .scm-cap{background:var(--scm-cap);border-radius:1px;box-shadow:0 2px 3px rgba(0,0,0,.6)}
${DAY} .scm-print{color:var(--scm-print)}
${DAY} .scm-dim{color:var(--scm-dim)}
${DAY} .scm-lcd{background:${D.window} linear-gradient(180deg,${D.windowShade} 0,${D.window} 7px);border:1px solid #1c1c20;border-radius:2px;box-shadow:inset 2px 3px 4px rgba(0,0,0,.45),0 1px 0 #f7f5fa,0 -1px 0 #8f8c93;color:var(--scm-lcd-print)}
${NIGHT} .scm-lcd{background:${N.window} linear-gradient(180deg,${N.glassTop} 0,${N.window} 7px);border-color:#000;box-shadow:inset 2px 3px 5px #000,0 1px 0 rgb(var(--hwl-wash-rgb)/.3)}
${DAY} .scm-lcd .is-selected,${DAY} .scm-lcd.is-selected{background:var(--scm-lcd-print);color:var(--scm-lcd)}
${DAY} .scm-lcd .is-beat{background:rgba(0,0,0,.09)}
${NIGHT} .scm-lcd .is-beat{background:rgba(255,255,255,.07)}
${DAY} .scm-lcd.is-error{border-color:var(--scm-danger);box-shadow:inset 2px 3px 4px rgba(0,0,0,.45),0 0 0 1px var(--scm-danger)}
${DAY} .scm-lcd{--scm-trace:var(--scm-lcd-print)}
${DAY} .scm-plate{background:#d6d3d9 linear-gradient(180deg,#e6e4ea,#c2bfc7);border:1px solid #343237;border-radius:2px;box-shadow:0 6px 14px rgba(0,0,0,.4),inset 0 1px 0 #fff;color:var(--scm-print)}
${NIGHT} .scm-plate{background:linear-gradient(180deg,#23232b,#15151a);border-color:#000;box-shadow:0 8px 18px rgba(0,0,0,.7),inset 1px 1px 0 rgb(var(--hwl-wash-rgb)/.4)}
${DAY} .scm-block{background:${B.charcoal};color:${B.print}}
${DAY} .scm-row{display:flex;align-items:center;gap:8px;padding:5px 10px;font-size:11px;line-height:16px}
${DAY} .scm-row.is-hover{background:${B.charcoal};color:${B.print}}
${DAY} .scm-rule{height:1px;margin:3px 0;background:rgba(0,0,0,.35);box-shadow:0 1px 0 rgba(255,255,255,.5)}
${NIGHT} .scm-rule{background:#000;box-shadow:0 1px 0 rgba(255,255,255,.08)}
${DAY} .is-disabled{opacity:.45}
${DAY} .is-focus{filter:brightness(1.12)}
${DAY} button.is-focus{${SILVER_KEY_DOWN};filter:none}
${NIGHT} button.is-focus{${NIGHT_KEY_DOWN}}
${DAY} .scm-lcd .is-selected *{color:inherit!important}
${NIGHT} .scm-lcd .is-selected{background:var(--scm-lcd-print);color:var(--scm-lcd)}
${DAY} button.is-hover{filter:brightness(1.07)}
${DAY} button.scm-primary::before{content:"";flex:none;width:7px;height:7px;border-radius:50%;${SILVER_LAMP_ON}}
${DAY} .scm-lamp{display:inline-block;width:8px;height:8px;border-radius:50%;background:#3d1512;box-shadow:inset 0 1px 1px #000,0 1px 0 rgba(255,255,255,.6)}
${NIGHT} .scm-lamp{background:#18181c;box-shadow:inset 0 1px 1px #000}
${DAY} .scm-lamp.is-on{background:var(--scm-lamp);box-shadow:0 0 5px var(--scm-lamp),inset 0 -1px 1px rgba(0,0,0,.3)}
${DAY} .scm-slot{background:#101012;box-shadow:inset 1px 1px 2px #000,1px 1px 0 #f7f5fa}
${NIGHT} .scm-slot{box-shadow:inset 1px 1px 2px #000,1px 1px 0 rgb(var(--hwl-wash-rgb)/.3)}
${DAY} .scm-toggle{display:inline-block;position:relative;width:38px;height:18px;border-radius:2px}
${DAY} .scm-toggle.is-on{background:#101012 linear-gradient(90deg,var(--scm-lamp) 0 17px,transparent 17px)}
${DAY} .scm-toggle i{position:absolute;top:2px;left:2px;width:16px;height:14px}
${DAY} .scm-toggle.is-on i{left:20px}
${DAY} .scm-wkey{${SILVER_KEY};margin-right:4px}
${NIGHT} .scm-wkey{${NIGHT_KEY}}
${DAY} .scm-wkey.is-down{${SILVER_KEY_DOWN}}
${NIGHT} .scm-wkey.is-down{${NIGHT_KEY_DOWN}}
${DAY} .scm-bkey{background:linear-gradient(180deg,#2c2c30,#17171a);border-radius:0 0 2px 2px;box-shadow:inset 0 -4px 0 #000,inset 1px 0 0 #6d6d74,1px 2px 2px rgba(0,0,0,.5)}
${NIGHT} .scm-bkey{background:linear-gradient(180deg,#0e0e11,#050506);box-shadow:inset 0 -4px 0 #000,inset 1px 0 0 var(--hwl-rim)}
${DAY} .scm-ridge{background:repeating-linear-gradient(90deg,#8e8995 0 1px,#e6e5ec 1px 2px,transparent 2px 4px);color:var(--scm-dim)}
${DAY} .scm-drop{border:2px dashed var(--scm-dim);border-radius:2px;color:var(--scm-print)}
${DAY} .scm-scrim{background:rgba(20,20,24,.55)}
`;

type State = 'hover' | 'disabled' | 'focus';
const stateClass = (state?: State): string => (state ? ` is-${state}` : '');

/** One specimen with its printed state caption. */
const Spec: React.FC<{ state: string; children: React.ReactNode }> = ({ state, children }) => (
  <div className="flex flex-col items-center gap-1.5">
    {children}
    <span className="scm-dim text-[10px] leading-none">{state}</span>
  </div>
);

/** One component family in an engraved frame with its label block. */
const Family: React.FC<{ title: string; wide?: boolean; children: React.ReactNode }> = ({ title, wide, children }) => (
  <section className={`db303-groove ${wide ? 'col-span-2' : ''}`} data-family={title}>
    <h2 className="text-[11px] font-medium">{title}</h2>
    <div className="p-3 flex flex-wrap items-end gap-x-5 gap-y-4">{children}</div>
  </section>
);

const Key: React.FC<{ pressed?: boolean; state?: State; variant?: 'primary' | 'ghost' | 'danger'; small?: boolean; className?: string; children: React.ReactNode }> = ({ pressed, state, variant, small, className = '', children }) => (
  <button
    type="button"
    aria-pressed={pressed}
    disabled={state === 'disabled'}
    className={`inline-flex items-center justify-center gap-1.5 font-normal ${small ? 'h-6 px-2 text-[10px]' : 'h-8 px-3 text-[11px]'}${variant ? ` scm-${variant}` : ''}${stateClass(state)} ${className}`}
  >
    {children}
  </button>
);

const Lamp: React.FC<{ on?: boolean }> = ({ on }) => <span className={`scm-lamp${on ? ' is-on' : ''}`} />;

/** A key with its lamp above it, as on the 303 transport row. */
const LampKey: React.FC<{ on?: boolean; children: React.ReactNode }> = ({ on, children }) => (
  <div className="flex flex-col items-center gap-1.5"><Lamp on={on} /><Key pressed={on}>{children}</Key></div>
);

/** A select is a flat 303 key with a chevron, never a display window. */
const SelectKey: React.FC<{ state?: State; className?: string; children: React.ReactNode }> = ({ state, className = '', children }) => (
  <button type="button" disabled={state === 'disabled'} className={`inline-flex items-center justify-between gap-2 h-7 px-2 font-normal text-[11px]${stateClass(state)} ${className}`}>{children}</button>
);

/** A display window: a value field or readout. */
const Lcd: React.FC<{ state?: State | 'error' | 'selected'; className?: string; children: React.ReactNode }> = ({ state, className = '', children }) => (
  <div className={`scm-lcd inline-flex items-center gap-2 h-7 px-2 font-mono text-xs${state ? ` is-${state}` : ''} ${className}`}>{children}</div>
);

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex flex-col gap-1"><span className="scm-print text-[10px] leading-none">{label}</span>{children}</div>
);

const Toggle: React.FC<{ on?: boolean; state?: State }> = ({ on, state }) => (
  <span className={`scm-slot scm-toggle${on ? ' is-on' : ''}${stateClass(state)}`}><i className="scm-cap" /></span>
);

const Fader: React.FC<{ value: number; height?: number; state?: State }> = ({ value, height = 110, state }) => (
  <div className={`relative w-7${stateClass(state)}`} style={{ height }}>
    <span className="scm-slot absolute left-3 top-0 bottom-0 w-1" />
    <i className="scm-cap absolute left-0.5 w-6 h-3.5" style={{ bottom: `${value * (height - 14)}px` }} />
  </div>
);

const FaderAcross: React.FC<{ value: number; width?: number }> = ({ value, width = 150 }) => (
  <div className="relative h-7" style={{ width }}>
    <span className="scm-slot absolute top-3 left-0 right-0 h-1" />
    <i className="scm-cap absolute top-0.5 h-6 w-3.5" style={{ left: `${value * (width - 14)}px`, backgroundImage: 'none', background: 'var(--scm-cap)', transform: 'none' }} />
  </div>
);

const Switch3: React.FC<{ position: 0 | 1 | 2; labels: readonly [string, string, string] }> = ({ position, labels }) => (
  <div className="flex items-stretch gap-2">
    <div className="relative w-5 h-14"><span className="scm-slot absolute inset-x-1.5 inset-y-0" /><i className="scm-cap absolute left-0 w-5 h-3.5" style={{ top: position * 21 }} /></div>
    <div className="flex flex-col justify-between text-[10px] leading-none py-0.5">
      {labels.map((l, i) => <span key={l} className={i === position ? 'scm-print font-medium' : 'scm-dim'}>{l}</span>)}
    </div>
  </div>
);

const Badge: React.FC<{ tone?: keyof typeof SILVER_BLOCKS; children: React.ReactNode }> = ({ tone = 'charcoal', children }) => (
  <span className="inline-flex items-center h-4 px-1.5 text-[9px] leading-none" style={{ background: B[tone], color: B.print, borderRadius: 1 }}>{children}</span>
);

/** A deterministic drawn wave: no audio behind it. */
function wavePoints(width: number, height: number, seed: number, count = 120): string {
  const mid = height / 2;
  return Array.from({ length: count }, (_, i) => {
    const t = i / (count - 1);
    const envelope = Math.exp(-3 * ((t * 4 + seed * 0.37) % 1)) * 0.9 + 0.1;
    const y = mid + Math.sin(i * (0.9 + seed * 0.13)) * Math.sin(i * 0.23 + seed) * envelope * mid * 0.9;
    return `${(t * width).toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
}

const Wave: React.FC<{ width: number; height: number; seed: number; children?: React.ReactNode }> = ({ width, height, seed, children }) => (
  <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block">
    <line x1={0} x2={width} y1={height / 2} y2={height / 2} stroke="currentColor" strokeOpacity={0.15} />
    <polyline points={wavePoints(width, height, seed)} fill="none" stroke="var(--scm-trace)" strokeWidth={1.2} />
    {children}
  </svg>
);

const Meter: React.FC<{ level: number; segments?: number }> = ({ level, segments = 12 }) => (
  <div className="scm-lcd flex flex-col-reverse gap-px p-0.5 w-3">
    {Array.from({ length: segments }, (_, i) => (
      <span key={i} className="h-1.5" style={{ background: i < level ? (i >= segments - 2 ? 'var(--scm-danger)' : 'var(--scm-trace)') : 'currentColor', opacity: i < level ? 1 : 0.15 }} />
    ))}
  </div>
);

const ScrollBar: React.FC<{ across?: boolean; state?: State }> = ({ across, state }) => (
  <div className={`scm-slot relative ${across ? 'h-3 w-36' : 'w-3 h-24'}${stateClass(state)}`}>
    <i className="scm-cap absolute" style={across ? { top: 1, bottom: 1, left: 22, width: 54, background: 'linear-gradient(180deg,#fafafb,#8d8d95)' } : { left: 1, right: 1, top: 14, height: 40, background: 'linear-gradient(90deg,#fafafb,#8d8d95)' }} />
  </div>
);

const MenuPlate: React.FC<{ className?: string; children: React.ReactNode }> = ({ className = '', children }) => (
  <div className={`scm-plate py-1 min-w-[190px] ${className}`}>{children}</div>
);
const MenuRow: React.FC<{ state?: State; shortcut?: string; icon?: React.ReactNode; danger?: boolean; children: React.ReactNode }> = ({ state, shortcut, icon, children }) => (
  <div className={`scm-row${stateClass(state)}`}>
    <span className="w-3.5 flex justify-center">{icon}</span>
    <span className="flex-1">{children}</span>
    {shortcut && <span className="font-mono text-[10px]">{shortcut}</span>}
  </div>
);

// ---------------------------------------------------------------- page frame

function lightFromUrl(): SilverLight {
  const asked = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('look');
  return SILVER_LIGHTS.find((l) => l === asked) ?? 'day';
}

const LIGHT_NAMES: Record<SilverLight, string> = { day: 'Day', night: 'Night', colour: 'Colour' };

const SilverPage: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => {
  const [light, setLight] = useState<SilverLight>(lightFromUrl);
  const night = light !== 'day';
  return (
    <HardwareLight on={night} color={light === 'colour' ? SILVER_COLOUR_LIGHT : null} className="h-full">
      <div className={`db303s scm h-full overflow-y-auto bg-dark-bg text-text-primary${night ? ' hwl-stage' : ''}`} style={night ? undefined : DB303_SILVER} data-silver-light={light}>
        <Db303SilverDefs />
        <style>{SCM_CSS}</style>
        <div className="db303-case min-h-full p-3 flex flex-col gap-3">
          <header className="flex items-center gap-3">
            <h1 className="scm-print text-sm font-medium flex-1">{title}</h1>
            {SILVER_LIGHTS.map((l) => (
              <button key={l} type="button" aria-pressed={l === light} onClick={() => setLight(l)} className="h-8 px-3 text-[11px] font-normal">{LIGHT_NAMES[l]}</button>
            ))}
          </header>
          <div className="grid grid-cols-2 gap-3 items-start">{children}</div>
        </div>
      </div>
    </HardwareLight>
  );
};

// ---------------------------------------------------------------- controls

const WAVES: readonly [string, string][] = [
  ['Sine', 'M2 10 Q7 -4 12 10 T22 10'], ['Saw', 'M2 16 L12 4 L12 16 L22 4'], ['Square', 'M2 16 V4 H12 V16 H22 V4'], ['Triangle', 'M2 16 L7 4 L17 16 L22 4'],
];

const ControlsPage: React.FC = () => (
  <SilverPage title="Silver controls">
    <Family title="Button" wide>
      <Spec state="Default"><Key>Apply</Key></Spec>
      <Spec state="Hover"><Key state="hover">Apply</Key></Spec>
      <Spec state="Pressed / on"><Key pressed>Apply</Key></Spec>
      <Spec state="Focus"><Key state="focus">Apply</Key></Spec>
      <Spec state="Disabled"><Key state="disabled">Apply</Key></Spec>
      <Spec state="Primary"><Key variant="primary">Save</Key></Spec>
      <Spec state="Primary hover"><Key variant="primary" state="hover">Save</Key></Spec>
      <Spec state="Ghost"><Key variant="ghost">Cancel</Key></Spec>
      <Spec state="Ghost hover"><Key variant="ghost" state="hover">Cancel</Key></Spec>
      <Spec state="Danger"><Key variant="danger">Delete</Key></Spec>
      <Spec state="Icon"><Key className="w-8 px-0"><Play size={14} /></Key></Spec>
      <Spec state="Icon and label"><Key><Save size={13} />Save</Key></Spec>
      <Spec state="Small"><Key small>Clone</Key></Spec>
    </Family>
    <Family title="Toggle">
      <Spec state="Off"><Toggle /></Spec>
      <Spec state="On"><Toggle on /></Spec>
      <Spec state="Focus"><Toggle on state="focus" /></Spec>
      <Spec state="Disabled"><Toggle state="disabled" /></Spec>
    </Family>
    <Family title="Three way switch">
      <Spec state="Top"><Switch3 position={0} labels={['High', 'Band', 'Low']} /></Spec>
      <Spec state="Middle"><Switch3 position={1} labels={['High', 'Band', 'Low']} /></Spec>
      <Spec state="Bottom"><Switch3 position={2} labels={['High', 'Band', 'Low']} /></Spec>
    </Family>
    <Family title="Knob">
      <Spec state="Default"><Db303Knob label="Cutoff" initial={0.62} size="md" /></Spec>
      <Spec state="Large"><Db303Knob label="Resonance" initial={0.4} size="lg" /></Spec>
      <Spec state="Focus"><div className="is-focus"><Db303Knob label="Decay" initial={0.8} size="md" /></div></Spec>
      <Spec state="Disabled"><div className="is-disabled"><Db303Knob label="Accent" initial={0.2} size="md" /></div></Spec>
    </Family>
    <Family title="Fader">
      <Spec state="Default"><Fader value={0.7} /></Spec>
      <Spec state="Focus"><Fader value={0.45} state="focus" /></Spec>
      <Spec state="Disabled"><Fader value={0.2} state="disabled" /></Spec>
      <Spec state="Across"><FaderAcross value={0.5} /></Spec>
    </Family>
    <Family title="Select" wide>
      <Spec state="Closed"><Field label="Engine"><SelectKey className="w-36 justify-between">Open303<ChevronDown size={13} /></SelectKey></Field></Spec>
      <Spec state="Focus"><Field label="Engine"><SelectKey state="focus" className="w-36 justify-between">Open303<ChevronDown size={13} /></SelectKey></Field></Spec>
      <Spec state="Disabled"><Field label="Engine"><SelectKey state="disabled" className="w-36 justify-between">Open303<ChevronDown size={13} /></SelectKey></Field></Spec>
      <Spec state="Open">
        <Field label="Waveform">
          <SelectKey className="w-36 justify-between">Saw<ChevronUp size={13} /></SelectKey>
          <MenuPlate className="w-36 min-w-0">
            <MenuRow>Sine</MenuRow>
            <MenuRow icon={<Check size={12} />}>Saw</MenuRow>
            <MenuRow state="hover">Square</MenuRow>
            <MenuRow state="disabled">Noise</MenuRow>
          </MenuPlate>
        </Field>
      </Spec>
    </Family>
    <Family title="Text and number field" wide>
      <Spec state="Default"><Field label="Song name"><Lcd className="w-36 font-sans">Acid trip</Lcd></Field></Spec>
      <Spec state="Placeholder"><Field label="Author"><Lcd className="w-32 font-sans"><span style={{ opacity: 0.6 }}>Your name</span></Lcd></Field></Spec>
      <Spec state="Focus"><Field label="Song name"><Lcd state="focus" className="w-36 font-sans">Acid trip<span className="w-px h-4 bg-current" /></Lcd></Field></Spec>
      <Spec state="Error"><Field label="Tempo"><Lcd state="error" className="w-20">999</Lcd></Field></Spec>
      <Spec state="Disabled"><Field label="Song name"><Lcd state="disabled" className="w-32 font-sans">Locked</Lcd></Field></Spec>
      <Spec state="Number"><Field label="Tempo"><Lcd className="w-24 justify-between">125<span className="flex flex-col"><ChevronUp size={10} /><ChevronDown size={10} /></span></Lcd></Field></Spec>
      <Spec state="Search"><Field label="Find"><Lcd className="w-36 font-sans"><Search size={12} />kick</Lcd></Field></Spec>
    </Family>
    <Family title="Badge">
      <Spec state="Default"><Badge>MOD</Badge></Spec>
      <Spec state="Error"><Badge tone="error">Clipping</Badge></Spec>
      <Spec state="Success"><Badge tone="success">Saved</Badge></Spec>
      <Spec state="Warning"><Badge tone="warning">Read only</Badge></Spec>
      <Spec state="Info"><Badge tone="info">4 channels</Badge></Spec>
    </Family>
    <Family title="Waveform selector">
      {WAVES.map(([name, path], i) => (
        <Spec key={name} state={i === 1 ? `${name}, selected` : name}>
          <Key pressed={i === 1} className="w-10 px-0"><svg width={24} height={20} viewBox="0 0 24 20"><path d={path} fill="none" stroke="currentColor" strokeWidth={1.6} /></svg></Key>
        </Spec>
      ))}
    </Family>
    <Family title="Tap tempo">
      <Spec state="Idle"><div className="flex items-center gap-2"><Key>Tap</Key><Lcd className="w-24">125.0 BPM</Lcd></div></Spec>
      <Spec state="Tapping"><div className="flex items-center gap-2"><Key pressed>Tap</Key><Lcd className="w-24">127.4 BPM</Lcd></div></Spec>
    </Family>
    <Family title="Filter curve">
      <div className="scm-lcd p-1">
        <svg width={220} height={80} viewBox="0 0 220 80" className="block">
          {[55, 110, 165].map((x) => <line key={x} x1={x} x2={x} y1={0} y2={80} stroke="currentColor" strokeOpacity={0.12} />)}
          <line x1={0} x2={220} y1={40} y2={40} stroke="currentColor" strokeOpacity={0.12} />
          <path d="M0 42 H110 Q134 42 142 16 Q150 40 168 78" fill="none" stroke="var(--scm-trace)" strokeWidth={1.6} />
        </svg>
      </div>
    </Family>
    <Family title="Scroll bar">
      <Spec state="Default"><ScrollBar /></Spec>
      <Spec state="Hover"><ScrollBar state="hover" /></Spec>
      <Spec state="Across"><ScrollBar across /></Spec>
    </Family>
    <Family title="Resize handle">
      <Spec state="Between rows"><div className="scm-ridge w-40 h-2 flex items-center justify-center"><GripHorizontal size={12} /></div></Spec>
      <Spec state="Between columns"><div className="scm-ridge w-2 h-20 flex items-center justify-center" style={{ backgroundImage: 'repeating-linear-gradient(180deg,#8e8995 0 1px,#e6e5ec 1px 2px,transparent 2px 4px)' }}><GripVertical size={12} /></div></Spec>
    </Family>
  </SilverPage>
);

// ---------------------------------------------------------------- chrome

const TABS = ['Tracker', 'Instruments', 'Mixer', 'Disc jockey'] as const;

const ChromePage: React.FC = () => (
  <SilverPage title="Silver chrome">
    <Family title="Toolbar and transport" wide>
      <LampKey on><Play size={14} />Play</LampKey>
      <LampKey><Square size={13} />Stop</LampKey>
      <LampKey><Circle size={13} />Record</LampKey>
      <LampKey on><Repeat size={13} />Loop</LampKey>
      <Field label="Tempo"><Lcd className="w-16">125</Lcd></Field>
      <Field label="Speed"><Lcd className="w-12">06</Lcd></Field>
      <Field label="Position"><Lcd className="w-20">03 / 1A</Lcd></Field>
      <Field label="Pattern"><SelectKey className="w-14 justify-between">07<ChevronDown size={12} /></SelectKey></Field>
      <Field label="Octave"><Lcd className="w-12">3</Lcd></Field>
      <Field label="Master"><FaderAcross value={0.75} width={110} /></Field>
    </Family>
    <Family title="Menu bar">
      <div className="flex flex-col items-start">
        <div className="scm-block flex text-[11px]">
          {['File', 'Edit', 'View', 'Module', 'Instrument', 'Help'].map((m, i) => (
            <span key={m} className="px-3 py-1.5" style={i === 1 ? { background: B.print, color: B.charcoal } : undefined}>{m}</span>
          ))}
        </div>
        <MenuPlate className="ml-10">
          <MenuRow shortcut="Ctrl Z">Undo</MenuRow>
          <MenuRow shortcut="Ctrl Y" state="disabled">Redo</MenuRow>
          <div className="scm-rule" />
          <MenuRow shortcut="Ctrl X">Cut</MenuRow>
          <MenuRow shortcut="Ctrl C" state="hover">Copy</MenuRow>
          <MenuRow shortcut="Ctrl V">Paste</MenuRow>
          <div className="scm-rule" />
          <MenuRow icon={<Check size={12} />}>Follow playback</MenuRow>
          <MenuRow><span className="flex items-center justify-between">Transpose<ChevronRight size={12} /></span></MenuRow>
        </MenuPlate>
      </div>
    </Family>
    <Family title="Hamburger menu">
      <div className="flex flex-col items-start gap-1">
        <Key pressed className="w-8 px-0"><Menu size={15} /></Key>
        <MenuPlate>
          <MenuRow icon={<Folder size={12} />}>Load</MenuRow>
          <MenuRow icon={<Save size={12} />} state="hover">Save</MenuRow>
          <MenuRow icon={<Download size={12} />}>Export</MenuRow>
          <div className="scm-rule" />
          <MenuRow icon={<Settings size={12} />}>Settings</MenuRow>
        </MenuPlate>
      </div>
      <Spec state="Closed"><Key className="w-8 px-0"><Menu size={15} /></Key></Spec>
    </Family>
    <Family title="Tab strip" wide>
      <div role="tablist" className="flex">
        {TABS.map((t, i) => <button key={t} type="button" role="tab" aria-selected={i === 0} className="w-24 text-[10px] font-normal">{t}</button>)}
      </div>
      <Spec state="Small tabs, in a panel">
        <div className="flex gap-1">
          {['Oscillator', 'Filter', 'Envelope'].map((t, i) => <Key key={t} small pressed={i === 1}>{t}</Key>)}
        </div>
      </Spec>
    </Family>
    <Family title="Tooltip">
      <Spec state="Above its key">
        <div className="flex flex-col items-center gap-1">
          <span className="scm-block px-2 py-1 text-[10px]" style={{ borderRadius: 1, boxShadow: '0 2px 4px rgba(0,0,0,.5)' }}>Follow playback <span className="font-mono">F</span></span>
          <Key state="hover" className="w-8 px-0"><Repeat size={13} /></Key>
        </div>
      </Spec>
    </Family>
    <Family title="Popover">
      <div className="scm-plate p-3 flex items-end gap-4">
        <Db303Knob label="Swing" initial={0.5} size="md" />
        <Field label="Humanize"><Toggle on /></Field>
        <Key small variant="primary">Done</Key>
      </div>
    </Family>
    <Family title="Context menu">
      <MenuPlate>
        <MenuRow shortcut="Ctrl I">Insert row</MenuRow>
        <MenuRow state="hover">Interpolate</MenuRow>
        <MenuRow>Mute channel</MenuRow>
        <div className="scm-rule" />
        <MenuRow danger>Clear channel</MenuRow>
      </MenuPlate>
    </Family>
    <Family title="Collapsed panel strip">
      <Spec state="Collapsed">
        <div className="scm-block flex flex-col items-center gap-2 w-7 h-32 py-2" style={{ borderRadius: 1 }}>
          <ChevronRight size={13} />
          <span className="text-[10px]" style={{ writingMode: 'vertical-rl' }}>Instruments</span>
        </div>
      </Spec>
      <Spec state="Open, with its header">
        <div className="w-44">
          <div className="scm-block flex items-center gap-2 px-2 py-1.5 text-[11px]"><ChevronLeft size={13} />Instruments</div>
          <Lcd className="w-full h-16 items-start py-1 font-sans">01 Kick</Lcd>
        </div>
      </Spec>
    </Family>
    <Family title="Status bar" wide>
      <Lcd className="w-full justify-between">
        <span>acid-trip.mod</span><span>ProTracker, 4 channels</span><span>Row 1A</span><span>Octave 3</span><span>MIDI in: none</span><span>48000 Hz</span>
      </Lcd>
    </Family>
    <Family title="Banner" wide>
      <div className="scm-plate flex items-center gap-3 pr-2 w-full" style={{ boxShadow: 'none' }}>
        <span className="self-stretch flex items-center px-2" style={{ background: B.warning, color: B.print }}><AlertTriangle size={14} /></span>
        <span className="flex-1 py-2 text-[11px]">The development server is not running. Changes are not saved to disk.</span>
        <Key small>Retry</Key>
      </div>
      <div className="scm-plate flex items-center gap-3 pr-2 w-full" style={{ boxShadow: 'none' }}>
        <span className="self-stretch flex items-center px-2" style={{ background: B.info, color: B.print }}><Info size={14} /></span>
        <span className="flex-1 py-2 text-[11px]">A new version of DEViLBOX is ready.</span>
        <Key small variant="primary">Reload</Key><Key small variant="ghost">Later</Key>
      </div>
    </Family>
  </SilverPage>
);

// ---------------------------------------------------------------- tracker

const NOTES = ['C-3', '---', 'D#3', '---', 'C-3', '---', '===', '---', 'G-2', '---', 'A#2', '---', 'C-3', 'C-4', '---', '---'];
/** One octave, B down to C: true is a black key. */
const ROLL_KEYS: readonly boolean[] = [false, true, false, true, false, true, false, false, true, false, true, false];
/** Row, start step, length in steps, selected (a lit lamp colour, never a drawn edge). */
const ROLL_NOTES: readonly [number, number, number, boolean][] = [[11, 0, 2, false], [7, 2, 1, true], [4, 4, 3, false], [11, 8, 2, false], [9, 10, 1, false], [2, 12, 4, false]];
const hex = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');
const CHANNELS = ['Kick', 'Bass', 'Acid', 'Pad'] as const;
const INSTRUMENTS = ['Kick 909', 'Bass sub', 'Acid line', 'Pad choir', 'Hat closed', 'Snare tight', 'Stab minor'];
const FILES: readonly [string, boolean][] = [['Amiga', true], ['Chiptunes', true], ['acid-trip.mod', false], ['boing.xm', false], ['devil-inside.fur', false], ['hardcore-2.med', false]];

const Cell: React.FC<{ row: number; channel: number; cursor?: boolean }> = ({ row, channel, cursor }) => {
  const note = NOTES[(row + channel * 5) % NOTES.length];
  const empty = note === '---';
  return (
    <span className={`px-2${cursor ? ' is-selected' : ''}`} style={{ borderLeft: '1px solid rgba(128,128,128,.45)' }}>
      <span style={{ opacity: empty ? 0.55 : 1 }}>{note}</span>{' '}
      <span style={cursor ? undefined : { color: 'var(--scm-inst)' }}>{empty ? '..' : hex(channel + 1)}</span>{' '}
      <span style={cursor ? undefined : { color: 'var(--scm-vol)' }}>{row % 4 === 0 && !empty ? '40' : '..'}</span>{' '}
      <span style={cursor ? undefined : { color: 'var(--scm-fx)' }}>{row % 8 === 2 ? 'A04' : '...'}</span>
    </span>
  );
};

const PIANO_BLACK = [0, 1, 3, 4, 5];

const TrackerPage: React.FC = () => (
  <SilverPage title="Silver tracker">
    <Family title="Pattern grid with channel headers" wide>
      <div className="w-full">
        <div className="flex gap-px pl-9 mb-1">
          {CHANNELS.map((c, i) => (
            <div key={c} className="scm-block flex-1 flex items-center gap-2 px-2 py-1 text-[11px]">
              <Lamp on={i !== 3} />
              <span className="flex-1" style={i === 3 ? { opacity: 0.6 } : undefined}>{i + 1} {c}</span>
              <Key small pressed={i === 3}>Mute</Key>
              <Key small pressed={i === 2}>Solo</Key>
            </div>
          ))}
        </div>
        <div className="scm-lcd font-mono text-xs leading-5 py-1">
          {Array.from({ length: 16 }, (_, row) => (
            <div key={row} className={`flex${row === 6 ? ' is-selected' : row % 4 === 0 ? ' is-beat' : ''}`}>
              <span className="w-9 text-center" style={{ opacity: row % 4 === 0 ? 1 : 0.7 }}>{hex(row)}</span>
              {CHANNELS.map((c, channel) => (
                <span key={c} className={`flex-1 flex${row === 6 && channel === 1 ? ' is-selected' : ''}`}><Cell row={row} channel={channel} cursor={row === 6} /></span>
              ))}
            </div>
          ))}
        </div>
        <div className="flex items-center gap-4 mt-2 text-[10px] scm-dim">
          <span>Cursor row is the inverted line; the edit cell has the focus frame.</span>
          <span className="font-mono"><span style={{ color: 'var(--scm-print)' }}>Note</span> / instrument / volume / effect columns keep their own print colour inside the window.</span>
        </div>
      </div>
    </Family>
    <Family title="Instrument list">
      <div className="w-56">
        <div className="scm-lcd text-xs leading-5 py-1">
          {INSTRUMENTS.map((name, i) => (
            <div key={name} className={`flex gap-2 px-2${i === 2 ? ' is-selected' : ''}`}><span className="font-mono">{hex(i + 1)}</span><span className="flex-1">{name}</span>{i === 2 && <Music size={12} className="self-center" />}</div>
          ))}
        </div>
        <div className="flex gap-1 mt-2"><Key small>Add</Key><Key small>Clone</Key><Key small variant="danger">Delete</Key></div>
      </div>
      <ScrollBar />
    </Family>
    <Family title="File browser">
      <div className="w-64 flex flex-col gap-2">
        <div className="flex gap-1"><Lcd className="flex-1 font-sans">/ songs / mod</Lcd><Lcd className="w-24 font-sans"><Search size={12} />acid</Lcd></div>
        <div className="scm-lcd text-xs leading-5 py-1">
          {FILES.map(([name, folder], i) => (
            <div key={name} className={`flex items-center gap-2 px-2${i === 2 ? ' is-selected' : ''}`}>{folder ? <Folder size={12} /> : <Music size={12} />}<span className="flex-1">{name}</span>{!folder && <span className="font-mono text-[10px]">{12 + i * 7} kB</span>}</div>
          ))}
        </div>
        <div className="flex justify-end gap-1"><Key small variant="ghost">Cancel</Key><Key small variant="primary">Load</Key></div>
      </div>
    </Family>
    <Family title="Sample editor" wide>
      <div className="w-full flex flex-col gap-2">
        <div className="scm-lcd p-1">
          <Wave width={900} height={110} seed={3}>
            <rect x={300} y={0} width={240} height={110} fill="currentColor" fillOpacity={0.14} />
            <line x1={300} x2={300} y1={0} y2={110} stroke="currentColor" /><line x1={540} x2={540} y1={0} y2={110} stroke="currentColor" />
            <text x={304} y={12} fill="currentColor" fontSize={10}>Loop start</text><text x={544} y={12} fill="currentColor" fontSize={10}>Loop end</text>
          </Wave>
        </div>
        <div className="flex items-end gap-3 flex-wrap">
          <Key small pressed>Loop</Key><Key small>Reverse</Key><Key small>Normalize</Key><Key small>Crop</Key><Key small state="disabled">Undo</Key>
          <Field label="Loop start"><Lcd className="w-20">004B00</Lcd></Field>
          <Field label="Loop end"><Lcd className="w-20">008700</Lcd></Field>
          <Field label="Volume"><Lcd className="w-12">64</Lcd></Field>
          <Field label="Fine tune"><Lcd className="w-12">+2</Lcd></Field>
          <ScrollBar across />
        </div>
      </div>
    </Family>
    <Family title="Virtual keyboard" wide>
      <div className="relative flex" style={{ height: 96 }}>
        {Array.from({ length: 21 }, (_, i) => (
          <div key={i} className={`scm-wkey w-9 flex items-end justify-center pb-1.5 text-[10px]${i === 9 ? ' is-down' : ''}`}>{i % 7 === 0 ? `C${2 + i / 7}` : ''}</div>
        ))}
        {Array.from({ length: 21 }, (_, i) => (PIANO_BLACK.includes(i % 7) && i < 20 ? <div key={i} className="scm-bkey absolute top-0 w-5" style={{ left: (i + 1) * 40 - 12, height: 58 }} /> : null))}
      </div>
      <Field label="Octave"><div className="flex gap-1"><Key small><ChevronLeft size={12} /></Key><Lcd className="w-10 h-6">3</Lcd><Key small><ChevronRight size={12} /></Key></div></Field>
    </Family>
    <Family title="Piano roll" wide>
      <div className="flex" style={{ height: 12 * 14 }}>
        <div className="relative flex flex-col w-14">
          {ROLL_KEYS.map((sharp, i) => (
            <div key={i} className={`${sharp ? 'scm-bkey' : 'scm-wkey'} flex-1 flex items-center px-1 text-[9px]${i === 7 ? ' is-down' : ''}`} style={{ margin: 0, width: sharp ? '62%' : '100%' }}>{i === 11 ? 'C3' : ''}</div>
          ))}
        </div>
        <div className="scm-lcd relative flex-1 flex flex-col">
          {ROLL_KEYS.map((sharp, i) => <div key={i} className={`flex-1${sharp ? ' is-beat' : ''}`} />)}
          {ROLL_NOTES.map(([row, start, length, selected]) => (
            <div key={`${row}-${start}`} className="absolute" style={{ top: row * 14 + 1, height: 12, left: `${start * 6.25}%`, width: `${length * 6.25}%`, background: selected ? 'var(--scm-lamp)' : 'var(--scm-lcd-print)' }} />
          ))}
        </div>
      </div>
    </Family>
  </SilverPage>
);

// ---------------------------------------------------------------- mixer and disc jockey

const STRIPS: readonly [string, number, number, boolean, boolean][] = [['Kick', 0.72, 9, false, false], ['Bass', 0.6, 7, false, true], ['Acid', 0.8, 11, false, false], ['Pad', 0.4, 0, true, false]];
const HOT_CUES = ['#e0453a', '#e09a2a', '#3aa655', '#3a7fe0'];

const MixerPage: React.FC = () => (
  <SilverPage title="Silver mixer and disc jockey">
    <Family title="Mixer strip">
      {[...STRIPS, ['Master', 0.75, 10, false, false] as const].map(([name, level, meter, mute, solo]) => (
        <div key={name} className="flex flex-col items-center gap-2 w-[72px]">
          <span className="scm-block w-full text-center text-[10px] py-1">{name}</span>
          <Db303Knob label="Pan" initial={0.5} size="md" />
          <div className="flex items-end gap-2"><Meter level={meter} /><Fader value={level} height={120} /></div>
          <Lcd className="w-14 h-6 justify-center text-[10px]">{mute ? 'Muted' : `${Math.round(level * 24 - 18)} dB`}</Lcd>
          <div className="flex gap-1"><Key small pressed={mute} className="px-1.5">Mute</Key><Key small pressed={solo} className="px-1.5">Solo</Key></div>
        </div>
      ))}
    </Family>
    <Family title="Disc jockey deck">
      <div className="flex flex-col gap-2 w-full">
        <div className="flex gap-2">
          <Lcd className="flex-1 font-sans justify-between"><span>acid-trip.mod</span><span className="font-mono">125.0 BPM</span></Lcd>
          <Lcd className="w-14 justify-center">8A</Lcd><Lcd className="w-20 justify-center">-02:14</Lcd>
        </div>
        <div className="scm-lcd p-1"><Wave width={520} height={56} seed={7}><line x1={180} x2={180} y1={0} y2={56} stroke="currentColor" strokeWidth={2} /></Wave></div>
        <div className="flex items-center gap-4">
          <svg width={150} height={150} viewBox="-75 -75 150 150">
            <circle r={73} fill="#1a1a1d" stroke="#000" /><circle r={66} fill="#0c0c0e" />
            {[58, 50, 42, 34].map((r) => <circle key={r} r={r} fill="none" stroke="#fff" strokeOpacity={0.09} />)}
            <circle r={24} fill={B.charcoal} /><circle r={3} fill="#c9c9cf" />
            <line y1={-24} y2={-66} stroke="var(--scm-trace)" strokeWidth={2} transform="rotate(38)" />
          </svg>
          <div className="flex flex-col gap-2">
            <div className="flex gap-1.5">
              {HOT_CUES.map((c, i) => <Key key={c} small className="w-8 px-0"><span className="w-2 h-2" style={{ background: c }} />{i + 1}</Key>)}
            </div>
            <div className="flex gap-3"><LampKey>Cue</LampKey><LampKey on><Play size={13} />Play</LampKey><LampKey on>Sync</LampKey></div>
            <div className="flex gap-1"><Key small>Loop 4</Key><Key small pressed>Loop 8</Key><Key small>Key lock</Key></div>
          </div>
          <Field label="Pitch"><Fader value={0.55} height={130} /></Field>
          <div className="flex flex-col gap-1">{['High', 'Middle', 'Low'].map((b, i) => <Db303Knob key={b} label={b} initial={0.5 - i * 0.1} size="md" />)}</div>
        </div>
        <Field label="Crossfader"><FaderAcross value={0.35} width={260} /></Field>
      </div>
    </Family>
    <Family title="Synth editor shell" wide>
      <div className="w-full flex flex-col gap-2">
        <div className="flex items-end gap-3">
          <Field label="Instrument"><Lcd className="w-44 font-sans">03 Acid line</Lcd></Field>
          <Field label="Preset"><SelectKey className="w-44 justify-between">Squelch lead<ChevronDown size={13} /></SelectKey></Field>
          <Key small><ChevronLeft size={12} /></Key><Key small><ChevronRight size={12} /></Key>
          <span className="flex-1" />
          <Badge tone="info">Open303</Badge>
          <Key small><Save size={12} />Save preset</Key><Key small className="w-6 px-0"><X size={12} /></Key>
        </div>
        <div className="flex gap-2">
          <div className="scm-lcd p-1"><Wave width={300} height={96} seed={11} /></div>
          <div className="db303-groove flex-1"><h2 className="text-[11px] font-medium">Oscillator</h2><div className="p-2 flex gap-3 items-end">
            <Db303Knob label="Tuning" initial={0.5} size="md" /><Db303Knob label="Pulse width" initial={0.3} size="md" />
            <Switch3 position={0} labels={['Saw', 'Square', 'Mix']} />
          </div></div>
          <div className="db303-groove flex-1"><h2 className="text-[11px] font-medium">Filter</h2><div className="p-2 flex gap-3 items-end">
            <Db303Knob label="Cutoff" initial={0.62} size="lg" /><Db303Knob label="Resonance" initial={0.7} size="lg" /><Db303Knob label="Envelope" initial={0.45} size="md" />
          </div></div>
          <div className="db303-groove flex-1"><h2 className="text-[11px] font-medium">Envelope</h2><div className="p-2 flex gap-3 items-end">
            <Db303Knob label="Decay" initial={0.4} size="md" /><Db303Knob label="Accent" initial={0.8} size="md" /><Field label="Slide"><Toggle on /></Field>
          </div></div>
        </div>
      </div>
    </Family>
  </SilverPage>
);

// ---------------------------------------------------------------- dialogs

const TOASTS: readonly [keyof typeof SILVER_BLOCKS, React.ReactNode, string][] = [
  ['success', <Check key="s" size={14} />, 'Song saved'],
  ['error', <X key="e" size={14} />, 'Could not load the file'],
  ['warning', <AlertTriangle key="w" size={14} />, 'This format is read only'],
  ['info', <Info key="i" size={14} />, 'MIDI device connected'],
];

const Dialog: React.FC<{ title: string; width?: number; children: React.ReactNode; footer: React.ReactNode }> = ({ title, width = 340, children, footer }) => (
  <div className="scm-plate" style={{ width }}>
    <div className="scm-block flex items-center gap-2 pl-3 pr-1 py-1 text-xs"><span className="flex-1">{title}</span><Key small className="w-6 px-0"><X size={12} /></Key></div>
    <div className="p-3 flex flex-col gap-3 text-[11px]">{children}</div>
    <div className="flex justify-end gap-2 px-3 pb-3">{footer}</div>
  </div>
);

const DialogsPage: React.FC = () => (
  <SilverPage title="Silver dialogs">
    <Family title="Modal">
      <div className="scm-scrim p-5">
        <Dialog title="Song settings" footer={<><Key variant="ghost">Cancel</Key><Key variant="primary">Save</Key></>}>
          <Field label="Song name"><Lcd state="focus" className="font-sans">Acid trip<span className="w-px h-4 bg-current" /></Lcd></Field>
          <div className="flex gap-3"><Field label="Tempo"><Lcd className="w-16">125</Lcd></Field><Field label="Speed"><Lcd className="w-12">06</Lcd></Field><Field label="Amiga filter"><Toggle on /></Field></div>
        </Dialog>
      </div>
    </Family>
    <Family title="Confirm dialog">
      <div className="scm-scrim p-5">
        <Dialog title="Delete instrument" width={300} footer={<><Key variant="ghost">Cancel</Key><Key variant="danger">Delete</Key></>}>
          <span>Delete "Acid line"? Three patterns use it. This cannot be undone.</span>
        </Dialog>
      </div>
    </Family>
    <Family title="Toast">
      <div className="flex flex-col gap-2">
        {TOASTS.map(([tone, icon, text]) => (
          <div key={tone} className="scm-plate flex items-center gap-3 pr-1 w-72">
            <span className="self-stretch flex items-center px-2" style={{ background: B[tone], color: B.print }}>{icon}</span>
            <span className="flex-1 py-2 text-[11px]">{text}</span>
            <Key small variant="ghost" className="w-6 px-0"><X size={12} /></Key>
          </div>
        ))}
      </div>
    </Family>
    <Family title="Synth error dialog">
      <Dialog title="Synth error" footer={<><Key variant="ghost">Copy details</Key><Key variant="primary">Close</Key></>}>
        <div className="flex items-center gap-2"><span className="flex items-center p-1" style={{ background: B.error, color: B.print }}><AlertTriangle size={14} /></span>The synth "Open303" could not start.</div>
        <div className="scm-lcd font-mono text-[10px] leading-4 p-2">AudioWorklet: module not found<br />open303.worklet.js (404)</div>
      </Dialog>
    </Family>
    <Family title="Bottom sheet">
      <div className="scm-scrim pt-10 w-[320px]">
        <div className="scm-plate" style={{ boxShadow: '0 -6px 14px rgba(0,0,0,.4)' }}>
          <div className="flex justify-center py-2"><div className="scm-ridge w-12 h-1.5" /></div>
          <div className="px-3 pb-1 text-xs font-medium">Channel 3, Acid</div>
          <MenuRow icon={<Circle size={12} />}>Mute</MenuRow>
          <MenuRow icon={<Music size={12} />} state="hover">Solo</MenuRow>
          <MenuRow icon={<Settings size={12} />}>Channel effects</MenuRow>
          <div className="scm-rule" />
          <MenuRow danger>Clear channel</MenuRow>
          <div className="p-3"><Key className="w-full">Close</Key></div>
        </div>
      </div>
    </Family>
    <Family title="File upload dialog">
      <Dialog title="Load ROM file" footer={<><Key variant="ghost">Cancel</Key><Key variant="primary" state="disabled">Load</Key></>}>
        <div className="scm-drop flex flex-col items-center gap-2 py-6"><Download size={18} /><span>Drop the ROM file here, or</span><Key small>Choose file</Key></div>
      </Dialog>
    </Family>
  </SilverPage>
);

export interface SilverMockScreen { id: string; title: string; tradeOff: string; Component: React.FC }

/** Gallery entries; MobileMockPage spreads them into its list. */
export const SILVER_MOCK_SCREENS: readonly SilverMockScreen[] = [
  { id: 'silver-controls', title: 'Silver: controls', tradeOff: 'Button, toggle, switch, knob, fader, select, fields, badge, scroll bar and resize handle, with their states.', Component: ControlsPage },
  { id: 'silver-chrome', title: 'Silver: chrome', tradeOff: 'Toolbar and transport, menus, tab strip, tooltip, popover, panel strip, status bar and banners.', Component: ChromePage },
  { id: 'silver-tracker', title: 'Silver: tracker', tradeOff: 'Pattern grid with channel headers, instrument list, file browser, sample editor and virtual keyboard.', Component: TrackerPage },
  { id: 'silver-mixer-dj', title: 'Silver: mixer and disc jockey', tradeOff: 'Mixer strips, a disc jockey deck and the synth editor shell.', Component: MixerPage },
  { id: 'silver-dialogs', title: 'Silver: dialogs', tradeOff: 'Modal, confirm, toasts, error dialog, bottom sheet and file upload.', Component: DialogsPage },
];
