/**
 * VibeHostHardwareUI.tsx - the VIBE FM drawn as one front panel, running the loaded firmware: the live 480 x 320
 * firmware screen, the seven endless encoders (VE_1..VE_4, A, B, DATA), all 25 buttons (vibe.h enum vibe_button)
 * with their firmware-driven LEDs, the 4 x 4 pads and the 25 keys. Every control sends the VIBE ABI event the
 * hardware sends, so the firmware's own pages reach every parameter, as on the device.
 * Inventory: thoughts/shared/research/vibe-host-parameter-audit-2026-12-17.md.
 */
import React, { useEffect, useRef } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { getToneEngine } from '../../../engine/ToneEngine';
import { VibeHostSynth, VIBE_EVENT, DEFAULT_VIBE_HOST, type VibeFrame } from '@/engine/vibe/VibeHostSynth';
import { EurorackKnob } from './eurorack/EurorackKnob';
import { Led, ModulePanel, PanelLabel, PushButton, PANEL_INK } from './eurorack/ModulePanel';

/** vibe.h enum vibe_button order; labels are the obervave roles (main.c button()). */
const BUTTONS = [
  'F1 Mixer', 'F2 Tracks', 'F3 Previous', 'F4 Next', 'F5 Save', 'F6 Global',
  'Shift', 'Octave Down', 'Octave Up', 'Enter',
  'K1 Sound', 'K2 Envelope', 'K3 LFO', 'K4 Arpeggiator', 'K5 Effects', 'K6 Sequencer',
  'Return', 'Home', 'Left', 'Menu', 'Right', 'Record', 'Stop', 'Play', 'Data Push',
] as const;
const ENCODERS = ['Encoder 1', 'Encoder 2', 'Encoder 3', 'Encoder 4', 'Track', 'Sound', 'Data'] as const;
const W = 1240;
const H = 760;
const SCREEN = { x: 40, y: 110, w: 480, h: 320 };
const KEY_NOTES = 25;

const hex = (rgb: number) => `#${(rgb & 0xffffff).toString(16).padStart(6, '0')}`;

export interface VibeHostFaceplateProps {
  /** Send one VIBE ABI event; absent (tests, no synth yet) draws the panel without sending. */
  send?: (type: number, id: number, down: boolean, value?: number) => void;
  frame?: VibeFrame | null;
  canvasRef?: React.Ref<HTMLCanvasElement>;
  firmwareName: string;
}

export const VibeHostFaceplate: React.FC<VibeHostFaceplateProps> = ({ send, frame, canvasRef, firmwareName }) => {
  const encoderValues = useRef<number[]>(ENCODERS.map(() => 0.5));
  const pressed = useRef(false);

  const button = (id: number, cx: number, cy: number) => {
    const level = frame?.leds.buttonLevel[id] ?? 0;
    return (
      <React.Fragment key={id}>
        <PushButton cx={cx} cy={cy} label={BUTTONS[id]}
          onPress={() => { pressed.current = true; send?.(VIBE_EVENT.BUTTON, id, true); }}
          onRelease={() => send?.(VIBE_EVENT.BUTTON, id, false)}
          // Keyboard activation has no press and release: press and release at once.
          onClick={() => {
            if (pressed.current) { pressed.current = false; return; }
            send?.(VIBE_EVENT.BUTTON, id, true); send?.(VIBE_EVENT.BUTTON, id, false);
          }} />
        {level > 0 && <Led cx={cx + 16} cy={cy - 14} r={3.5} color={hex(frame?.leds.buttonRgb[id] ?? 0xffffff)} />}
        <PanelLabel x={cx} y={cy + 28} text={BUTTONS[id]} />
      </React.Fragment>
    );
  };

  const encoder = (id: number, cx: number, cy: number, radius: number) => (
    <React.Fragment key={`e${id}`}>
      <EurorackKnob cx={cx} cy={cy} radius={radius} value={encoderValues.current[id]} label={ENCODERS[id]}
        formatValue={() => 'Endless'}
        onChange={(v) => {
          // Endless encoder: the knob's travel becomes detent steps, sent as a relative turn.
          const delta = Math.round((v - encoderValues.current[id]) * 64);
          if (delta === 0) return;
          encoderValues.current[id] += delta / 64;
          send?.(VIBE_EVENT.ENCODER, id, false, delta);
        }} />
      <PanelLabel x={cx} y={cy + radius + 16} text={ENCODERS[id]} />
    </React.Fragment>
  );

  const pad = (i: number) => {
    const x = 880 + (i % 4) * 72;
    const y = 110 + Math.floor(i / 4) * 70;
    const rgb = frame?.leds.padRgb[i] ?? 0;
    const level = frame?.leds.padLevel[i] ?? 0;
    return (
      <rect key={`p${i}`} x={x} y={y} width={62} height={60} rx={6} role="button" aria-label={`Pad ${i + 1}`}
        fill={level > 0 ? hex(rgb) : '#3a3b40'} fillOpacity={level > 0 ? 0.35 + 0.65 * level : 1} stroke={PANEL_INK}
        onPointerDown={() => send?.(VIBE_EVENT.PAD, i, true, 100)} onPointerUp={() => send?.(VIBE_EVENT.PAD, i, false)}
        onPointerLeave={(e) => { if (e.buttons) send?.(VIBE_EVENT.PAD, i, false); }} />
    );
  };

  // 25 keys, C to C: white keys first, black keys on top.
  const keys = () => {
    const black = [1, 3, 6, 8, 10];
    const whiteW = 1160 / 15;
    const whites: React.ReactNode[] = [];
    const blacks: React.ReactNode[] = [];
    let wi = 0;
    for (let k = 0; k < KEY_NOTES; k++) {
      const isBlack = black.includes(k % 12);
      const props = {
        key: `k${k}`, role: 'button', 'aria-label': `Key ${k + 1}`, stroke: PANEL_INK,
        onPointerDown: () => send?.(VIBE_EVENT.KEY, k, true, 100), onPointerUp: () => send?.(VIBE_EVENT.KEY, k, false),
      };
      if (isBlack) blacks.push(<rect {...props} x={40 + wi * whiteW - whiteW * 0.3} y={590} width={whiteW * 0.6} height={90} fill="#1d1e22" />);
      else whites.push(<rect {...props} x={40 + wi++ * whiteW} y={590} width={whiteW} height={140} fill="#f1efe8" />);
    }
    return [...whites, ...blacks];
  };

  return (
    <ModulePanel width={W} height={H} title="VIBE FM" subtitle={firmwareName}
      credit="Built with the VIBE FM SDK - github.com/Vibe-FM-SDK/vibe-fm-sdk - firmware GPL-3.0">
      <rect x={SCREEN.x - 6} y={SCREEN.y - 6} width={SCREEN.w + 12} height={SCREEN.h + 12} rx={4} fill={PANEL_INK} />
      <foreignObject x={SCREEN.x} y={SCREEN.y} width={SCREEN.w} height={SCREEN.h}>
        <canvas ref={canvasRef} width={SCREEN.w} height={SCREEN.h} aria-label="Firmware screen"
          style={{ width: SCREEN.w, height: SCREEN.h, display: 'block', background: '#000' }}
          onPointerDown={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const x = Math.round(((e.clientX - r.left) / r.width) * SCREEN.w);
            const y = Math.round(((e.clientY - r.top) / r.height) * SCREEN.h);
            send?.(VIBE_EVENT.TOUCH, 0, true, (y << 16) | x);
          }}
          onPointerUp={() => send?.(VIBE_EVENT.TOUCH, 0, false)} />
      </foreignObject>
      <PanelLabel x={SCREEN.x + SCREEN.w / 2} y={SCREEN.y - 16} text="Screen (touch)" size="section" />

      {[0, 1, 2, 3, 4, 5].map((i) => button(i, 70 + i * 84, 470))}
      {[0, 1, 2, 3].map((i) => encoder(i, 600 + (i % 2) * 110, 150 + Math.floor(i / 2) * 110, 26))}
      {encoder(4, 600, 380, 22)}
      {encoder(5, 710, 380, 22)}
      {encoder(6, 660, 475, 28)}
      {button(24, 760, 475)}
      {[10, 11, 12, 13, 14, 15].map((id, i) => button(id, 860 + i * 64, 480))}
      {[6, 7, 8, 9].map((id, i) => button(id, 590 + i * 66, 545))}
      {[16, 17, 18, 19, 20].map((id, i) => button(id, 880 + i * 64, 545))}
      {[21, 22, 23].map((id, i) => button(id, 900 + i * 90, 420))}
      <PanelLabel x={1015} y={94} text="Pads" size="section" />
      {Array.from({ length: 16 }, (_, i) => pad(i))}
      {keys()}
    </ModulePanel>
  );
};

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

/** Store and engine adapter: finds the live VibeHostSynth, draws its screen and LEDs, sends panel events to it. */
export const VibeHostHardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const firmwareId = useInstrumentStore(s => s.instruments.find(i => i.id === instrumentId)?.vibeHost?.firmwareId) ?? 'obervave';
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

  return (
    <div className="flex items-start gap-3 p-3 h-full overflow-auto font-mono text-text-primary">
      <VibeHostFaceplate frame={frame} canvasRef={canvasRef} firmwareName={firmwareId.toUpperCase()}
        send={(type, id, down, value = 0) => synthRef.current?.sendEvent(type, id, down, value)} />
    </div>
  );
};

export default VibeHostHardwareUI;
