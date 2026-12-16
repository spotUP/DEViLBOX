/**
 * VibePanel.tsx - the device panel shared by the open-firmware synths (DUB-1, Chordism, Braids): the VIBE FM Mk1 web
 * player's FM-1 view (js/panel.js, Apache-2.0, see VibePanel.css), a 1600 x 860 device, 4 px a millimetre, scaled to
 * fill the box it gets. Drawing only: each synth passes its screen, its name and what its knobs, buttons and keys do.
 */
import React, { useEffect, useRef, useState } from 'react';
import { subscribeToParamLiveValue } from '@/midi/performance/parameterRouter';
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
}

export interface VibePanelProps {
  /** name, its accent-coloured tail, the line under it */
  wordmark: [string, string, string];
  /** fills the 354 x 354 screen; give it className "screen" */
  screen: React.ReactNode;
  /** KNOB 1..4, the jog, encoder A, encoder B (VIBE_KNOB): printed label, aria name, and the parameterRouter key of
   *  the parameter it edits now (a MIDI CC on that key turns the knob, docs/CONTROL_PATTERNS.md fast path) */
  knobs: Array<{ label: string; name: string; paramKey?: string }>;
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
}

const KNOB_AT: Array<{ x: number; y: number; r: number; jog?: boolean }> = [
  ...[0, 1, 2, 3].map(i => ({ x: 579 + i * 116, y: 100, r: 34 })),
  { x: 1099, y: 120, r: 50, jog: true },
  { x: 168, y: 490, r: 34 },
  { x: 338, y: 490, r: 34 },
];
const KEY_X = (i: number) => 534 + i * 108;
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
export const vibePanelScale = (width: number, height: number): number =>
  Math.max(0, height > 0 ? Math.min(width / 1600, height / 860) : width / 1600);

/** a relative encoder: drag, wheel or arrows turn it by detents */
const Encoder: React.FC<{ at: typeof KNOB_AT[number]; name: string; angle: number; paramKey?: string; onTurn: (n: number) => void }> = ({ at, name, angle, paramKey, onTurn }) => {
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
    const move = (ev: PointerEvent) => {
      const n = Math.trunc((last - ev.clientY) / DRAG_PX);
      if (n) { last -= n * DRAG_PX; onTurn(n); }
    };
    const up = () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  };
  const pad = at.jog ? 0 : 6;
  return (
    <div
      ref={wrapRef} role="slider" aria-label={name} data-param-key={paramKey} tabIndex={0} className={`knobwrap${at.jog ? ' jogwrap' : ''}`}
      style={{ left: at.x - at.r - pad, top: at.y - at.r - pad, width: 2 * (at.r + pad), height: 2 * (at.r + pad), '--a': `${angle - 135}deg` } as React.CSSProperties}
      onPointerDown={onPointerDown}
      onWheel={(e) => { if (Math.abs(e.deltaY) >= 50) onTurn(-Math.sign(e.deltaY)); }}
      onKeyDown={(e) => {
        const n = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 }[e.key];
        if (n) { e.preventDefault(); onTurn(n); }
      }}
    >
      <div className="kring" />
      <div className="knob"><div className="cap" />{at.jog && <div className="dimple" />}</div>
    </div>
  );
};

export const VibePanel: React.FC<VibePanelProps> = ({ wordmark, screen, knobs, onTurn, home, shift, fRow, kRow, transport, litKeys, onKey }) => {
  const fitRef = useRef<HTMLDivElement>(null);
  const [angles, setAngles] = useState<number[]>(() => KNOB_AT.map(() => 0));
  const [heldKeys, setHeldKeys] = useState(0);

  useEffect(() => {
    const el = fitRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => el.style.setProperty('--s', String(vibePanelScale(el.clientWidth, el.clientHeight))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const turn = (i: number, n: number) => {
    if (!n) return;
    onTurn(i, n);
    setAngles(a => a.map((v, j) => (j === i ? v + n * (KNOB_AT[i].jog ? 2 : 1) * DETENT_DEG : v)));
  };
  const key = (k: number, on: boolean) => {
    if (!on && !(heldKeys & (1 << k))) return;
    setHeldKeys(h => (on ? h | (1 << k) : h & ~(1 << k)));
    onKey(k, on);
  };

  const button = (b: VibeButton, cls: string, box: React.CSSProperties, content: React.ReactNode) => {
    const down = (latch: boolean) => { if (b.turn) turn(b.turn[0], b.turn[1]); else b.onDown?.(latch); };
    const up = () => b.onUp?.();
    return (
      <button
        key={b.name} type="button" aria-label={b.name} aria-pressed={!!b.lit} disabled={!b.onDown && !b.turn}
        style={{ ...box, '--led': b.color ?? '#E6D1B9', '--lvl': b.lit ? 1 : b.dim ?? 0 } as React.CSSProperties}
        className={`${cls}${b.lit ? ' bright' : ''}${b.down ? ' down' : ''}${b.latched ? ' latched' : ''}`}
        onPointerDown={(e) => down(e.shiftKey || e.button === 2)} onPointerUp={up} onPointerLeave={up}
        onKeyDown={(e) => { if (!e.repeat && (e.key === ' ' || e.key === 'Enter')) down(false); }}
        onKeyUp={(e) => { if (e.key === ' ' || e.key === 'Enter') up(); }}
        onContextMenu={(e) => e.preventDefault()}
      >{content}</button>
    );
  };
  const lab = (b: VibeButton) => <span className="lab">{b.label}</span>;

  return (
    <div ref={fitRef} data-testid="vibe-fit" className="flex-1 min-h-0 min-w-0 overflow-hidden">
      <div className="vibe-panel">
        <div className="device">
          <div className="plate" />
          <div className="parts">
            <div className="well" style={{ left: 131, top: 36, width: 362, height: 362 }}>
              {screen}
              <div className="glass" />
            </div>

            <div className="knobwrap ringed" aria-hidden="true" style={{ left: 29, top: 61, width: 70, height: 70, cursor: 'default', '--a': '27deg', '--e': '162deg' } as React.CSSProperties}>
              <div className="kring" /><div className="knob"><div className="cap" /></div>
            </div>
            <div className="print small" style={{ left: 64, top: 138 }}>VOLUME</div>
            <button type="button" className="btn round" style={{ left: 40, top: 175, width: 50, height: 50 }} aria-label="Return (not used)" disabled><Icon>{ICON.return}</Icon></button>
            {button(home, 'btn round', { left: 40, top: 253, width: 50, height: 50 }, <Icon>{ICON.home}</Icon>)}
            {button(shift, 'btn round small', { left: 40, top: 331, width: 50, height: 50 }, 'SHIFT')}

            {KNOB_AT.map((at, i) => <Encoder key={i} at={at} name={knobs[i].name} paramKey={knobs[i].paramKey} angle={angles[i]} onTurn={n => turn(i, n)} />)}
            {KNOB_AT.map((at, i) => (at.y > 400
              ? <div key={i} className="print name left" style={{ left: at.x + 58, top: at.y - 8 }}>{knobs[i].label}</div>
              : <div key={i} className={`print ${at.jog ? '' : 'name'}`} style={{ left: at.x, top: at.jog ? 210 : 168 }}>{knobs[i].label}</div>))}

            <div className="wordmark" style={{ left: 534, top: 196 }}>{wordmark[0]}<b>{wordmark[1]}</b><i>{wordmark[2]}</i></div>
            {fRow.map((b, i) => button(b, 'btn', { left: KEY_X(i), top: 300, width: 84, height: 44 }, lab(b)))}
            {kRow.map((b, i) => button({ dim: K_DIM, ...b }, 'btn', { left: KEY_X(i), top: 354, width: 84, height: 44 }, lab(b)))}

            {Array.from({ length: 16 }, (_, i) => (
              <div key={i} className="pad" aria-hidden="true" style={{ left: 1200 + (i % 4) * 92, top: 40 + Math.floor(i / 4) * 92, width: 82, height: 82 }}>
                <span className="pn">{i + 1}</span>
              </div>
            ))}

            <div className="playpanel" style={{ left: 40, top: 420, width: 426, height: 380 }}><span>PLAY</span></div>
            {TRANSPORT.map(({ icon, cls }, i) => button(transport[i], cls, { left: TRANSPORT_X(i), top: 628, width: 72, height: 72 }, <Icon>{icon}</Icon>))}
            <div className="print small left" style={{ left: 40, top: 812 }}>ENCODER A/B · TRANSPORT</div>

            <div className="keybed" style={{ left: 490, top: 430, width: 1070, height: 430 }} />
            <div role="group" aria-label="Keys" style={{ inset: 0 }}>
              {KEYS.map(({ k, white, box }) => (
                <div
                  key={k} role="button" aria-label={`Key ${k + 1}`} aria-pressed={!!(litKeys & (1 << k))}
                  data-testid={`vibe-key-${k}`} data-lit={litKeys & (1 << k) ? '1' : '0'}
                  className={`key ${white ? 'white' : 'black'}${heldKeys & (1 << k) ? ' down' : ''}`} style={{ position: 'absolute', ...box }}
                  onPointerDown={() => key(k, true)} onPointerUp={() => key(k, false)} onPointerLeave={() => key(k, false)}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
