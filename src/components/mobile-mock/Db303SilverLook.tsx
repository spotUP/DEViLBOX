/**
 * The silver TB-303 look of the DB303 mock: the case, its three stepped bands, the knobs, keys, lamps and display
 * windows. Everything is our own drawing (gradients, shadows, one generated flake paint tile), measured from the
 * reference pictures (white balance corrected) in thoughts/shared/design/mobile-tablet/tb303-photo-analysis-2026-12-20.md.
 * Scoped to `.db303s`, so the theme look and every shared component stay untouched. Decorative hardware palette.
 * Mock code: demo state only.
 */
import React, { useLayoutEffect, useRef, useState } from 'react';
import type { KnobFace } from '@components/controls/knobFace';
import { roomEllipse } from './roomLight';
import { EurorackKnob } from '@components/instruments/hardware/eurorack/EurorackKnob';

/**
 * The colour tokens redefined for everything inside the panel, so every shared control (drop-down, button,
 * label) gets dark ink on silver without its own variant. Like PANEL_INK on the Eurorack faceplates.
 */
/** A cap paint: [offset 0..1, CSS colour] stops of the knob cap gradient, shared by the drawn knob and every silver key. */
export type CapStops = readonly (readonly [number, string])[];
export const DB303_CAP_STOPS: CapStops = [[0, '#fdfdfd'], [0.5, '#e2e2e3'], [1, '#b4b4b6']];
/**
 * The cap paint as a flat key top: the cap's lit half (stops up to 0.6) as a sheen over the top 10px, then the cap's body
 * colour flat. Fixed in px, so a wide key and a tall pad get the same top and never a full-face gradient.
 */
export const capPaint = (stops: CapStops): string => `linear-gradient(180deg,${stops.filter(([offset]) => offset <= 0.6).map(([offset, color]) => `${color} ${Math.round(offset * 160) / 10}px`).join(',')})`;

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
/** The flake tile alone, for a consumer that sets background-image and background-size apart (silverAppLook). */
export const FLAKE_IMAGE = `url("${new URL('./db303-flake.png', import.meta.url).href}")`;
const FLAKE = `${FLAKE_IMAGE} 0 0/160px 160px`;
/** One lamp, upper left of the room (roomLight.ts): one soft pool for the whole instrument, falling off into violet shade toward the far edges. */
const POOL = roomEllipse(0.8, 1.2, 0.34, 0.18, 'rgba(255,255,255,.3) 0%,rgba(255,255,255,.1) 45%,rgba(255,255,255,0) 75%');
const SHADE = roomEllipse(0.9, 1.15, 0.4, 0.3, 'rgba(44,36,84,0) 40%,rgba(44,36,84,.2) 100%');
export { POOL as SILVER_POOL, SHADE as SILVER_SHADE };
/** A bevel that catches the lamp: near white at the left, fading along its length. */
const RIDGE = 'linear-gradient(90deg,#fff 0%,#f4f4f8 40%,#d9d8e0 100%)';
/** The underside of a moulded step: the face turns away from the lamp. */
const UNDER = 'linear-gradient(180deg,rgba(52,44,88,0),rgba(52,44,88,.2))';
/** A chrome key cap: white top and left edge, face light to darker downward, black side on the right and below, soft shadow. */
/** The edge of a key: one grey ring and the dark side stepped one pixel at a time. Spread shadows follow the corner
 *  radius, so the line is whole at all four corners (two offset shadows left the top right and bottom left open). */
export const keyEdge = (ring: string, side: string): string => `0 0 0 1px ${ring},1px 1px 0 1px ${side}`;
const KEY_EDGE = keyEdge('#77787a', '#0e0e10');
const KEY = `border:0;border-radius:2px;background-color:#e2e2e5;background-image:linear-gradient(168deg,#fbfbfc 0%,#eeeef0 22%,#d3d3d7 58%,#e3e3e6 80%,#bcbcc0 100%);box-shadow:inset 1px 1px 0 #fff,inset -1px 0 0 #f4f4f6,inset 0 -1px 0 #b2b2b6,${KEY_EDGE},2px 2px 0 1px #0e0e10,3px 4px 4px rgba(20,18,26,.5)`;
const KEY_DOWN = `background-image:linear-gradient(180deg,#e9e9ec 0%,#dcdce0 50%,#c9c9cd 100%);box-shadow:inset 1px 1px 0 #f4f4f6,inset 0 -1px 0 #b2b2b6,${KEY_EDGE},2px 2px 3px rgba(20,18,26,.4);transform:translate(1px,1px)`;
export { KEY as SILVER_KEY, KEY_DOWN as SILVER_KEY_DOWN, LAMP_ON as SILVER_LAMP_ON, LAMP_OFF as SILVER_LAMP_OFF, BLOCK as SILVER_BLOCK };
const LAMP_OFF = 'background:radial-gradient(circle at 36% 30%,#b06a80 0%,#6b1a3b 38%,#3a0a1c 100%);box-shadow:0 0 0 1px #2a1820,0 1px 0 1px rgba(255,255,255,.5)';
const LAMP_ON = 'background:radial-gradient(circle at 42% 38%,#fff 0%,#ffd2c8 22%,#f4554f 55%,#c2271f 100%);box-shadow:0 0 0 1px #7a1a16,0 0 7px 3px rgba(244,85,79,.6),0 0 2px 1px rgba(255,190,170,.9)';
const INK = '#121214';
/** Print drawn on the case itself: a painted case sets --db303-print, the silver unit keeps its ink. */
const PRINT = `var(--db303-print,${INK})`;
const BLOCK = '#38383b';

const DB303_SILVER_CSS = `
.db303s{padding:10px 8px 20px;background-color:#35343a;background-image:radial-gradient(140% 100% at 20% 0%,#5d5b64 0%,#3b3a41 50%,#232227 100%)}
.db303s *{scrollbar-width:thin;scrollbar-color:#8f8c93 transparent}
.db303s .db303-case{flex:0 1 auto;position:relative;padding:2px 2px 14px;border-radius:5px 5px 4px 4px;
background:${RIDGE} top/100% 2px no-repeat,linear-gradient(180deg,#e3e6eb 0,#c5c3ce 1px,#b9b6c2 4px,#a7a3af 7px,#aca9b6 10px,#c6c3cc 11px,#cbccd6 13px,#877b7e 13px) bottom/100% 14px no-repeat,linear-gradient(90deg,#f0eff4 0,#dcdae1 1px,rgba(220,218,225,0) 2px,rgba(120,116,134,0) calc(100% - 2px),#8f8c98 100%),${FLAKE},${SHADE},var(--db303-case,#b4b1be);
box-shadow:0 0 0 1px #0b0a0d,1px 3px 3px 1px rgba(0,0,0,.6),7px 14px 18px rgba(0,0,0,.55)}
.db303s .db303-top{position:relative;padding:8px 8px 9px;border-bottom:2px solid #9a94a1;border-radius:3px 3px 0 0;
background:${RIDGE} top/100% 1px no-repeat,${UNDER} bottom/100% 7px no-repeat,${FLAKE},${POOL},${SHADE},var(--db303-top,#cbc9d4);
box-shadow:inset 1px 0 0 rgba(255,255,255,.7),inset -1px 0 0 rgba(60,52,96,.25)}
.db303s .db303-mid{position:relative;margin:0;padding:15px 6px 10px;border:0;border-bottom:2px solid #938b94;border-radius:0;
background:${RIDGE} 0 1px/100% 1.5px no-repeat,linear-gradient(180deg,#aaa6b4 0,#aaa6b4 1px,rgba(240,244,246,.9) 2.5px,rgba(226,225,233,.5) 4px,rgba(226,225,233,0) 9px) top/100% 9px no-repeat,${UNDER} bottom/100% 12px no-repeat,${FLAKE},${POOL},${SHADE},var(--db303-mid,#bbb8c5);
box-shadow:inset 1px 0 0 rgba(255,255,255,.6),inset -1px 0 0 rgba(60,52,96,.25),0 2px 0 #a39fac,0 4px 0 #a9a3ae,0 5.5px 0 #d9d8e0}
.db303s .db303-mid.db303-side{border-bottom:0;border-right:2px solid #938b94;box-shadow:inset 1px 0 0 rgba(255,255,255,.6),2px 0 0 #a39fac,4px 0 0 #a9a3ae,5.5px 0 0 #d9d8e0}
.db303s .db303-kb{flex:0 1 auto;margin:11px 6px 6px;padding:5px;border:1px solid #85787d;border-radius:2px;background:${FLAKE},${POOL},${SHADE},var(--db303-kb,#c6c6d2);
box-shadow:0 0 0 1px #a19da9,0 -1px 0 1px #8e8995,0 1px 0 1px #dfdee6,inset 1px 1px 0 rgba(255,255,255,.8),inset -1px -1px 0 rgba(60,52,96,.22)}
.db303s .db303-side+.db303-kb{margin:6px 6px 6px 12px}
/* Paint scrolls with the controls: every scroll area positions its layers on the scrolled content. */
.db303s .db303-mid.db303-side,.db303s .db303-kb{background-attachment:local}
.db303s .db303-scroll{background:${FLAKE},${POOL},${SHADE},var(--db303-kb,#c6c6d2);background-attachment:local}
.db303s .db303-groove{background:${POOL};border:0;border-radius:1px;box-shadow:inset 0 0 0 1px #5d5257,inset 2px 2px 0 rgba(60,52,96,.2),inset -2px -2px 0 rgba(255,255,255,.5),0 0 0 1px #a39fac,0 -1px 0 1px #8e8995,0 1px 0 1px #e6e5ec}
.db303s .db303-groove h2{margin:1.5px 1.5px 0;padding:6px 10px;background:${BLOCK};color:#f4f4f6}
.db303s .db303-plate{height:44px;gap:7px;padding-right:8px;border-right:1px solid var(--db303-print,#232126)}
.db303s .db303-plate span{color:var(--db303-print,#232126);background:none}
.db303s .db303-plate span:first-child{width:26px;height:26px;border:1.5px solid var(--db303-print,#232126);border-radius:1px}
.db303s .db303-plate span:last-child{font-size:23px;font-weight:300;line-height:1;letter-spacing:0;padding-bottom:1px;border-bottom:4px double var(--db303-print,#232126)}
.db303s .db303-scope{--color-accent:#ff5a4a;border:1px solid #0c0c0e;border-radius:2px;background-color:#1b1a1f;background-image:linear-gradient(158deg,rgba(255,255,255,.13) 0%,rgba(255,255,255,.03) 34%,rgba(255,255,255,0) 35%);box-shadow:inset 2px 3px 5px rgba(0,0,0,.8),0 1px 0 #f7f5fa,0 -1px 0 #8f8c93,-1px 0 0 #a09da4,1px 0 0 #ebe9ee}
.db303s button{${KEY};color:#232126}
.db303s button[aria-pressed=true],.db303s button[aria-selected=true]{${KEY_DOWN}}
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
        {/* Contact shadow of a part that stands on the panel: drawn as a circle 1.5 wider than the part and moved away from the
            lamp (lower right), so it starts at the part's edge with no lit gap, is darkest there and is gone 3 px out. */}
        <radialGradient id="db303-shadow"><stop offset="0.86" stopColor="#0a0810" stopOpacity={0.62} /><stop offset="0.94" stopColor="#0a0810" stopOpacity={0.24} /><stop offset="1" stopColor="#0a0810" stopOpacity={0} /></radialGradient>
        {/* Skirt: matt dark metal with no streak, darkest under the cap and lighter toward its rim; the lamp only lifts its left side a little. */}
        <radialGradient id="db303-skirt"><stop offset="0.5" stopColor="#34343a" /><stop offset="0.72" stopColor="#55555b" /><stop offset="0.93" stopColor="#85858b" /><stop offset="1" stopColor="#96969c" /></radialGradient>
        <linearGradient id="db303-skirt-lamp" x1="0" y1="0.35" x2="1" y2="0.65"><stop offset="0" stopColor="#fff" stopOpacity={0.2} /><stop offset="0.5" stopColor="#808080" stopOpacity={0} /><stop offset="1" stopColor="#000" stopOpacity={0.22} /></linearGradient>
        {/* Well floor: even satin, a little darker than the cap. */}
        <linearGradient id="db303-disc" x1="0.2" y1="0.1" x2="0.8" y2="0.95"><stop offset="0" stopColor="#ececef" /><stop offset="0.45" stopColor="#d6d6da" /><stop offset="1" stopColor="#b8b8bd" /></linearGradient>
        {/* Selector dish: a bright hollow with no band across it. The lamp is upper left, so the wall under the lamp is the soft dark crescent and the far side is brightest. */}
        <radialGradient id="db303-chrome" cx="0.61" cy="0.63" r="0.74"><stop offset="0" stopColor="#f0f0f3" /><stop offset="0.5" stopColor="#dadadf" /><stop offset="0.78" stopColor="#b6b6bd" /><stop offset="1" stopColor="#7e7e86" /></radialGradient>
        <radialGradient id="db303-skirt-shadow"><stop offset="0.74" stopColor="#000" stopOpacity={0.6} /><stop offset="0.88" stopColor="#000" stopOpacity={0.22} /><stop offset="1" stopColor="#000" stopOpacity={0} /></radialGradient>
        <linearGradient id="db303-cap" x1="0.2" y1="0.1" x2="0.8" y2="0.95">{DB303_CAP_STOPS.map(([offset, color]) => <stop key={offset} offset={offset} style={{ stopColor: color }} />)}</linearGradient>
      </defs>
    </svg>
  </>
);

/** Degrees clockwise from straight up to a point on the drawing. */
const polar = (radius: number, deg: number): string => `${(radius * Math.sin((deg * Math.PI) / 180)).toFixed(2)} ${(-radius * Math.cos((deg * Math.PI) / 180)).toFixed(2)}`;
/** Half the angle the flat of a knob cap takes out of its circle: the straight edge is 72 percent of the cap width. */
const FLAT = 46;
/** A face that turns with the control, lit by the fixed lamp at the upper left: bright facing it, dark facing away. */
const facing = (angle: number): string => {
  const g = Math.round(152 + 72 * Math.cos(((angle + 45) * Math.PI) / 180));
  return `rgb(${g - 8},${g},${g + 10})`;
};
/** Small knobs: 11 marks, a square block at the top. Large knobs: 21 marks, long and short in turn. */
const TICKS: Record<'md' | 'lg', readonly (readonly [angle: number, length: number, width: number])[]> = {
  md: Array.from({ length: 11 }, (_, i) => [-150 + i * 30, i === 5 ? 3 : 4, i === 5 ? 3 : 1] as const),
  lg: Array.from({ length: 21 }, (_, i) => [-150 + i * 15, i % 2 ? 2.5 : 4.5, i === 10 ? 1.8 : 1.1] as const),
};

/** The measures of the two knob sizes. On the real unit the large knobs carry a wider cap on a lower cone. */
const knobDims = (lg: boolean): { r: number; half: number; cone: number; cap: number; flutes: number } =>
  lg ? { r: 26, half: 40, cone: 23.5, cap: 19.5, flutes: 56 } : { r: 19, half: 33, cone: 16, cap: 12, flutes: 36 };

/** Printed scale marks and the shadow the knob throws on the panel: the parts under the control. */
const Db303KnobBase: React.FC<{ lg: boolean }> = ({ lg }) => {
  const { r } = knobDims(lg);
  return (
    <>
      {TICKS[lg ? 'lg' : 'md'].map(([a, length, width]) => <line key={a} y1={-r - 9.5} y2={-r - 9.5 - length} stroke={PRINT} strokeWidth={width} transform={`rotate(${a})`} />)}
      <circle cx={1.1} cy={1.5} r={r + 8} fill="url(#db303-shadow)" />
    </>
  );
};

/** Turn the cap of a drawn knob without a React render: the group rotates, the bevel (its first child) takes the light of the new angle. */
const turnCap = (turn: SVGGElement | null, angle: number): void => {
  turn?.setAttribute('transform', `rotate(${angle})`);
  turn?.firstElementChild?.setAttribute('fill', facing(angle));
};

/**
 * The drawn knob itself: a thin bright bezel, a black groove and a silver well; in the well a fluted skirt (matt,
 * no streaks), and on it the cap, a disc with one flat. The flat is the straight edge of the outline: a bevel falls
 * from it to the rim and carries the pointer notch. The flat, the bevel and the notch are one group that turns with
 * the value (`turnRef` lets the owner turn it imperatively). The cap top is one flat, evenly lit face and throws no
 * shadow on the skirt.
 */
const Db303KnobArt: React.FC<{ lg: boolean; angle: number; turnRef?: React.Ref<SVGGElement> }> = ({ lg, angle, turnRef }) => {
  const { r, cone, cap, flutes } = knobDims(lg);
  const flat = `M${polar(cap, FLAT)}A${cap} ${cap} 0 1 1 ${polar(cap, -FLAT)}Z`;
  const edge = cap * Math.cos((FLAT * Math.PI) / 180);
  const reach = cap * Math.sin((FLAT * Math.PI) / 180);
  // The camera looks from a little below, so the cap stands above the middle of its cone.
  const lift = cone * 0.2;
  // One dark flute per gap between two rim teeth, straight from the cap edge (a little under it) to that gap.
  const flutePath = Array.from({ length: flutes }, (_, i) => {
    const t = ((i + 0.175) / flutes) * 2 * Math.PI;
    const x = Math.cos(t);
    const y = Math.sin(t);
    return `M${(cap * 0.9 * x).toFixed(2)} ${(cap * 0.9 * y - lift).toFixed(2)}L${((cone + 0.45) * x).toFixed(2)} ${((cone + 0.45) * y).toFixed(2)}`;
  }).join('');
  return (
    <g pointerEvents="none">
      <circle r={r + 6.5} fill="url(#db303-cap)" stroke="#77787a" strokeWidth={0.5} />
      <circle r={r + 4.8} fill="#161618" />
      <circle r={r + 3} fill="url(#db303-disc)" />
      {/* The skirt stands higher than the bezel, so its shadow in the well is longer, in the same direction. */}
      <circle cx={2} cy={2.7} r={cone + 3} fill="url(#db303-skirt-shadow)" />
      {/* The skirt: thin dark flutes from cap to rim, each rib ending in a tooth, so the rim is serrated as on the reference. */}
      <circle r={cone - 0.4} fill="url(#db303-skirt)" />
      <circle r={cone} fill="none" stroke="#8d8d93" strokeWidth={0.9} pathLength={flutes} strokeDasharray="0.65 0.35" strokeDashoffset={-0.35} />
      <circle r={cone} fill="url(#db303-skirt-lamp)" />
      <path d={flutePath} fill="none" stroke="#18181b" strokeOpacity={0.6} strokeWidth={0.9} />
      <g transform={`translate(0 ${-lift})`}>
        <g ref={turnRef} transform={`rotate(${angle})`}>
          <path d={`M${-reach} ${-edge}L${reach} ${-edge}L${cap * 0.42} ${-cap * 0.92}L${-cap * 0.42} ${-cap * 0.92}Z`} className="db303-cap-bevel" fill={facing(angle)} stroke="#2a2a2e" strokeOpacity={0.5} strokeWidth={0.4} />
          <path d={flat} className="db303-cap-flat" fill="#dedee1" stroke="#fff" strokeOpacity={0.9} strokeWidth={0.7} />
          <line x1={-reach} x2={reach} y1={-edge} y2={-edge} stroke="#fff" strokeOpacity={0.95} strokeWidth={0.8} />
          <line className="db303-cap-line" y1={-cap * 0.6} y2={-cap * 0.93} stroke="#1c1c1e" strokeWidth={lg ? 2.2 : 1.8} />
          <line x1={lg ? -1.5 : -1.3} x2={lg ? -1.5 : -1.3} y1={-edge} y2={-cap * 0.93} stroke="#fff" strokeOpacity={0.85} strokeWidth={0.6} />
        </g>
      </g>
    </g>
  );
};

/**
 * A panel knob built as on the reference (Db303KnobBase + Db303KnobArt). The drawn hardware pot (EurorackKnob:
 * drag, arrow keys, slider role) sits under the drawing and stays the finger target (46 px and up).
 */
export const Db303Knob: React.FC<{ label: string; initial: number; size: 'md' | 'lg' }> = ({ label, initial, size }) => {
  const [value, setValue] = useState(initial);
  const lg = size === 'lg';
  const { r, half } = knobDims(lg);
  return (
    <div className="db303-cell flex flex-col items-center">
      <span className="knob-label text-[10px] text-text-primary">{label}</span>
      <svg width={half * 2} height={half * 2} viewBox={`${-half} ${-half} ${half * 2} ${half * 2}`} className="shrink-0 overflow-visible">
        <Db303KnobBase lg={lg} />
        <EurorackKnob cx={0} cy={0} radius={r + 2} value={value} onChange={setValue} label={label} />
        <Db303KnobArt lg={lg} angle={value * 300 - 150} />
      </svg>
      <span className="font-mono text-[10px] leading-tight text-text-secondary">{Math.round(value * 100)}</span>
    </div>
  );
};

/** Drawing units of the knob that fall on the Knob body: the md Knob (56 px) shows the small knob at mock size, the lg Knob (72 px) the large one. */
const FACE_BODY = { md: 56, lg: 64 };
/**
 * The same drawn knob as a face for the shared Knob (see controls/knobFace.ts): laid over the Knob body, never a
 * control itself. The Knob stays the pointer, keyboard and MIDI target and turns the cap through `writer` on its
 * imperative fast path. No CSS transition and no filter, so the knob performance invariant holds.
 */
const drawnFace = (lg: boolean): KnobFace => ({ px, norm, writer }) => {
  const turn = useRef<SVGGElement>(null);
  useLayoutEffect(() => {
    writer.current = (next) => turnCap(turn.current, next * 300 - 150);
    return () => { writer.current = null; };
  }, [writer]);
  const { half } = knobDims(lg);
  const side = (px * half * 2) / FACE_BODY[lg ? 'lg' : 'md'];
  return (
    <svg
      className="db303-face"
      aria-hidden="true"
      width={side}
      height={side}
      viewBox={`${-half} ${-half} ${half * 2} ${half * 2}`}
      style={{ position: 'absolute', left: (px - side) / 2, top: (px - side) / 2, overflow: 'visible', pointerEvents: 'none' }}
    >
      <Db303KnobBase lg={lg} />
      <Db303KnobArt lg={lg} angle={norm * 300 - 150} turnRef={turn} />
    </svg>
  );
};
export const Db303KnobFace = drawnFace(false);
/** The large knob of the reference (21 marks, wider cap) as a face: the main knobs of the drawn TB-303 unit. */
export const Db303KnobFaceLarge = drawnFace(true);

const DIAL = 29;
const DIAL_HALF = 33;
const GRIP = DIAL - 7;
const GRIP_WIDTH = 19;
const GRIP_END = Math.sqrt(GRIP * GRIP - (GRIP_WIDTH * GRIP_WIDTH) / 4);
/** The bar grip seen from above: a bar as long as the dish is wide, its ends cut round by the dish. */
const GRIP_PATH = `M${-GRIP_WIDTH / 2} ${-GRIP_END}A${GRIP} ${GRIP} 0 0 1 ${GRIP_WIDTH / 2} ${-GRIP_END}L${GRIP_WIDTH / 2} ${GRIP_END}A${GRIP} ${GRIP} 0 0 1 ${-GRIP_WIDTH / 2} ${GRIP_END}Z`;
const GRIP_TIP = `M${-GRIP_WIDTH / 2} ${-GRIP * 0.5}L${GRIP_WIDTH / 2} ${-GRIP * 0.5}L${GRIP_WIDTH / 2} ${-GRIP_END}A${GRIP} ${GRIP} 0 0 0 ${-GRIP_WIDTH / 2} ${-GRIP_END}Z`;

/**
 * The rotary selector of the reference (its mode and track switches): a satin dish in a bright bezel and a black
 * groove, as wide as a large knob, with a bar grip across it whose bevelled tip carries the notch. One printed dot
 * per position on the bezel, a thin leader line to each printed name, the chosen name white on a charcoal block.
 * A tap steps to the next position and wraps; a drag or the arrow keys turn it (EurorackKnob underneath, stepped).
 * The names are print, not targets: the dial is the one finger target (66 px).
 */
export const Db303Selector: React.FC<{
  label: string; options: readonly string[]; className?: string;
  /** the chosen position and its writer, for a real control; left out, the selector keeps demo state */
  value?: number; onChange?: (index: number) => void;
}> = ({ label, options, className = '', value, onChange }) => {
  const [own, setOwn] = useState(0);
  const index = value ?? own;
  const setIndex = (next: number): void => { setOwn(next); onChange?.(next); };
  const downY = useRef(0);
  const last = Math.max(1, options.length - 1);
  const step = Math.min(26, 110 / last);
  const angleOf = (i: number): number => 90 + (i - (options.length - 1) / 2) * step;
  const rowOf = (i: number): number => (i - (options.length - 1) / 2) * 12.5;
  const angle = angleOf(index);
  // Room for the printed names beside the dial: the widest name at 10 px, about 5.6 px a letter.
  const legend = 10 + Math.max(...options.map((o) => o.length)) * 5.6;
  return (
    <div className={`db303-cell flex flex-col items-center ${className}`}>
      <span className="knob-label text-[10px] text-text-primary">{label}</span>
      <div className="db303-dial relative shrink-0" style={{ width: DIAL_HALF * 2 + 12 + legend, height: DIAL_HALF * 2 }}>
        <svg width={DIAL_HALF * 2 + 14} height={DIAL_HALF * 2} viewBox={`${-DIAL_HALF} ${-DIAL_HALF} ${DIAL_HALF * 2 + 14} ${DIAL_HALF * 2}`} className="absolute left-0 top-0 overflow-visible"
          onPointerDown={(e) => { downY.current = e.clientY; }}
          onClick={(e) => { if (Math.abs(e.clientY - downY.current) < 4) setIndex((index + 1) % options.length); }}>
          {options.map((o, i) => (
            <g key={o}>
              <path d={`M${polar(DIAL + 4.5, angleOf(i))}L${DIAL + 9} ${rowOf(i)}L${DIAL + 14} ${rowOf(i)}`} fill="none" stroke={PRINT} strokeWidth={0.7} />
              <circle cx={(DIAL + 4.5) * Math.sin((angleOf(i) * Math.PI) / 180)} cy={-(DIAL + 4.5) * Math.cos((angleOf(i) * Math.PI) / 180)} r={1.7} fill={PRINT} />
            </g>
          ))}
          <circle cx={1.1} cy={1.5} r={DIAL + 1.5} fill="url(#db303-shadow)" />
          <EurorackKnob cx={0} cy={0} radius={DIAL - 5} value={index / last} onChange={(v) => setIndex(Math.round(v * last))} label={label} steps={last} formatValue={(v) => options[Math.round(v * last)] ?? ''} />
          <g pointerEvents="none">
            <circle r={DIAL} fill="url(#db303-cap)" stroke="#77787a" strokeWidth={0.5} />
            <circle r={DIAL - 1.8} fill="#161618" />
            <circle r={DIAL - 4} fill="url(#db303-chrome)" />
            <circle r={DIAL - 4.3} fill="none" stroke="#fff" strokeOpacity={0.7} strokeWidth={0.6} />
            {/* The side of the bar that faces away from the lamp, and its shadow in the dish. */}
            <g transform="translate(2.6 3.4)" opacity={0.2}><path d={GRIP_PATH} transform={`rotate(${angle})`} fill="#000" /></g>
            <g transform="translate(1.5 1.9)"><path d={GRIP_PATH} transform={`rotate(${angle})`} fill="#55565b" /></g>
            <g transform={`rotate(${angle})`}>
              <path d={GRIP_PATH} fill="#dedee1" stroke="#fff" strokeOpacity={0.9} strokeWidth={0.7} />
              <path d={GRIP_TIP} fill={facing(angle)} />
              <line x1={-GRIP_WIDTH / 2} x2={GRIP_WIDTH / 2} y1={-GRIP * 0.5} y2={-GRIP * 0.5} stroke="#fff" strokeOpacity={0.95} strokeWidth={0.8} />
              <line y1={-GRIP * 0.62} y2={-GRIP + 0.8} stroke="#1c1c1e" strokeWidth={2} />
              <line x1={-1.4} x2={-1.4} y1={-GRIP * 0.5} y2={-GRIP + 1} stroke="#fff" strokeOpacity={0.85} strokeWidth={0.6} />
            </g>
          </g>
        </svg>
        {options.map((o, i) => (
          // A real control (onChange given): the printed name picks its position. The demo unit keeps plain print.
          <span key={o} {...(onChange ? { role: 'radio', 'aria-checked': i === index, 'aria-label': o, onClick: () => setIndex(i) } : { 'aria-hidden': true })}
            className={`absolute -translate-y-1/2 px-[3px] text-[10px] leading-[12px] whitespace-nowrap rounded-[1px] ${onChange ? 'cursor-pointer' : ''}`}
            style={{ left: DIAL_HALF + DIAL + 14, top: DIAL_HALF + rowOf(i), ...(i === index ? { background: BLOCK, color: '#f4f4f6' } : { color: 'var(--db303-print,#232126)' }) }}>{o}</span>
        ))}
      </div>
    </div>
  );
};

/** A tall chrome key with its red lamp above (lit = on, key held down), at least a 60 x 44 finger target like TouchToggle. */
export const Db303Switch: React.FC<{ label: string; value: boolean; onChange: (value: boolean) => void }> = ({ label, value, onChange }) => (
  <div role="switch" aria-checked={value} aria-label={label} tabIndex={0} onClick={() => onChange(!value)}
    onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); onChange(!value); } }}
    className="shrink-0 min-w-[60px] min-h-[44px] pt-1 flex flex-col items-center justify-center cursor-pointer rounded focus:outline-none focus-visible:ring-1 focus-visible:ring-accent-primary">
    <span className="db303-led" /><span className="db303-key" />
  </div>
);

/**
 * A slide switch as a face for the shared Knob (the waveform switch of the drawn TB-303 unit): a dark slot with a
 * chrome cap that travels up with the value, the sawtooth printed at the low end and the square wave at the high end.
 * The Knob stays the pointer, keyboard and MIDI target, as with the drawn knob faces.
 */
const slideFace = (): KnobFace => ({ px, norm, writer }) => {
  const cap = useRef<SVGGElement>(null);
  const travel = px - 22;
  useLayoutEffect(() => {
    writer.current = (next) => cap.current?.setAttribute('transform', `translate(0 ${(1 - next) * travel})`);
    return () => { writer.current = null; };
  }, [writer, travel]);
  const x = px / 2;
  return (
    <svg className="db303-face" aria-hidden="true" width={px} height={px} viewBox={`0 0 ${px} ${px}`} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }}>
      <path d={`M${x - 27} ${px - 5}v-8l8 8v-8`} fill="none" stroke={PRINT} strokeWidth={1.3} />
      <path d={`M${x - 28} 13h3v-8h5v8h3`} fill="none" stroke={PRINT} strokeWidth={1.3} />
      <rect x={x - 10} y={1} width={20} height={px - 2} rx={2.5} fill="url(#db303-cap)" stroke="#77787a" strokeWidth={0.5} />
      <rect x={x - 7} y={3} width={14} height={px - 6} rx={1.5} fill="#161618" />
      <g ref={cap} transform={`translate(0 ${(1 - norm) * travel})`}>
        <rect x={x - 6} y={4} width={12} height={14} rx={1} fill="#dedee1" stroke="#fff" strokeOpacity={0.9} strokeWidth={0.7} />
        <line x1={x - 4} x2={x + 4} y1={11} y2={11} stroke="#1c1c1e" strokeWidth={1.4} />
      </g>
    </svg>
  );
};
/** Made as the drawn knob faces are (a face writes the Knob's `writer` ref, which is its contract). */
export const Db303SlideFace = slideFace();
