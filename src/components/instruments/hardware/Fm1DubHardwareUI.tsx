/**
 * DUB-1 hardware UI: the device's own firmware screen and panel (upstream web/emu/index.html, sbegueria/fm1-dub,
 * GPL-3.0-only). The screen module (public/fm1dub-ui) runs the firmware pages silent; the sound stays on the fm1dub
 * engine. The instrument store is the single source of truth for the knob values: a firmware change (its own knobs,
 * a page, a set load) is written to instrument.fm1dub.params, and a store change (knob panel, MIDI) is written to
 * the firmware so its screen shows it.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { DEFAULT_FM1DUB } from '@/engine/fm1dub/fm1dubParams';
import {
  FM1DUB_BUTTONS, FM1DUB_ENC, FM1DUB_NKEYS, FM1DUB_SCREEN, fetchFm1DubReadySet, loadFm1DubReadySets, loadFm1DubUi,
  type Fm1DubButton, type Fm1DubReadySet, type Fm1DubUi,
} from '@/engine/fm1dub/fm1dubUiWasm';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { notify } from '@stores/useNotificationStore';
import { FM1DUB_HELP } from './fm1dubHelp';

const ROW1: Fm1DubButton[] = ['FX', 'SEL', 'ENV', 'LFO', 'EDIT', 'GLO'];
const ROW2: Fm1DubButton[] = ['HOME', 'SAVE', 'ARP', 'SEQ', 'PLAY', 'REC'];
const BUTTON_LABEL: Partial<Record<Fm1DubButton, string>> = {
  FX: 'Effects', SEL: 'Select', ENV: 'Envelope', LFO: 'LFO', EDIT: 'Edit', GLO: 'Global', HOME: 'Home', SAVE: 'Save',
  ARP: 'Arpeggio', SEQ: 'Sequence', PLAY: 'Play', REC: 'Record', 'OCT-': 'Octave Down', 'OCT+': 'Octave Up',
};
// upstream web/emu/index.html: the panel is an SVG picture in a 1000 x 640 box, its colours the FM-1's own.
// MASTER is left out: the sound is the fm1dub engine's, its level the instrument's volume.
const BODY = '#3a3d42', TRAY = '#26282c', KEY_W = '#d9dadc', KEY_B = '#c9cacd', KNOB = '#1f2124', BTNC = '#2e3135', LABEL = '#e8e8ea';
const LIT = '#f28a5a', LIT_TEXT = '#2a140a', LATCHED = '#6fc3ff', LIT_KEY_W = '#f6b48e', LIT_KEY_B = '#4cc3b6';
const FONT = "'Barlow Semi Condensed', 'Arial Narrow', Arial, sans-serif";
interface Box { x: number; y: number; w: number; h: number }
interface KnobDef { role: number; label: string; name: string; x: number; y: number; r: number }
const KNOBS: KnobDef[] = [
  { role: FM1DUB_ENC.select, label: 'SELECT', name: 'Select', x: 215, y: 100, r: 24 },
  { role: FM1DUB_ENC.preset, label: 'PRESETS', name: 'Presets', x: 105, y: 205, r: 24 },
  { role: FM1DUB_ENC.algorithm, label: 'ALGORITHM', name: 'Algorithm', x: 215, y: 205, r: 24 },
  ...[FM1DUB_ENC.k1, FM1DUB_ENC.k2, FM1DUB_ENC.k3, FM1DUB_ENC.k4].map((role, i) => (
    { role, label: `KNOB${i + 1}`, name: `Knob ${i + 1}`, x: 610 + i * 104, y: 100, r: 22 })),
];
const BUTTONS: Array<{ b: Fm1DubButton; box: Box; two?: string }> = [
  { b: 'OCT-', box: { x: 72, y: 268, w: 82, h: 38 } }, { b: 'OCT+', box: { x: 170, y: 268, w: 82, h: 38 } },
  ...ROW1.map((b, i) => ({ b, box: { x: 582 + i * 63, y: 174, w: 54, h: 48 } })),
  ...ROW2.map((b, i) => ({ b, box: { x: 582 + i * 63, y: 236, w: 54, h: 48 }, two: b === 'PLAY' ? 'STOP' : undefined })),
];
// upstream keybed: key i is pitch class (5+i)%12; 16 white keys in a row, the black ones in a row above
const WHITE_K = [0, 2, 4, 6, 7, 9, 11, 12, 14, 16, 18, 19, 21, 23, 24, 26];
const BLACK_K = [1, 3, 5, 8, 10, 13, 15, 17, 20, 22, 25];
const BLACK_AFTER = [0, 1, 2, 4, 5, 7, 8, 9, 11, 12, 14];
const KEYBED: Box = { x: 36, y: 340, w: 928, h: 270 };
const PITCH = (KEYBED.w - 24) / 16, KW = PITCH * 0.78;
const KEYS: Array<{ k: number; white: boolean; box: Box }> = [
  ...WHITE_K.map((k, i) => ({ k, white: true, box: { x: KEYBED.x + 12 + i * PITCH + (PITCH - KW) / 2, y: KEYBED.y + KEYBED.h * 0.43, w: KW, h: KEYBED.h * 0.52 } })),
  ...BLACK_K.map((k, i) => ({ k, white: false, box: { x: KEYBED.x + 12 + (BLACK_AFTER[i] + 1) * PITCH - KW / 2, y: KEYBED.y + KEYBED.h * 0.06, w: KW, h: KEYBED.h * 0.33 } })),
];
const DRAG_PX = 7;   // upstream: 7 px of drag a detent

const bit = (b: Fm1DubButton) => 1 << FM1DUB_BUTTONS.indexOf(b);
/** a key face's fill: upstream's .lit .keyface colours, from the firmware's lights only (no pointer needed) */
export const fm1DubKeyFill = (white: boolean, lit: boolean) => (lit ? (white ? LIT_KEY_W : LIT_KEY_B) : (white ? KEY_W : KEY_B));
/** an HTML hit target over a part of the SVG picture, in percent of the 1000 x 640 box */
const at = (b: Box): React.CSSProperties => ({ left: `${b.x / 10}%`, top: `${b.y / 6.4}%`, width: `${b.w / 10}%`, height: `${b.h / 6.4}%` });
const SvgText: React.FC<{ x: number; y: number; size: number; fill?: string; children: string }> = ({ x, y, size, fill = LABEL, children }) => (
  <text x={x} y={y} textAnchor="middle" fontFamily={FONT} fontSize={size} fontWeight={600} fill={fill} letterSpacing=".05em" pointerEvents="none">{children}</text>
);

/** a relative encoder's touch target: drag, wheel or arrows turn it by detents */
const EncoderHit: React.FC<{ def: KnobDef; onTurn: (n: number) => void }> = ({ def, onTurn }) => {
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
  const r = def.r + 14;
  return (
    <div
      role="slider" aria-label={def.name} tabIndex={0}
      className="absolute rounded-full cursor-ns-resize touch-none focus:outline-none focus-visible:ring-1 focus-visible:ring-accent-primary"
      style={at({ x: def.x - r, y: def.y - r, w: 2 * r, h: 2 * r })}
      onPointerDown={onPointerDown}
      onWheel={(e) => { if (Math.abs(e.deltaY) >= 50) onTurn(-Math.sign(e.deltaY)); }}
      onKeyDown={(e) => {
        const n = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 }[e.key];
        if (n) { e.preventDefault(); onTurn(n); }
      }}
    />
  );
};

export const Fm1DubHardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const uiRef = useRef<Fm1DubUi | null>(null);
  const heldRef = useRef(0);
  const latchedRef = useRef(0);
  const keysRef = useRef(0);
  const [lit, setLit] = useState({ buttons: 0, keys: 0 });
  const [held, setHeld] = useState({ buttons: 0, latched: 0, keys: 0 });
  const [angles, setAngles] = useState<number[]>(() => KNOBS.map(() => 0));
  const [cpu, setCpu] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [sets, setSets] = useState<Fm1DubReadySet[]>([]);
  const [chosen, setChosen] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [resetArmed, setResetArmed] = useState(false);
  const config = useInstrumentStore(s => s.instruments.find(i => i.id === instrumentId)?.fm1dub);
  const updateInstrument = useInstrumentStore(s => s.updateInstrument);
  const configRef = useRef(config);
  configRef.current = config;

  const writeStore = useCallback((changes: Array<[number, number]>) => {
    if (instrumentId === undefined || !changes.length) return;
    const params = [...(configRef.current?.params ?? [])];
    for (const [k, v] of changes) params[k] = v;
    updateInstrument(instrumentId, { fm1dub: { ...DEFAULT_FM1DUB, ...configRef.current, params } });
  }, [instrumentId, updateInstrument]);

  // store -> firmware: any value the firmware does not hold yet (knob panel, MIDI, undo)
  const pushStore = useCallback((params: ReadonlyArray<number | undefined> | undefined) => {
    const ui = uiRef.current;
    if (!ui || !params) return;
    params.forEach((v, k) => { if (v !== undefined && k < ui.numParams && ui.parGet(k) !== Math.round(v)) ui.parSet(k, v); });
  }, []);

  useEffect(() => { pushStore(config?.params); }, [config?.params, pushStore]);

  useEffect(() => {
    let raf = 0, alive = true, lastT = performance.now(), lastBlits = -1;
    let img: ImageData | null = null;   // made from the context: jsdom has no ImageData
    loadFm1DubUi().then(ui => {
      if (!alive) return;
      ui.boot();
      uiRef.current = ui;
      pushStore(configRef.current?.params);
      ui.changed();
      const frame = (t: number) => {
        if (!alive) return;
        ui.tick(Math.min(50, Math.max(1, Math.round(t - lastT))));
        lastT = t;
        writeStore(ui.changed());
        const b = ui.blits();
        const ctx = canvasRef.current?.getContext('2d');
        if (b !== lastBlits && ctx) { lastBlits = b; img ??= ctx.createImageData(FM1DUB_SCREEN, FM1DUB_SCREEN); ui.screenRGBA(img.data); ctx.putImageData(img, 0, 0); }
        const buttons = ui.litButtons(), keys = ui.litKeys();
        setLit(l => (l.buttons === buttons && l.keys === keys ? l : { buttons, keys }));
        setCpu(ui.cpu());
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
    }).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    loadFm1DubReadySets().then(s => { if (alive) setSets(s); }).catch(() => { /* ready-made sets are optional */ });
    return () => { alive = false; cancelAnimationFrame(raf); uiRef.current = null; };
  }, [pushStore, writeStore]);

  const sendButtons = () => {
    uiRef.current?.buttons(heldRef.current | latchedRef.current);
    setHeld(h => ({ ...h, buttons: heldRef.current, latched: latchedRef.current }));
  };
  const buttonDown = (b: Fm1DubButton, e: React.PointerEvent) => {
    if (e.shiftKey || e.button === 2) latchedRef.current ^= bit(b);   // upstream: shift- or right-click latches
    else heldRef.current |= bit(b);
    sendButtons();
  };
  const buttonUp = (b: Fm1DubButton) => { if (heldRef.current & bit(b)) { heldRef.current &= ~bit(b); sendButtons(); } };
  const sendKeys = () => { uiRef.current?.keys(keysRef.current); setHeld(h => ({ ...h, keys: keysRef.current })); };
  const keyDown = (k: number) => { keysRef.current |= 1 << k; sendKeys(); };
  const keyUp = (k: number) => { if (keysRef.current & (1 << k)) { keysRef.current &= ~(1 << k); sendKeys(); } };
  const turn = (i: number, n: number) => {
    if (!n) return;
    uiRef.current?.enc(KNOBS[i].role, n);
    setAngles(a => a.map((v, j) => (j === i ? (v + n * 18) % 360 : v)));
  };

  const loadSet = () => {
    const ui = uiRef.current;
    if (!ui || !chosen) return;
    const rc = ui.loadSet(chosen.bytes);
    if (rc < 0) notify.error(`Not loaded: not a set this DUB-1 takes (${rc}).`);
    else notify.success(`Set loaded into the pieces: ${chosen.name}.`);
  };

  const factoryReset = () => {
    if (!resetArmed) { setResetArmed(true); return; }
    setResetArmed(false);
    const ui = uiRef.current;
    if (!ui) return;
    ui.boot();   // shortcut: storage lives in memory per mount, so a re-boot is the factory state; persist it when sets must survive a reload
    writeStore(Array.from({ length: ui.numParams }, (_, k): [number, number] => [k, ui.parGet(k)]));
    ui.changed();
  };

  if (error) return <div className="p-4 text-[10px] font-mono text-accent-error">DUB-1 screen did not start: {error}</div>;

  return (
    <div className="flex flex-wrap gap-4 p-3 bg-dark-bg text-text-primary">
      <div className="flex flex-col gap-2 flex-1 min-w-[520px] max-w-[1040px]">
        <div className="relative w-full select-none" style={{ aspectRatio: '1000 / 640' }}>
          <svg viewBox="0 0 1000 640" aria-hidden="true" focusable="false" className="absolute inset-0 w-full h-full pointer-events-none">
            <rect x={4} y={4} width={992} height={632} rx={44} fill={BODY} />
            {KNOBS.map((k, i) => (
              <g key={k.label}>
                <circle cx={k.x} cy={k.y} r={k.r + 5} fill={TRAY} />
                <circle cx={k.x} cy={k.y} r={k.r} fill={KNOB} stroke="#44474c" strokeWidth={2} />
                <line x1={k.x} y1={k.y - k.r + 5} x2={k.x} y2={k.y - k.r + 15} stroke={LABEL} strokeWidth={3} strokeLinecap="round"
                  transform={`rotate(${angles[i]} ${k.x} ${k.y})`} />
                <SvgText x={k.x} y={k.y - k.r - 12} size={17}>{k.label}</SvgText>
              </g>
            ))}
            <rect x={58} y={258} width={210} height={58} rx={14} fill={TRAY} />
            <rect x={300} y={44} width={236} height={236} rx={26} fill="#111214" />
            <rect x={568} y={160} width={400} height={140} rx={18} fill={TRAY} />
            {BUTTONS.map(({ b, box, two }) => {
              const on = !!(lit.buttons & bit(b)), isHeld = !!(held.buttons & bit(b)), isLatched = !!(held.latched & bit(b));
              const ink = on ? LIT_TEXT : LABEL;
              return (
                <g key={b}>
                  <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={9} fill={on ? LIT : BTNC}
                    stroke={isLatched ? LATCHED : isHeld ? LIT : '#4a4d52'} strokeWidth={isLatched || isHeld ? 3 : 1.5} />
                  {two
                    ? <><SvgText x={box.x + box.w / 2} y={box.y + box.h / 2 - 1} size={12} fill={ink}>{b}</SvgText>
                        <SvgText x={box.x + box.w / 2} y={box.y + box.h / 2 + 12} size={12} fill={ink}>{two}</SvgText></>
                    : <SvgText x={box.x + box.w / 2} y={box.y + box.h / 2 + 5} size={15} fill={ink}>{b}</SvgText>}
                </g>
              );
            })}
            <rect x={KEYBED.x} y={KEYBED.y} width={KEYBED.w} height={KEYBED.h} rx={18} fill={TRAY} />
            {KEYS.map(({ k, white, box }) => (
              <rect key={k} data-testid={`fm1dub-key-${k}`} x={box.x} y={box.y} width={box.w} height={box.h} rx={KW / 2}
                fill={fm1DubKeyFill(white, !!(lit.keys & (1 << k)))}
                stroke={held.keys & (1 << k) ? LIT : 'none'} strokeWidth={3} />
            ))}
          </svg>
          <canvas
            ref={canvasRef} width={FM1DUB_SCREEN} height={FM1DUB_SCREEN} data-testid="fm1dub-screen"
            aria-label="The FM-1's screen: the DUB-1 firmware's own pages."
            className="absolute rounded-sm" style={{ left: '31.8%', top: '9.6875%', width: '20%', height: '31.25%', imageRendering: 'pixelated', background: '#000' }}
          />
          {KNOBS.map((k, i) => <EncoderHit key={k.label} def={k} onTurn={n => turn(i, n)} />)}
          {BUTTONS.map(({ b, box }) => (
            <div
              key={b} role="button" tabIndex={0} aria-label={BUTTON_LABEL[b]} aria-pressed={!!(lit.buttons & bit(b))}
              className="absolute rounded-xl cursor-pointer touch-none focus:outline-none focus-visible:ring-1 focus-visible:ring-accent-primary" style={at(box)}
              onPointerDown={(e) => buttonDown(b, e)} onPointerUp={() => buttonUp(b)} onPointerLeave={() => buttonUp(b)}
              onContextMenu={(e) => e.preventDefault()}
            />
          ))}
          <div role="group" aria-label="Keys">
            {KEYS.map(({ k, box }) => (
              <div
                key={k} role="button" aria-label={`Key ${k + 1}`} aria-pressed={!!(lit.keys & (1 << k))}
                className="absolute rounded-xl cursor-pointer touch-none" style={at(box)}
                onPointerDown={() => keyDown(k)} onPointerUp={() => keyUp(k)} onPointerLeave={() => keyUp(k)}
              />
            ))}
          </div>
        </div>
        <div className="flex items-center gap-3 text-[10px] font-mono text-text-secondary">
          <span>DUB-1 uses {cpu}% of this computer&apos;s time</span>
          <Button variant={resetArmed ? 'danger' : 'ghost'} onClick={factoryReset}>
            {resetArmed ? 'Click again to forget everything' : 'Factory Reset'}
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-3 max-w-md text-[10px] font-mono">
        <section aria-label="Hear a set" className="flex flex-col gap-2 p-3 rounded bg-dark-bgSecondary border border-dark-border">
          <h3 className="text-text-primary">Hear a Set</h3>
          <span className="text-text-secondary">The set: {chosen ? chosen.name : 'none chosen'}</span>
          <CustomSelect
            value="" placeholder="Ready-made sets"
            options={sets.map(s => ({ value: s.file, label: `${s.name}: ${s.pieces.length} pieces` }))}
            onChange={(file: string) => {
              const s = sets.find(x => x.file === file);
              if (s) fetchFm1DubReadySet(file).then(bytes => setChosen({ name: s.name, bytes })).catch(() => notify.error('That set did not download.'));
            }}
          />
          <input
            type="file" accept=".dub1" aria-label="A .dub1 file"
            className="text-text-secondary"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) f.arrayBuffer().then(b => setChosen({ name: f.name, bytes: new Uint8Array(b) }));
            }}
          />
          <Button variant="primary" disabled={!chosen} onClick={loadSet}>Load into the Pieces</Button>
        </section>

        <section aria-label="How to play it" className="flex flex-col gap-1 p-3 rounded bg-dark-bgSecondary border border-dark-border max-h-[480px] overflow-y-auto">
          {FM1DUB_HELP.map((h, i) => h.kind === 'heading'
            ? <h4 key={i} className="mt-2 text-text-primary">{h.text}</h4>
            : h.kind === 'term'
              ? <p key={i} className="text-text-secondary"><span className="text-accent-primary">{h.term}: </span>{h.text}</p>
              : <p key={i} className="text-text-secondary">{h.kind === 'item' ? '- ' : ''}{h.text}</p>)}
        </section>
      </div>
    </div>
  );
};

/** keys the panel uses, for the tests: one bit a key */
export const FM1DUB_KEY_COUNT = FM1DUB_NKEYS;
