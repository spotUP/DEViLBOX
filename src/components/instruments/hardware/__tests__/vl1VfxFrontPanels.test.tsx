// DRAW-VL1-VFX (owner 2026-12-27: "draw all of them"). The VL-1 and VFX panels were knob and button grids laid out in
// HTML. They are drawings now; every control of the audit (thoughts/shared/research/panel-parts-audit-2026-12-27.md)
// must still write its value: VL-1 15 of 15, VFX 14 knobs, Voice Output and 12 effect settings, and the VFX buttons without a function still say why.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { VL1FrontPanel, VL1_SLIDES, VL1_OCTAVES } from '../VL1FrontPanel';
import { VFXFrontPanel, VFX_GROUPS, VFX_PAGE_BUTTONS } from '../VFXFrontPanel';
import { VL1_RHYTHM_NAMES, VL1_SOUND_NAMES } from '@/engine/vl1/VL1Synth';
import { VFX_PARAM_DEFAULTS } from '@/engine/vfx/VFXSynth';
import type { VFXEffect } from '@/engine/vfx/vfxEffectTable';

afterEach(cleanup);

/** What VL1.worklet.js makes of a stored value (as vl1VfxPanelParts.test.tsx): ninths for rhythm, tenths for sound. */
const rhythmOf = (value: number) => VL1_RHYTHM_NAMES[Math.min(9, Math.round(value * 9))];
const soundOf = (value: number) => VL1_SOUND_NAMES[Math.min(9, Math.floor(value * 10 + 1e-9))];
const written = (fn: ReturnType<typeof vi.fn>, key: string) => fn.mock.calls.find(([k]) => k === key)?.[1] as number;

describe('the drawn VL-1 front', () => {
  it('reaches all 15 engine values', () => {
    const onParamChange = vi.fn();
    const view = render(<VL1FrontPanel parameters={{}} onParamChange={onParamChange} />);
    const reached = new Set<string>();
    for (const { key, name } of VL1_SLIDES) {
      onParamChange.mockClear();
      fireEvent.keyDown(view.getByRole('slider', { name }), { key: 'ArrowDown' });
      expect(onParamChange.mock.calls.map(([k]) => k)).toEqual([key]);
      reached.add(key);
    }
    for (const name of VL1_SOUND_NAMES) {
      onParamChange.mockClear();
      fireEvent.click(view.getByRole('button', { name: `Sound: ${name}` }));
      expect(soundOf(written(onParamChange, 'sound'))).toBe(name);
    }
    for (const name of VL1_RHYTHM_NAMES) {
      onParamChange.mockClear();
      fireEvent.click(view.getByRole('button', { name: `Rhythm: ${name}` }));
      expect(rhythmOf(written(onParamChange, 'rhythm'))).toBe(name);
      expect(written(onParamChange, 'rhythmOn')).toBe(1);
    }
    VL1_OCTAVES.forEach((name, i) => {
      onParamChange.mockClear();
      fireEvent.click(view.getByRole('button', { name: `Octave: ${name}` }));
      expect(written(onParamChange, 'octave')).toBe(i / 2);
    });
    onParamChange.mockClear();
    fireEvent.click(view.getByRole('button', { name: 'Rhythm Start / Stop' }));
    expect(onParamChange.mock.calls).toEqual([['rhythmOn', 1]]);
    for (const k of ['sound', 'rhythm', 'rhythmOn', 'octave']) reached.add(k);
    expect(reached.size).toBe(15);
  });

  it('prints full words, shows an unset Tune where the engine plays it, and is a drawing', () => {
    const { container, getByText } = render(<VL1FrontPanel parameters={{}} onParamChange={() => {}} />);
    for (const { name } of VL1_SLIDES) expect(getByText(name).tagName.toLowerCase()).toMatch(/text|tspan/);
    const print = [...container.querySelectorAll('text')].map((t) => t.textContent);
    for (const short of ['VIB', 'TREM', 'VOL', 'BAL', 'SL', 'ST']) expect(print).not.toContain(short);
    expect(container.querySelector('[role="slider"][aria-label="Tune"] title')!.textContent).toBe('Tune: 0 cents');
    expect(container.querySelectorAll('button, input').length).toBe(0);
    // the place of the note buttons is there and empty (open owner question)
    expect(container.querySelector('[data-note-buttons-place]')!.querySelectorAll('[role="button"], text').length).toBe(0);
  });

  it('the display reads the stored values', () => {
    const { container } = render(<VL1FrontPanel parameters={{ attack: 1, rhythmOn: 1, rhythm: 3 / 9, sound: 0.6 }} onParamChange={() => {}} />);
    const display = container.querySelector('[data-display]')!.textContent!;
    expect(display).toContain('English Horn');
    expect(display).toContain('Swing');
    expect(display).toContain('9 4 5 3 2 0 0');
  });
});

describe('the drawn VFX front', () => {
  // the effect menu as vfxEffectTable.ts reads it from the firmware, cut to one effect
  const TABLE: VFXEffect[] = [{
    name: 'Large Hall Reverb', firmwareName: 'LARGE.HALL.REVRB', defaults: [80, 40, 100, 13, 0, 0, 0, 0, 64, 32],
    fields: [
      { setting: 0, mask: 0x7f, shift: 0, min: 0, max: 99, default: 80, label: 'Decay Time', firmwareLabel: 'DECAY-TIME', page: 'Reverb', modulation: false },
      { setting: 4, mask: 0xf0, shift: 4, min: 0, max: 1, default: 0, label: 'FX2 Mode', firmwareLabel: 'FX2-MODE', page: 'Effect', modulation: false, options: ['Normal Stereo Send', 'Left Wet/Right Dry'] },
    ],
  }];
  const FX_KEYS = Array.from({ length: 12 }, (_, i) => `fx${i + 1}`);

  it('reaches every engine value, each on its MIDI route name', () => {
    const onParamChange = vi.fn();
    const { container, getByRole } = render(<VFXFrontPanel parameters={{}} onParamChange={onParamChange} effectTable={null} />);
    const knobs = [...container.querySelectorAll('[role="slider"]')];
    expect(knobs.length).toBe(14 + 12);
    for (const k of knobs) fireEvent.keyDown(k, { key: 'ArrowDown' });
    fireEvent.click(getByRole('button', { name: 'Voice Output: FX2' }));
    expect(written(onParamChange, 'output')).toBe(1);
    const written14 = Object.keys(VFX_PARAM_DEFAULTS).filter((k) => k !== 'effect');
    expect([...new Set(onParamChange.mock.calls.map(([k]) => k))].sort()).toEqual([...written14, ...FX_KEYS].sort());
    // `effect` is the select under the knobs
    expect([...VFX_GROUPS.flatMap((g) => g.controls).map((c) => c.key), 'effect'].sort()).toEqual(Object.keys(VFX_PARAM_DEFAULTS).sort());
  });

  it('without firmware it says so and keeps its 12 setting knobs', () => {
    const { container } = render(<VFXFrontPanel parameters={{}} onParamChange={() => {}} effectTable={null} />);
    expect(container.querySelector('[data-effect-note]')!.textContent).toContain('plays without effects');
    expect(container.querySelector('[role="slider"][aria-label="Effect Setting 12"]')).not.toBeNull();
  });

  it('names the setting knobs after the chosen effect and writes whole steps', () => {
    const onParamChange = vi.fn();
    const { container } = render(<VFXFrontPanel parameters={{ effect: 1 / 22 }} onParamChange={onParamChange} effectTable={TABLE} />);
    expect(container.querySelector('[data-effect-note]')!.textContent).toBe('');
    const decay = container.querySelector('[role="slider"][aria-label="Decay Time"]')!;
    expect(decay.querySelector('title')!.textContent).toBe('Decay Time: 80');
    expect(container.querySelector('[role="slider"][aria-label="FX2 Mode"] title')!.textContent).toBe('FX2 Mode: Normal Stereo Send');
    fireEvent.keyDown(decay, { key: 'ArrowDown' });
    expect(written(onParamChange, 'fx1')).toBeCloseTo(79 / 99, 9);
    expect(container.querySelector('[role="slider"][aria-label="Effect Setting 3"]')).not.toBeNull();
    expect(container.querySelectorAll('[role="slider"]').length).toBe(14 + 12);
  });

  it('every part without a function is marked with its reason and writes nothing', () => {
    const onParamChange = vi.fn();
    const { container } = render(<VFXFrontPanel parameters={{}} onParamChange={onParamChange} />);
    const dead = [...container.querySelectorAll('[data-inactive]')];
    expect(dead.length).toBe(VFX_PAGE_BUTTONS.length + 8);
    for (const b of dead) {
      expect(b.getAttribute('aria-disabled')).toBe('true');
      expect(b.getAttribute('data-inactive')!.length).toBeGreaterThan(10);
      expect(b.querySelector('title')!.textContent).toBe(`${b.getAttribute('aria-label')}: ${b.getAttribute('data-inactive')}`);
      fireEvent.click(b);
    }
    expect(onParamChange).not.toHaveBeenCalled();
    // the one control that is not drawn is the effect select
    expect(container.querySelectorAll('foreignObject').length).toBe(1);
    expect(container.querySelectorAll('input').length).toBe(0);
  });
});

// As drawnPanelFitsEditor.test.tsx measures a drawn panel (widths measured in Chrome there: a 1440 px window leaves a
// panel 1358 px, a 1000 px editor 960 px; print never under 8.75 px).
describe('both drawings fit the instrument editor', () => {
  for (const [name, panel] of [['VL-1', <VL1FrontPanel parameters={{}} onParamChange={() => {}} />], ['VFX', <VFXFrontPanel parameters={{}} onParamChange={() => {}} />]] as const) {
    it(`${name}: whole at 1440 px, readable at 960 px, fills the width, scrolls visibly below`, () => {
      const { container } = render(panel);
      const svg = container.querySelector<SVGSVGElement>(`svg[aria-label="${name} front panel"]`)!;
      const full = Number(svg.getAttribute('viewBox')!.split(' ')[2]);
      const least = parseFloat(svg.style.minWidth);
      expect(svg.style.width).toBe('100%');
      expect(svg.style.height).toBe('auto');
      expect(svg.style.maxWidth).toBe('');
      expect(full).toBeLessThanOrEqual(1358);
      expect(least).toBeLessThanOrEqual(960);
      const print = [...svg.querySelectorAll('text')].map((t) => Number(t.getAttribute('font-size')));
      expect((Math.min(...print) * least) / full).toBeGreaterThanOrEqual(8.75);
      expect([...svg.parentElement!.classList]).toEqual(expect.arrayContaining(['overflow-auto', 'scrollbar-always', '[column-span:all]']));
    });
  }
});
