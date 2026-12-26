/**
 * DUB-DECK-PT-2 (owner 2026-12-17: "it still shifts many components not retro
 * themed properly, knobs are not pixeled. the placeholder knobs that are no
 * knobs can be removed from all themes").
 *
 * happy-dom performs no layout, so the still-deck proof is structural: the
 * mounted deck has the same element tree and the same visible text with the
 * bus off and on. An element that mounts, unmounts or changes its caption is
 * what moves a wrapping row; a box that only changes colour is not.
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DubDeckStrip } from '../DubDeckStrip';
import { useDubStore } from '@/stores/useDubStore';
import { useDrumPadStore } from '@/stores/useDrumPadStore';

// The deck wires the audio bus on mount; happy-dom has no AudioContext. Layout needs no audio.
vi.mock('@hooks/drumpad/useMIDIPadRouting', () => {
  const stub: unknown = new Proxy(function () {}, { get: () => stub, apply: () => stub });
  return { ensureDrumPadEngine: () => stub };
});

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf-8');

/** Every element's tag, child count and (for a leaf) its text: what the layout is made of. */
const structure = (root: Element): string[] =>
  [...root.querySelectorAll('*')].map(
    (el) => `${el.tagName}/${el.childElementCount}/${el.childElementCount === 0 ? el.textContent : ''}`,
  );

describe('the open dub deck keeps its structure when the bus switches', () => {
  beforeAll(() => {
    globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  });

  it('mounts the same elements with the same captions, bus off and bus on', () => {
    act(() => {
      useDrumPadStore.getState().setDubBus({ enabled: false });
      useDubStore.getState().setStripCollapsed(false);
    });
    const { container } = render(<DubDeckStrip />);
    const off = structure(container);
    expect(off.length, 'the open deck rendered').toBeGreaterThan(50);

    act(() => { useDrumPadStore.getState().setDubBus({ enabled: true }); });
    expect(structure(container)).toEqual(off);
    expect(useDubStore.getState().stripCollapsed, 'the bus does not collapse the deck').toBe(false);

    act(() => { useDrumPadStore.getState().setDubBus({ enabled: false }); });
    expect(structure(container)).toEqual(off);
    expect(useDubStore.getState().stripCollapsed).toBe(false);
    cleanup();
  });
});

describe('the ProTracker look draws the deck controls as its own parts', () => {
  const CARD = read('src/styles/card-look.css');
  const PT = read('src/styles/pt23-components.css');

  it('swaps the smooth knob for the painted pixel knob under panelBevel too', () => {
    // ProTracker 2.3 carries panelBevel, not bevel, so a bevel-only gate left it the SVG knob.
    const gate = ':is([data-format-treatments~="bevel"], [data-format-treatments~="panelBevel"]';
    const gated = CARD.split('\n').filter((line) => line.startsWith(gate));
    expect(gated.some((line) => line.endsWith(') .knob-body svg {'))).toBe(true);
    expect(gated.some((line) => line.endsWith(') .knob-pixel {'))).toBe(true);
    expect(CARD).not.toMatch(/^\[data-format-treatments~="bevel"\] \.knob-/m);
  });

  it('gives native range sliders and dub move buttons the raised and sunken faces', () => {
    expect(PT).toMatch(/panelBevel"\] input\[type="range"\]::-webkit-slider-thumb \{\s*background: var\(--ft-control-bg\)/);
    expect(PT).toMatch(/panelBevel"\] \.dub-move-button\.is-active \{\s*background: var\(--ft-control-bg-active\)/);
  });
});

describe('an encoder the deck cannot drive draws nothing', () => {
  it('has no stand-in circle in any look', () => {
    const SRC = read('src/components/dub/ControllerShapedDeck.tsx');
    expect(SRC).not.toContain('border-dashed');
    expect(SRC).not.toContain("'Unassigned'");
  });
});
