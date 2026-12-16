/**
 * DUB-1 hardware UI: the device's own firmware screen (sbegueria/fm1-dub, GPL-3.0-only) in the panel of the VIBE FM
 * Mk1 web player's FM-1 view (Apache-2.0, see Fm1DubHardwareUI.css). The screen module (public/fm1dub-ui) runs the firmware pages silent; the sound stays on the fm1dub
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
import './Fm1DubHardwareUI.css';

/** the panel's own names for the screen reader; the printed labels are the device's */
const BUTTON_LABEL: Partial<Record<Fm1DubButton, string>> = {
  FX: 'Effects', SEL: 'Select', ENV: 'Envelope', LFO: 'LFO', EDIT: 'Edit', GLO: 'Global', HOME: 'Home', SAVE: 'Save',
  ARP: 'Arpeggio', SEQ: 'Sequence', PLAY: 'Play', REC: 'Record', 'OCT-': 'Octave Down', 'OCT+': 'Octave Up',
};
// Layout: the VIBE FM Mk1 web player's FM-1 view (js/panel.js, Apache-2.0, see Fm1DubHardwareUI.css), a 1600 x 860
// device, 4 px a millimetre. MASTER is not wired: the sound is the fm1dub engine's, its level the instrument's volume.
interface KnobDef { role: number; label: string; name: string; x: number; y: number; r: number; jog?: boolean }
const KNOBS: KnobDef[] = [
  ...[FM1DUB_ENC.k1, FM1DUB_ENC.k2, FM1DUB_ENC.k3, FM1DUB_ENC.k4].map((role, i) => (
    { role, label: `KNOB ${i + 1}`, name: `Knob ${i + 1}`, x: 579 + i * 116, y: 100, r: 34 })),
  { role: FM1DUB_ENC.preset, label: 'PRESETS', name: 'Presets', x: 1099, y: 120, r: 50, jog: true },
  { role: FM1DUB_ENC.select, label: 'SELECT', name: 'Select', x: 168, y: 490, r: 34 },
  { role: FM1DUB_ENC.algorithm, label: 'ALGO', name: 'Algorithm', x: 338, y: 490, r: 34 },
];
const ALGO = KNOBS.findIndex(k => k.role === FM1DUB_ENC.algorithm);
const KEY_X = (i: number) => 534 + i * 108;
/** the F row: three FM-1 buttons, the algorithm encoder as two keys, and the player's spare F6 */
const F_ROW: Array<{ label: string; b?: Fm1DubButton; algo?: number; name?: string }> = [
  { label: 'SEQ', b: 'SEQ' }, { label: 'GLO', b: 'GLO' }, { label: 'SAVE', b: 'SAVE' },
  { label: 'ALGO -', algo: -1, name: 'Algorithm Down' }, { label: 'ALGO +', algo: 1, name: 'Algorithm Up' }, { label: 'F6', name: 'F6 (not used by DUB-1)' },
];
const K_ROW: Array<{ b: Fm1DubButton; led: string }> = [
  { b: 'FX', led: '#5B8DEF' }, { b: 'SEL', led: '#A89A4A' }, { b: 'ENV', led: '#5FA880' },
  { b: 'LFO', led: '#4F9DC0' }, { b: 'ARP', led: '#B0704F' }, { b: 'EDIT', led: '#A78BFA' },
];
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
const Icon: React.FC<{ children: React.ReactNode }> = ({ children }) => <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">{children}</svg>;

/** the device's scale in a box: as large as fits width and height; a box of no height (unsized host) goes by width */
export const fm1dubPanelScale = (width: number, height: number): number =>
  Math.max(0, height > 0 ? Math.min(width / 1600, height / 860) : width / 1600);

const bit = (b: Fm1DubButton) => 1 << FM1DUB_BUTTONS.indexOf(b);
const led = (color: string, level: number) => ({ '--led': color, '--lvl': level }) as React.CSSProperties;

/** a relative encoder: drag, wheel or arrows turn it by detents */
const Encoder: React.FC<{ def: KnobDef; angle: number; onTurn: (n: number) => void }> = ({ def, angle, onTurn }) => {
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
  const pad = def.jog ? 0 : 6;
  return (
    <div
      role="slider" aria-label={def.name} tabIndex={0} className={`knobwrap${def.jog ? ' jogwrap' : ''}`}
      style={{ left: def.x - def.r - pad, top: def.y - def.r - pad, width: 2 * (def.r + pad), height: 2 * (def.r + pad), '--a': `${angle - 135}deg` } as React.CSSProperties}
      onPointerDown={onPointerDown}
      onWheel={(e) => { if (Math.abs(e.deltaY) >= 50) onTurn(-Math.sign(e.deltaY)); }}
      onKeyDown={(e) => {
        const n = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 }[e.key];
        if (n) { e.preventDefault(); onTurn(n); }
      }}
    >
      <div className="kring" />
      <div className="knob"><div className="cap" />{def.jog && <div className="dimple" />}</div>
    </div>
  );
};

export const Fm1DubHardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const uiRef = useRef<Fm1DubUi | null>(null);
  const heldRef = useRef(0);
  const latchedRef = useRef(0);
  const fitRef = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(false);   // SHIFT armed: the next button press latches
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

  // the 1600 x 860 device, scaled to fill the box it gets (keeps its aspect)
  useEffect(() => {
    const el = fitRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => el.style.setProperty('--s', String(fm1dubPanelScale(el.clientWidth, el.clientHeight))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [error]);

  const sendButtons = () => {
    uiRef.current?.buttons(heldRef.current | latchedRef.current);
    setHeld(h => ({ ...h, buttons: heldRef.current, latched: latchedRef.current }));
  };
  const buttonDown = (b: Fm1DubButton, e: React.PointerEvent) => {
    if (shift || e.shiftKey || e.button === 2) { latchedRef.current ^= bit(b); setShift(false); }   // SHIFT, shift- or right-click latches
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
    setAngles(a => a.map((v, j) => (j === i ? v + n * (KNOBS[i].jog ? 2 : 1) * DETENT_DEG : v)));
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

  /** a panel button wired to an FM-1 button: lit from the firmware's lights, held and latched from the pointer */
  const panelButton = (b: Fm1DubButton, cls: string, box: React.CSSProperties, content: React.ReactNode, color = '#E6D1B9', dim = 0) => {
    const on = !!(lit.buttons & bit(b));
    return (
      <button
        key={b} type="button" aria-label={BUTTON_LABEL[b]} aria-pressed={on} style={{ ...box, ...led(color, on ? 1 : dim) }}
        className={`${cls}${on ? ' bright' : ''}${(held.buttons | held.latched) & bit(b) ? ' down' : ''}${held.latched & bit(b) ? ' latched' : ''}`}
        onPointerDown={(e) => buttonDown(b, e)} onPointerUp={() => buttonUp(b)} onPointerLeave={() => buttonUp(b)}
        onKeyDown={(e) => { if (!e.repeat && (e.key === ' ' || e.key === 'Enter')) { heldRef.current |= bit(b); sendButtons(); } }}
        onKeyUp={(e) => { if (e.key === ' ' || e.key === 'Enter') buttonUp(b); }}
        onContextMenu={(e) => e.preventDefault()}
      >{content}</button>
    );
  };

  if (error) return <div className="p-4 text-[10px] font-mono text-accent-error">DUB-1 screen did not start: {error}</div>;

  return (
    <div className="flex gap-4 p-3 w-full h-full min-h-0 bg-dark-bg text-text-primary">
      <div className="flex flex-col gap-2 flex-1 min-w-0 min-h-0">
        <div ref={fitRef} data-testid="fm1dub-fit" className="flex-1 min-h-0 min-w-0 overflow-hidden">
        <div className="fm1dub-vibe">
          <div className="device">
            <div className="plate" />
            <div className="parts">
              <div className="well" style={{ left: 131, top: 36, width: 362, height: 362 }}>
                <canvas
                  ref={canvasRef} width={FM1DUB_SCREEN} height={FM1DUB_SCREEN} data-testid="fm1dub-screen" className="screen"
                  aria-label="The FM-1's screen: the DUB-1 firmware's own pages."
                />
                <div className="glass" />
              </div>

              <div className="knobwrap ringed" aria-hidden="true" style={{ left: 29, top: 61, width: 70, height: 70, cursor: 'default', '--a': '27deg', '--e': '162deg' } as React.CSSProperties}>
                <div className="kring" /><div className="knob"><div className="cap" /></div>
              </div>
              <div className="print small" style={{ left: 64, top: 138 }}>VOLUME</div>
              <button type="button" className="btn round" style={{ left: 40, top: 175, width: 50, height: 50 }} aria-label="Return (not used by DUB-1)" disabled><Icon>{ICON.return}</Icon></button>
              {panelButton('HOME', 'btn round', { left: 40, top: 253, width: 50, height: 50 }, <Icon>{ICON.home}</Icon>)}
              <button
                type="button" className={`btn round small${shift ? ' bright' : ''}`} style={{ left: 40, top: 331, width: 50, height: 50, ...led('#E6D1B9', shift ? 1 : 0) }}
                aria-label="Shift: the next button stays held" aria-pressed={shift} onClick={() => setShift(v => !v)}
              >SHIFT</button>

              {KNOBS.map((k, i) => <Encoder key={k.label} def={k} angle={angles[i]} onTurn={n => turn(i, n)} />)}
              {KNOBS.map(k => (k.y > 400
                ? <div key={k.label} className="print name left" style={{ left: k.x + 58, top: k.y - 8 }}>{k.label}</div>
                : <div key={k.label} className={`print ${k.jog ? '' : 'name'}`} style={{ left: k.x, top: k.jog ? 210 : 168 }}>{k.label}</div>))}

              <div className="wordmark" style={{ left: 534, top: 196 }}>DUB-<b>1</b><i>Dub Techno Machine</i></div>
              {F_ROW.map((f, i) => {
                const box = { left: KEY_X(i), top: 300, width: 84, height: 44 };
                const lab = <span className="lab">{f.label}</span>;
                if (f.b) return panelButton(f.b, 'btn', box, lab);
                return (
                  <button key={f.label} type="button" className="btn" style={box} aria-label={f.name} disabled={!f.algo}
                    onClick={() => { if (f.algo) turn(ALGO, f.algo); }}>{lab}</button>
                );
              })}
              {K_ROW.map(({ b, led: c }, i) => panelButton(b, 'btn', { left: KEY_X(i), top: 354, width: 84, height: 44 }, <span className="lab">{b}</span>, c, K_DIM))}

              {Array.from({ length: 16 }, (_, i) => (
                <div key={i} className="pad" aria-hidden="true" style={{ left: 1200 + (i % 4) * 92, top: 40 + Math.floor(i / 4) * 92, width: 82, height: 82 }}>
                  <span className="pn">{i + 1}</span>
                </div>
              ))}

              <div className="playpanel" style={{ left: 40, top: 420, width: 426, height: 380 }}><span>PLAY</span></div>
              {panelButton('OCT-', 'btn', { left: TRANSPORT_X(0), top: 628, width: 72, height: 72 }, <Icon>{ICON.minus}</Icon>)}
              {panelButton('OCT+', 'btn', { left: TRANSPORT_X(1), top: 628, width: 72, height: 72 }, <Icon>{ICON.plus}</Icon>)}
              {panelButton('REC', 'btn rec', { left: TRANSPORT_X(2), top: 628, width: 72, height: 72 }, <Icon>{ICON.rec}</Icon>, '#E5484D')}
              <button
                type="button" className={`btn${held.buttons & bit('PLAY') ? ' down' : ''}`} style={{ left: TRANSPORT_X(3), top: 628, width: 72, height: 72 }} aria-label="Stop"
                // the FM-1 has one PLAY/STOP key: STOP presses it only while the firmware lights PLAY
                onPointerDown={(e) => { if (lit.buttons & bit('PLAY')) buttonDown('PLAY', e); }} onPointerUp={() => buttonUp('PLAY')} onPointerLeave={() => buttonUp('PLAY')}
              ><Icon>{ICON.stop}</Icon></button>
              {panelButton('PLAY', 'btn play', { left: TRANSPORT_X(4), top: 628, width: 72, height: 72 }, <Icon>{ICON.play}</Icon>)}
              <div className="print small left" style={{ left: 40, top: 812 }}>ENCODER A/B · TRANSPORT</div>

              <div className="keybed" style={{ left: 490, top: 430, width: 1070, height: 430 }} />
              <div role="group" aria-label="Keys" style={{ inset: 0 }}>
                {KEYS.map(({ k, white, box }) => (
                  <div
                    key={k} role="button" aria-label={`Key ${k + 1}`} aria-pressed={!!(lit.keys & (1 << k))}
                    data-testid={`fm1dub-key-${k}`} data-lit={lit.keys & (1 << k) ? '1' : '0'}
                    className={`key ${white ? 'white' : 'black'}${held.keys & (1 << k) ? ' down' : ''}`} style={{ position: 'absolute', ...box }}
                    onPointerDown={() => keyDown(k)} onPointerUp={() => keyUp(k)} onPointerLeave={() => keyUp(k)}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
        </div>
        <div className="flex items-center gap-3 text-[10px] font-mono text-text-secondary">
          <span>DUB-1 uses {cpu}% of this computer&apos;s time</span>
          <Button variant={resetArmed ? 'danger' : 'ghost'} onClick={factoryReset}>
            {resetArmed ? 'Click again to forget everything' : 'Factory Reset'}
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-3 w-80 shrink-0 min-h-0 text-[10px] font-mono">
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

        <section aria-label="How to play it" className="flex flex-col gap-1 p-3 rounded bg-dark-bgSecondary border border-dark-border flex-1 min-h-0 overflow-y-auto">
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
