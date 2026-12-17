/**
 * VibeHostHardwareUI.tsx - the VIBE FM running the loaded firmware, drawn by the shared device panel (VibePanel,
 * the same device as DUB-1, Chordism and Braids): the live 480 x 320 firmware screen (touch), the seven
 * endless encoders (VE_1..VE_4, A, B, DATA, the DATA push), the buttons with their firmware-driven LEDs, the 16 pads
 * and the keys. Every control sends the VIBE ABI event the hardware sends, so the firmware's own pages reach every
 * parameter, as on the device. Inventory: thoughts/shared/research/vibe-host-parameter-audit-2026-12-17.md.
 * Enter, Left, Menu and Right (vibe.h ids 9, 18, 19, 20) are not on the player's panel; they sit in the nav row.
 */
import React, { useEffect, useRef } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { getToneEngine } from '../../../engine/ToneEngine';
import { VibeHostSynth, VIBE_EVENT, DEFAULT_VIBE_HOST, type VibeFrame, type VibeHostConfig } from '@/engine/vibe/VibeHostSynth';
import { VibePanel, type VibeButton } from './VibePanel';
import { VibeFirmwarePicker } from '../controls/VibeFirmwarePicker';
import { VibeHostIoBar } from './VibeHostIoBar';
import { VibeRenderButton } from './VibeRenderButton';
import { VibeRearPanel } from './VibeRearPanel';
import { useVibeRearShown } from './vibeView';
import { useVibeFirmwareParams } from '@/engine/vibe/vibeFirmwareParams';
import { vibeButtonShown, vibePadShown } from '@/engine/vibe/vibeFirmwareControls';
import { parseVibeLink, vibeKnobTexts, vibeButtonText } from '@/engine/vibe/vibeFirmwareLabels';

const SCREEN = { w: 480, h: 320 };
/** vibe.h enum vibe_touch */
const TOUCH = { down: 0, move: 1, up: 2 } as const;
/** vibe.h enum vibe_button ids */
const BTN = { shift: 6, octDown: 7, octUp: 8, enter: 9, return: 16, left: 18, menu: 19, right: 20, home: 17, rec: 21, stop: 22, play: 23, dataPush: 24 } as const;
/** F1..F6 (ids 0..5) and K1..K6 (ids 10..15): the obervave labels and K colours of the player */
const F_ROW = [['MIXER', 'Mixer'], ['TRACKS', 'Tracks'], ['LOAD', 'Load'], ['SAVE', 'Save'], ['STORE', 'Store'], ['GLOBAL', 'Global']] as const;
const K_ROW = [
  ['SOUND', 'Sound', '#B38CFF'], ['ENV', 'Envelope', '#F5C93F'], ['LFO', 'LFO', '#6EE7A8'],
  ['ARP', 'Arpeggiator', '#FF6A1A'], ['FX', 'Effects', '#3FA9F5'], ['SEQ', 'Sequencer', '#FF5A8A'],
] as const;
/** VibePanel knob order (VIBE_KNOB: 1..4, jog, A, B) to the VIBE encoder ids (VE_1..VE_4, A=4, B=5, DATA=6) */
const ENC_ID = [0, 1, 2, 3, 6, 4, 5];
const KNOBS = [
  ...[1, 2, 3, 4].map(i => ({ label: String(i), name: `Encoder ${i}` })),
  { label: 'DATA', name: 'Data' }, { label: 'A', name: 'Encoder A' }, { label: 'B', name: 'Encoder B' },
];
/**
 * A click on a knob (no turn) = its push. DATA = VB_DATA_PUSH (the SDK selects with it like ENTER); 1-4, A, B = the
 * extra buttons VB_X1..X6 (SDK 19), which vibeCore.js turns into pads 1-4 for a firmware that does not handle them.
 */
const PUSH_ID = [64, 65, 66, 67, BTN.dataPush, 68, 69];
const PUSH_HINT = [
  ...[1, 2, 3, 4].map(i => `Push: Pad ${i}, or the firmware's own push function`),
  'Push: Select (same as Enter)', 'Push: used only by firmwares that handle encoder pushes',
  'Push: used only by firmwares that handle encoder pushes',
];

const hex = (rgb: number) => `#${(rgb & 0xffffff).toString(16).padStart(6, '0')}`;

/** Params the firmware changed itself (encoders, pages, its own preset load) go into the instrument config,
 *  so the song keeps the patch and the editor knobs follow. */
function storeChangedParams(instrumentId: number, changed: VibeFrame['changed']): void {
  if (changed.length === 0) return;
  const store = useInstrumentStore.getState();
  const cur = store.instruments.find(i => i.id === instrumentId)?.vibeHost ?? DEFAULT_VIBE_HOST;
  const params = { ...cur.params };
  let diff = false;
  for (const [i, v] of changed) if (params[i] !== v) { params[i] = v; diff = true; }
  if (diff) store.updateInstrument(instrumentId, { vibeHost: { ...cur, params } });
}

function setVibeHost(instrumentId: number, updates: Partial<VibeHostConfig>): void {
  const store = useInstrumentStore.getState();
  const cur = store.instruments.find(i => i.id === instrumentId)?.vibeHost ?? DEFAULT_VIBE_HOST;
  store.updateInstrument(instrumentId, { vibeHost: { ...DEFAULT_VIBE_HOST, ...cur, ...updates } });
}

/** Store and engine adapter: finds the live VibeHostSynth, draws its screen and LEDs, sends panel events to it. */
export const VibeHostHardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const vibeHost = useInstrumentStore(s => s.instruments.find(i => i.id === instrumentId)?.vibeHost);
  const firmwareId = vibeHost?.firmwareId ?? 'obervave';
  const params = useVibeFirmwareParams(firmwareId);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const synthRef = useRef<VibeHostSynth | null>(null);
  const [frame, setFrame] = React.useState<VibeFrame | null>(null);

  useEffect(() => {
    const instrument = useInstrumentStore.getState().instruments.find(i => i.id === instrumentId);
    if (!instrument || typeof AudioContext === 'undefined') return;
    const engine = getToneEngine();
    let live = true;
    let timer = 0;
    void engine.ensureInstrumentReady(instrument).then(() => {
      const s = engine.instruments.get(engine.getInstrumentKey(instrument.id, -1));
      if (!live || !(s instanceof VibeHostSynth)) return;
      synthRef.current = s;
      const image = canvasRef.current?.getContext('2d')?.createImageData(SCREEN.w, SCREEN.h);
      const tick = async () => {
        if (!live) return;
        if (s.ready) {
          const f = await s.requestFrame();
          const ctx = canvasRef.current?.getContext('2d');
          if (ctx && image && f.screen.length >= SCREEN.w * SCREEN.h) {
            const d = image.data;
            for (let i = 0; i < SCREEN.w * SCREEN.h; i++) {
              const px = f.screen[i];
              d[i * 4] = ((px >> 11) & 31) * 255 / 31; d[i * 4 + 1] = ((px >> 5) & 63) * 255 / 63;
              d[i * 4 + 2] = (px & 31) * 255 / 31; d[i * 4 + 3] = 255;
            }
            ctx.putImageData(image, 0, 0);
          }
          if (live) setFrame(f);
          storeChangedParams(instrument.id, f.changed);
        }
        timer = window.setTimeout(() => { void tick(); }, 50);
      };
      void tick();
    });
    return () => { live = false; window.clearTimeout(timer); synthRef.current = null; };
  }, [instrumentId]);

  const held = useRef(new Set<string>());
  const touching = useRef(false);
  const send = (type: number, id: number, down: boolean, value = 0) => {
    const k = `${type}:${id}`;
    // the panel sends an up on pointer leave too: only release what was pressed
    if (down) held.current.add(k); else if (!held.current.delete(k)) return;
    synthRef.current?.sendEvent(type, id, down, value);
  };
  // vibe.h VIBE_EV_TOUCH: id DOWN / MOVE / UP, down 1 while held, value = y * 512 + x in screen pixels
  const touch = (e: React.PointerEvent<HTMLCanvasElement>, id: number) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.min(SCREEN.w - 1, Math.max(0, Math.round(((e.clientX - r.left) / r.width) * SCREEN.w)));
    const y = Math.min(SCREEN.h - 1, Math.max(0, Math.round(((e.clientY - r.top) / r.height) * SCREEN.h)));
    touching.current = id !== TOUCH.up;
    synthRef.current?.sendEvent(VIBE_EVENT.TOUCH, id, id !== TOUCH.up, y * 512 + x);
  };
  const vb = (id: number, name: string, label?: string, color?: string): VibeButton => {
    const level = frame?.leds.buttonLevel[id] ?? 0;
    // F and K rows print the label the loaded firmware sets (a page caption as its full name); the obervave label until the first frame
    const t = label !== undefined ? vibeButtonText(frame?.labels[id] ?? '', params, { label, name }) : undefined;
    return {
      name: t?.fromFirmware ? t.label : name, label: t?.label, hint: t?.hint ?? name, lit: level > 0, color: level > 0 && frame ? hex(frame.leds.buttonRgb[id]) : color,
      onDown: () => send(VIBE_EVENT.BUTTON, id, true), onUp: () => send(VIBE_EVENT.BUTTON, id, false),
      hidden: level === 0 && !vibeButtonShown(firmwareId, id, frame?.labels[id]),
    };
  };
  const rearShown = useVibeRearShown();
  const kt = vibeKnobTexts(frame?.link ? parseVibeLink(frame.link) : null, params, KNOBS);
  const knobs = KNOBS.map((k, i) => ({ ...k, label: kt[i].label, hint: `${kt[i].hint} · ${PUSH_HINT[i]}` }));
  const pads: VibeButton[] = Array.from({ length: 16 }, (_, i) => ({
    name: `Pad ${i + 1}`, lit: (frame?.leds.padLevel[i] ?? 0) > 0, color: hex(frame?.leds.padRgb[i] ?? 0),
    onDown: () => send(VIBE_EVENT.PAD, i, true, 0.8), onUp: () => send(VIBE_EVENT.PAD, i, false),
    hidden: (frame?.leds.padLevel[i] ?? 0) === 0 && !vibePadShown(firmwareId, i),
  }));

  return (
    <div className="flex flex-col gap-2 p-3 w-full h-full min-h-0 bg-dark-bg text-text-primary">
      <VibePanel
        // the real VIBE has no firmware selector, so the host's picker sits in the panel slot under DATA
        underData={instrumentId !== undefined && (
          // Render (generative firmwares only, else it draws nothing) shares the row; the picker takes the rest
          <div className="flex items-center gap-1 h-full">
            <div className="flex-1 min-w-0"><VibeFirmwarePicker compact firmwareId={firmwareId} onChange={(u) => setVibeHost(instrumentId, u)} /></div>
            <VibeRenderButton instrumentId={instrumentId} config={{ ...DEFAULT_VIBE_HOST, ...vibeHost }} />
          </div>
        )}
        wordmark={['VIBE ', 'FM', firmwareId]}
        screen={(
          <canvas
            ref={canvasRef} width={SCREEN.w} height={SCREEN.h} className="screen" data-testid="vibehost-screen"
            // the 3:2 VIBE screen letterboxed in the panel's 354 px square well, never stretched
            style={{ top: 4 + (354 - 236) / 2, height: 236 }}
            aria-label="Firmware screen (touch)"
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); touch(e, TOUCH.down); }}
            onPointerMove={(e) => { if (touching.current) touch(e, TOUCH.move); }}
            onPointerUp={(e) => { if (touching.current) touch(e, TOUCH.up); }}
            onPointerCancel={(e) => { if (touching.current) touch(e, TOUCH.up); }}
          />
        )}
        knobs={knobs} onTurn={(i, n) => synthRef.current?.sendEvent(VIBE_EVENT.ENCODER, ENC_ID[i], false, n)}
        onPush={(i, down) => send(VIBE_EVENT.BUTTON, PUSH_ID[i], down)}
        back={vb(BTN.return, 'Return', undefined, '#60B0FF')}
        home={vb(BTN.home, 'Home')}
        shift={vb(BTN.shift, 'Shift')}
        nav={[vb(BTN.enter, 'Enter', 'Enter'), vb(BTN.left, 'Left', 'Left'), vb(BTN.menu, 'Menu', 'Menu'), vb(BTN.right, 'Right', 'Right')]}
        fRow={F_ROW.map(([label, name], i) => vb(i, name, label))}
        kRow={K_ROW.map(([label, name, color], i) => vb(10 + i, name, label, color))}
        transport={[
          vb(BTN.octDown, 'Octave Down'), vb(BTN.octUp, 'Octave Up'), vb(BTN.rec, 'Record', undefined, '#FF5A4D'),
          vb(BTN.stop, 'Stop'), vb(BTN.play, 'Play', undefined, '#6EE7A8'),
        ]}
        pads={pads}
        litKeys={0} onKey={(k, on) => send(VIBE_EVENT.KEY, k, on, on ? 0.8 : 0)}
      />
      <VibeHostIoBar instrumentId={instrumentId} />
      {rearShown && frame && (
        <VibeRearPanel
          rear={frame.rear ?? null}
          send={(type, id, down, value) => synthRef.current?.sendEvent(type, id, down, value)}
          onCvIn={(v) => synthRef.current?.setCvIn(v)}
        />
      )}
    </div>
  );
};

export default VibeHostHardwareUI;
