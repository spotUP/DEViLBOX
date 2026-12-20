/**
 * The silver TB-303 look of the DB303 mock: the case, its three stepped bands, the knobs, keys, lamps and display
 * windows. Everything is our own drawing (gradients, shadows, one generated flake paint tile), measured from the
 * reference pictures in thoughts/shared/design/mobile-tablet/tb303-photo-analysis-2026-12-20.md.
 * Scoped to `.db303s`, so the theme look and every shared component stay untouched. Decorative hardware palette.
 * Mock code: demo state only.
 */
import React, { useState } from 'react';
import { EurorackKnob } from '@components/instruments/hardware/eurorack/EurorackKnob';

/**
 * The colour tokens redefined for everything inside the panel, so every shared control (drop-down, button,
 * label) gets dark ink on silver without its own variant. Like PANEL_INK on the Eurorack faceplates.
 */
export const DB303_SILVER = {
  '--color-bg': '#bfbcc3',
  '--color-bg-secondary': '#d6d3d9',
  '--color-bg-tertiary': '#cdd0d9',
  '--color-bg-hover': '#e8e9eb',
  '--color-bg-active': '#a0a2a7',
  '--color-border': '#343237',
  '--color-border-light': '#5a5860',
  '--color-text': '#232126',
  '--color-text-secondary': '#2a2a2e',
  '--color-text-muted': '#38383c',
  '--color-text-inverse': '#f6f6f7',
  '--color-accent': '#c81e16',
  '--color-accent-secondary': '#b4530f',
  '--color-accent-highlight': '#1f5f8f',
  '--color-warning': '#a37a00',
  '--color-error': '#b3201a',
  '--color-success': '#23683a',
} as React.CSSProperties;

/**
 * Metallic flake paint: a generated tile (tools/gen-db303-flake.mjs, no photograph pixels) shown at half size,
 * so one flake is one device pixel on a 2x screen. A static bitmap: nothing is filtered while scrolling.
 */
const FLAKE = `url("${new URL('./db303-flake.png', import.meta.url).href}") 0 0/160px 160px`;
/** One lamp, upper left: each moulded part has a soft pool of light there and falls off into violet shade at its far edges. */
const POOL = 'radial-gradient(ellipse 80% 120% at 34% 18%,rgba(255,255,255,.3) 0%,rgba(255,255,255,.1) 45%,rgba(255,255,255,0) 75%)';
const SHADE = 'radial-gradient(ellipse 90% 115% at 40% 30%,rgba(44,36,84,0) 40%,rgba(44,36,84,.2) 100%)';
/** A bevel that catches the lamp: near white at the left, fading along its length. */
const RIDGE = 'linear-gradient(90deg,#fff 0%,#f4f4f8 40%,#d9d8e0 100%)';
/** The underside of a moulded step: the face turns away from the lamp. */
const UNDER = 'linear-gradient(180deg,rgba(52,44,88,0),rgba(52,44,88,.2))';
/** A chrome key cap: white top and left edge, face light to darker downward, black side on the right and below, soft shadow. */
const KEY = 'border:0;border-radius:2px;background-color:#e2e2e5;background-image:linear-gradient(168deg,#fbfbfc 0%,#eeeef0 22%,#d3d3d7 58%,#e3e3e6 80%,#bcbcc0 100%);box-shadow:inset 1px 1px 0 #fff,inset -1px 0 0 #f4f4f6,inset 0 -1px 0 #b2b2b6,-1px -1px 0 #77787a,2px 2px 0 #0e0e10,4px 6px 6px rgba(20,18,26,.42)';
const KEY_DOWN = 'background-image:linear-gradient(180deg,#e9e9ec 0%,#dcdce0 50%,#c9c9cd 100%);box-shadow:inset 1px 1px 0 #f4f4f6,inset 0 -1px 0 #b2b2b6,-1px -1px 0 #77787a,1px 1px 0 #0e0e10,2px 2px 3px rgba(20,18,26,.4);transform:translate(1px,1px)';
const LAMP_OFF = 'background:radial-gradient(circle at 36% 30%,#b06a80 0%,#6b1a3b 38%,#3a0a1c 100%);box-shadow:0 0 0 1px #2a1820,0 1px 0 1px rgba(255,255,255,.5)';
const LAMP_ON = 'background:radial-gradient(circle at 42% 38%,#fff 0%,#ffd2c8 22%,#f4554f 55%,#c2271f 100%);box-shadow:0 0 0 1px #7a1a16,0 0 7px 3px rgba(244,85,79,.6),0 0 2px 1px rgba(255,190,170,.9)';
const INK = '#121214';
const BLOCK = '#38383b';

const DB303_SILVER_CSS = `
.db303s{padding:10px 8px 20px;background-color:#35343a;background-image:radial-gradient(140% 100% at 20% 0%,#5d5b64 0%,#3b3a41 50%,#232227 100%)}
.db303s *{scrollbar-width:thin;scrollbar-color:#8f8c93 transparent}
.db303s .db303-case{flex:0 1 auto;position:relative;padding:2px 2px 14px;border-radius:5px 5px 4px 4px;
background:${RIDGE} top/100% 2px no-repeat,linear-gradient(180deg,#e3e6eb 0,#c5c3ce 1px,#b9b6c2 4px,#a7a3af 7px,#aca9b6 10px,#c6c3cc 11px,#cbccd6 13px,#877b7e 13px) bottom/100% 14px no-repeat,linear-gradient(90deg,#f0eff4 0,#dcdae1 1px,rgba(220,218,225,0) 2px,rgba(120,116,134,0) calc(100% - 2px),#8f8c98 100%),${FLAKE},${SHADE},#b4b1be;
box-shadow:0 0 0 1px #0b0a0d,1px 3px 3px 1px rgba(0,0,0,.6),7px 14px 18px rgba(0,0,0,.55)}
.db303s .db303-top{position:relative;padding:8px 8px 9px;border-bottom:2px solid #9a94a1;border-radius:3px 3px 0 0;
background:${RIDGE} top/100% 1px no-repeat,${UNDER} bottom/100% 7px no-repeat,${FLAKE},${POOL},${SHADE},#cbc9d4;
box-shadow:inset 1px 0 0 rgba(255,255,255,.7),inset -1px 0 0 rgba(60,52,96,.25)}
.db303s .db303-mid{position:relative;margin:0;padding:15px 6px 10px;border:0;border-bottom:2px solid #938b94;border-radius:0;
background:${RIDGE} 0 1px/100% 1.5px no-repeat,linear-gradient(180deg,#aaa6b4 0,#aaa6b4 1px,rgba(240,244,246,.9) 2.5px,rgba(226,225,233,.5) 4px,rgba(226,225,233,0) 9px) top/100% 9px no-repeat,${UNDER} bottom/100% 12px no-repeat,${FLAKE},${POOL},${SHADE},#bbb8c5;
box-shadow:inset 1px 0 0 rgba(255,255,255,.6),inset -1px 0 0 rgba(60,52,96,.25),0 2px 0 #a39fac,0 4px 0 #a9a3ae,0 5.5px 0 #d9d8e0}
.db303s .db303-mid.db303-side{border-bottom:0;border-right:2px solid #938b94;box-shadow:inset 1px 0 0 rgba(255,255,255,.6),2px 0 0 #a39fac,4px 0 0 #a9a3ae,5.5px 0 0 #d9d8e0}
.db303s .db303-kb{flex:0 1 auto;margin:11px 6px 6px;padding:5px;border:1px solid #85787d;border-radius:2px;background:${FLAKE},${POOL},${SHADE},#c6c6d2;
box-shadow:0 0 0 1px #a19da9,0 -1px 0 1px #8e8995,0 1px 0 1px #dfdee6,inset 1px 1px 0 rgba(255,255,255,.8),inset -1px -1px 0 rgba(60,52,96,.22)}
.db303s .db303-side+.db303-kb{margin:6px 6px 6px 12px}
/* Paint scrolls with the controls: every scroll area positions its layers on the scrolled content. */
.db303s .db303-mid.db303-side,.db303s .db303-kb{background-attachment:local}
.db303s .db303-scroll{background:${FLAKE},${POOL},${SHADE},#c6c6d2;background-attachment:local}
.db303s .db303-groove{background:${POOL};border:0;border-radius:1px;box-shadow:inset 0 0 0 1px #5d5257,inset 2px 2px 0 rgba(60,52,96,.2),inset -2px -2px 0 rgba(255,255,255,.5),0 0 0 1px #a39fac,0 -1px 0 1px #8e8995,0 1px 0 1px #e6e5ec}
.db303s .db303-groove h2{margin:1.5px 1.5px 0;padding:6px 10px;background:${BLOCK};color:#f4f4f6}
.db303s .db303-plate{height:44px;gap:7px}
.db303s .db303-plate span{color:#232126;background:none}
.db303s .db303-plate span:first-child{width:26px;height:26px;border:1.5px solid #232126;border-radius:1px}
.db303s .db303-plate span:last-child{font-size:23px;font-weight:300;line-height:1;letter-spacing:0}
.db303s .db303-scope{--color-accent:#ff5a4a;border:1px solid #0c0c0e;border-radius:2px;background-color:#1b1a1f;background-image:linear-gradient(158deg,rgba(255,255,255,.13) 0%,rgba(255,255,255,.03) 34%,rgba(255,255,255,0) 35%);box-shadow:inset 2px 3px 5px rgba(0,0,0,.8),0 1px 0 #f7f5fa,0 -1px 0 #8f8c93,-1px 0 0 #a09da4,1px 0 0 #ebe9ee}
.db303s button{${KEY};color:#232126}
.db303s button[aria-pressed=true],.db303s button[aria-selected=true]{--color-text:#c81e16;color:#c81e16;${KEY_DOWN}}
.db303s label button{background-color:#bcc4ba;background-image:linear-gradient(180deg,#a3aba2 0,#bcc4ba 7px);border:1px solid #1c1c20;border-radius:2px;box-shadow:inset 2px 3px 4px rgba(0,0,0,.45),0 1px 0 #f7f5fa,0 -1px 0 #8f8c93;transform:none}
.db303s [role=tablist]{background:none;border:0;border-radius:0;padding:0;gap:3px}
.db303s [role=tab]{position:relative;min-height:74px;padding:4px 4px 40px;border:0!important;border-radius:1px;--color-text:#f4f4f6;color:#f4f4f6;background:linear-gradient(${BLOCK},${BLOCK}) top/100% calc(100% - 36px) no-repeat;box-shadow:inset 0 0 0 1.5px ${INK};transform:none}
.db303s [role=tab]::before{content:"";position:absolute;left:50%;bottom:24px;width:8px;height:8px;margin-left:-4px;border-radius:50%;${LAMP_OFF}}
.db303s [role=tab]::after{content:"";position:absolute;left:50%;bottom:6px;width:32px;height:13px;margin-left:-16px;${KEY}}
.db303s [role=tab][aria-selected=true]{--color-text:#ff9a4d;color:#ff9a4d;background:linear-gradient(${BLOCK},${BLOCK}) top/100% calc(100% - 36px) no-repeat;box-shadow:inset 0 0 0 1.5px ${INK};transform:none}
.db303s [role=tab][aria-selected=true]::before{${LAMP_ON}}
.db303s [role=tab][aria-selected=true]::after{${KEY_DOWN}}
.db303s .db303-led{display:block;width:9px;height:9px;margin-bottom:7px;border-radius:50%;${LAMP_OFF}}
.db303s [aria-checked=true] .db303-led{${LAMP_ON}}
.db303s .db303-key{display:block;width:24px;height:38px;margin-bottom:4px;${KEY}}
.db303s [aria-checked=true] .db303-key{${KEY_DOWN}}
`;

/** The style sheet and the knob gradients of the silver look, mounted once per panel. */
export const Db303SilverDefs: React.FC = () => (
  <>
    <style>{DB303_SILVER_CSS}</style>
    <svg width={0} height={0} aria-hidden className="absolute">
      <defs>
        <radialGradient id="db303-shadow"><stop offset="0.66" stopColor="#0a0810" stopOpacity={0.6} /><stop offset="0.84" stopColor="#0a0810" stopOpacity={0.22} /><stop offset="1" stopColor="#0a0810" stopOpacity={0} /></radialGradient>
        <linearGradient id="db303-skirt" x1="0.15" y1="0.1" x2="0.85" y2="0.9"><stop offset="0" stopColor="#b9b7bb" /><stop offset="0.45" stopColor="#8a888c" /><stop offset="1" stopColor="#555357" /></linearGradient>
        <linearGradient id="db303-disc" x1="0.2" y1="0.1" x2="0.8" y2="0.95"><stop offset="0" stopColor="#fff" /><stop offset="0.3" stopColor="#f3f3f3" /><stop offset="0.65" stopColor="#c9c9c9" /><stop offset="1" stopColor="#a6a6a8" /></linearGradient>
        <linearGradient id="db303-cap" x1="0.2" y1="0.1" x2="0.8" y2="0.95"><stop offset="0" stopColor="#fdfdfd" /><stop offset="0.5" stopColor="#e2e2e3" /><stop offset="1" stopColor="#b4b4b6" /></linearGradient>
      </defs>
    </svg>
  </>
);

const KNOB_TICKS = Array.from({ length: 11 }, (_, i) => -150 + i * 30);

/**
 * A panel knob built as on the reference: printed scale marks (thick one at the top), a grey skirt, a black
 * groove, a metal disc lit from the upper left, a knurl ring, a raised inner cap with a dark pointer notch,
 * and a soft shadow straight below. The drawn hardware pot (EurorackKnob: drag, arrow keys, slider role)
 * sits under the drawing and stays the finger target (46 px and up).
 */
const wedge = (radius: number, angle: number, spread: number): string => {
  const at = (deg: number) => `${(radius * Math.sin((deg * Math.PI) / 180)).toFixed(2)} ${(-radius * Math.cos((deg * Math.PI) / 180)).toFixed(2)}`;
  return `M0 0L${at(angle - spread)}A${radius} ${radius} 0 0 1 ${at(angle + spread)}Z`;
};
const SHEEN: readonly (readonly [number, number, string, number])[] = [
  [-48, 26, '#fff', 0.45], [-48, 11, '#fff', 0.6], [132, 24, '#fff', 0.35], [132, 9, '#fff', 0.45],
  [42, 24, '#000', 0.1], [42, 10, '#000', 0.1], [222, 26, '#000', 0.13], [222, 11, '#000', 0.12],
];

export const Db303Knob: React.FC<{ label: string; initial: number; size: 'md' | 'lg' }> = ({ label, initial, size }) => {
  const [value, setValue] = useState(initial);
  const r = size === 'lg' ? 26 : 19;
  const half = r + 14;
  return (
    <div className="db303-cell flex flex-col items-center">
      <span className="knob-label text-[10px] text-text-primary">{label}</span>
      <svg width={half * 2} height={half * 2} viewBox={`${-half} ${-half} ${half * 2} ${half * 2}`} className="shrink-0 overflow-visible">
        {KNOB_TICKS.map((a) => <line key={a} y1={-r - 9.5} y2={-r - 13.5} stroke={INK} strokeWidth={a === 0 ? 2.6 : 1} transform={`rotate(${a})`} />)}
        <circle cx={1} cy={r * 0.5} r={r + 8} fill="url(#db303-shadow)" />
        <EurorackKnob cx={0} cy={0} radius={r + 2} value={value} onChange={setValue} label={label} />
        <g pointerEvents="none">
          <circle r={r + 6.5} fill="url(#db303-skirt)" />
          <circle r={r + 6.2} fill="none" stroke="#fff" strokeOpacity={0.45} strokeWidth={0.6} />
          <circle r={r + 2.4} fill="#161618" />
          <circle r={r} fill="url(#db303-disc)" />
          <circle r={r - 0.4} fill="none" stroke="#fff" strokeOpacity={0.9} strokeWidth={0.8} />
          <circle r={r * 0.84} fill="none" stroke="#8a8a8d" strokeOpacity={0.75} strokeWidth={r * 0.1} pathLength={120} strokeDasharray="1 1" />
          <circle cx={1} cy={1.8} r={r * 0.7} fill="#000" opacity={0.3} />
          <circle r={r * 0.68} fill="url(#db303-cap)" stroke="#fff" strokeOpacity={0.9} strokeWidth={0.7} />
          {/* Turned metal: two bright and two dark cones that stay put while the pointer turns. */}
          {SHEEN.map(([angle, spread, fill, opacity]) => <path key={`${angle}-${spread}`} d={wedge(r * 0.66, angle, spread)} fill={fill} opacity={opacity} />)}
          <line y1={-r * 0.97} y2={-r * 0.48} stroke="#1c1c1e" strokeWidth={r > 24 ? 2.8 : 2.3} transform={`rotate(${value * 300 - 150})`} />
        </g>
      </svg>
      <span className="font-mono text-[10px] leading-tight text-text-secondary">{Math.round(value * 100)}</span>
    </div>
  );
};

/** A tall chrome key with its red lamp above (lit = on, key held down), at least a 60 x 44 finger target like TouchToggle. */
export const Db303Switch: React.FC<{ label: string; value: boolean; onChange: (value: boolean) => void }> = ({ label, value, onChange }) => (
  <div role="switch" aria-checked={value} aria-label={label} tabIndex={0} onClick={() => onChange(!value)}
    onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); onChange(!value); } }}
    className="shrink-0 min-w-[60px] min-h-[44px] pt-1 flex flex-col items-center justify-center cursor-pointer rounded focus:outline-none focus:ring-1 focus:ring-accent-primary">
    <span className="db303-led" /><span className="db303-key" />
  </div>
);
