/**
 * The phone faceplates of Rings, Plaits, Braids and Lace against the real faceplates: the real one is rendered and
 * its knobs, buttons and jacks (by accessible name) must equal the mock's control list, both ways and with counts.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { describe, expect, it } from 'vitest';
import { clientMarkup } from './clientMarkup';
import { DEFAULT_BRAIDS } from '@/engine/braids/BraidsSynth';
import { DEFAULT_LACE } from '@/engine/lace/LaceSynth';
import { DEFAULT_PLAITS } from '@/engine/plaits/PlaitsSynth';
import { DEFAULT_RINGS } from '@/engine/rings/RingsSynth';
import { BRAIDS_PAGES, BraidsFaceplate } from '@components/instruments/hardware/BraidsHardwareUI';
import { LaceFaceplate } from '@components/instruments/hardware/LaceHardwareUI';
import { PlaitsFaceplate } from '@components/instruments/hardware/PlaitsHardwareUI';
import { RingsFaceplate } from '@components/instruments/hardware/RingsHardwareUI';
import { BraidsMock, LaceMock, PlaitsMock, RingsMock } from '../HardwareMocks';
import { BRAIDS_MENU, BRAIDS_MODULE, LACE_MODULE, PLAITS_MODULE, RINGS_MODULE, moduleControls, type ModuleFaceplate } from '../moduleInventories';

const noop = (): void => {};
const sorted = (list: readonly string[]): string[] => [...list].sort();

/** Accessible names on the real panel, by role. The page shown on the Braids display is cut from the encoder's name. */
const realNames = (markup: string): { sliders: string[]; buttons: string[]; jacks: string[] } => {
  const found = { sliders: [] as string[], buttons: [] as string[], jacks: [] as string[] };
  for (const [tag, element] of markup.matchAll(/<(\w+)\b[^>]*>/g)) {
    const label = /aria-label="([^"]*)"/.exec(tag)?.[1]?.replace(/ \([^)]*\)$/, '');
    const role = /role="([^"]*)"/.exec(tag)?.[1] ?? (element === 'button' ? 'button' : '');
    if (!label) continue;
    if (label.endsWith(' Jack')) { if (role === 'button' || role === 'img') found.jacks.push(label); }
    else if (role === 'slider') found.sliders.push(label);
    else if (role === 'button') found.buttons.push(label);
  }
  return found;
};

/** A select has no accessible name on the real panels, so each is tied to a text at its place in the real file. */
const SELECT_ANCHORS: Record<string, string> = {
  'Resonator Model': 'Resonator Model', Polyphony: 'Polyphony', 'Synthesis model': "onChange('engine'", 'Frequency Range': 'config.octave',
  'Menu Page': 'BRAIDS_PAGES', Presets: 'Presets',
};

const MODULES: ReadonlyArray<{ plate: ModuleFaceplate; real: React.ReactElement; Mock: React.FC; count: number }> = [
  { plate: RINGS_MODULE, real: <RingsFaceplate config={DEFAULT_RINGS} onChange={noop} />, Mock: RingsMock, count: 27 },
  { plate: PLAITS_MODULE, real: <PlaitsFaceplate config={DEFAULT_PLAITS} onChange={noop} onSpeechText={noop} />, Mock: PlaitsMock, count: 28 },
  { plate: BRAIDS_MODULE, real: <BraidsFaceplate config={DEFAULT_BRAIDS} onChange={noop} onGate={noop} />, Mock: BraidsMock, count: 23 },
  { plate: LACE_MODULE, real: <LaceFaceplate config={DEFAULT_LACE} onChange={noop} onGate={noop} />, Mock: LaceMock, count: 62 },
];

describe.each(MODULES)('phone faceplate: $plate.name', ({ plate, real, Mock, count }) => {
  const controls = moduleControls(plate);
  const labels = (...kinds: string[]): string[] => sorted(controls.filter((c) => kinds.includes(c.kind)).map((c) => c.label));

  it('has the knobs, buttons and jacks of the real faceplate', () => {
    const names = realNames(clientMarkup(real));
    expect(labels('knob', 'trimmer')).toEqual(sorted(names.sliders));
    expect(labels('button')).toEqual(sorted(names.buttons));
    expect(labels('jack')).toEqual(sorted(names.jacks));
    expect(controls).toHaveLength(count);
  });

  it('has its selectors at a real place', () => {
    const source = readFileSync(resolve(__dirname, '../../instruments/hardware', plate.file), 'utf8');
    for (const select of labels('select')) expect(source, select).toContain(SELECT_ANCHORS[select]);
  });

  it('draws every listed control', () => {
    const markup = clientMarkup(<Mock />);
    for (const c of plate.strip) expect(markup, c.label).toContain(c.label);
  });
});

describe('phone faceplate: Braids menu', () => {
  it('lists every page the encoder steps through', () => {
    expect(sorted(BRAIDS_MENU)).toEqual(sorted(BRAIDS_PAGES.map((p) => p.label)));
  });
});
