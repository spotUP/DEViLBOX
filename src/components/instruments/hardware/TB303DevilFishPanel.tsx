/**
 * The TB-303 hardware panel: the silver 303 of the Silver themes (its case, knobs, keys, lamps, selectors and
 * windows, all from Db303SilverLook) with the controls of a Devil Fish unit added.
 *
 * Owner 2026-12-26: "it should have the real 303 design/look we already have most of it in the silver themes".
 * This is the DB303 panel of every theme except the Silver 303 themes (those keep JC303StyledKnobPanel exactly) and
 * a phone in portrait (DB303PhonePanel). Nothing of the look is drawn here: the case bands, the plate, the scope
 * window, the key paint and the tab keys are the `.db303s` style sheet of Db303SilverDefs, the knobs are
 * Db303KnobFace (large for the 303's own knob row and Level), switches are Db303Switch, short selects Db303Selector.
 * This file only places them: the 303's knob row on the top band, the Devil Fish knobs and switches on the middle
 * band beside the page keys, and in the key section the page of the chosen key and the step keys (AcidStepSlot).
 * Every control comes from the one table the phone panel uses (db303PhoneControls) and writes through useDB303Panel.
 * No knob is ever hidden by a switch: the Korg knobs stay on the Mojo page while the Korg filter is off.
 *
 * Inventory and part list: thoughts/shared/research/tb303-devilfish-parameter-audit-2026-12-26.md (75 of 75).
 */
import React, { memo } from 'react';
import { Lightbulb } from 'lucide-react';
import { Knob } from '@components/controls/Knob';
import { KnobFaceContext, type KnobFace } from '@components/controls/knobFace';
import { CustomSelect } from '@components/common/CustomSelect';
import { Button } from '@components/ui/Button';
import { CURRENT_VERSION } from '@generated/changelog';
import {
  DB303_SILVER, Db303KnobFace, Db303KnobFaceLarge, Db303Selector, Db303SilverDefs, Db303Switch, SILVER_BLOCK, SILVER_KEY, SILVER_KEY_DOWN, SILVER_LAMP_ON, SILVER_LAMP_OFF,
} from '@components/mobile-mock/Db303SilverLook';
import { tb303KnobTone } from '../controls/TB303ClassicKnobs';
import { DB303Scope, DB303DiagnosticsOverlay, useDB303QuickTip } from '../controls/JC303StyledKnobPanel';
import { db303PhoneControls, type DB303PhoneControl } from '../controls/DB303PhonePanel';
import { useDB303Panel } from '../controls/useDB303Panel';
import type { DB303Panel, DB303PanelProps, TB303Tab } from '../controls/useDB303Panel';
import { AcidStepSlot } from './AcidStepRow';

/** The size the panel is drawn at (PanelFill zooms it to its host): wide and low, like the unit. */
export const TB303_HARDWARE_WIDTH = 1440;
export const TB303_HARDWARE_HEIGHT = 560;

/**
 * The paint of one case colour: the case edge and its three bands (Db303SilverLook reads them, and is the silver
 * paint when they are not set). Print, keys and knobs are the silver unit's on every case.
 */
export interface TB303CaseColours {
  /** shown in the case colour choice */
  name: string;
  edge: string;
  top: string;
  middle: string;
  keys: string;
}

export const TB303_SILVER_CASE: TB303CaseColours = { name: 'Silver', edge: '#b4b1be', top: '#cbc9d4', middle: '#bbb8c5', keys: '#c6c6d2' };

const caseVars = (c: TB303CaseColours): React.CSSProperties => ({
  ...DB303_SILVER, '--db303-case': c.edge, '--db303-top': c.top, '--db303-mid': c.middle, '--db303-kb': c.keys,
} as React.CSSProperties);

/** Placement only. Every paint is the silver style sheet's; the two lamp paints are its exports. */
const CSS = `
.db303s.tb303hw{display:flex;flex-direction:column;width:100%;min-height:${TB303_HARDWARE_HEIGHT}px;padding:5px 7px 9px;border-radius:6px;user-select:none}
.tb303hw .db303-case{flex:1 1 auto;display:flex;flex-direction:column}
.tb303hw .hw-row{display:flex;align-items:flex-end;justify-content:space-between;gap:6px;padding-left:18px;padding-right:18px}
.tb303hw .hw-head{display:flex;flex-direction:column;align-self:stretch;justify-content:space-between;gap:5px;width:330px}
.tb303hw .hw-head>div,.tb303hw .db303-plate{display:flex;align-items:center;gap:8px}
.tb303hw .db303-cell{gap:5px}
.tb303hw .db303-scope{position:relative;flex:1 1 auto;min-height:34px;overflow:hidden}
.tb303hw .hw-field{display:flex;flex-direction:column;align-items:center;gap:3px}
.tb303hw .hw-head .hw-field{flex-direction:row;gap:5px}
.tb303hw .hw-print,.tb303hw .knob-label,.tb303hw .db303-cell>.knob-label{max-width:96px;font-size:11px;font-weight:500;line-height:1.1;white-space:normal;text-align:center;color:#121214}
.tb303hw .knob-value{font-size:10px;color:#121214}
.tb303hw .hw-select{min-width:84px;min-height:24px;padding:2px 4px 2px 8px;font-size:11px;color:#14161a}
.tb303hw .knob-container{gap:1px}
.tb303hw .knob-body{margin:5px 9px;background:none!important;box-shadow:none!important;border:0!important}
.tb303hw .hw-main .knob-body{margin:9px 14px}
.tb303hw .hw-main .knob-label{font-size:12px}
.tb303hw [role=tabpanel] .knob-body{margin:4px 7px}
.tb303hw .knob-body>svg:not(.db303-face),.tb303hw .knob-pixel{opacity:0}
.tb303hw [data-disabled] .db303-face,.tb303hw .hw-off{opacity:.45}
.tb303hw .hw-off{pointer-events:none}
.tb303hw [role=tablist]{display:flex;align-self:center}
.tb303hw [role=tab]{min-width:60px;height:auto;font-size:10px;font-weight:400;transition:none}
.tb303hw .hw-on{position:absolute;right:4px;top:4px;width:5px;height:5px;border-radius:50%;background:#77787a}
.tb303hw .hw-on[data-on=true]{background:#ffb347;box-shadow:0 0 4px 1px rgba(255,179,71,.8)}
.tb303hw .hw-keys{display:flex;flex-wrap:wrap;justify-content:center;gap:7px;max-width:250px}
.tb303hw .hw-key{position:relative;height:auto;min-height:24px;padding:3px 7px 3px 19px;font-size:11px;font-weight:400;transition:none}
.tb303hw .hw-key::before{content:"";position:absolute;left:7px;top:50%;width:7px;height:7px;margin-top:-3.5px;border-radius:50%;${SILVER_LAMP_OFF}}
.tb303hw .hw-key[aria-pressed=true]::before{${SILVER_LAMP_ON}}
.tb303hw .db303-kb{flex:1 1 auto;display:flex;flex-direction:column;margin-top:9px}
.tb303hw [role=tabpanel]{flex:1 1 auto;display:flex;flex-wrap:wrap;align-items:flex-end;align-content:center;justify-content:center;gap:6px 6px;min-height:140px;padding:2px 8px;overflow:hidden}
.tb303hw [data-acid-steps]{padding:3px 3px 2px;border:0;background:none}
.tb303hw [data-acid-steps] button{font-weight:400;transition:none}
/* A step is a key of the unit: its number on a print block, the note printed under it, then the chrome key. */
.tb303hw [data-acid-steps]>div:first-child{gap:3px}
.tb303hw [data-acid-steps]>div:first-child button{height:auto;padding:0 0 25px;border-radius:1px;background:none;box-shadow:inset 0 0 0 1.5px #121214;transform:none}
.tb303hw [data-acid-steps]>div:first-child button>span:first-child{align-self:stretch;padding:2px 0;color:#f4f4f6;background:${SILVER_BLOCK}}
.tb303hw [data-acid-steps]>div:first-child button[aria-pressed=true]>span:first-child{color:#ff9a4d}
.tb303hw [data-acid-steps]>div:first-child button>span:nth-child(2){padding-top:1px}
.tb303hw [data-acid-steps]>div:first-child button::after{content:"";position:absolute;left:50%;bottom:5px;width:44px;height:15px;margin-left:-22px;${SILVER_KEY}}
.tb303hw [data-acid-steps]>div:first-child button[aria-pressed=true]::after{${SILVER_KEY_DOWN}}
.tb303hw [data-acid-steps] [data-step-run]{bottom:10px;left:50%;right:auto;width:30px;margin-left:-15px;z-index:1}
.tb303hw .hw-tip{display:flex;align-items:center;gap:5px;min-width:0;font-size:10px;color:#121214}
.tb303hw .hw-tip button{flex:0 0 auto;width:15px;height:13px;padding:0;font-size:10px;line-height:1}
.tb303hw .hw-tip span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
`;

/** The 303's own knobs (the lg Knob) get the large drawn knob, every other knob the small one. */
const Face: KnobFace = (props) => (props.px >= 72 ? <Db303KnobFaceLarge {...props} /> : <Db303KnobFace {...props} />);

/** The tab words of the DB303 panel outside the Silver themes (db303SilverTabWords.test.tsx). */
const TABS: ReadonlyArray<{ id: TB303Tab; label: string }> = [
  { id: 'osc', label: 'OSC' }, { id: 'mojo', label: 'MOJO' }, { id: 'lfo', label: 'LFO' }, { id: 'devilfish', label: 'DEVILFISH' }, { id: 'fx', label: 'FX' },
];

const Control: React.FC<{ control: DB303PhoneControl; off: DB303Panel['off']; size?: 'sm' | 'md' | 'lg'; window?: boolean }> = ({ control: c, off, size = 'md', window }) => {
  const disabled = c.kind === 'select' && c.never ? false : off(c.key);
  switch (c.kind) {
    case 'knob':
      return <Knob disabled={disabled} paramKey={c.param} value={c.value} min={c.min} max={c.max} step={c.step} defaultValue={c.def} bipolar={c.bipolar}
        onChange={c.set} label={c.label} size={size} tone={c.key ? tb303KnobTone(c.key) : undefined} formatValue={c.fmt} />;
    case 'toggle':
      return (
        <div className={`hw-field ${disabled ? 'hw-off' : ''}`}>
          <span className="hw-print">{c.label}</span>
          <Db303Switch label={c.label} value={c.value} onChange={c.set} />
        </div>
      );
    case 'select': {
      // A few plain positions: the unit's rotary selector. A long or grouped list (presets) stays a display window.
      const flat = c.options.flatMap((o) => ('options' in o ? [] : [o]));
      if (!window && flat.length === c.options.length && flat.length <= 6) {
        return (
          <div className={disabled ? 'hw-off' : undefined}>
            <Db303Selector label={c.label} options={flat.map((o) => o.label)} value={Math.max(0, flat.findIndex((o) => o.value === c.value))} onChange={(i) => c.set(flat[i].value)} />
          </div>
        );
      }
      return (
        <label className="hw-field">
          <span className="hw-print">{c.label}</span>
          <CustomSelect disabled={disabled} value={c.value} onChange={c.set} options={c.options} placeholder={c.placeholder} title={c.label} className="hw-select" />
        </label>
      );
    }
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
  // Top band: the plate with the display windows, and the 303's own knob row with its volume knob.
  const topBand = (
    <div className="db303-top hw-row hw-main" data-section="knobs">
      <div className="hw-head" data-section="header">
        <div>
          <div className="db303-plate"><span /><span>{title ?? ((p.config.engineType ?? 'db303') === 'jc303' ? 'JC-303' : 'DB-303')}</span></div>
          {controls.header.map((c) => <Control key={c.label} control={c} off={p.off} window />)}
          {headerActions}
        </div>
        <div className="db303-scope">
          {instrumentId !== undefined && <><DB303Scope config={p.config} instrumentId={instrumentId} /><DB303DiagnosticsOverlay instrumentId={instrumentId} /></>}
        </div>
        <div className="hw-tip">
          <Lightbulb size={11} className="flex-shrink-0" aria-hidden />
          <button type="button" aria-label="Previous tip" onClick={() => cycleTip(-1)}>&lsaquo;</button>
          <span title={tip}>{tip}</span>
          <button type="button" aria-label="Next tip" onClick={() => cycleTip(1)}>&rsaquo;</button>
          <span className="font-mono text-[9px] flex-shrink-0">V{CURRENT_VERSION}</span>
        </div>
      </div>
      {place(controls.osc[0], 'md')}
      {['Tone', 'Cutoff', 'Resonance', 'Envelope Modulation', 'Decay', 'Accent'].map((label) => place(find('classic', label), 'lg'))}
      {place(find('classic', 'Wide Cutoff'))}{place(find('classic', 'Wide Envelope Modulation'))}
      {place(find('classic', 'Level'), 'lg')}
    </div>
  );
  // Middle band: the page keys where the unit has its selectors, then the Devil Fish knobs, selectors and switches.
  const middleBand = (
    <div className="db303-mid hw-row" data-section="switches">
      <div role="tablist">
        {tabs.map((t) => (
          <Button key={t.id} role="tab" variant="default" size="sm" aria-selected={p.effectiveTab === t.id} onClick={() => p.setActiveTab(t.id)}>
            {t.label}
            {t.id === 'lfo' && <span className="hw-on" data-on={p.config.lfo?.enabled || false} />}
            {t.id === 'fx' && <span className="hw-on" data-on={!!(p.config.chorus?.mode || p.config.delay?.mix)} />}
          </Button>
        ))}
      </div>
      {place(find('osc', 'Sub Oscillator'))}
      {place(find('devilfish', 'Slide'))}
      {['Soft Attack', 'Normal Decay', 'Accent Decay', 'Filter Tracking', 'Filter FM'].map((label) => place(find('devilfish', label)))}
      {!isBuzz3o3 && place(find('fx', 'Overdrive Amount'))}
      {place(find('devilfish', 'Speed'))}{place(find('devilfish', 'Muffler'))}
      {place(find('devilfish', 'Accent Sweep'))}{place(find('devilfish', 'High Resonance'))}
    </div>
  );
  const page = controls[p.effectiveTab].filter((c) => !onCase.has(c));

  return (
    <KnobFaceContext.Provider value={Face}>
      <div className="db303-editor db303s tb303hw" data-tb303-hardware style={caseVars(colours)}>
        <Db303SilverDefs />
        <style>{CSS}</style>
        <div className="db303-case">
          {topBand}
          {middleBand}
          {/* Key section: the page of the chosen key (number for a MIDI controller in its name), then the step keys */}
          <div className="db303-kb">
            <div role="tabpanel" data-section={p.effectiveTab} aria-label={`Page ${tabs.findIndex((t) => t.id === p.effectiveTab) + 1} of ${tabs.length}`}>
              {page.map((c) => <Control key={c.label} control={c} off={p.off} size="sm" />)}
            </div>
            <AcidStepSlot />
          </div>
        </div>
      </div>
    </KnobFaceContext.Provider>
  );
});
TB303DevilFishPanel.displayName = 'TB303DevilFishPanel';
