/**
 * The phone faceplates of the TR-808 and the TR-707 against the real faceplates. The real panels give their
 * controls no accessible name, so the real one is rendered and every element of it is pressed, dragged and
 * clicked: the parameters it then writes are the controls it has. They must equal the mock's control list both
 * ways and with counts, and every form of the mock (phone and tablet, upright and on its side) must draw each
 * listed control once, at finger size.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { describe, expect, it } from 'vitest';
import { ResponsiveProvider } from '@/contexts/ResponsiveContext';
import { TR707Hardware } from '@components/instruments/hardware/TR707Hardware';
import { TR808Hardware } from '@components/instruments/hardware/TR808Hardware';
import { Tr707Mock, Tr808Mock } from '../DrumMachineMocks';
import { FrameSize } from '../mockParts';
import {
  TR707_CONTROLS, TR707_FADERS, TR707_PANEL, TR707_STEP_VOICES, TR808_COLUMNS, TR808_CONTROLS, TR808_PRINT, type DrumControl, type DrumKind,
} from '../drumInventories';

const sorted = (list: Iterable<string>): string[] => [...list].sort();
const ids = (controls: readonly DrumControl[], ...kinds: DrumKind[]): string[] => sorted(controls.filter((c) => kinds.includes(c.kind)).map((c) => c.id));
const source = (file: string): string => readFileSync(resolve(__dirname, '../../instruments/hardware', file), 'utf8');

type Panel = React.FC<{ parameters: Record<string, number>; onParamChange: (key: string, value: number) => void }>;

interface Worked {
  /** Parameters written the moment a finger lands: faders. */
  pressed: Set<string>;
  /** Parameters written only once the finger moves: knobs. */
  turned: Set<string>;
  /** Parameters written by a click: switches. */
  clicked: Set<string>;
  /** Elements drawn as pressable (pointer cursor) whose click writes no parameter: step keys. */
  silentKeys: number;
  buttons: string[];
  text: string;
}

/** Renders the real panel and works every element of it. */
const work = (Real: Panel): Worked => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  let seen: string[] = [];
  const root = createRoot(host);
  flushSync(() => root.render(<ResponsiveProvider><Real parameters={{}} onParamChange={(key) => { seen.push(key); }} /></ResponsiveProvider>));
  const fire = (target: EventTarget, type: string, clientY: number): void => {
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 30, clientY }));
  };
  const take = (): string[] => { const keys = seen; seen = []; return keys; };
  const worked: Worked = { pressed: new Set(), turned: new Set(), clicked: new Set(), silentKeys: 0, buttons: [], text: host.textContent ?? '' };
  for (const element of Array.from(host.querySelectorAll<HTMLElement>('*'))) {
    fire(element, 'pointerdown', 100);
    take().forEach((k) => worked.pressed.add(k));
    fire(document, 'pointermove', 20);
    fire(document, 'pointerup', 20);
    take().forEach((k) => worked.turned.add(k));
    fire(element, 'click', 100);
    const keys = take();
    keys.forEach((k) => worked.clicked.add(k));
    if (element.style.cursor === 'pointer' && keys.length === 0) worked.silentKeys += 1;
    if (element.tagName === 'BUTTON') worked.buttons.push(element.textContent ?? '');
  }
  worked.pressed.forEach((k) => worked.turned.delete(k));
  root.unmount();
  host.remove();
  return worked;
};

const FRAMES = [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 820, height: 1180 }, { width: 1180, height: 820 }];

/** `data-control` of every cell of a mock, drawn at one frame size. */
const drawn = (Mock: React.FC, frame: { width: number; height: number }): { ids: string[]; markup: string } => {
  const host = document.createElement('div');
  const root = createRoot(host);
  flushSync(() => root.render(<ResponsiveProvider><FrameSize.Provider value={frame}><Mock /></FrameSize.Provider></ResponsiveProvider>));
  const found = { ids: Array.from(host.querySelectorAll<HTMLElement>('[data-control]'), (e) => e.dataset.control ?? ''), markup: host.innerHTML };
  root.unmount();
  return found;
};

describe('phone faceplate: TR-808', () => {
  const real = work(TR808Hardware);

  it('has the knobs, selector switches and step keys of the real faceplate', () => {
    expect(ids(TR808_CONTROLS, 'knob')).toEqual(sorted(real.turned));
    expect(ids(TR808_CONTROLS, 'switch')).toEqual(sorted(real.clicked));
    expect(real.pressed.size).toBe(0);
    expect(ids(TR808_CONTROLS, 'step')).toHaveLength(real.silentKeys);
    expect(real.buttons).toEqual([]);
    expect(TR808_CONTROLS).toHaveLength(44);
    expect(new Set(TR808_CONTROLS.map((c) => c.label)).size).toBe(44);
  });

  it('prints the names the real panel prints', () => {
    const letters = (text: string): string => text.replace(/[^A-Za-z]/g, '').toUpperCase();
    const panel = letters(real.text);
    // The real closed hi-hat plate reads CLS'D HIHAT.
    for (const name of TR808_COLUMNS.flatMap((c) => [c.name, ...(c.alternate ? [c.alternate] : [])])) expect(panel, name).toContain(letters(name).replace('CLOSED', 'CLSD'));
    for (const c of TR808_CONTROLS) if (c.print) expect(real.text, c.id).toContain(c.print);
  });

  it('keeps the colours of the real panel', () => {
    const file = source('TR808Hardware.tsx');
    for (const hex of Object.values(TR808_PRINT).flat()) expect(file, hex).toContain(`'${hex}'`);
  });

  it.each(FRAMES)('draws every control once at $width x $height', (frame) => {
    expect(sorted(drawn(Tr808Mock, frame).ids)).toEqual(sorted(TR808_CONTROLS.map((c) => c.id)));
  });
});

describe('phone faceplate: TR-707', () => {
  const real = work(TR707Hardware);

  it('has the faders, the knob and the keys of the real faceplate', () => {
    expect(ids(TR707_CONTROLS, 'fader')).toEqual(sorted(real.pressed));
    expect(ids(TR707_CONTROLS, 'knob')).toEqual(sorted(real.turned));
    expect(sorted(TR707_CONTROLS.filter((c) => c.kind === 'button').map((c) => c.print ?? ''))).toEqual(sorted(real.buttons));
    expect(sorted(real.clicked)).toEqual([]);
    expect(real.silentKeys).toBe(0);
    expect(TR707_CONTROLS).toHaveLength(23);
  });

  it('prints the names the real panel prints', () => {
    for (const f of TR707_FADERS) { expect(real.text, f.id).toContain(f.print); expect(real.text, f.id).toContain(f.code); }
    for (const voice of TR707_STEP_VOICES) expect(real.text).toContain(voice);
    expect(real.text).toContain('Shuffle');
  });

  it('keeps the grey of the real panel', () => {
    for (const hex of TR707_PANEL) expect(source('TR707Hardware.tsx')).toContain(hex);
  });

  it.each(FRAMES)('draws every control once at $width x $height', (frame) => {
    const { ids: found, markup } = drawn(Tr707Mock, frame);
    expect(sorted(found)).toEqual(sorted(TR707_CONTROLS.map((c) => c.id)));
    for (const c of TR707_CONTROLS) expect(markup, c.label).toContain(c.label);
  });
});
