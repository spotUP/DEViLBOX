/**
 * The phone faceplates of the TR-808 and the TR-707 against the real faceplates. The real one is rendered
 * and every element of it is pressed, dragged, clicked and, where it is a slider, moved with the keyboard: the
 * parameters it then writes, and the keys it names, are the controls it has. They must equal the mock's control list both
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
import { TR707_SOUND_BANKS } from '@engine/tr707/soundBanks';
import { TR808Hardware } from '@components/instruments/hardware/TR808Hardware';
import { Tr707Mock, Tr808Mock } from '../DrumMachineMocks';
import { FrameSize } from '../mockParts';
import {
  TR707_BANK, TR707_CONTROLS, TR707_PRINT, TR808_COLUMNS, TR808_CONTROLS, TR808_PRINT, type DrumControl, type DrumKind,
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
  /** Accessible names of the keys that write no parameter: steps, voices, pages. */
  keys: string[];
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
  const worked: Worked = { pressed: new Set(), turned: new Set(), clicked: new Set(), keys: Array.from(host.querySelectorAll('button, [role="button"]'), (e) => e.getAttribute('aria-label') ?? ''), text: host.textContent ?? '' };
  for (const element of Array.from(host.querySelectorAll<HTMLElement>('*'))) {
    fire(element, 'pointerdown', 100);
    take().forEach((k) => worked.pressed.add(k));
    fire(document, 'pointermove', 20);
    fire(document, 'pointerup', 20);
    take().forEach((k) => worked.turned.add(k));
    fire(element, 'click', 100);
    take().forEach((k) => worked.clicked.add(k));
    if (element.getAttribute('role') === 'slider') {
      for (const key of ['Home', 'End']) flushSync(() => { element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
      take().forEach((k) => worked.turned.add(k));
    }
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
    expect(real.keys.filter((k) => /^Step \d+, /.test(k))).toHaveLength(ids(TR808_CONTROLS, 'step').length);
    expect(TR808_CONTROLS).toHaveLength(57);
    expect(new Set(TR808_CONTROLS.map((c) => c.label)).size).toBe(57);
  });

  it('has the drum plates and the page keys of the real faceplate, and no other key', () => {
    const letters = (text: string): string => text.replace(/[^A-Za-z]/g, '').toUpperCase();
    const plates = TR808_COLUMNS.filter((c) => c.type !== 'accent').flatMap((c) => [c.name, ...(c.alternate ? [c.alternate] : [])]);
    const expected = [...plates.map((name) => letters(`Steps of ${name}`).replace('CLOSED', 'CLSD')), ...['Page Back', 'Page Forward'].map(letters)];
    expect(sorted(real.keys.filter((k) => !/^Step \d+, /.test(k)).map(letters))).toEqual(sorted(expected));
    expect(TR808_CONTROLS.filter((c) => c.kind === 'button')).toHaveLength(TR808_COLUMNS.length - 1 + 2);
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

  it('has the faders, the knob, the Sound Bank list and the keys of the real faceplate', () => {
    expect(ids(TR707_CONTROLS, 'fader', 'knob', 'chooser')).toEqual(sorted(new Set([...real.pressed, ...real.turned])));
    // The Sound Bank list (the real panel got it after the mock was drawn): the same lines, written at a press
    expect(ids(TR707_CONTROLS, 'chooser')).toEqual(['sound_bank']);
    expect(real.pressed.has('sound_bank')).toBe(true);
    for (const line of TR707_BANK.choices ?? []) expect(real.text, line).toContain(line);
    expect(TR707_BANK.choices).toEqual(TR707_SOUND_BANKS.map((bank) => bank.label));
    expect(sorted(TR707_CONTROLS.filter((c) => c.kind === 'button').map((c) => c.label))).toEqual(sorted(real.keys));
    expect(sorted(real.clicked)).toEqual([]);
    expect(TR707_CONTROLS).toHaveLength(35);
  });

  it('prints the names the real panel prints', () => {
    const letters = (text: string): string => text.replace(/[^A-Za-z0-9]/g, '');
    for (const c of TR707_CONTROLS) if (c.print) expect(letters(real.text), c.id).toContain(letters(c.print));
  });

  it('keeps the colours of the real panel', () => {
    for (const hex of Object.values(TR707_PRINT)) expect(source('TR707Hardware.tsx'), hex).toContain(`'${hex}'`);
  });

  it.each(FRAMES)('draws every control once at $width x $height', (frame) => {
    const { ids: found, markup } = drawn(Tr707Mock, frame);
    expect(sorted(found)).toEqual(sorted(TR707_CONTROLS.map((c) => c.id)));
    for (const c of TR707_CONTROLS) expect(markup, c.label).toContain(c.label);
    for (const line of TR707_BANK.choices ?? []) expect(markup, line).toContain(`>${line}</button>`);
    expect(markup.match(/role="radio"/g)).toHaveLength(TR707_BANK.choices?.length ?? 0);
  });
});
