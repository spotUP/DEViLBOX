/**
 * VibePanel.tsx - the device panel shared by the open-firmware synths (DUB-1, Chordism, Braids): the VIBE FM Mk1 web
 * player's FM-1 view (js/panel.js, Apache-2.0, see VibePanel.css), a 1600 x 860 device, 4 px a millimetre, scaled to
 * fill the box it gets, in the player's Full, Rack or Display view (vibeView.tsx; the Editor view is the synth's knob
 * panel, so here it draws as Full). Drawing only: each synth passes its screen, its name and what its knobs, buttons and keys do.
 */
import React, { useEffect, useRef, useState } from 'react';
import { subscribeToParamLiveValue } from '@/midi/performance/parameterRouter';
import { useHoverTooltip, type HoverTooltipProps } from '@components/ui/HoverTooltip';
import { useVibeView, setVibeView, lastVibeBaseView } from './vibeView';
import './VibePanel.css';

/** the FM-1's buttons as the panel prints them */
export type VibeFm1Button = 'FX' | 'SEL' | 'ENV' | 'LFO' | 'EDIT' | 'GLO' | 'HOME' | 'SAVE' | 'ARP' | 'SEQ' | 'PLAY' | 'REC' | 'OCT-' | 'OCT+';
/** the panel's own names for the screen reader; the printed labels are the device's */
// eslint-disable-next-line react-refresh/only-export-components
export const VIBE_BUTTON_NAME: Record<VibeFm1Button, string> = {
  FX: 'Effects', SEL: 'Select', ENV: 'Envelope', LFO: 'LFO', EDIT: 'Edit', GLO: 'Global', HOME: 'Home', SAVE: 'Save',
  ARP: 'Arpeggio', SEQ: 'Sequence', PLAY: 'Play', REC: 'Record', 'OCT-': 'Octave Down', 'OCT+': 'Octave Up',
};
/** the K row: its six buttons and the colour of each one's light */
// eslint-disable-next-line react-refresh/only-export-components
export const VIBE_K_ROW: Array<{ b: VibeFm1Button; led: string }> = [
  { b: 'FX', led: '#5B8DEF' }, { b: 'SEL', led: '#A89A4A' }, { b: 'ENV', led: '#5FA880' },
  { b: 'LFO', led: '#4F9DC0' }, { b: 'ARP', led: '#B0704F' }, { b: 'EDIT', led: '#A78BFA' },
];
export const VIBE_REC_LED = '#E5484D';
/** knob indices of VibePanelProps.knobs / onTurn */
export const VIBE_KNOB = { k1: 0, k2: 1, k3: 2, k4: 3, jog: 4, encoderA: 5, encoderB: 6 } as const;
export const VIBE_KEY_COUNT = 27;

export interface VibeButton {
  /** aria-label */
  name: string;
  /** printed on the key (F and K rows) */
  label?: string;
  /** hover text: what the control does in the loaded firmware */
  hint?: string;
  /** the light's colour, and how much of it an unlit key shows */
  color?: string;
  dim?: number;
  lit?: boolean;
  down?: boolean;
  latched?: boolean;
  /** latch: shift- or right-click. No onDown and no turn = drawn, does nothing */
  onDown?: (latch: boolean) => void;
  onUp?: () => void;
  /** the key turns a knob instead: [knob index, detents] */
  turn?: [number, number];
  /** the loaded firmware does not use it: not drawn, the controls after it close up (vibeFirmwareControls.ts) */
  hidden?: boolean;
}

export interface VibePanelProps {
  /** name, its accent-coloured tail, the line under it */
  wordmark: [string, string, string];
  /** fills the 354 x 354 screen; give it className "screen" */
  screen: React.ReactNode;
  /** KNOB 1..4, the jog, encoder A, encoder B (VIBE_KNOB): printed label, aria name, and the parameterRouter key of
   *  the parameter it edits now (a MIDI CC on that key turns the knob, docs/CONTROL_PATTERNS.md fast path) */
  knobs: Array<{ label: string; name: string; paramKey?: string; hint?: string }>;
  onTurn: (knob: number, detents: number) => void;
  home: VibeButton;
  shift: VibeButton;
  fRow: VibeButton[];
  kRow: VibeButton[];
  /** minus, plus, record, stop, play */
  transport: VibeButton[];
  /** one bit a key: the firmware's key lights */
  litKeys: number;
  onKey: (key: number, on: boolean) => void;
  /** the RETURN key; absent: drawn, does nothing */
  back?: VibeButton;
  /** the 16 pads, played (color / lit / dim are the pad's light); absent: drawn, do nothing */
  pads?: VibeButton[];
  /** a knob pushed (a click with no turn): knob index, pressed */
  onPush?: (knob: number, down: boolean) => void;
  /** drawn under the DATA knob's print (Full) or above the DATA knob (Rack, no room under it); absent: nothing */
  underData?: React.ReactNode;
  /** ENTER, LEFT, MENU, RIGHT (vibe.h 9, 18, 19, 20; the FM-1 art has none): a row in the PLAY field; absent: not drawn */
  nav?: VibeButton[];
}

const KNOB_AT: Array<{ x: number; y: number; r: number; jog?: boolean }> = [
  ...[0, 1, 2, 3].map(i => ({ x: 579 + i * 116, y: 100, r: 34 })),
  { x: 1099, y: 120, r: 50, jog: true },
  { x: 168, y: 490, r: 34 },
  { x: 338, y: 490, r: 34 },
];
const KEY_X = (i: number) => 534 + i * 108;
/** where a view puts the parts that move: device size, well, VOLUME centre, RETURN/HOME/SHIFT [x, y, pitch], F and K rows, PLAY field, transport */
interface VibeLayout {
  w: number; h: number; well: number[]; vol: number[]; round: number[];
  f: (i: number) => number[]; k: (i: number) => number[]; play: number[]; tr: (i: number) => number[];
}
const FULL: VibeLayout = {
  w: 1600, h: 860, well: [131, 36, 362, 362], vol: [64, 96], round: [40, 175, 78],
  f: i => [KEY_X(i), 300, 84, 44], k: i => [KEY_X(i), 354, 84, 44], play: [40, 420, 426, 380], tr: i => [TRANSPORT_X(i), 628],
};
// the player's box view of an FM-1 firmware: panel.js BOX and layFm1 (1600 x 620, BOX_H)
const RACK: VibeLayout = {
  w: 1600, h: 620, well: [150, 36, 548, 548], vol: [86, 96], round: [61, 166, 66],
  f: i => [849 + i * 122.2, 216, 100, 44], k: i => [849 + i * 122.2, 270, 100, 44], play: [849, 334, 711, 194], tr: i => [1158 + i * 80, 396],
};
const RACK_KNOB_XY = [...[0, 1, 2, 3].map(i => [889 + i * 140, 96]), [1510, 112], [929, 440], [1059, 440]];
// the Display view: the screen alone, the F keys' captions under it (panel.js showBig)
const DISPLAY: VibeLayout = { ...FULL, w: 362, h: 402, well: [0, 0, 362, 362] };
const K_DIM = 0.22;   // an unlit coloured key still shows its colour
const TRANSPORT_X = (i: number) => 53 + i * 82;
// the FM-1 keybed: key i is pitch class (5+i)%12; 16 white keys, the 11 black ones between them, as piano keys
const WHITE_K = [0, 2, 4, 6, 7, 9, 11, 12, 14, 16, 18, 19, 21, 23, 24, 26];
const BLACK_K = [1, 3, 5, 8, 10, 13, 15, 17, 20, 22, 25];
const BLACK_AFTER = [0, 1, 2, 4, 5, 7, 8, 9, 11, 12, 14];
const KEY_PITCH = (1070 - 16) / WHITE_K.length;
const KEYS: Array<{ k: number; white: boolean; box: React.CSSProperties }> = [
  ...WHITE_K.map((k, i) => ({ k, white: true, box: { left: 498 + i * KEY_PITCH + 1.5, top: 452, width: KEY_PITCH - 3, height: 402 } })),
  ...BLACK_K.map((k, i) => ({ k, white: false, box: { left: 498 + (BLACK_AFTER[i] + 1) * KEY_PITCH - 20, top: 452, width: 40, height: 255 } })),
];
const UNDER_DATA_H = 24;   // the compact firmware picker's height (CustomSelect h-6)
const DRAG_PX = 5;        // the player: 5 px of drag a detent
const DETENT_DEG = 7.5;   // and 7.5 degrees of knob a detent (the jog: 15)
const ICON = {
  return: <><path d="M18 5v6a3 3 0 0 1-3 3H7" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" /><path d="M4 14l5-4.5v9z" /></>,
  home: <><path d="M12 3.5l8.5 8h-2.6v8.5H6.1v-8.5H3.5z" /><rect x={10.4} y={14.5} width={3.2} height={5.5} fill="#34363C" /></>,
  minus: <rect x={5} y={10.6} width={14} height={2.8} rx={1} />,
  plus: <><rect x={5} y={10.6} width={14} height={2.8} rx={1} /><rect x={10.6} y={5} width={2.8} height={14} rx={1} /></>,
  rec: <circle cx={12} cy={12} r={6.5} />,
  stop: <rect x={6} y={6} width={12} height={12} />,
  play: <path d="M7 4.5v15L19.5 12z" />,
};
const TRANSPORT: Array<{ icon: React.ReactNode; cls: string }> = [
  { icon: ICON.minus, cls: 'btn' }, { icon: ICON.plus, cls: 'btn' }, { icon: ICON.rec, cls: 'btn rec' },
  { icon: ICON.stop, cls: 'btn' }, { icon: ICON.play, cls: 'btn play' },
];
const Icon: React.FC<{ children: React.ReactNode }> = ({ children }) => <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">{children}</svg>;

/** the device's scale in a box: as large as fits width and height; a box of no height (unsized host) goes by width */
// eslint-disable-next-line react-refresh/only-export-components
export const vibePanelScale = (width: number, height: number, deviceW = 1600, deviceH = 860): number =>
  Math.max(0, height > 0 ? Math.min(width / deviceW, height / deviceH) : width / deviceW);

/** a relative encoder: drag, wheel or arrows turn it by detents */
const Encoder: React.FC<{ at: typeof KNOB_AT[number]; name: string; angle: number; paramKey?: string; hover?: HoverTooltipProps; onTurn: (n: number) => void; onPush?: (down: boolean) => void }> = ({ at, name, angle, paramKey, hover, onTurn, onPush }) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  // MIDI CC on the knob's parameter: point the cap at the value straight in the DOM, no React render.
  // shortcut: the next drag goes on from the dragged angle, not the MIDI one; fine for an endless encoder.
  useEffect(() => {
    if (!paramKey) return undefined;
    return subscribeToParamLiveValue(paramKey, v => wrapRef.current?.style.setProperty('--a', `${v * 270 - 135}deg`));
  }, [paramKey]);
  const onPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    let last = e.clientY;
    let turned = false;
    const move = (ev: PointerEvent) => {
      const n = Math.trunc((last - ev.clientY) / DRAG_PX);
      if (n) { last -= n * DRAG_PX; turned = true; onTurn(n); }
    };
    const up = () => {
      document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up);
      // a click with no turn pushes the knob (the player's .knobwrap.push)
      if (!turned && onPush) { onPush(true); onPush(false); }
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  };
  const pad = at.jog ? 0 : 6;
  return (
    <div
      {...hover} ref={wrapRef} role="slider" aria-label={name} data-param-key={paramKey} tabIndex={0} className={`knobwrap${at.jog ? ' jogwrap' : ''}`}
      style={{ left: at.x - at.r - pad, top: at.y - at.r - pad, width: 2 * (at.r + pad), height: 2 * (at.r + pad), '--a': `${angle - 135}deg` } as React.CSSProperties}
      onPointerDown={onPointerDown}
      // a drag must not leave focus here, or the tracker's arrow keys turn this knob
      onMouseDown={(e) => e.preventDefault()}
      onWheel={(e) => { if (Math.abs(e.deltaY) >= 50) onTurn(-Math.sign(e.deltaY)); }}
      onKeyDown={(e) => {
        const n = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 }[e.key];
        if (n) { e.preventDefault(); onTurn(n); }
      }}
    >
      <div className="kring" />
      {/* the body, its shadow and the cap's light stay still; only the knurl and the jog's dimple turn */}
      <div className="knob"><div className="grip" /><div className="cap" />{at.jog && <div className="ind"><div className="dimple" /></div>}</div>
    </div>
  );
};

export const VibePanel: React.FC<VibePanelProps> = ({ wordmark, screen, knobs, onTurn, home, shift, fRow, kRow, transport, litKeys, onKey, back, pads, onPush, underData, nav }) => {
  const fitRef = useRef<HTMLDivElement>(null);
  const [angles, setAngles] = useState<number[]>(() => KNOB_AT.map(() => 0));
  const [heldKeys, setHeldKeys] = useState(0);
  const { hoverProps, tooltip } = useHoverTooltip();
  const view = useVibeView();
  const rack = view === 'rack', display = view === 'display';
  const L = display ? DISPLAY : rack ? RACK : FULL;
  // hidden keys are not drawn; the rest take the slots in order. Each list keeps its key's original index (F number, pad number, transport icon)
  const shown = (row: Array<VibeButton | undefined>) => row.flatMap((b, i) => (b && !b.hidden ? [{ b, i }] : []));
  const fShown = shown(fRow), kShown = shown(kRow), navShown = shown(nav ?? []);
  const roundShown = shown([back ?? { name: 'Return (not used)' }, home, shift]);
  const knobAt = rack ? KNOB_AT.map((k, i) => ({ ...k, x: RACK_KNOB_XY[i][0], y: RACK_KNOB_XY[i][1] })) : KNOB_AT;

  useEffect(() => {
    const el = fitRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => el.style.setProperty('--s', String(vibePanelScale(el.clientWidth, el.clientHeight, L.w, L.h))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [L.w, L.h]);

  useEffect(() => {
    if (!display) return undefined;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setVibeView(lastVibeBaseView()); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [display]);

  const turn = (i: number, n: number) => {
    if (!n) return;
    onTurn(i, n);
    setAngles(a => a.map((v, j) => (j === i ? v + n * (KNOB_AT[i].jog ? 2 : 1) * DETENT_DEG : v)));
  };
  // The held keys as the handlers see them between renders; the state copy draws them
  const heldRef = useRef(0);
  const key = (k: number, on: boolean) => {
    if (on === !!(heldRef.current & (1 << k))) return;
    heldRef.current = on ? heldRef.current | (1 << k) : heldRef.current & ~(1 << k);
    setHeldKeys(heldRef.current);
    onKey(k, on);
  };
  const keyRef = useRef(key);
  useEffect(() => { keyRef.current = key; });
  // A panel that closes with keys held lets them go
  useEffect(() => () => { for (let k = 0; k < 32; k++) keyRef.current(k, false); }, []);

  const button = (b: VibeButton, cls: string, box: React.CSSProperties, content: React.ReactNode) => {
    const down = (latch: boolean) => { if (b.turn) turn(b.turn[0], b.turn[1]); else b.onDown?.(latch); };
    const up = () => b.onUp?.();
    return (
      <button
        {...(b.hint ? hoverProps(b.hint) : {})}
        key={`${cls}@${box.left},${box.top}`} type="button" aria-label={b.name} aria-pressed={!!b.lit} disabled={!b.onDown && !b.turn}
        style={{ ...box, '--led': b.color ?? '#E6D1B9', '--lvl': b.lit ? 1 : b.dim ?? 0 } as React.CSSProperties}
        className={`${cls}${b.lit ? ' bright' : ''}${b.down ? ' down' : ''}${b.latched ? ' latched' : ''}`}
        onPointerDown={(e) => down(e.shiftKey || e.button === 2)} onPointerUp={up} onPointerLeave={up}
        // a click must not leave focus here, or the tracker's Space/Enter replays this button
        onMouseDown={(e) => e.preventDefault()}
        onKeyDown={(e) => { if (!e.repeat && (e.key === ' ' || e.key === 'Enter')) down(false); }}
        onKeyUp={(e) => { if (e.key === ' ' || e.key === 'Enter') up(); }}
        onContextMenu={(e) => e.preventDefault()}
      >{content}</button>
    );
  };
  const lab = (b: VibeButton) => <span className="lab">{b.label}</span>;

  const at = (b: number[]): React.CSSProperties => ({ left: b[0], top: b[1], width: b[2], height: b[3] });
  const leaveDisplay = () => setVibeView(lastVibeBaseView());

  return (
    <div ref={fitRef} data-testid="vibe-fit" className="flex-1 min-h-0 min-w-0 overflow-hidden">
      {tooltip}
      <div className="vibe-panel" style={{ '--w': L.w, '--h': L.h } as React.CSSProperties}>
        <div
          className={`device${rack ? ' boxview' : ''}${display ? ' dispview' : ''}`} data-view={display ? 'display' : rack ? 'rack' : 'full'}
          title={display ? 'Click or press Escape to leave the Display view' : undefined} onClick={display ? leaveDisplay : undefined}
        >
          {!display && <div className="plate" />}
          {/* the well stays the first part in every view: the screen is never remounted */}
          <div className="parts">
            <div className="well" style={at(L.well)}>
              {screen}
              <div className="glass" />
            </div>
            {display && (
              <div className="biglabels" style={{ left: 0, top: 374, width: L.w }}>
                {fShown.map(({ b, i }) => <span key={i}><b>F{i + 1}</b>{b.label || '–'}</span>)}
              </div>
            )}
            {!display && <>
              <div className="knobwrap ringed" aria-hidden="true" style={{ left: L.vol[0] - 35, top: L.vol[1] - 35, width: 70, height: 70, cursor: 'default', '--a': '27deg', '--e': '162deg' } as React.CSSProperties}>
                <div className="kring" /><div className="knob"><div className="grip" /><div className="cap" /></div>
              </div>
              <div className="print small" style={{ left: L.vol[0], top: L.vol[1] + (rack ? 38 : 42) }}>VOLUME</div>
              {roundShown.map(({ b, i }, n) => button(b, i === 2 ? 'btn round small' : 'btn round', at([L.round[0], L.round[1] + n * L.round[2], 50, 50]), i === 2 ? 'SHIFT' : <Icon>{i ? ICON.home : ICON.return}</Icon>))}

              {knobAt.map((k, i) => <Encoder key={i} at={k} name={knobs[i].name} paramKey={knobs[i].paramKey} hover={knobs[i].hint ? hoverProps(knobs[i].hint) : undefined} angle={angles[i]} onTurn={n => turn(i, n)} onPush={onPush && (d => onPush(i, d))} />)}
              {knobAt.map((k, i) => (i > VIBE_KNOB.jog
                ? <div key={i} className="print name left" style={rack ? { left: k.x + 56, top: k.y - 46 } : { left: k.x + 58, top: k.y - 8 }}>{knobs[i].label}</div>
                : <div key={i} className={`print ${k.jog ? '' : 'name'}`} style={{ left: k.x, top: rack ? (k.jog ? 196 : 152) : k.jog ? 210 : 168 }}>{knobs[i].label}</div>))}

              {underData && (() => {
                // spans the F5 / F6 column under DATA; Full: one F-to-K row gap above the F row; Rack: above the knob (no room under it)
                const f5 = L.f(4), f6 = L.f(5), gap = L.k(0)[1] - (f5[1] + f5[3]);
                return <div data-testid="vibe-under-data" style={{ left: f5[0], top: rack ? 8 : f5[1] - gap - UNDER_DATA_H, width: f6[0] + f6[2] - f5[0], height: UNDER_DATA_H, zIndex: 2 }}>{underData}</div>;
              })()}

              {/* the player hides the wordmark of an FM-1 firmware in the Rack view (panel.js layFm1) */}
              {!rack && <div className="wordmark" style={{ left: 534, top: 196 }}>{wordmark[0]}<b>{wordmark[1]}</b><i>{wordmark[2]}</i></div>}
              {fShown.map(({ b }, n) => button(b, 'btn', at(L.f(n)), lab(b)))}
              {kShown.map(({ b }, n) => button({ dim: K_DIM, ...b }, 'btn', at(L.k(n)), lab(b)))}

              {!rack && Array.from({ length: 16 }, (_, i) => i).filter(i => !pads?.[i]?.hidden).map((i, n) => {
                const box = { left: 1200 + (n % 4) * 92, top: 40 + Math.floor(n / 4) * 92, width: 82, height: 82 };
                return pads?.[i]
                  ? button(pads[i], 'pad live', { ...box, '--c': pads[i].color ?? '#888', '--l': pads[i].lit ? 1 : pads[i].dim ?? 0 } as React.CSSProperties, <span className="pn">{i + 1}</span>)
                  : <div key={i} className="pad" aria-hidden="true" style={box}><span className="pn">{i + 1}</span></div>;
              })}

              <div className="playpanel" style={at(L.play)}><span>PLAY</span></div>
              {/* the Rack view has no keys, so no octave keys either (vibe.css .device.boxview .btn.oct) */}
              {shown(transport.slice(0, TRANSPORT.length)).filter(({ i }) => !(rack && i < 2)).map(({ b, i }, n) => button(b, TRANSPORT[i].cls, at([...L.tr(n + (rack ? 2 : 0)), 72, 72]), <Icon>{TRANSPORT[i].icon}</Icon>))}
              {navShown.map(({ b }, n) => button(b, 'btn', at(rack ? [1158 + n * 100, 478, 84, 40] : [64 + n * 96, 716, 84, 44]), lab(b)))}
              {!rack && <>
                <div className="print small left" style={{ left: 40, top: 812 }}>ENCODER A/B · TRANSPORT</div>
                <div className="keybed" style={{ left: 490, top: 430, width: 1070, height: 430 }} />
                {/* the group spans the device so the keys keep device coordinates; it must not take the clicks meant for the pads, buttons and transport drawn before it */}
                <div role="group" aria-label="Keys" style={{ inset: 0, pointerEvents: 'none' }}>
                  {KEYS.map(({ k, white, box }) => (
                    <div
                      key={k} role="button" aria-label={`Key ${k + 1}`} aria-pressed={!!((heldKeys | litKeys) & (1 << k))}
                      data-testid={`vibe-key-${k}`} data-lit={litKeys & (1 << k) ? '1' : '0'}
                      className={`key ${white ? 'white' : 'black'}${heldKeys & (1 << k) ? ' down' : ''}`} style={{ position: 'absolute', pointerEvents: 'auto', ...box }}
                      onPointerDown={(e) => {
                        // A finger is captured by the key it lands on, and then never enters the next one
                        try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* a mouse has no capture */ }
                        key(k, true);
                      }}
                      onPointerUp={() => key(k, false)} onPointerLeave={() => key(k, false)} onPointerCancel={() => key(k, false)}
                      // A pointer that is already down plays the keys it slides onto
                      onPointerEnter={(e) => { if (e.buttons === 1) key(k, true); }}
                    />
                  ))}
                </div>
              </>}
            </>}
          </div>
        </div>
      </div>
    </div>
  );
};
