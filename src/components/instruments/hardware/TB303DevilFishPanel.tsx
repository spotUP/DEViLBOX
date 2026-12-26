/**
 * The TB-303 hardware panel: a drawn silver 303 with the control layout of a Devil Fish unit.
 *
 * Owner 2026-12-26: "the 303 has no realistic ui in the modern theme". This is the DB303 panel of every theme except
 * the Silver 303 themes (those keep JC303StyledKnobPanel exactly) and a phone in portrait (DB303PhonePanel).
 * Every control comes from the one table the phone panel uses (db303PhoneControls) and writes through useDB303Panel,
 * so no handler, range, default or format exists twice. Controls a real unit has stand where the reference unit has
 * them; controls no real unit has (Mojo, Korg filter, LFO, effects) are pages in the lower section, where the unit
 * has its keyboard (the step row under the panel is the sequencer). No knob is ever hidden by a switch: the Korg
 * knobs stay on the Mojo page while the Korg filter is off.
 *
 * Inventory: thoughts/shared/research/tb303-devilfish-parameter-audit-2026-12-26.md (75 of 75 controls).
 * Every case, legend and knob colour comes from one table (TB303CaseColours). Decorative hardware palette.
 */
import React, { memo, useLayoutEffect, useRef } from 'react';
import { Lightbulb } from 'lucide-react';
import { Knob } from '@components/controls/Knob';
import { KnobFaceContext, type KnobFace } from '@components/controls/knobFace';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { Button } from '@components/ui/Button';
import { CURRENT_VERSION } from '@generated/changelog';
import {
  DB303_SILVER, FLAKE_IMAGE, SILVER_POOL, SILVER_SHADE, SILVER_KEY, SILVER_KEY_DOWN, SILVER_LAMP_ON, SILVER_LAMP_OFF,
} from '@components/mobile-mock/Db303SilverLook';
import { tb303KnobTone } from '../controls/TB303ClassicKnobs';
import { DB303Scope, DB303DiagnosticsOverlay, useDB303QuickTip } from '../controls/JC303StyledKnobPanel';
import { db303PhoneControls, type DB303PhoneControl } from '../controls/DB303PhonePanel';
import { useDB303Panel } from '../controls/useDB303Panel';
import type { DB303Panel, DB303PanelProps, TB303Tab } from '../controls/useDB303Panel';

/** The size the panel is drawn at (PanelFill zooms it to its host). */
export const TB303_HARDWARE_WIDTH = 1000;
export const TB303_HARDWARE_HEIGHT = 600;

/** Every colour of the drawn unit. One table per case colour; the drawing has no other case, legend or knob colour. */
export interface TB303CaseColours {
  /** shown in the case colour choice */
  name: string;
  /** the painted case */
  body: string;
  /** printed legends and scale marks on the case */
  ink: string;
  /** the printed blocks (page keys, section names) and the words on them */
  block: string;
  blockInk: string;
  /** knob skirt and cap */
  skirt: string;
  cap: string;
  /** pointer line of a knob, and of a knob a player turns live */
  pointer: string;
  livePointer: string;
}

export const TB303_SILVER_CASE: TB303CaseColours = {
  name: 'Silver', body: '#c6c4cf', ink: '#1d1c20', block: '#38383b', blockInk: '#f4f4f6',
  skirt: '#3b3b41', cap: '#dedee2', pointer: '#c81e16', livePointer: '#d9480f',
};

const caseVars = (c: TB303CaseColours): React.CSSProperties => ({
  ...DB303_SILVER,
  '--hw-body': c.body, '--hw-ink': c.ink, '--hw-block': c.block, '--hw-block-ink': c.blockInk, '--hw-skirt': c.skirt, '--hw-cap': c.cap,
  // the shared controls take their inks from the tokens: legends, and the pointer of a plain and of a live knob
  '--color-text': c.ink, '--color-text-secondary': c.ink, '--color-text-muted': c.ink,
  '--color-accent': c.pointer, '--color-accent-highlight': c.livePointer,
} as React.CSSProperties);

const PAINT = `${FLAKE_IMAGE} 0 0/160px 160px,${SILVER_POOL},${SILVER_SHADE},var(--hw-body)`;
const WINDOW = 'border:1px solid #0c0c0e;border-radius:2px;background-color:#1b1a1f;box-shadow:inset 2px 3px 5px rgba(0,0,0,.8),0 1px 0 rgba(255,255,255,.75),0 -1px 0 rgba(0,0,0,.3)';
const CSS = `
.tb303hw{position:relative;display:flex;flex-direction:column;width:100%;min-height:${TB303_HARDWARE_HEIGHT}px;border-radius:6px;color:var(--hw-ink);user-select:none;background:${PAINT};
box-shadow:inset 0 2px 0 rgba(255,255,255,.75),inset 2px 0 0 rgba(255,255,255,.4),inset -2px 0 0 rgba(0,0,0,.18),inset 0 -4px 0 rgba(0,0,0,.28),0 0 0 1px #0b0a0d,0 5px 12px rgba(0,0,0,.5)}
.tb303hw .hw-band{display:flex;align-items:flex-end;justify-content:space-between;gap:4px;padding:10px 18px 8px;border-bottom:1px solid rgba(0,0,0,.32);box-shadow:0 1px 0 rgba(255,255,255,.6)}
.tb303hw .hw-top{align-items:center;justify-content:flex-start;gap:14px;padding:9px 18px 8px}
.tb303hw .hw-title{font-size:22px;font-weight:300;line-height:1;padding-bottom:2px;border-bottom:4px double var(--hw-ink);white-space:nowrap}
.tb303hw .hw-print{font-size:10px;line-height:1.1;text-align:center;color:var(--hw-ink)}
.tb303hw .hw-field{display:flex;flex-direction:column;align-items:center;gap:4px}
.tb303hw .hw-top .hw-field{flex-direction:row;gap:6px}
.tb303hw .hw-pair{display:flex;flex-direction:column;align-items:center;gap:8px;padding:0 4px}
.tb303hw .hw-box{display:flex;align-items:flex-end;gap:6px;padding:6px 8px 4px;border:1.5px solid var(--hw-ink);border-radius:3px}
.tb303hw .hw-select{min-width:86px;min-height:24px;padding:2px 4px 2px 8px;font-size:11px;color:#14161a;background-color:#bcc4ba;background-image:linear-gradient(180deg,#a3aba2 0,#bcc4ba 7px);border:1px solid #1c1c20;border-radius:2px;box-shadow:inset 2px 3px 4px rgba(0,0,0,.45),0 1px 0 rgba(255,255,255,.75)}
.tb303hw .hw-glass{position:relative;flex:1 1 200px;min-width:200px;align-self:center;height:92px;margin:0 8px;padding:5px 6px;overflow:hidden;${WINDOW}}
.tb303hw .hw-keys{display:flex;flex-wrap:wrap;justify-content:center;gap:7px}
.tb303hw .hw-key{${SILVER_KEY};height:auto;min-height:26px;padding:3px 8px 3px 20px;position:relative;font-size:11px;font-weight:400;color:#232126;transition:none}
.tb303hw .hw-key::before{content:"";position:absolute;left:7px;top:50%;width:7px;height:7px;margin-top:-3.5px;border-radius:50%;${SILVER_LAMP_OFF}}
.tb303hw .hw-key[aria-pressed=true]{${SILVER_KEY_DOWN}}
.tb303hw .hw-key[aria-pressed=true]::before{${SILVER_LAMP_ON}}
.tb303hw .hw-lower{display:flex;flex-direction:column;flex:1 1 auto;margin:10px 14px 0;border:1px solid rgba(0,0,0,.45);border-radius:2px;box-shadow:inset 1px 1px 0 rgba(255,255,255,.8),inset -1px -1px 0 rgba(0,0,0,.2),0 1px 0 rgba(255,255,255,.7)}
.tb303hw [role=tablist]{display:flex;align-items:stretch;gap:4px;padding:5px 6px 0}
.tb303hw [role=tab]{position:relative;flex:0 0 auto;min-width:104px;height:30px;padding:0 10px 0 26px;border:0;border-radius:1px;font-size:11px;font-weight:400;text-align:left;color:var(--hw-block-ink);background:var(--hw-block);box-shadow:inset 0 0 0 1.5px rgba(0,0,0,.6);transition:none}
.tb303hw [role=tab]::before{content:"";position:absolute;left:9px;top:50%;width:8px;height:8px;margin-top:-4px;border-radius:50%;${SILVER_LAMP_OFF}}
.tb303hw [role=tab][aria-selected=true]::before{${SILVER_LAMP_ON}}
.tb303hw .hw-on{position:absolute;right:6px;top:5px;width:5px;height:5px;border-radius:50%;background:#4a4a4e}
.tb303hw .hw-on[data-on=true]{background:#ffb347;box-shadow:0 0 4px 1px rgba(255,179,71,.8)}
.tb303hw .hw-page-number{margin-left:auto;align-self:center;padding-right:4px;font-size:10px}
.tb303hw [role=tabpanel]{display:flex;flex-wrap:wrap;align-items:flex-end;align-content:center;justify-content:center;gap:10px 8px;height:${212}px;padding:8px 10px;overflow:hidden}
.tb303hw .hw-lip{display:flex;align-items:center;gap:8px;height:30px;padding:0 20px 4px;font-size:10px}
.tb303hw .hw-lip button{padding:0 3px;font-size:12px;color:var(--hw-ink);background:none;border:0}
.tb303hw .hw-tip{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tb303hw .knob-container{gap:2px}
.tb303hw .knob-body{background:none!important;box-shadow:none!important;border:0!important}
.tb303hw .knob-body>svg:not(.tb303hw-face),.tb303hw .knob-pixel{opacity:0}
.tb303hw [data-disabled] .tb303hw-face{opacity:.45}
.tb303hw .knob-label{max-width:84px;font-size:10px;line-height:1.1;white-space:normal;text-align:center;color:var(--hw-ink)}
.tb303hw .knob-value{font-size:10px;color:var(--hw-ink)}
.tb303hw .toggle-label{max-width:84px;line-height:1.1;white-space:normal;text-align:center;color:var(--hw-ink)}
.tb303hw .toggle-switch{background:#1b1a1f!important;border:1px solid #0c0c0e!important;border-radius:2px!important;box-shadow:inset 1px 2px 3px rgba(0,0,0,.8),0 1px 0 rgba(255,255,255,.7)}
.tb303hw .toggle-switch.toggle-on{background:#c2271f!important}
.tb303hw .toggle-thumb{border-radius:1px!important;background:linear-gradient(168deg,#fbfbfc 0%,#d3d3d7 60%,#bcbcc0 100%)!important;box-shadow:0 0 0 1px #0e0e10}
`;

/** Scale marks printed round a knob: 11, the middle one heavier. */
const MARKS = Array.from({ length: 11 }, (_, i) => -150 + i * 30);
const angle = (norm: number): string => `rotate(${-150 + 300 * norm})`;

/** The drawn knob: printed scale, dark skirt, light cap and a pointer line that turns. Colours from the case table. */
const HardwareKnobFace: KnobFace = ({ px, norm, writer }) => {
  const turn = useRef<SVGGElement>(null);
  useLayoutEffect(() => {
    writer.current = (next) => turn.current?.setAttribute('transform', angle(next));
    return () => { writer.current = null; };
  }, [writer]);
  return (
    <svg className="tb303hw-face" width={px} height={px} viewBox="-50 -50 100 100" aria-hidden style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'visible' }}>
      {MARKS.map((a) => <line key={a} y1={-43} y2={-49} stroke="var(--hw-ink)" strokeWidth={a === 0 ? 2.6 : 1.3} transform={`rotate(${a})`} />)}
      <circle cx={2} cy={3} r={41} fill="url(#tb303hw-shadow)" />
      <circle r={37} fill="var(--hw-skirt)" />
      <circle r={37} fill="url(#tb303hw-light)" />
      <circle r={25.5} fill="rgba(0,0,0,.45)" />
      <circle r={24} fill="var(--hw-cap)" />
      <circle r={24} fill="url(#tb303hw-light)" />
      <g ref={turn} transform={angle(norm)}>
        <line y1={-5} y2={-23} stroke="var(--knob-pointer, var(--color-accent))" strokeWidth={4} strokeLinecap="round" />
        <line y1={-27} y2={-36} stroke="var(--hw-cap)" strokeWidth={3} />
      </g>
    </svg>
  );
};

const Defs: React.FC = () => (
  <>
    <style>{CSS}</style>
    <svg width={0} height={0} aria-hidden style={{ position: 'absolute' }}>
      <defs>
        <radialGradient id="tb303hw-shadow"><stop offset="0.84" stopColor="#0a0810" stopOpacity={0.6} /><stop offset="0.94" stopColor="#0a0810" stopOpacity={0.22} /><stop offset="1" stopColor="#0a0810" stopOpacity={0} /></radialGradient>
        {/* the lamp is upper left: a part is lit there and shaded lower right */}
        <linearGradient id="tb303hw-light" x1="0.2" y1="0.1" x2="0.8" y2="0.95"><stop offset="0" stopColor="#fff" stopOpacity={0.5} /><stop offset="0.5" stopColor="#fff" stopOpacity={0.05} /><stop offset="1" stopColor="#000" stopOpacity={0.3} /></linearGradient>
      </defs>
    </svg>
  </>
);

/** The tab words of the DB303 panel outside the Silver themes (db303SilverTabWords.test.tsx). */
const TABS: ReadonlyArray<{ id: TB303Tab; label: string }> = [
  { id: 'osc', label: 'OSC' }, { id: 'mojo', label: 'MOJO' }, { id: 'lfo', label: 'LFO' }, { id: 'devilfish', label: 'DEVILFISH' }, { id: 'fx', label: 'FX' },
];

const Control: React.FC<{ control: DB303PhoneControl; off: DB303Panel['off']; size?: 'sm' | 'md' | 'lg' }> = ({ control: c, off, size = 'md' }) => {
  const disabled = c.kind === 'select' && c.never ? false : off(c.key);
  switch (c.kind) {
    case 'knob':
      return <Knob disabled={disabled} paramKey={c.param} value={c.value} min={c.min} max={c.max} step={c.step} defaultValue={c.def} bipolar={c.bipolar}
        onChange={c.set} label={c.label} size={size} tone={c.key ? tb303KnobTone(c.key) : undefined} formatValue={c.fmt} />;
    case 'toggle':
      return <Toggle disabled={disabled} label={c.label} value={c.value} onChange={c.set} />;
    case 'select':
      return (
        <label className="hw-field">
          <span className="hw-print">{c.label}</span>
          <CustomSelect disabled={disabled} value={c.value} onChange={c.set} options={c.options} placeholder={c.placeholder} title={c.label} className="hw-select" />
        </label>
      );
    case 'buttons':
      return (
        <div role="group" aria-label={c.label} className="hw-field">
          <span className="hw-print">{c.label}</span>
          <div className="hw-keys">
            {c.options.map((o) => (
              <Button key={o.value} variant="default" size="sm" aria-pressed={c.value === o.value} disabled={disabled} onClick={() => c.set(o.value)} className="hw-key">{o.label}</Button>
            ))}
          </div>
        </div>
      );
  }
};

export interface TB303DevilFishPanelProps extends DB303PanelProps {
  /** the case colour; silver when left out */
  colours?: TB303CaseColours;
}

export const TB303DevilFishPanel: React.FC<TB303DevilFishPanelProps> = memo(({ colours = TB303_SILVER_CASE, ...props }) => {
  const p = useDB303Panel(props);
  const { title, instrumentId, headerActions, isBuzz3o3 = false } = props;
  const { tip, cycleTip } = useDB303QuickTip();
  const controls = db303PhoneControls(p, props);
  const tabs = TABS.filter((t) => !(isBuzz3o3 && (t.id === 'lfo' || t.id === 'fx')));

  // Controls the real unit has stand on the case; a page keeps the rest of its section.
  const onCase = new Set<DB303PhoneControl>();
  const find = (section: keyof typeof controls, label: string): DB303PhoneControl | undefined => controls[section].find((c) => c.label === label);
  const place = (c: DB303PhoneControl | undefined, size?: 'sm' | 'md' | 'lg'): React.ReactNode => {
    if (!c) return null;
    onCase.add(c);
    return <Control key={c.label} control={c} off={p.off} size={size} />;
  };
  const knobRow = (
    <div className="hw-band" data-section="knobs">
      {['Tone', 'Cutoff', 'Resonance', 'Envelope Modulation', 'Decay', 'Accent'].map((label) => place(find('classic', label)))}
      <div className="hw-pair">{place(find('classic', 'Wide Cutoff'))}{place(find('classic', 'Wide Envelope Modulation'))}</div>
      {['Soft Attack', 'Normal Decay', 'Accent Decay', 'Filter Tracking'].map((label) => place(find('devilfish', label)))}
      {!isBuzz3o3 && place(find('fx', 'Overdrive Amount'))}
    </div>
  );
  const secondRow = (
    <div className="hw-band" data-section="switches">
      <div className="hw-box">{place(find('osc', 'Sub Oscillator'))}{place(controls.osc[0])}</div>
      <div className="hw-glass">
        {instrumentId !== undefined && <><DB303Scope config={p.config} instrumentId={instrumentId} /><DB303DiagnosticsOverlay instrumentId={instrumentId} /></>}
      </div>
      {place(find('devilfish', 'Slide'))}
      <div className="hw-pair">{place(find('devilfish', 'Speed'))}{place(find('devilfish', 'Muffler'))}</div>
      <div className="hw-pair">{place(find('devilfish', 'Accent Sweep'))}{place(find('devilfish', 'High Resonance'))}</div>
      {place(find('devilfish', 'Filter FM'))}
      <div className="hw-box">{place(find('classic', 'Level'), 'lg')}</div>
    </div>
  );
  const page = controls[p.effectiveTab].filter((c) => !onCase.has(c));

  return (
    <KnobFaceContext.Provider value={HardwareKnobFace}>
      <div className="db303-editor tb303hw" data-tb303-hardware style={caseVars(colours)}>
        <Defs />
        <div className="hw-band hw-top" data-section="header">
          <span className="hw-title">{title ?? ((p.config.engineType ?? 'db303') === 'jc303' ? 'JC-303' : 'DB-303')}</span>
          {controls.header.map((c) => <Control key={c.label} control={c} off={p.off} />)}
          {headerActions && <div className="ml-auto flex items-center gap-1">{headerActions}</div>}
        </div>
        {knobRow}
        {secondRow}
        <div className="hw-lower">
          <div role="tablist">
            {tabs.map((t) => (
              <Button key={t.id} role="tab" variant="default" size="sm" aria-selected={p.effectiveTab === t.id} onClick={() => p.setActiveTab(t.id)}>
                {t.label}
                {t.id === 'lfo' && <span className="hw-on" data-on={p.config.lfo?.enabled || false} />}
                {t.id === 'fx' && <span className="hw-on" data-on={!!(p.config.chorus?.mode || p.config.delay?.mix)} />}
              </Button>
            ))}
            {/* Page number for a MIDI controller */}
            <span className="hw-page-number font-mono">{tabs.findIndex((t) => t.id === p.effectiveTab) + 1}/{tabs.length}</span>
          </div>
          <div role="tabpanel" data-section={p.effectiveTab}>
            {page.map((c) => <Control key={c.label} control={c} off={p.off} size="sm" />)}
          </div>
        </div>
        <div className="hw-lip">
          <Lightbulb size={12} className="flex-shrink-0" aria-hidden />
          <button type="button" aria-label="Previous tip" onClick={() => cycleTip(-1)}>&lsaquo;</button>
          <span className="hw-tip" title={tip}>{tip}</span>
          <button type="button" aria-label="Next tip" onClick={() => cycleTip(1)}>&rsaquo;</button>
          <span className="font-mono text-[9px] flex-shrink-0">V{CURRENT_VERSION}</span>
        </div>
      </div>
    </KnobFaceContext.Provider>
  );
});
TB303DevilFishPanel.displayName = 'TB303DevilFishPanel';
