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
const ENCODERS: Array<[role: number, label: string]> = [
  [FM1DUB_ENC.select, 'Select'], [FM1DUB_ENC.preset, 'Presets'], [FM1DUB_ENC.algorithm, 'Algorithm'],
  [FM1DUB_ENC.k1, 'Knob 1'], [FM1DUB_ENC.k2, 'Knob 2'], [FM1DUB_ENC.k3, 'Knob 3'], [FM1DUB_ENC.k4, 'Knob 4'],
];
// upstream keybed: key i is pitch class (5+i)%12; white keys by index, black keys after a white one
const WHITE_K = [0, 2, 4, 6, 7, 9, 11, 12, 14, 16, 18, 19, 21, 23, 24, 26];
const BLACK_K = [1, 3, 5, 8, 10, 13, 15, 17, 20, 22, 25];
const BLACK_AFTER = [0, 1, 2, 4, 5, 7, 8, 9, 11, 12, 14];
const DRAG_PX = 7;   // upstream: 7 px of drag a detent

const bit = (b: Fm1DubButton) => 1 << FM1DUB_BUTTONS.indexOf(b);

/** a relative encoder: drag, wheel or arrows turn it by detents */
const Encoder: React.FC<{ label: string; onTurn: (n: number) => void }> = ({ label, onTurn }) => {
  const [angle, setAngle] = useState(0);
  const turn = useCallback((n: number) => { if (n) { onTurn(n); setAngle(a => a + 18 * n); } }, [onTurn]);
  const onPointerDown = (e: React.PointerEvent) => {
    let last = e.clientY;
    const move = (ev: PointerEvent) => {
      const n = Math.trunc((last - ev.clientY) / DRAG_PX);
      if (n) { last -= n * DRAG_PX; turn(n); }
    };
    const up = () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  };
  return (
    <div className="flex flex-col items-center gap-1">
      <div
        role="slider" aria-label={label} tabIndex={0}
        className="w-10 h-10 rounded-full bg-dark-bgTertiary border border-dark-borderLight cursor-ns-resize focus:outline-none focus:ring-1 focus:ring-accent-primary relative"
        onPointerDown={onPointerDown}
        onWheel={(e) => turn(Math.abs(e.deltaY) >= 50 ? -Math.sign(e.deltaY) : 0)}
        onKeyDown={(e) => {
          const n = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 }[e.key];
          if (n) { e.preventDefault(); turn(n); }
        }}
      >
        <span className="absolute left-1/2 top-1 w-0.5 h-3 bg-accent-primary origin-[50%_16px]" style={{ transform: `translateX(-50%) rotate(${angle}deg)` }} />
      </div>
      <span className="text-[10px] font-mono text-text-secondary">{label}</span>
    </div>
  );
};

export const Fm1DubHardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const uiRef = useRef<Fm1DubUi | null>(null);
  const heldRef = useRef(0);
  const latchedRef = useRef(0);
  const keysRef = useRef(0);
  const [lit, setLit] = useState({ buttons: 0, keys: 0 });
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

  const sendButtons = () => uiRef.current?.buttons(heldRef.current | latchedRef.current);
  const buttonDown = (b: Fm1DubButton, e: React.PointerEvent) => {
    if (e.shiftKey || e.button === 2) latchedRef.current ^= bit(b);   // upstream: shift- or right-click latches
    else heldRef.current |= bit(b);
    sendButtons();
  };
  const buttonUp = (b: Fm1DubButton) => { heldRef.current &= ~bit(b); sendButtons(); };
  const keyDown = (k: number) => { keysRef.current |= 1 << k; uiRef.current?.keys(keysRef.current); };
  const keyUp = (k: number) => { keysRef.current &= ~(1 << k); uiRef.current?.keys(keysRef.current); };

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

  const panelButton = (b: Fm1DubButton) => (
    <Button
      key={b} variant={lit.buttons & bit(b) ? 'primary' : 'default'} aria-pressed={!!(lit.buttons & bit(b))}
      className="w-16 h-10 text-[10px] font-mono"
      onPointerDown={(e: React.PointerEvent) => buttonDown(b, e)} onPointerUp={() => buttonUp(b)} onPointerLeave={() => buttonUp(b)}
      onContextMenu={(e: React.MouseEvent) => e.preventDefault()}
    >{BUTTON_LABEL[b]}</Button>
  );

  if (error) return <div className="p-4 text-[10px] font-mono text-accent-error">DUB-1 screen did not start: {error}</div>;

  return (
    <div className="flex flex-wrap gap-4 p-3 bg-dark-bg text-text-primary">
      <div className="flex flex-col gap-3 p-4 rounded-2xl bg-dark-bgSecondary border border-dark-border">
        <div className="flex gap-6 items-start">
          <div className="grid grid-cols-2 gap-3">
            {ENCODERS.slice(0, 3).map(([role, label]) => <Encoder key={label} label={label} onTurn={n => uiRef.current?.enc(role, n)} />)}
          </div>
          <canvas
            ref={canvasRef} width={FM1DUB_SCREEN} height={FM1DUB_SCREEN} data-testid="fm1dub-screen"
            aria-label="The FM-1's screen: the DUB-1 firmware's own pages."
            className="border border-dark-borderLight rounded" style={{ imageRendering: 'pixelated' }}
          />
          <div className="flex flex-col gap-3">
            <div className="flex gap-3">
              {ENCODERS.slice(3).map(([role, label]) => <Encoder key={label} label={label} onTurn={n => uiRef.current?.enc(role, n)} />)}
            </div>
            <div className="grid grid-cols-6 gap-1 p-2 rounded bg-dark-bgTertiary">{ROW1.map(panelButton)}{ROW2.map(panelButton)}</div>
            <div className="flex gap-1">{panelButton('OCT-')}{panelButton('OCT+')}</div>
          </div>
        </div>
        <div className="relative h-24 select-none" aria-label="Keys">
          {WHITE_K.map((k, i) => (
            <div key={k} role="button" aria-label={`Key ${k + 1}`} aria-pressed={!!(lit.keys & (1 << k))}
              className={`absolute top-0 h-24 border border-dark-border rounded-b ${lit.keys & (1 << k) ? 'bg-accent-primary/40' : 'bg-text-primary'}`}
              style={{ left: `${(i * 100) / 16}%`, width: `${100 / 16}%` }}
              onPointerDown={() => keyDown(k)} onPointerUp={() => keyUp(k)} onPointerLeave={() => keyUp(k)} />
          ))}
          {BLACK_K.map((k, i) => (
            <div key={k} role="button" aria-label={`Key ${k + 1}`} aria-pressed={!!(lit.keys & (1 << k))}
              className={`absolute top-0 h-14 z-10 rounded-b ${lit.keys & (1 << k) ? 'bg-accent-primary' : 'bg-dark-bg'}`}
              style={{ left: `${((BLACK_AFTER[i] + 0.68) * 100) / 16}%`, width: `${(0.64 * 100) / 16}%` }}
              onPointerDown={() => keyDown(k)} onPointerUp={() => keyUp(k)} onPointerLeave={() => keyUp(k)} />
          ))}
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
