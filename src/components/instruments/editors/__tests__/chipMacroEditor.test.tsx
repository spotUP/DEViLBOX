/**
 * The macro editor of the emulated chips (owner 2026-12-26: "the macros have ui overlaps"). The step buttons ran into the
 * next column, the preset list was cut off by the panel, and Loop and Release forgot the selected step before they were pressed.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({ setMAMEChipMacro: vi.fn() }) }));

import { DEFAULT_CHIP_CAPABILITIES, MacroType, getOfferedMacroTypes } from '@engine/mame/MAMEMacroTypes';
import { MAMEMacroEditor, type MacroData } from '../MAMEMacroEditor';

const VOLUME: MacroData = { type: MacroType.VOLUME, data: [127, 64, 32, 0], loop: -1, release: -1 };

function open(onChange = vi.fn()) {
  const view = render(<MAMEMacroEditor instrumentId={1} macros={[VOLUME]} onChange={onChange} />);
  return { ...view, onChange };
}

afterEach(cleanup);

describe('the macro editor of an emulated chip', () => {
  it('names each macro once', () => {
    open();
    expect(getOfferedMacroTypes(DEFAULT_CHIP_CAPABILITIES)).toContain(MacroType.VOLUME);
    expect(screen.getAllByText('Volume')).toHaveLength(1);
  });

  it('shows the preset list outside the panel, which clips what leaves it', () => {
    const { container } = open();
    fireEvent.click(screen.getByTitle('Volume presets'));
    const item = screen.getByText('Tremolo');
    expect(container.contains(item)).toBe(false);
  });

  it('puts the loop point on the step that was clicked last', () => {
    const { container, onChange } = open();
    const canvas = container.querySelector('canvas')!;
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 50, right: 200, bottom: 50, x: 0, y: 0, toJSON: () => '' });
    const loop = screen.getAllByText('Loop')[0].closest('button')!;
    expect(loop.disabled).toBe(true);
    fireEvent.pointerDown(canvas, { clientX: 125, clientY: 10 });
    fireEvent.pointerUp(canvas);
    fireEvent.click(loop);
    const last = onChange.mock.calls.at(-1)![0] as MacroData[];
    expect(last.find((m) => m.type === MacroType.VOLUME)!.loop).toBe(2);
  });
});
