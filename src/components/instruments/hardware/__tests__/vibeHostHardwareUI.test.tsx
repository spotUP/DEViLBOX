/** VIBE-CROSS-TRIGGER, VIBE-KNOB-LIGHT, VIBE-IOBAR-MOUNT: the VIBE FM faceplate sends exactly one ABI event per control,
 *  its knob lighting stays still while the knurl turns, and the I/O bar shows only for firmwares that ask for input. */
import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { render, cleanup, fireEvent, screen, waitFor, act } from '@testing-library/react';
import fs from 'fs';
import path from 'path';

vi.mock('@engine/ToneEngine', () => {
  const engine = {
    instruments: new Map<string, unknown>(),
    getInstrumentKey: (id: number) => `${id}:-1`,
    ensureInstrumentReady: () => Promise.resolve(),
  };
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});
// the picker fetches the firmware index; not under test here
vi.mock('../../controls/VibeFirmwarePicker', () => ({ VibeFirmwarePicker: () => null }));
// one firmware param page, as useVibeFirmwareParams reads it from the firmware: what the hint and label tests resolve against
vi.mock('@/engine/vibe/vibeFirmwareParams', async (orig) => ({
  ...(await orig<typeof import('@/engine/vibe/vibeFirmwareParams')>()),
  useVibeFirmwareParams: () => [
    { index: 0, id: 'clip', name: 'Clipper', min: 0, max: 1, def: 0, unit: '', steps: 0, choices: null, group: 'GLOBAL', help: 'Soft clip on the output' },
    { index: 1, id: 'cut', name: 'Cutoff', min: 0, max: 1, def: 0, unit: 'Hz', steps: 0, choices: null, group: 'FILTER', help: 'Filter cutoff' },
  ],
}));
vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<typeof import('@/utils/audio-context')>()),
  getDevilboxAudioContext: () => ({ createAnalyser: () => ({ fftSize: 512, getFloatTimeDomainData: () => {} }) }),
}));

import { VibeHostHardwareUI } from '../VibeHostHardwareUI';
import { setVibeRearShown } from '../vibeView';
import { vibeButtonShown, vibePadShown } from '@/engine/vibe/vibeFirmwareControls';
import { VibeHostSynth, VIBE_EVENT, DEFAULT_VIBE_HOST, type VibeFrame, type VibeHostRequests } from '@/engine/vibe/VibeHostSynth';
import { getToneEngine } from '@engine/ToneEngine';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig } from '@typedefs/instrument';

const ID = 901;
type Sent = [type: number, id: number, down: boolean];

/** A VibeHostSynth with no worklet: records sendEvent, serves one fixed frame, holds the given requests. */
function fakeSynth(labels: string[], requests: Partial<VibeHostRequests> = {}, link: Uint8Array | null = null) {
  const sent: Sent[] = [];
  const frame: VibeFrame = {
    // rear: CV OUT 0 V, GATE OUT high, CV IN 0 V, IN 1 microphone, IN 2 line, inputs linked
    screen: new Uint16Array(0), labels, link, changed: [], rear: [0, 5, 0, 1, 0, 1],
    leds: { padRgb: new Uint32Array(16), padLevel: new Float32Array(16), buttonRgb: new Uint32Array(25), buttonLevel: new Float32Array(25), ring: new Float32Array(0), ringBipolar: new Float32Array(0) },
  };
  const s = Object.assign(Object.create(VibeHostSynth.prototype, { ready: { value: true } }) as VibeHostSynth, {
    requestFrame: () => Promise.resolve(frame),
    sendEvent: (type: number, id: number, down: boolean) => { sent.push([type, id, down]); },
    input: { connect: () => {}, disconnect: () => {} },
    _requests: { audioInput: false, media: false, mediaAddSeq: 0, ...requests },
    _requestListeners: new Set(),
  });
  return { s, sent };
}

async function mount(firmwareId: string, labels: string[], requests?: Partial<VibeHostRequests>, link?: Uint8Array) {
  const { s, sent } = fakeSynth(labels, requests, link);
  const engine = getToneEngine() as unknown as { instruments: Map<string, unknown> };
  engine.instruments.set(`${ID}:-1`, s);
  useInstrumentStore.setState({
    instruments: [{ id: ID, name: 'VIBE', synthType: 'VibeHost', vibeHost: { ...DEFAULT_VIBE_HOST, firmwareId } } as unknown as InstrumentConfig],
  });
  const view = render(<VibeHostHardwareUI instrumentId={ID} />);
  // let the synth lookup and the first frame land
  await act(async () => { await new Promise(r => setTimeout(r, 80)); });
  return { sent, view };
}

beforeAll(() => {
  if (typeof globalThis.AudioContext === 'undefined') (globalThis as { AudioContext?: unknown }).AudioContext = class {};
  // happy-dom has no pointer capture
  HTMLElement.prototype.setPointerCapture ??= () => {};
});
afterEach(() => { cleanup(); });

const NONE = Array<string>(25).fill('');
// labels read from the firmwares after boot (VibeCore.labels()): obervave and drumlab print none;
// halation-vibe prints its own F and K captions
const HALATION = (() => { const l = [...NONE]; ['SCALE', 'MIXER', 'SLOTS', 'BEAT'].forEach((s, i) => { l[i] = s; }); ['SOUND', 'ENV', 'LFO', 'ARP', 'FX', 'SEQ'].forEach((s, i) => { l[10 + i] = s; }); return l; })();
// a row whose captions repeat, and repeat a fallback name: the case where caption-based React keys collide
const DUPES = (() => { const l = [...NONE]; ['ON', 'ON', 'Mixer', '', 'OFF', 'OFF'].forEach((s, i) => { l[i] = s; }); ['A', 'A', 'A', 'B', 'B', 'B'].forEach((s, i) => { l[10 + i] = s; }); return l; })();

interface Control { name: string; press: () => void; want: Sent[] }

/** Every control the firmware uses on the Full view, with the events it must send; unused ones are hidden and the rest close up */
function controls(fw: string, labels: string[]): Control[] {
  const panel = document.querySelector('.vibe-panel') as HTMLElement;
  const buttons = [...panel.querySelectorAll('button')];
  const pressBtn = (el: Element, type: number, id: number, name: string): Control => ({
    name, press: () => { fireEvent.pointerDown(el); fireEvent.pointerUp(el); }, want: [[type, id, true], [type, id, false]],
  });
  const at = (x: number, y: number) => buttons.find(b => b.style.left === `${x}px` && b.style.top === `${y}px`)!;
  const named = (label: string) => buttons.find(b => b.getAttribute('aria-label') === label)!;
  const out: Control[] = [];
  // F row y 300, K row y 354, x 534 + i * 108 (VibePanel FULL)
  const used = (id: number) => vibeButtonShown(fw, id, labels[id]);
  [0, 1, 2, 3, 4, 5].filter(used).forEach((id, n) => out.push(pressBtn(at(534 + n * 108, 300), VIBE_EVENT.BUTTON, id, `F${id + 1}`)));
  [10, 11, 12, 13, 14, 15].filter(used).forEach((id, n) => out.push(pressBtn(at(534 + n * 108, 354), VIBE_EVENT.BUTTON, id, `K${id - 9}`)));
  for (const [label, id] of [['Return', 16], ['Home', 17], ['Shift', 6], ['Enter', 9], ['Left', 18], ['Menu', 19], ['Right', 20],
    ['Octave Down', 7], ['Octave Up', 8], ['Record', 21], ['Stop', 22], ['Play', 23]] as const) if (used(id)) out.push(pressBtn(named(label), VIBE_EVENT.BUTTON, id, label));
  for (let i = 0; i < 16; i++) if (vibePadShown(fw, i)) out.push(pressBtn(named(`Pad ${i + 1}`), VIBE_EVENT.PAD, i, `Pad ${i + 1}`));
  for (let k = 0; k < 27; k++) out.push(pressBtn(screen.getByTestId(`vibe-key-${k}`), VIBE_EVENT.KEY, k, `Key ${k + 1}`));
  // knobs (VibePanel order 1..4, DATA, A, B): one detent turns only that encoder; a click with no turn pushes it
  // (DATA = VB_DATA_PUSH 24, 1-4 / A / B = VB_X1..X6 64..69; vibeCore.js makes X1-X4 pads for a firmware without extras)
  const enc = [0, 1, 2, 3, 6, 4, 5], push = [64, 65, 66, 67, 24, 68, 69];
  [...panel.querySelectorAll('[role="slider"]')].forEach((el, i) => {
    const n = el.getAttribute('aria-label');
    out.push({ name: `${n} turn`, press: () => { fireEvent.keyDown(el, { key: 'ArrowUp' }); }, want: [[VIBE_EVENT.ENCODER, enc[i], false]] });
    out.push({
      name: `${n} click`,
      press: () => { fireEvent.pointerDown(el, { clientY: 100 }); fireEvent.pointerUp(document, { clientY: 100 }); },
      want: [[VIBE_EVENT.BUTTON, push[i], true], [VIBE_EVENT.BUTTON, push[i], false]],
    });
  });
  const scr = screen.getByTestId('vibehost-screen');
  out.push({
    name: 'Screen tap',
    press: () => { fireEvent.pointerDown(scr, { pointerId: 1 }); fireEvent.pointerUp(scr, { pointerId: 1 }); },
    want: [[VIBE_EVENT.TOUCH, 0, true], [VIBE_EVENT.TOUCH, 2, false]],
  });
  return out;
}

describe('VIBE faceplate: each control fires only itself', () => {
  for (const [fw, labels] of [['obervave', NONE], ['drumlab', NONE], ['halation-vibe', HALATION], ['duplicate captions', DUPES]] as const) {
    it(fw, async () => {
      const { sent } = await mount(fw, [...labels]);
      const list = controls(fw, [...labels]);
      const bad: string[] = [];
      for (const c of list) {
        sent.length = 0;
        c.press();
        if (JSON.stringify(sent) !== JSON.stringify(c.want)) bad.push(`${c.name}: sent ${JSON.stringify(sent)} want ${JSON.stringify(c.want)}`);
      }
      console.info(`[VIBE-CROSS-TRIGGER] ${fw}: ${list.length - bad.length} of ${list.length} controls fire only themselves`);
      expect(bad).toEqual([]);
      // obervave has no measurement: every control; drumlab (measured, no labels at boot): F6, Return, Home, Shift, Right, the octave keys, Play, 16 pads
      if (fw === 'obervave') expect(list.length).toBe(6 + 6 + 12 + 16 + 27 + 14 + 1);
      if (fw === 'drumlab') expect(list.length).toBe(1 + 0 + 7 + 16 + 27 + 14 + 1);
      // nothing hidden is drawn: the panel holds exactly the buttons listed (12 F/K + 12 others + 16 pads at most)
      const drawn = [...document.querySelectorAll('.vibe-panel button')].filter(b => !b.closest('[data-testid="vibe-under-data"]')).length;
      expect(drawn).toBe(list.filter(c => !c.name.startsWith('Key ') && !c.name.endsWith(' turn') && !c.name.endsWith(' click') && c.name !== 'Screen tap').length);
    });
  }
});

describe('VIBE faceplate keeps focus off its controls', () => {
  it('a mouse press on a button or knob does not take focus, so tracker keys cannot replay it', async () => {
    await mount('obervave', [...NONE]);
    const targets = [screen.getByRole('button', { name: 'Play' }), ...screen.getAllByRole('slider')];
    // fireEvent returns false when the default (focus on mousedown) was prevented
    const kept = targets.filter(el => fireEvent.mouseDown(el));
    console.info(`[VIBE-CROSS-TRIGGER] focus guard: ${targets.length - kept.length} of ${targets.length} controls refuse focus on click`);
    expect(kept).toEqual([]);
  });
});

describe('VIBE knob lighting', () => {
  it('only the knurl turns; the body shadow and the cap highlight stay still', async () => {
    const style = document.createElement('style');
    style.textContent = fs.readFileSync(path.resolve(__dirname, '../VibePanel.css'), 'utf8');
    document.head.appendChild(style);
    await mount('obervave', [...NONE]);
    const wrap = document.querySelector('.vibe-panel [role="slider"]') as HTMLElement;
    const read = () => ({
      knob: getComputedStyle(wrap.querySelector('.knob')!).transform,
      cap: getComputedStyle(wrap.querySelector('.cap')!).transform,
      grip: getComputedStyle(wrap.querySelector('.grip')!).transform,
      angle: wrap.style.getPropertyValue('--a'),
    });
    const at0 = read();
    for (let i = 0; i < 36; i++) fireEvent.keyDown(wrap, { key: 'ArrowUp' });
    const atMax = read();
    console.info('[VIBE-KNOB-LIGHT]', JSON.stringify({ at0, atMax }));
    for (const v of [at0.knob, at0.cap, atMax.knob, atMax.cap]) expect(['', 'none']).toContain(v);
    expect(at0.grip).toMatch(/rotate/);
    expect(atMax.angle).not.toBe(at0.angle);
    style.remove();
  });
});

describe('VIBE I/O bar mount', () => {
  it('shows for a firmware that asks for audio input (vox), absent for obervave', async () => {
    await mount('vox', [...NONE], { audioInput: true });
    await waitFor(() => expect(screen.getByText('Audio input')).toBeTruthy());
    console.info('[VIBE-IOBAR-MOUNT] vox: bar in DOM');
    cleanup();
    await mount('obervave', [...NONE]);
    expect(screen.queryByText('Audio input')).toBeNull();
    console.info('[VIBE-IOBAR-MOUNT] obervave: bar absent');
  });
});

describe('VIBE faceplate labels and hints from firmware data', () => {
  it('a page caption prints the full page name with its params as the hint; a Link encoder prints its name', async () => {
    const labels = [...NONE]; labels[0] = 'GLO';
    // link_state: serial, page[20], name[7][12], value[7][12]; VE_1 named Cutoff on the FILTER page
    const link = new Uint8Array(192);
    const put = (at: number, t: string) => { for (let i = 0; i < t.length; i++) link[at + i] = t.charCodeAt(i); };
    put(4, 'FILTER'); put(24, 'Cutoff'); put(24 + 7 * 12, '1200');
    await mount('obervave', labels, undefined, link);
    const f1 = screen.getByRole('button', { name: 'GLOBAL' });
    expect(f1.textContent).toBe('GLOBAL');
    fireEvent.mouseEnter(f1);
    expect(screen.getByRole('tooltip').textContent).toBe('GLOBAL: Clipper');
    fireEvent.mouseLeave(f1);
    const knob = screen.getByRole('slider', { name: 'Encoder 1' });
    fireEvent.mouseEnter(knob);
    expect(screen.getByRole('tooltip').textContent).toBe("FILTER page - Cutoff (Hz): 1200 - Filter cutoff · Push: Pad 1, or the firmware's own push function");
    expect(document.querySelector('.vibe-panel')?.textContent).toContain('Cutoff');
  });
});

describe('VIBE rear panel', () => {
  afterEach(() => { setVibeRearShown(false); });

  it('stays folded until the Rear panel toggle is on', async () => {
    await mount('obervave', NONE);
    expect(screen.queryByTestId('vibe-rear-panel')).toBeNull();
  });

  it('shows the input modes and gate, and sends pedal and clock events', async () => {
    setVibeRearShown(true);
    const { sent } = await mount('obervave', NONE);
    const rear = screen.getByTestId('vibe-rear-panel');
    expect(rear.textContent).toContain('Microphone');
    expect(rear.textContent).toContain('Line');
    expect(screen.getByTestId('rear-jack-GATE OUT').querySelector('.bg-accent-success')).not.toBeNull();
    sent.length = 0;
    const press = screen.getByRole('button', { name: 'Press' });
    fireEvent.pointerDown(press); fireEvent.pointerUp(press);
    expect(sent).toEqual([[VIBE_EVENT.PEDAL, 0, true], [VIBE_EVENT.PEDAL, 0, false]]);
    sent.length = 0;
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Pulse' }));
    expect(sent.map(e => e[0])).toEqual([VIBE_EVENT.CLOCK]);
  });
});
