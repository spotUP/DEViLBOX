/**
 * The TB-303 hardware panel: one front per model, each laid out as the real unit. Every position comes from the
 * front's table in tb303Fronts.ts, measured on pictures of the units
 * (thoughts/shared/research/tb303-front-layouts-2026-12-26.md):
 *   Original     the Roland TB-303 front; in a clone's case colour the Behringer TD-3 front
 *   Devil Fish   the TB-303 front with the Devil Fish plate over its right half
 *   Modded Out   the Behringer TD-3-MO front
 *   Everything   the TD-3-MO front, and under it one strip with the controls that are on no real unit
 * Owner 2026-12-26: "you need to use the original 303 layouts and behringers modded layouts not this mess".
 *
 * This is the DB303 panel of every theme except the Silver 303 themes (those keep JC303StyledKnobPanel exactly) and
 * a phone in portrait (DB303PhonePanel). The look is the silver 303 of Db303SilverLook: its case paint, knobs
 * (Db303KnobFace), slide switch, rotary selectors, keys and lamps; jacks and lamps on the case are the eurorack
 * parts. Parts of a real unit that have no function here (jacks, the Track and Mode selectors, Function and Time
 * Mode keys, the red Accent button, the TD-3's distortion knobs) are drawn and inert. Above the unit is a service
 * bar (engine, preset, model, case colour, scope, tips) and under it the 16 step keys: neither is on a real unit.
 * Every control comes from the one table the phone panel uses (db303PhoneControls) and writes through useDB303Panel.
 * The maker's name and logo are never printed: the case carries our own.
 *
 * Inventory: thoughts/shared/research/tb303-devilfish-parameter-audit-2026-12-26.md (75 of 75).
 */
import React, { memo } from 'react';
import { Lightbulb } from 'lucide-react';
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
import { Jack, Led } from './eurorack/ModulePanel';
import { PanelFill } from './PanelFill';
import { tb303FrontFor, type FrontKey, type TB303Front } from './tb303Fronts';

/** The width the panel is drawn at, and its greatest height (the Modded Out front with the strip); PanelFill zooms it to its host. */
export const TB303_HARDWARE_WIDTH = 1200;
export const TB303_HARDWARE_HEIGHT = 940;
/** The unit's own width, and the heights of the parts around it. */
const W = TB303_HARDWARE_WIDTH - 10;
const BAR = 54;
const STEPS = 80;
const STRIP = 176;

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

const PRINT = 'var(--db303-print,#121214)';
const LIGHT = '#f4f4f6';

/** The face printed on the yellow case, from the measurements in the case reference file. */
const Smiley: React.FC<{ x: number; y: number; size: number }> = ({ x, y, size }) => (
  <svg data-smiley x={x - size / 2} y={y - size / 2} viewBox="0 0 100 100" width={size} height={size} role="img" aria-label="Acid smiley" fill="none" stroke="#1e1a10" strokeLinecap="round">
    <circle cx="50" cy="50" r="48.5" strokeWidth="3" />
    <ellipse cx="38" cy="36" rx="5" ry="11" fill="#1e1a10" stroke="none" /><ellipse cx="63" cy="36" rx="5" ry="11" fill="#1e1a10" stroke="none" />
    <path d="M19 57 Q50 103 81 57" strokeWidth="4.5" />
    <path d="M15.5 59.5 L23 54.5 M77 54.5 L84.5 59.5" strokeWidth="4" />
  </svg>
);

/** The small face between the knobs of the Modded Out unit: a ring, two slanted eyes and a grin with end ticks. */
const ModdedOutFace: React.FC<{ x: number; y: number; size: number }> = ({ x, y, size }) => (
  <g data-modded-out-face transform={`translate(${x} ${y}) scale(${size / 100})`} fill="none" strokeLinecap="round" style={{ stroke: PRINT }}>
    <circle r="47" strokeWidth="5" />
    <path d="M-34 -24L-7 -9L-29 -3Z M34 -24L7 -9L29 -3Z" stroke="none" style={{ fill: PRINT }} />
    <path d="M-29 13Q0 45 29 13" strokeWidth="6" />
    <path d="M-34 9L-25 17M34 9L25 17" strokeWidth="5" />
  </g>
);

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B', 'C'];
/** What a key of the step row is printed as on the case (the row's own buttons carry the full names). */
const KEY_PRINT: Record<string, string> = { rest: 'Rest', run: 'Run / Stop', pitch: 'Pitch Mode', down: 'Down', up: 'Up', accent: 'Accent', slide: 'Slide', back: 'Back', next: 'Next' };
const TRACKS = ['1 / I', '2 / II', '3 / III', '4 / IV', '5', '6', '7'];
const MODES = ['Track Write', 'Track Play', 'Pattern Play', 'Pattern Write'];
/** Width and height of a key: wide (Run / Stop, Next), short and wide (Clear, Pitch Mode, Back), or a note key. */
const keySize = (flags: string, h: number): [number, number] =>
  flags.includes('w') ? [72, Math.round(0.08 * h)] : flags.includes('s') ? [56, Math.round(0.04 * h)] : [26, Math.round(0.08 * h)];

/** The panel root, specific enough to pass the pixel looks' one height for every button (card-look.css, 0,4,2). */
const ROOT = '.db303s.tb303hw.db303-editor[data-tb303-hardware]';
const KEYS = `${ROOT} [data-acid-steps]`;
const ROW = `${KEYS}>div:last-child`;
const STEP = `${KEYS}>div:first-child`;
/** The step row's keys at the places of the front's keys; the 16 step keys and the page keys in the strip under the unit. */
function keyCss(front: TB303Front, h: number): string {
  const keys = Object.entries(front.keys).map(([k, [x, y, , flags = '']]) => {
    const [kw, kh] = keySize(flags, h);
    const key = /^\d+$/.test(k) ? `${ROW} [data-key="${k}"]` : `${ROW} [data-k=${k}]`;
    return `${key}{left:${(x * W - kw / 2).toFixed(1)}px;top:${(y * h - kh / 2).toFixed(1)}px;width:${kw}px;height:${kh}px!important}${flags.includes('l') ? '' : `${key}::before{display:none}`}`;
  });
  return `${keys.join('')}
${STEP}{top:${h + 11}px}
${ROW} :is([data-k=pageback],[data-k=pageforward]){top:${h + 11}px}
${ROW} [data-k=page]{top:${h + 48}px}`;
}

const CSS = `
.db303s.tb303hw{width:${TB303_HARDWARE_WIDTH}px;margin:0 auto;padding:3px 5px 6px;border-radius:6px;background:none;user-select:none}
/* The unit is a drawn picture (data-drawn-picture): its print keeps a plain sans face and its own sizes in the bitmap font themes too. */
.tb303hw .hw-stack>*{font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif}
.tb303hw .hw-bar{display:flex;align-items:center;gap:12px;height:${BAR - 4}px;margin-bottom:4px;padding:0 10px;border-bottom:0;border-radius:3px}
.tb303hw .hw-stack{position:relative}
.tb303hw .hw-unit{padding:0;overflow:hidden}
.tb303hw .hw-unit>:is(.db303-top,.db303-mid,.db303-kb){position:absolute;left:0;right:0;margin:0;padding:0}
.tb303hw .hw-unit>svg{position:absolute;left:0;top:0;overflow:visible}
.tb303hw .hw-unit text{font-weight:500}
.tb303hw .hw-plate{position:absolute;border-radius:3px;background:rgba(255,255,255,.16);box-shadow:inset 0 0 0 1px #5d5257,inset 2px 2px 0 rgba(255,255,255,.5)}
.tb303hw .hw-steps{height:${STEPS - 10}px;margin:5px 0;padding:0}
.tb303hw .db303-scope{position:relative;flex:0 0 auto;width:78px;height:40px;overflow:hidden}
.tb303hw .hw-field{display:flex;flex-direction:column;align-items:center;gap:3px}
.tb303hw .hw-bar .hw-field{align-items:flex-start;gap:1px}
/* One legend box for every control of the strip: two lines high, the print on its lower line, so neighbours stand level. */
.tb303hw .hw-print,.tb303hw .knob-label,.tb303hw .db303-cell>.knob-label{display:flex;align-items:flex-end;justify-content:center;min-height:25px;max-width:92px;font-size:11px!important;font-weight:500;line-height:12px;white-space:normal;text-align:center;color:${PRINT}}
.tb303hw .hw-bar .hw-print{min-height:0}
.tb303hw .knob-value{font-size:11px;line-height:12px;color:${PRINT}}
.tb303hw .hw-select{min-width:104px;min-height:24px;padding:2px 4px 2px 8px;font-size:11px;color:#14161a}
.tb303hw .knob-container{gap:1px}
.tb303hw .knob-body{margin:4px 9px;background:none!important;box-shadow:none!important;border:0!important}
/* The drawn knob face always shows: a format treatment (bevel, pixel grid, dot matrix) hides the plain knob drawing only. */
.tb303hw .knob-body>svg:not(.db303-face){opacity:0}
.tb303hw .knob-pixel{display:none!important}
.tb303hw .knob-body svg.db303-face,.tb303hw .knob-body svg.db303-face *{visibility:visible!important}
.tb303hw [data-disabled] .db303-face,.tb303hw .hw-off{opacity:.45}
.tb303hw .hw-off{pointer-events:none}
/* A control at its measured place: its centre is the knob's (or switch's) centre; the print stands free of the layout. */
.tb303hw .hw-at{position:absolute;z-index:1;transform:translate(-50%,-50%) scale(var(--z,1))}
.tb303hw .hw-at .knob-container{position:relative;gap:0}
.tb303hw .hw-at .knob-body{margin:0}
.tb303hw .hw-at :is(.knob-label,.knob-value,.hw-name){position:absolute;left:50%;transform:translateX(-50%);display:block;min-height:0;max-width:none;white-space:nowrap;font-size:10px!important;font-weight:500;line-height:11px;color:${PRINT}}
.tb303hw .hw-at .knob-label{bottom:calc(100% + 7px)}
.tb303hw .hw-at .knob-value{top:calc(100% + 6px)}
.tb303hw .hw-big .knob-label{bottom:calc(100% + 9px)}
.tb303hw .hw-big .knob-value{top:calc(100% + 8px)}
.tb303hw .hw-below .knob-label{bottom:auto;top:calc(100% + 6px)}
.tb303hw .hw-below.hw-big .knob-label{top:calc(100% + 4px)}
/* A small knob keeps the print size of the case. */
.tb303hw .hw-shift .knob-label{margin-left:-26px}
.tb303hw .hw-small .knob-label{font-size:calc(10px / var(--z))!important;line-height:calc(11px / var(--z))}
/* Modded Out: the band under Tempo and Volume is low, their values stand close under the knob. */
.tb303hw[data-front=td3mo] .hw-big .knob-value{top:calc(100% + 1px);font-size:calc(10px / var(--z))!important;line-height:calc(11px / var(--z))}
.tb303hw .hw-below .knob-value,.tb303hw .hw-nolabel .knob-label{display:none}
.tb303hw .hw-slide .knob-value{display:none}
/* The Devil Fish plate reaches up to the six knobs: their values would stand on it. */
.tb303hw[data-front=devilFish] .hw-knob .knob-value{display:none}
.tb303hw .hw-toggle{position:relative;display:block;line-height:0;cursor:pointer}
.tb303hw .hw-toggle .hw-name{bottom:calc(100% + 2px);white-space:pre;text-align:center}
.tb303hw .hw-below .hw-toggle .hw-name{bottom:auto;top:calc(100% + 2px)}
.tb303hw .hw-words{position:absolute;left:calc(100% + 1px);top:50%;transform:translateY(-50%);display:flex;flex-direction:column}
.tb303hw .hw-words.hw-left{left:auto;right:calc(100% + 1px);align-items:flex-end}
.tb303hw .hw-words span{padding:0 2px;border-radius:1px;font-size:10px;line-height:11px;white-space:nowrap;color:${PRINT}}
.tb303hw .hw-at :is(.knob-label,.knob-value){font-family:inherit}
/* More positions than fit beside the lever: only the chosen one is printed, the lever steps through all. */
.tb303hw .hw-words[data-many] span:not([aria-checked=true]){display:none}
.tb303hw .hw-words span[aria-checked=true]{background:${SILVER_BLOCK};color:${LIGHT}}
/* Parts of the real unit without a function here. */
.tb303hw .hw-sel{position:absolute;transform:scale(1.1);transform-origin:33px 33px}
.tb303hw .hw-sel .knob-label{display:none}
.tb303hw .hw-deadkey{position:absolute;border-radius:2px;${SILVER_KEY}}
.tb303hw .hw-deadkey[data-lamp]::before{content:"";position:absolute;left:50%;bottom:calc(100% + 5px);width:8px;height:8px;margin-left:-4px;border-radius:50%;${SILVER_LAMP_OFF}}
.tb303hw .hw-hslide{position:absolute;width:44px;height:16px;border-radius:2px;background:#161618;box-shadow:0 0 0 1px #77787a}
.tb303hw .hw-hslide::after{content:"";position:absolute;left:3px;top:2px;width:15px;height:12px;border-radius:1px;background:#dedee1}
/* The strip under the unit: the controls that are on no real unit, in pages picked with the mode keys. */
.tb303hw .hw-mods{display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px 14px;height:${STRIP - 8}px;margin:4px 0 0;padding:5px 8px;overflow:hidden}
.tb303hw .hw-mods>b{grid-column:1/-1;font-size:11px;font-weight:500;line-height:12px;color:${PRINT}}
.tb303hw .hw-loose{display:flex;gap:16px}
.tb303hw .hw-loose .hw-print{min-height:13px;max-width:none;white-space:nowrap}
.tb303hw .hw-loose [role=switch]{min-height:0;padding-top:1px}
.tb303hw .hw-loose .db303-led{margin-bottom:4px}
.tb303hw .hw-loose .db303-key{height:22px;margin-bottom:0}
.tb303hw .hw-side{display:flex;flex-direction:column;gap:6px}
.tb303hw .hw-modes{display:grid;grid-template-columns:repeat(3,auto);align-content:start;gap:5px 7px}
${ROOT} .hw-modes button,${ROOT} .hw-modes button[aria-selected=true]{position:relative;justify-content:flex-start;min-width:0;min-height:0;height:21px!important;padding:3px 56px 3px 8px;border:0!important;border-radius:1px;font-size:11px;font-weight:400;--color-text:#f4f4f6;color:#f4f4f6;background:linear-gradient(${SILVER_BLOCK},${SILVER_BLOCK}) left/calc(100% - 46px) 100% no-repeat;box-shadow:inset 0 0 0 1.5px #121214;transform:none;transition:none}
.tb303hw .hw-modes button::before{content:"";position:absolute;left:auto;right:31px;top:50%;bottom:auto;width:8px;height:8px;margin:-4px 0 0;border-radius:50%;${SILVER_LAMP_OFF}}
.tb303hw .hw-modes button::after{content:"";position:absolute;left:auto;right:5px;top:50%;bottom:auto;width:22px;height:12px;margin:-6px 0 0;${SILVER_KEY}}
.tb303hw .hw-modes button[aria-selected=true]{--color-text:#ff9a4d;color:#ff9a4d}
.tb303hw .hw-modes button[aria-selected=true]::before{${SILVER_LAMP_ON}}
.tb303hw .hw-modes button[aria-selected=true]::after{${SILVER_KEY_DOWN}}
.tb303hw .hw-on{position:absolute;left:2px;top:2px;width:4px;height:4px;border-radius:50%;background:#77787a}
.tb303hw .hw-on[data-on=true]{background:#ffb347;box-shadow:0 0 4px 1px rgba(255,179,71,.8)}
.tb303hw [role=tabpanel]{grid-row:2;grid-column:2;display:flex;flex-wrap:wrap;align-items:flex-end;align-content:center;justify-content:center;gap:2px 8px;min-height:0;overflow-y:auto}
.tb303hw [role=tabpanel] .hw-print,.tb303hw [role=tabpanel] .knob-label{min-height:13px}
.tb303hw [role=tabpanel] .db303-dial{zoom:.82}
.tb303hw .hw-keys{display:flex;flex-wrap:wrap;justify-content:center;gap:7px;max-width:250px}
${ROOT} .hw-key{position:relative;height:auto!important;min-height:24px;padding:3px 7px 3px 19px;font-size:11px;font-weight:400;transition:none}
.tb303hw .hw-key::before{content:"";position:absolute;left:7px;top:50%;width:7px;height:7px;margin-top:-3.5px;border-radius:50%;${SILVER_LAMP_OFF}}
.tb303hw .hw-key[aria-pressed=true]::before{${SILVER_LAMP_ON}}
.tb303hw .hw-tip{flex:1 1 0;display:flex;align-items:center;gap:6px;min-width:0;font-size:11px;line-height:14px;color:${PRINT}}
${ROOT} .hw-tip button{flex:0 0 auto;width:17px;height:14px!important;padding:0;font-size:11px;line-height:1}
.tb303hw .hw-tip span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tb303hw .hw-tip span:first-of-type{flex:1 1 auto}
/* The step row (AcidStepRow) laid over the unit: each of its keys is the chrome key at the front's place for it, its
   name is the print on the case, its lamp stands above it. */
.tb303hw [data-acid-step-slot]{position:absolute;inset:0;pointer-events:none}
${KEYS}{position:absolute;inset:0;display:block;padding:0;border:0;background:none}
${ROW}{display:block}
${ROW} button,${ROW} button[aria-pressed=true]{position:absolute;isolation:isolate;pointer-events:auto;min-width:0;min-height:0;margin:0;padding:0;border:0;border-radius:2px;font-size:0;color:transparent;background:none!important;box-shadow:none;transform:none;transition:none}
${ROW} button::after{content:"";position:absolute;inset:0;z-index:-1;border-radius:2px;${SILVER_KEY}}
${ROW} button[aria-pressed=true]::after{${SILVER_KEY_DOWN}}
${ROW} button::before{content:"";position:absolute;left:50%;bottom:calc(100% + 5px);width:8px;height:8px;margin-left:-4px;border-radius:50%;${SILVER_LAMP_OFF}}
${ROW} button[aria-pressed=true]::before{${SILVER_LAMP_ON}}
${ROW} :is([data-k=pageback],[data-k=pageforward]){left:8px;width:86px;height:30px!important;font-size:11px;color:#232126}
${ROW} [data-k=pageforward]{left:${W - 94}px}
${ROW} :is([data-k=pageback],[data-k=pageforward])::before{display:none}
${ROW} [data-k=page]{position:absolute;left:8px;width:86px;text-align:center;font-size:11px;color:${PRINT}}
/* The 16 step keys: number on a print block, the note printed under it, a lamp that is lit while the step holds a note. */
${STEP}{position:absolute;left:104px;width:${W - 208}px;gap:3px;pointer-events:auto}
${STEP} button,${STEP} button[aria-pressed=true]{position:relative;flex-direction:column;justify-content:flex-start;align-items:center;gap:0;min-width:0;height:58px!important;padding:0;border-radius:1px;font-size:11px;font-weight:400;line-height:12px;color:#121214;background:none;box-shadow:inset 0 0 0 1px #121214;transform:none;transition:none}
${STEP} button>span:first-child{align-self:stretch;padding:2px 0;font-size:11px;line-height:12px;color:#f4f4f6;background:${SILVER_BLOCK}}
${STEP} button[aria-pressed=true]>span:first-child{color:#ff9a4d}
${STEP} button>span:nth-child(2){padding-top:1px;font-size:11px;line-height:12px;color:${PRINT}}
${STEP} button::before{content:"";position:absolute;left:9px;bottom:8px;width:8px;height:8px;border-radius:50%;${SILVER_LAMP_OFF}}
${STEP} button[data-note]::before{${SILVER_LAMP_ON}}
${STEP} button::after{content:"";position:absolute;right:8px;bottom:5px;width:calc(100% - 34px);height:14px;${SILVER_KEY}}
${STEP} button[aria-pressed=true]::after{${SILVER_KEY_DOWN}}
${KEYS} [data-step-run]{left:5px;right:auto;bottom:4px;width:16px;height:16px;border-radius:50%;background:radial-gradient(circle,#fff 0%,#ffd2c8 25%,rgba(244,85,79,.9) 45%,rgba(244,85,79,0) 70%);z-index:1}
/* Modded Out: black knob caps with a red line and black keys (the red is the silver unit's own lamp red, no measured value exists). */
/* Black caps: every knob of a Modded Out case, and the small knobs of the Devil Fish plate (white line). */
.tb303hw[data-knobs=black] .db303-cap-flat,.tb303hw[data-front=devilFish] .hw-small .db303-cap-flat{fill:#1b1b1d;stroke-opacity:.25}
.tb303hw[data-knobs=black] .db303-cap-bevel,.tb303hw[data-front=devilFish] .hw-small .db303-cap-bevel{fill:#2c2c30}
.tb303hw[data-front=devilFish] .hw-small .db303-cap-line{stroke:#f4f4f6}
.tb303hw[data-knobs=black] .db303-cap-line{stroke:var(--color-accent)}
${ROOT}[data-knobs=black] :is(${ROW.replace(`${ROOT} `, '')} button::after,.hw-deadkey){background:linear-gradient(#3a3a3e,#17171a);box-shadow:0 0 0 1px #0b0b0d,0 1px 0 1px rgba(255,255,255,.18)}
`;

/** The big knobs of a front (the lg Knob) get the large drawn knob, every other knob the small one. */
const Face: KnobFace = (props) => (props.px >= 72 ? <Db303KnobFaceLarge {...props} /> : <Db303KnobFace {...props} />);

/** The tab words of the DB303 panel outside the Silver themes (db303SilverTabWords.test.tsx). */
const TABS: ReadonlyArray<{ id: TB303Tab; label: string }> = [
  { id: 'osc', label: 'OSC' }, { id: 'mojo', label: 'MOJO' }, { id: 'lfo', label: 'LFO' }, { id: 'devilfish', label: 'DEVILFISH' }, { id: 'fx', label: 'FX' },
];

/** A control of the service bar or the strip, as the silver parts draw it. */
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

/**
 * The small toggle switch of the Devil Fish and the Modded Out unit. With `options` it has one position per option
 * (their names printed beside it, each picks its position); without, it is an on / off switch, up = on.
 * A press on the lever steps to the next position.
 */
const Lever: React.FC<{ label: string; print: string; options?: readonly string[]; index: number; onPick: (index: number) => void; left?: boolean }> = ({ label, print, options, index, onPick, left }) => {
  const count = options?.length ?? 2;
  const next = (): void => onPick((index + 1) % count);
  const tip = -13 + (26 * index) / (count - 1);
  return (
    <div className="hw-toggle" role={options ? 'radiogroup' : 'switch'} aria-checked={options ? undefined : index === 0} aria-label={label} tabIndex={0} onClick={options ? undefined : next}
      onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); next(); } }}>
      <span className="hw-name">{print}</span>
      <svg width={22} height={40} viewBox="-11 -20 22 40" onClick={options ? next : undefined}>
        <circle r={9} fill="url(#db303-cap)" stroke="#77787a" strokeWidth={0.5} />
        <circle r={5.5} fill="#161618" />
        <line y2={tip} stroke="#55565b" strokeWidth={6.5} strokeLinecap="round" />
        <line y2={tip} stroke="#dedee1" strokeWidth={5} strokeLinecap="round" />
        <circle cy={tip} r={3.4} fill="#f4f4f6" stroke="#8d8d93" strokeWidth={0.5} />
      </svg>
      {options && (
        <div className={`hw-words ${left ? 'hw-left' : ''}`} data-many={options.length > 3 ? '' : undefined}>
          {options.map((o, i) => <span key={o} role="radio" aria-checked={i === index} aria-label={o} onClick={() => onPick(i)}>{o}</span>)}
        </div>
      )}
    </div>
  );
};

/** Words of a print on lines of at most `max` letters. */
const wrap = (text: string, max: number): string[] => text.split(' ').reduce<string[]>((rows, word) => {
  const last = rows[rows.length - 1];
  if (last !== undefined && `${last} ${word}`.length <= max) rows[rows.length - 1] = `${last} ${word}`;
  else rows.push(word);
  return rows;
}, []);

/** Print on the case, centred on x, y. */
const Print: React.FC<{ text: string; x: number; y: number; size?: number; fill?: string; max?: number }> = ({ text, x, y, size = 10, fill = PRINT, max = 99 }) => {
  const rows = wrap(text, max);
  return (
    <text x={x} y={y - ((rows.length - 1) * size * 1.1) / 2 + size * 0.36} textAnchor="middle" style={{ fill, fontSize: size }}>
      {rows.map((row, i) => <tspan key={i} x={x} dy={i ? size * 1.1 : 0}>{row}</tspan>)}
    </text>
  );
};

/** Everything on a front that is print or a part without a function: blocks, strips, lines, the key bed, jacks, lamps, names. */
const FrontArt: React.FC<{ front: TB303Front; h: number; colours: TB303CaseColours; model: string }> = ({ front, h, colours, model }) => {
  const [bedX0, bedY0, bedX1, bedY1] = front.keyBed;
  const notes = Object.entries(front.keys).filter(([k]) => /^\d+$/.test(k)) as Array<[string, FrontKey]>;
  const lower = notes.filter(([, key]) => key[1] > front.darkKeyEnd).map(([, key]) => key[0]).sort((a, b) => a - b);
  const [markX, markY, markD] = front.mark;
  return (
    <svg width={W} height={h} viewBox={`0 0 ${W} ${h}`}>
      {front.lightKeys && <rect x={bedX0 * W} y={bedY0 * h} width={(bedX1 - bedX0) * W} height={(bedY1 - bedY0) * h} fill="#ececf0" />}
      {lower.slice(1).map((x, i) => <line key={x} x1={((x + lower[i]) / 2) * W} x2={((x + lower[i]) / 2) * W} y1={bedY0 * h} y2={bedY1 * h} stroke={front.lightKeys ? '#121214' : PRINT} strokeWidth={1} />)}
      <rect x={bedX0 * W} y={bedY0 * h} width={(bedX1 - bedX0) * W} height={(bedY1 - bedY0) * h} fill="none" stroke={front.lightKeys ? '#121214' : PRINT} strokeWidth={1} />
      {notes.filter(([, key]) => key[1] <= front.darkKeyEnd).map(([k, [x]]) => <rect key={k} x={(x - 0.0185) * W} y={bedY0 * h} width={0.037 * W} height={(front.darkKeyEnd - bedY0) * h} fill={SILVER_BLOCK} />)}
      {front.blocks.map(([x0, y0, x1, y1], i) => <rect key={i} x={x0 * W} y={y0 * h} width={(x1 - x0) * W} height={(y1 - y0) * h} fill={SILVER_BLOCK} />)}
      {front.strips.map(([text, x0, x1, y0, y1]) => (
        <g key={`${text}${x0}`}>
          <rect x={x0 * W} y={y0 * h} width={(x1 - x0) * W} height={(y1 - y0) * h} fill={SILVER_BLOCK} />
          <Print text={text} x={((x0 + x1) / 2) * W} y={((y0 + y1) / 2) * h} size={11} fill={LIGHT} />
        </g>
      ))}
      {front.lines.map(([x0, y0, x1, y1], i) => <line key={i} x1={x0 * W} y1={y0 * h} x2={x1 * W} y2={y1 * h} strokeWidth={1} strokeOpacity={0.75} style={{ stroke: PRINT }} />)}
      {front.print.map(([text, x, y, size, ink]) => <Print key={`${text}${x}${y}`} text={text} x={x * W} y={y * h} size={size} fill={ink === 'i' ? LIGHT : ink === 'r' ? '#b3201a' : PRINT} />)}
      {Object.entries(front.keys).map(([k, [x, , printY, flags = '']]) => <Print key={k} text={KEY_PRINT[k] ?? NOTE_NAMES[Number(k)]} x={x * W} y={printY * h} fill={flags.includes('i') ? LIGHT : PRINT} />)}
      {front.jacks.map(([x, y, name]) => (
        <g key={name}>
          {y > 0 ? <Jack cx={x * W} cy={y * h} label={name} patched={false} /> : <path d={`M${x * W} ${front.jackPrint * h - 20}v-11m-3.5 4l3.5 -4l3.5 4`} fill="none" strokeWidth={1.2} style={{ stroke: PRINT }} />}
          <Print text={name} x={x * W} y={front.jackPrint * h} max={9} />
        </g>
      ))}
      {front.leds.map(([x, y]) => <Led key={`${x}${y}`} cx={x * W} cy={y * h} r={4} color="#f4554f" />)}
      {front.buttons.map(([x, y, print]) => (
        <g key={print}>
          <circle cx={x * W} cy={y * h} r={11} fill="#c2271f" stroke="#7a1a16" />
          <circle cx={x * W - 3} cy={y * h - 3} r={4} fill="#fff" opacity={0.22} />
          <Print text={print} x={x * W} y={y * h + 21} />
        </g>
      ))}
      <Print text="DEViLBOX" x={front.name[0] * W} y={front.name[1] * h} size={front.name[2]} />
      <Print text={model} x={front.model[0] * W} y={front.model[1] * h} size={front.model[2]} />
      {colours.smiley ? <Smiley x={markX * W} y={markY * h} size={markD * W} /> : front.face && <ModdedOutFace x={markX * W} y={markY * h} size={markD * W} />}
    </svg>
  );
};

const boxStyle = ([x0, y0, x1, y1]: readonly [number, number, number, number], h: number): React.CSSProperties => ({ left: x0 * W, top: y0 * h, width: (x1 - x0) * W, height: (y1 - y0) * h });
const CLASSIC = new Set(['Tone', 'Cutoff', 'Resonance', 'Envelope Modulation', 'Decay', 'Accent', 'Level']);
const idle = (): void => {};

/** The keys of a front that do nothing here: drawn, not pressable. */
const deadKeys = (front: TB303Front, h: number): React.ReactNode => front.deadKeys.map(([x, y, , flags = '']) => {
  if (flags.includes('h')) return <div key={`${x}${y}`} className="hw-hslide" style={{ left: x * W - 22, top: y * h - 8 }} />;
  const [kw, kh] = keySize(flags, h);
  return <div key={`${x}${y}`} className="hw-deadkey" data-lamp={flags.includes('l') ? '' : undefined} style={{ left: x * W - kw / 2, top: y * h - kh / 2, width: kw, height: kh }} />;
});

/**
 * Only the key section of the silver unit, for the tracker's grid view: the same case, prints and key places as the
 * whole panel, cut at the top of the key frame, with the 16 step keys under it. `children` is the step row (StepKeys
 * with `unit`); the knobs are not drawn a second time, they stay in the instrument's own panel.
 */
export const TB303KeySection: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const front = tb303FrontFor(() => false, 'silver');
  const h = Math.round(W / front.ratio);
  const [frameX0, frameY0, frameX1, frameY1] = front.keyFrame;
  const cut = Math.round(frameY0 * h);
  return (
    <PanelFill width={TB303_HARDWARE_WIDTH} height={h - cut + STEPS + 9}>
      <div className="db303-editor db303s tb303hw" data-tb303-hardware data-front={front.id} style={caseVars(TB303_SILVER_CASE)}>
        <Db303SilverDefs />
        <style>{CSS}</style>
        <style>{keyCss(front, h)}</style>
        <div style={{ height: h - cut + STEPS, overflow: 'hidden' }}>
          <div className="hw-stack" data-drawn-picture style={{ marginTop: -cut }}>
            <div className="db303-case hw-unit" data-section="keys" style={{ height: h }}>
              <div className="db303-kb" style={{ left: frameX0 * W, right: 'auto', top: frameY0 * h, width: (frameX1 - frameX0) * W, height: (frameY1 - frameY0) * h }} />
              <FrontArt front={front} h={h} colours={TB303_SILVER_CASE} model="DB-303" />
              {deadKeys(front, h)}
            </div>
            <div className="db303-kb hw-steps" />
            <div data-acid-step-slot>{children}</div>
          </div>
        </div>
      </div>
    </PanelFill>
  );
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
  const bpm = useTransportStore((state) => state.bpm);
  const setBPM = useTransportStore((state) => state.setBPM);

  /** A control of a real unit, by its label (the waveform control is the first of its section whatever it is called). */
  const find = (label: string): DB303PhoneControl | undefined => {
    if (label === 'Waveform') return controls.osc[0];
    if (label === 'Overdrive Amount') return isBuzz3o3 ? undefined : controls.fx.find((c) => c.label === label);
    return controls[CLASSIC.has(label) ? 'classic' : label === 'Sub Oscillator' ? 'osc' : 'devilfish'].find((c) => c.label === label);
  };
  // The front follows the controls the model has (the Model select in the service bar is the one switch).
  const front = tb303FrontFor((label) => !!find(label), colours === TB303_SILVER_CASE ? 'silver' : 'painted');
  const h = Math.round(W / front.ratio);
  const band = front.lines[0][1];
  const [frameX0, frameY0, frameX1, frameY1] = front.keyFrame;
  const strips = new Set(front.strips.map(([text]) => text));

  // Controls the front has stand at their measured places; the strip keeps the rest of each section.
  const onCase = new Set<DB303PhoneControl>();
  const placed = Object.entries(front.controls).map(([label, [x, y, kind, print = label, flags = '', own]]) => {
    const zoom = own ?? (kind === 'big' ? front.big : kind === 'knob' ? front.knob : 1);
    const at = { key: label, className: `hw-at hw-${kind}${flags.includes('below') ? ' hw-below' : ''}${own ? ' hw-small' : ''}${flags.includes('shift') ? ' hw-shift' : ''}${strips.has(print) ? ' hw-nolabel' : ''}`, style: { left: x * W, top: y * h, '--z': zoom } as React.CSSProperties };
    if (label === 'Tempo') {
      return <div {...at}><Knob value={bpm} min={32} max={255} step={1} defaultValue={125} onChange={setBPM} label="Tempo" size="lg" formatValue={(v) => `${Math.round(v)} BPM`} /></div>;
    }
    const c = find(label);
    if (!c) return null;
    onCase.add(c);
    const off = p.off(c.key) ? ' hw-off' : '';
    if (c.kind === 'knob' && kind !== 'lever') {
      const knob = <Knob disabled={p.off(c.key)} paramKey={c.param} value={c.value} min={c.min} max={c.max} step={c.step} defaultValue={c.def} bipolar={c.bipolar}
        onChange={c.set} label={print} size={kind === 'big' ? 'lg' : 'md'} tone={c.key ? tb303KnobTone(c.key) : undefined} formatValue={c.fmt} />;
      return <div {...at}>{kind === 'slide' ? <KnobFaceContext.Provider value={Db303SlideFace}>{knob}</KnobFaceContext.Provider> : knob}</div>;
    }
    if (c.kind === 'toggle') {
      return <div {...at} className={at.className + off}><Lever label={c.label} print={print} index={c.value ? 0 : 1} onPick={(i) => c.set(i === 0)} /></div>;
    }
    const flat = c.kind === 'select' ? c.options.flatMap((o) => ('options' in o ? [] : [o])) : [];
    if (c.kind === 'select' && flat.length === c.options.length) {
      return (
        <div {...at} className={at.className + off}>
          <Lever label={c.label} print={print} options={flat.map((o) => o.label)} index={Math.max(0, flat.findIndex((o) => o.value === c.value))} onPick={(i) => c.set(flat[i].value)} left={flags.includes('left') || (x > 0.9 && !flags.includes('right'))} />
        </div>
      );
    }
    return <div {...at}><Control control={c} off={p.off} /></div>;
  });

  // The strip: what is left of the 303's own section, and one page per section that has a control left on this model.
  const loose = controls.classic.filter((c) => !onCase.has(c));
  const { tabs, tab } = db303Tabs(TABS.filter((t) => !(isBuzz3o3 && (t.id === 'lfo' || t.id === 'fx'))), controls, p.effectiveTab, onCase);
  const page = tab ? controls[tab].filter((c) => !onCase.has(c)) : [];
  const strip = loose.length > 0 || tabs.length > 0;
  const model = title ?? ((p.config.engineType ?? 'db303') === 'jc303' ? 'JC-303' : 'DB-303');

  return (
    <KnobFaceContext.Provider value={Face}>
      <PanelFill width={TB303_HARDWARE_WIDTH} height={BAR + h + STEPS + (strip ? STRIP : 0) + 9}>
        <div className="db303-editor db303s tb303hw" data-tb303-hardware data-front={front.id} data-knobs={colours.blackKnobs ? 'black' : undefined} style={caseVars(colours)}>
          <Db303SilverDefs />
          <style>{CSS}</style>
          <style>{keyCss(front, h)}</style>
          {/* Service bar: not on a real unit. */}
          <div className="hw-bar db303-top" data-section="header">
            {headerActions}
            {controls.header.map((c) => <Control key={c.label} control={c} off={p.off} window />)}
            {!fixed && <Control off={p.off} window control={{ kind: 'select', label: 'Case', value: p.config.panelCase ?? 'silver', options: CASE_OPTIONS, set: (v) => props.onChange({ panelCase: v }), never: true }} />}
            <div className="hw-tip">
              <Lightbulb size={12} className="flex-shrink-0" aria-hidden />
              <button type="button" aria-label="Previous tip" onClick={() => cycleTip(-1)}>&lsaquo;</button>
              <span title={tip}>{tip}</span>
              <button type="button" aria-label="Next tip" onClick={() => cycleTip(1)}>&rsaquo;</button>
              <span className="font-mono flex-shrink-0">V{CURRENT_VERSION}</span>
            </div>
            <div className="db303-scope">
              {instrumentId !== undefined && <><DB303Scope config={p.config} instrumentId={instrumentId} /><DB303DiagnosticsOverlay instrumentId={instrumentId} /></>}
            </div>
          </div>
          <div className="hw-stack" data-drawn-picture>
            <div className="db303-case hw-unit" data-section="knobs" style={{ height: h }}>
              <div className="db303-top" style={{ top: 0, height: band * h }} />
              {frameY0 - band > 0.05 && <div className="db303-mid" style={{ top: band * h, height: (frameY0 - band) * h - 6 }} />}
              <div className="db303-kb" style={{ left: frameX0 * W, right: 'auto', top: frameY0 * h, width: (frameX1 - frameX0) * W, height: (frameY1 - frameY0) * h }} />
              {front.plate && <div data-section="devilfish-plate" aria-hidden className={front.plateDrawn ? 'hw-plate' : undefined} style={boxStyle(front.plateDrawn?.[0] ?? front.plate, h)} />}
              {front.plateDrawn?.slice(1).map((box, i) => <div key={i} aria-hidden className="hw-plate" style={boxStyle(box, h)} />)}
              <FrontArt front={front} h={h} colours={colours} model={model} />
              {front.selectors.map(([x, y], i) => (
                <div key={i} className="hw-sel" inert style={{ left: x * W - 33, top: y * h - 33 }}><Db303Selector label={i ? 'Mode' : 'Track'} options={i ? MODES : TRACKS} /></div>
              ))}
              {front.deadKnobs.map(([x, y, print]) => (
                <div key={print} className="hw-at hw-knob" inert style={{ left: x * W, top: y * h, '--z': front.knob } as React.CSSProperties}><Knob value={0.5} min={0} max={1} onChange={idle} label={print} hideValue /></div>
              ))}
              {deadKeys(front, h)}
              {placed}
            </div>
            {/* The 16 step keys stand under the unit: no real unit has them. The row's other keys are the unit's own. */}
            <div className="db303-kb hw-steps" />
            <AcidStepSlot />
          </div>
          {strip && (
            <div className="hw-mods db303-kb" data-section="mods">
              <b>Modifications that are on no real unit</b>
              <div className="hw-side">
                {loose.length > 0 && <div className="hw-loose">{loose.map((c) => <Control key={c.label} control={c} off={p.off} />)}</div>}
                <div className="hw-modes">
                  <div role="tablist" className="contents">
                    {tabs.map((t) => (
                      <Button key={t.id} role="tab" variant="default" size="sm" aria-selected={tab === t.id} onClick={() => p.setActiveTab(t.id)}>
                        {t.label}
                        {t.id === 'lfo' && <span className="hw-on" data-on={p.config.lfo?.enabled || false} />}
                        {t.id === 'fx' && <span className="hw-on" data-on={!!(p.config.chorus?.mode || p.config.delay?.mix)} />}
                      </Button>
                    ))}
                  </div>
                </div>
              </div>
              {tab && (
                <div role="tabpanel" data-section={tab} aria-label={`Page ${tabs.findIndex((t) => t.id === tab) + 1} of ${tabs.length}`}>
                  {page.map((c) => <Control key={c.label} control={c} off={p.off} size="sm" />)}
                </div>
              )}
            </div>
          )}
        </div>
      </PanelFill>
    </KnobFaceContext.Provider>
  );
});
TB303DevilFishPanel.displayName = 'TB303DevilFishPanel';
