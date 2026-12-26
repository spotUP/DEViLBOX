/**
 * The TB-303 hardware panel: the silver 303 of the Silver themes (its case, knobs, keys, lamps, selectors and
 * windows, all from Db303SilverLook) laid out as the unit, about 2:1, with the controls of a Devil Fish unit added.
 *
 * Owner 2026-12-26: "it should have the real 303 design/look we already have most of it in the silver themes".
 * This is the DB303 panel of every theme except the Silver 303 themes (those keep JC303StyledKnobPanel exactly) and
 * a phone in portrait (DB303PhonePanel). Nothing of the look is drawn here: the case bands, the plate, the scope
 * window and the key paint are the `.db303s` style sheet of Db303SilverDefs, the knobs are Db303KnobFace (large for
 * the 303's own knob row, Tempo and Level), switches are Db303Switch, short selects Db303Selector, the waveform
 * switch Db303SlideFace. This file only places them, as on the unit:
 *   top band      name plate and display windows, the six knobs of the 303, the scope window
 *   middle band   Tempo, the waveform switch, the mode keys (where the unit has its two selectors), the Devil Fish
 *                 plate with every added control (where the unit has its name plate), Level. The plate and the
 *                 mode keys follow the Model select in the header: a model without Devil Fish controls has no plate
 *   key section   the 303 keyboard: 13 keys in piano order, function keys left and right, 16 step keys with red
 *                 lamps (AcidStepSlot; the keys are AcidStepRow). A mode key puts its page of controls there instead.
 * Every control comes from the one table the phone panel uses (db303PhoneControls) and writes through useDB303Panel.
 * No knob is ever hidden by a switch: the Korg knobs stay on the Mojo page while the Korg filter is off.
 *
 * Inventory and part list: thoughts/shared/research/tb303-devilfish-parameter-audit-2026-12-26.md (75 of 75).
 */
import React, { memo, useState } from 'react';
import { Lightbulb, Zap } from 'lucide-react';
import { Knob } from '@components/controls/Knob';
import { KnobFaceContext, type KnobFace } from '@components/controls/knobFace';
import { CustomSelect } from '@components/common/CustomSelect';
import { Button } from '@components/ui/Button';
import { CURRENT_VERSION } from '@generated/changelog';
import {
  DB303_SILVER, Db303KnobFace, Db303KnobFaceLarge, Db303Selector, Db303SilverDefs, Db303SlideFace, Db303Switch, SILVER_BLOCK, SILVER_KEY, SILVER_KEY_DOWN, SILVER_LAMP_ON, SILVER_LAMP_OFF,
} from '@components/mobile-mock/Db303SilverLook';
import { tb303KnobTone } from '../controls/TB303ClassicKnobs';
import { DB303Scope, DB303DiagnosticsOverlay, useDB303QuickTip } from '../controls/JC303StyledKnobPanel';
import { db303PhoneControls, db303Tabs, type DB303PhoneControl } from '../controls/DB303PhonePanel';
import { useDB303Panel } from '../controls/useDB303Panel';
import { useTransportStore } from '@stores/useTransportStore';
import type { DB303Panel, DB303PanelProps, TB303Tab } from '../controls/useDB303Panel';
import { AcidStepSlot } from './AcidStepRow';

/** The size the panel is drawn at (PanelFill zooms it to its host): 2:1, as the unit (300 x 148 mm). */
export const TB303_HARDWARE_WIDTH = 1200;
export const TB303_HARDWARE_HEIGHT = 600;

/**
 * The paint of one case colour: the case edge and its three bands (Db303SilverLook reads them, and is the silver
 * paint when they are not set). Keys and print blocks are the silver unit's on every case; the knobs too, except `blackKnobs`.
 */
export interface TB303CaseColours {
  /** shown in the case colour choice */
  name: string;
  edge: string;
  top: string;
  middle: string;
  keys: string;
  /** the print on the case, when it is not the silver unit's black */
  print?: string;
  /** the Modded Out units: black knob caps with a red line */
  blackKnobs?: boolean;
  /** the acid smiley in the place of the maker's mark */
  smiley?: boolean;
}

export const TB303_SILVER_CASE: TB303CaseColours = { name: 'Silver', edge: '#bdbcc4', top: '#d3d2d8', middle: '#c7c6cd', keys: '#d0d0d7' };

/** One painted case from its body colour: the edge and the middle band are the body in shade, as on the silver unit. */
const painted = (name: string, body: string, print?: string, keys = body): TB303CaseColours => ({
  name, top: body, keys, print, edge: `color-mix(in srgb,${body} 86%,#000)`, middle: `color-mix(in srgb,${body} 94%,#000)`,
});
const LIGHT_PRINT = '#c4c3c0';

/**
 * Every Behringer TD-3 and TD-3-MO case, by the id stored in `config.panelCase` (unset = silver). Colours are
 * estimates from product pictures: thoughts/shared/research/td3-case-references-2026-12-26.md. Paint and print only:
 * keys and print blocks are the silver unit's on every case, the knobs on all but the Modded Out three.
 */
export const TB303_CASES: Record<string, TB303CaseColours> = {
  silver: TB303_SILVER_CASE,
  blue: painted('Blue', '#455f9b', LIGHT_PRINT),
  red: painted('Red', '#cb3c3e', LIGHT_PRINT),
  black: painted('Black', '#212121', LIGHT_PRINT),
  yellowAcid: { ...painted('Yellow Acid Smiley', '#feba27', '#202020', '#f8b12b'), smiley: true },
  babyBlue: painted('Baby Blue', '#017caa', '#ffffff'),
  lime: painted('Lime', '#50aa3f', '#ffffff', '#42872c'),
  strawberry: painted('Strawberry', '#ce3440', '#ffffff', '#a13135'),
  purple: painted('Purple', '#462477', '#ffffff'),
  tangerine: painted('Tangerine', '#ca5320', '#ffffff', '#a74929'),
  moddedOutSilver: { ...painted('Modded Out Silver', '#dcdfe4'), blackKnobs: true },
  moddedOutYellow: { ...painted('Modded Out Yellow', '#e8bc34'), blackKnobs: true },
  moddedOutBlack: { ...painted('Modded Out Black', '#333333', LIGHT_PRINT), blackKnobs: true },
};
const CASE_OPTIONS = Object.entries(TB303_CASES).map(([value, c]) => ({ value, label: c.name }));

const caseVars = (c: TB303CaseColours): React.CSSProperties => ({
  ...DB303_SILVER, '--db303-case': c.edge, '--db303-top': c.top, '--db303-mid': c.middle, '--db303-kb': c.keys,
  ...(c.print && { '--db303-print': c.print }),
} as React.CSSProperties);

/** The face printed on the yellow case, from the measurements in the case reference file. */
const Smiley: React.FC = () => (
  <svg data-smiley viewBox="0 0 100 100" width={32} height={32} role="img" aria-label="Acid smiley" fill="none" stroke="#1e1a10" strokeLinecap="round">
    <circle cx="50" cy="50" r="48.5" strokeWidth="3" />
    <ellipse cx="38" cy="36" rx="5" ry="11" fill="#1e1a10" stroke="none" /><ellipse cx="63" cy="36" rx="5" ry="11" fill="#1e1a10" stroke="none" />
    <path d="M19 57 Q50 103 81 57" strokeWidth="4.5" />
    <path d="M15.5 59.5 L23 54.5 M77 54.5 L84.5 59.5" strokeWidth="4" />
  </svg>
);

/** Placement only. Every paint is the silver style sheet's: its key, lamp and print block paints are its exports. */
const KEYS = '.tb303hw [data-acid-steps]';
const WHITE_KEYS = [0, 2, 4, 5, 7, 9, 11, 12];
/** A dark key and the light key it follows. */
const BLACK_KEYS = [[1, 0], [3, 1], [6, 3], [8, 4], [10, 5]];
const CSS = `
.db303s.tb303hw{display:flex;flex-direction:column;width:100%;max-width:${TB303_HARDWARE_WIDTH}px;margin:0 auto;min-height:${TB303_HARDWARE_HEIGHT}px;padding:3px 5px 8px;border-radius:6px;background:none;user-select:none}
.tb303hw .db303-case{flex:1 1 auto;display:flex;flex-direction:column}
.tb303hw .hw-row{display:flex;align-items:flex-end;justify-content:space-between;gap:6px;padding-left:16px;padding-right:16px}
.tb303hw .db303-top{padding-top:6px;padding-bottom:5px}
.tb303hw .db303-mid{padding-top:13px;padding-bottom:6px;align-items:center}
.tb303hw .hw-head{display:flex;flex-direction:column;align-self:center;gap:9px;width:236px}
.tb303hw .hw-head>div,.tb303hw .db303-plate{display:flex;align-items:center;gap:8px}
.tb303hw .hw-head>div+div{flex-wrap:wrap;gap:4px 8px}
.tb303hw .db303-plate{height:36px;border-right:0}
.tb303hw .db303-plate span:first-child{display:flex;align-items:center;justify-content:center;border:0;border-radius:2px;background:var(--color-accent);color:#f6f6f7}
.tb303hw .hw-out{display:flex;align-items:flex-end;justify-content:flex-end;align-self:stretch;gap:4px;min-width:241px}
.tb303hw .db303-cell{gap:3px}
.tb303hw .db303-scope{position:relative;align-self:center;width:78px;height:64px;overflow:hidden}
.tb303hw .hw-field{display:flex;flex-direction:column;align-items:center;gap:3px}
.tb303hw .hw-head .hw-field{flex-direction:column;align-items:flex-start;gap:2px}
/* One legend box for every control: two lines high, the print on its lower line, so neighbours stand level. */
.tb303hw .hw-print,.tb303hw .knob-label,.tb303hw .db303-cell>.knob-label{display:flex;align-items:flex-end;justify-content:center;min-height:25px;max-width:92px;font-size:11px!important;font-weight:500;line-height:12px;white-space:normal;text-align:center;color:var(--db303-print,#121214)}
.tb303hw .hw-head .hw-print{min-height:0}
.tb303hw .knob-value{font-size:11px;line-height:12px;color:var(--db303-print,#121214)}
.tb303hw .hw-select{min-width:104px;min-height:24px;padding:2px 4px 2px 8px;font-size:11px;color:#14161a}
.tb303hw .knob-container{gap:1px}
.tb303hw .knob-body{margin:4px 9px;background:none!important;box-shadow:none!important;border:0!important}
.tb303hw .hw-main .knob-body{margin:9px 10px 8px}
.tb303hw .hw-slide .knob-body{margin:4px 16px 4px 26px}
.tb303hw .hw-fish .knob-body{margin:5px 14px 4px}
.tb303hw [role=tabpanel] .knob-body{margin:4px 9px}
.tb303hw .knob-body>svg:not(.db303-face),.tb303hw .knob-pixel{opacity:0}
.tb303hw [data-disabled] .db303-face,.tb303hw .hw-off{opacity:.45}
.tb303hw .hw-off{pointer-events:none}
/* Mode keys: the slim key of the Silver themes' tab row (print block, lamp, chrome key side by side). */
/* The key block and the switch place keep their size on a model with fewer keys or switches: nothing else moves. */
.tb303hw .hw-modes{display:grid;grid-template-columns:auto auto;align-content:start;gap:6px 7px;min-width:219px;min-height:81px}
.tb303hw .hw-modes button,.tb303hw .hw-modes button[aria-selected=true]{position:relative;justify-content:flex-start;min-width:0;min-height:0;height:23px;padding:3px 56px 3px 8px;border:0!important;border-radius:1px;font-size:11px;font-weight:400;--color-text:#f4f4f6;color:#f4f4f6;background:linear-gradient(${SILVER_BLOCK},${SILVER_BLOCK}) left/calc(100% - 46px) 100% no-repeat;box-shadow:inset 0 0 0 1.5px #121214;transform:none;transition:none}
.tb303hw .hw-modes button::before{content:"";position:absolute;left:auto;right:31px;top:50%;bottom:auto;width:8px;height:8px;margin:-4px 0 0;border-radius:50%;${SILVER_LAMP_OFF}}
.tb303hw .hw-modes button::after{content:"";position:absolute;left:auto;right:5px;top:50%;bottom:auto;width:22px;height:12px;margin:-6px 0 0;${SILVER_KEY}}
.tb303hw .hw-modes button:is([aria-selected=true],[data-on=true]){--color-text:#ff9a4d;color:#ff9a4d}
.tb303hw .hw-modes button:is([aria-selected=true],[data-on=true])::before{${SILVER_LAMP_ON}}
.tb303hw .hw-modes button:is([aria-selected=true],[data-on=true])::after{${SILVER_KEY_DOWN}}
.tb303hw .hw-on{position:absolute;left:2px;top:2px;width:4px;height:4px;border-radius:50%;background:#77787a}
.tb303hw .hw-on[data-on=true]{background:#ffb347;box-shadow:0 0 4px 1px rgba(255,179,71,.8)}
/* The Devil Fish plate: every added control in one framed place, apart from the 303's own. */
.tb303hw .hw-fish{display:grid;grid-template-columns:repeat(6,auto);align-items:end;justify-content:space-between;gap:7px 4px;flex:0 1 610px;padding:3px 10px 4px;border-radius:3px;box-shadow:inset 0 0 0 1px #5d5257,inset 2px 2px 0 rgba(255,255,255,.5),0 1px 0 #e6e5ec}
.tb303hw .hw-nofish{flex:0 1 610px;min-height:187px}
.tb303hw .hw-fish>b{grid-column:1/-1;font-size:13px;font-weight:500;line-height:14px;color:var(--db303-print,#b3201a)}
.tb303hw .hw-fish .hw-print,.tb303hw .hw-fish .knob-label{min-height:13px;max-width:none;white-space:nowrap}
.tb303hw .hw-fish .db303-dial{zoom:.82}
.tb303hw .hw-fish [role=switch]{min-height:0;padding-top:1px}
.tb303hw .hw-fish .db303-led{margin-bottom:4px}
.tb303hw .hw-fish .db303-key{height:26px;margin-bottom:5px}
.tb303hw .hw-keys{display:flex;flex-wrap:wrap;justify-content:center;gap:7px;max-width:250px}
.tb303hw .hw-key{position:relative;height:auto;min-height:24px;padding:3px 7px 3px 19px;font-size:11px;font-weight:400;transition:none}
.tb303hw .hw-key::before{content:"";position:absolute;left:7px;top:50%;width:7px;height:7px;margin-top:-3.5px;border-radius:50%;${SILVER_LAMP_OFF}}
.tb303hw .hw-key[aria-pressed=true]::before{${SILVER_LAMP_ON}}
.tb303hw .db303-kb{flex:1 1 auto;display:flex;flex-direction:column;margin-top:9px;margin-bottom:4px}
.tb303hw [role=tabpanel]{flex:1 1 auto;display:flex;flex-wrap:wrap;align-items:flex-end;align-content:center;justify-content:center;gap:4px 10px;padding:2px 8px;overflow:hidden}
.tb303hw [role=tabpanel] .hw-print,.tb303hw [role=tabpanel] .knob-label{min-height:13px}
.tb303hw .hw-hide{display:none!important}
.tb303hw [data-acid-step-slot]{flex:1 1 auto;display:flex}
/* The 303 keyboard. A key is a field of the unit: its print, a red lamp, then the chrome key. */
${KEYS}{flex:1 1 auto;gap:6px;padding:0;border:0;background:none}
${KEYS} button,${KEYS} button[aria-pressed=true]{position:relative;flex-direction:column;justify-content:flex-start;align-items:center;gap:0;min-width:0;height:auto;padding:4px 1px 0;border-radius:1px;font-size:11px;font-weight:400;line-height:12px;color:#121214;background:none;box-shadow:inset 0 0 0 1px #121214;transform:none;transition:none}
${KEYS} button::before{content:"";position:absolute;left:50%;bottom:29px;width:8px;height:8px;margin-left:-4px;border-radius:50%;${SILVER_LAMP_OFF}}
${KEYS} button::after{content:"";position:absolute;left:50%;bottom:5px;width:24px;height:20px;margin-left:-12px;${SILVER_KEY}}
${KEYS} button[aria-pressed=true]::before{${SILVER_LAMP_ON}}
${KEYS} button[aria-pressed=true]::after{${SILVER_KEY_DOWN}}
${KEYS}>div:last-child{flex:1 1 auto;order:1;display:grid;grid-template-columns:150px minmax(0,1fr) repeat(4,76px) 92px;grid-template-rows:1fr 1fr;grid-template-areas:"pitch keys pageback page pageforward rest back" "run keys down up accent slide next";gap:4px;align-items:stretch}
${KEYS} [data-k]{grid-area:var(--k)}
${['run', 'pitch', 'down', 'up', 'accent', 'slide', 'rest', 'back', 'next', 'pageback', 'page', 'pageforward'].map((k) => `${KEYS} [data-k=${k}]{--k:${k}}`).join('')}
${KEYS} [data-k=page]{align-self:center;justify-self:center;font-size:11px;color:var(--db303-print,#121214)}
${KEYS} [data-k=pageback],${KEYS} [data-k=pageforward]{margin:0}
${KEYS} :is([data-k=pageback],[data-k=pageforward],[data-k=rest],[data-k=back],[data-k=pitch])::before{display:none}
${KEYS} :is([data-k=pageback],[data-k=pageforward],[data-k=rest],[data-k=back],[data-k=pitch])::after{width:40px;height:16px;margin-left:-20px}
${KEYS} [data-k=pitch]::before{display:block;bottom:25px}
${KEYS} :is([data-k=run],[data-k=next])::after{width:54px;height:21px;margin-left:-27px}
${KEYS} :is([data-k=run],[data-k=next])::before{bottom:30px}
${KEYS} [data-k=next]::before{display:none}
${KEYS} [data-keys]{grid-area:keys;display:grid;grid-template-columns:repeat(16,minmax(0,1fr));grid-template-rows:1fr 1fr;padding:0 1px;background:#121214;gap:0 1px}
${KEYS} [data-key]{min-width:0;padding:5px 0 0;background:#ececf0;box-shadow:none}
${KEYS} [data-key][aria-pressed=true]{background:#ececf0;box-shadow:none}
${WHITE_KEYS.map((key, n) => `${KEYS} [data-key="${key}"]{grid-column:${2 * n + 1}/span 2;grid-row:1/span 2}${KEYS} [data-key="${key}"]::after{height:34px}${KEYS} [data-key="${key}"]::before{bottom:47px}`).join('')}
${BLACK_KEYS.map(([key, after]) => `${KEYS} [data-key="${key}"],${KEYS} [data-key="${key}"][aria-pressed=true]{grid-column:${2 * after + 2}/span 2;grid-row:1;z-index:1;margin:0 22% 0;color:#f4f4f6;background:#121214}`).join('')}
/* The 16 step keys: number on a print block, the note printed under it, a lamp that is lit while the step holds a note. */
${KEYS}>div:first-child{order:2;gap:3px}
${KEYS}>div:first-child button,${KEYS}>div:first-child button[aria-pressed=true]{height:62px;padding:0}
${KEYS}>div:first-child button>span:first-child{align-self:stretch;padding:2px 0;font-size:11px;line-height:12px;color:#f4f4f6;background:${SILVER_BLOCK}}
${KEYS}>div:first-child button[aria-pressed=true]>span:first-child{color:#ff9a4d}
${KEYS}>div:first-child button>span:nth-child(2){padding-top:1px;font-size:11px;line-height:12px}
${KEYS}>div:first-child button::before{left:9px;bottom:10px;margin:0}
${KEYS}>div:first-child button[data-note]::before{${SILVER_LAMP_ON}}
${KEYS}>div:first-child button[aria-pressed=true]:not([data-note])::before{${SILVER_LAMP_OFF}}
${KEYS}>div:first-child button::after{left:auto;right:8px;bottom:6px;width:calc(100% - 34px);height:15px;margin:0}
${KEYS} [data-step-run]{left:5px;right:auto;bottom:6px;width:16px;height:16px;border-radius:50%;background:radial-gradient(circle,#fff 0%,#ffd2c8 25%,rgba(244,85,79,.9) 45%,rgba(244,85,79,0) 70%);z-index:1}
.tb303hw .hw-tip{display:flex;align-items:center;gap:6px;min-width:0;margin:0 8px;font-size:11px;line-height:14px;color:var(--db303-print,#121214)}
.tb303hw .hw-tip button{flex:0 0 auto;width:17px;height:14px;padding:0;font-size:11px;line-height:1}
.tb303hw .hw-tip span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tb303hw .hw-tip span:first-of-type{flex:1 1 auto}
/* Modded Out: black knob caps with a red line (the red is the silver unit's own lamp red, no measured value exists). */
.tb303hw[data-knobs=black] .db303-cap-flat{fill:#1b1b1d;stroke-opacity:.25}
.tb303hw[data-knobs=black] .db303-cap-bevel{fill:#2c2c30}
.tb303hw[data-knobs=black] .db303-cap-line{stroke:var(--color-accent)}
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

export const TB303DevilFishPanel: React.FC<TB303DevilFishPanelProps> = memo(({ colours: fixed, ...props }) => {
  const p = useDB303Panel(props);
  const colours = fixed ?? TB303_CASES[p.config.panelCase ?? 'silver'] ?? TB303_SILVER_CASE;
  const { title, instrumentId, headerActions, isBuzz3o3 = false } = props;
  const { tip, cycleTip } = useDB303QuickTip();
  const controls = db303PhoneControls(p, props);
  // The key section shows the unit's keyboard until a mode key asks for its page of controls.
  const [keyboard, setKeyboard] = useState(true);
  const bpm = useTransportStore((state) => state.bpm);
  const setBPM = useTransportStore((state) => state.setBPM);

  // Controls the real unit has stand on the case; a page keeps the rest of its section.
  const onCase = new Set<DB303PhoneControl>();
  const find = (section: keyof typeof controls, label: string): DB303PhoneControl | undefined => controls[section].find((c) => c.label === label);
  const place = (c: DB303PhoneControl | undefined, size?: 'sm' | 'md' | 'lg'): React.ReactNode => {
    if (!c) return null;
    onCase.add(c);
    return <Control key={c.label} control={c} off={p.off} size={size} />;
  };
  // Top band: the plate with the display windows, the six knobs of the 303, the wide range switches and the scope.
  const topBand = (
    <div className="db303-top hw-row hw-main" data-section="knobs">
      <div className="hw-head" data-section="header">
        <div>
          <div className="db303-plate">{colours.smiley ? <Smiley /> : <span><Zap size={17} aria-hidden /></span>}<span>{title ?? ((p.config.engineType ?? 'db303') === 'jc303' ? 'JC-303' : 'DB-303')}</span></div>
          {headerActions}
        </div>
        <div>
          {controls.header.map((c) => <Control key={c.label} control={c} off={p.off} window />)}
          {!fixed && <Control off={p.off} window control={{ kind: 'select', label: 'Case', value: p.config.panelCase ?? 'silver', options: CASE_OPTIONS, set: (v) => props.onChange({ panelCase: v }), never: true }} />}
        </div>
      </div>
      {['Tone', 'Cutoff', 'Resonance', 'Envelope Modulation', 'Decay', 'Accent'].map((label) => place(find('classic', label), 'lg'))}
      <div className="hw-out">
        {place(find('classic', 'Wide Cutoff'))}{place(find('classic', 'Wide Envelope Modulation'))}
        <div className="db303-scope">
          {instrumentId !== undefined && <><DB303Scope config={p.config} instrumentId={instrumentId} /><DB303DiagnosticsOverlay instrumentId={instrumentId} /></>}
        </div>
      </div>
    </div>
  );
  // The Devil Fish plate is on the unit only when the chosen model has one of its controls (the Model select in the
  // header is the one switch). Without it the band is plain case of the same size, so no other control moves.
  const fish = [
    !isBuzz3o3 && place(find('fx', 'Overdrive Amount'), 'sm'),
    ...['Normal Decay', 'Accent Decay', 'Filter Tracking', 'Soft Attack'].map((label) => place(find('devilfish', label), 'sm')),
    place(find('devilfish', 'Muffler')),
    place(find('devilfish', 'Slide'), 'sm'),
    place(find('devilfish', 'Speed')), place(find('devilfish', 'Accent Sweep')), place(find('devilfish', 'High Resonance')),
    place(find('devilfish', 'Filter FM'), 'sm'),
    place(find('osc', 'Sub Oscillator'), 'sm'),
  ];
  const plate = fish.some(Boolean)
    ? <div className="hw-fish" data-section="devilfish-plate"><b>Devil Fish</b>{fish}</div>
    : <div className="hw-nofish" aria-hidden />;
  const waveform = place(controls.osc[0], 'md');
  const level = place(find('classic', 'Level'), 'lg');
  // A mode key exists for a page that has a control left on this model, once the case has taken its own.
  const { tabs, tab } = db303Tabs(TABS.filter((t) => !(isBuzz3o3 && (t.id === 'lfo' || t.id === 'fx'))), controls, p.effectiveTab, onCase);
  const page = tab && !keyboard ? controls[tab].filter((c) => !onCase.has(c)) : undefined;
  // Middle band, as on the unit: Tempo, the mode keys in the place of the two selectors, the Devil Fish plate, Level.
  const middleBand = (
    <div className="db303-mid hw-row" data-section="switches">
      <div className="hw-main"><Knob value={bpm} min={32} max={255} step={1} defaultValue={125} onChange={setBPM} label="Tempo" size="lg" formatValue={(v) => `${Math.round(v)} BPM`} /></div>
      <div className="hw-slide"><KnobFaceContext.Provider value={Db303SlideFace}>{waveform}</KnobFaceContext.Provider></div>
      <div className="hw-field">
        <span className="hw-print">Mode</span>
        <div className="hw-modes">
          <Button variant="default" size="sm" data-on={!page} onClick={() => setKeyboard(true)}>KEYBOARD</Button>
          <div role="tablist" className="contents">
            {tabs.map((t) => (
              <Button key={t.id} role="tab" variant="default" size="sm" aria-selected={!!page && tab === t.id} onClick={() => { p.setActiveTab(t.id); setKeyboard(false); }}>
                {t.label}
                {t.id === 'lfo' && <span className="hw-on" data-on={p.config.lfo?.enabled || false} />}
                {t.id === 'fx' && <span className="hw-on" data-on={!!(p.config.chorus?.mode || p.config.delay?.mix)} />}
              </Button>
            ))}
          </div>
        </div>
      </div>
      {plate}
      <div className="hw-main">{level}</div>
    </div>
  );

  return (
    <KnobFaceContext.Provider value={Face}>
      <div className="db303-editor db303s tb303hw" data-tb303-hardware data-knobs={colours.blackKnobs ? 'black' : undefined} style={caseVars(colours)}>
        <Db303SilverDefs />
        <style>{CSS}</style>
        <div className="db303-case">
          {topBand}
          {middleBand}
          {/* Key section: the unit's keyboard, or the page of the chosen mode key (number for a MIDI controller in its name) */}
          <div className="db303-kb">
            {page && (
              <div role="tabpanel" data-section={tab} aria-label={`Page ${tabs.findIndex((t) => t.id === tab) + 1} of ${tabs.length}`}>
                {page.map((c) => <Control key={c.label} control={c} off={p.off} size={page.length <= 6 ? 'md' : 'sm'} />)}
              </div>
            )}
            <AcidStepSlot className={page ? 'hw-hide' : undefined} />
          </div>
          <div className="hw-tip">
            <Lightbulb size={12} className="flex-shrink-0" aria-hidden />
            <button type="button" aria-label="Previous tip" onClick={() => cycleTip(-1)}>&lsaquo;</button>
            <span title={tip}>{tip}</span>
            <button type="button" aria-label="Next tip" onClick={() => cycleTip(1)}>&rsaquo;</button>
            <span className="font-mono flex-shrink-0">V{CURRENT_VERSION}</span>
          </div>
        </div>
      </div>
    </KnobFaceContext.Provider>
  );
});
TB303DevilFishPanel.displayName = 'TB303DevilFishPanel';
