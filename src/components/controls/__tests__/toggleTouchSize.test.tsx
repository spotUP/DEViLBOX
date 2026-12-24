/**
 * The shared Toggle is 34 x 16 on a desktop and cannot be hit with a finger (measured 2026-12-20).
 * On a coarse pointer it is drawn at finger size inside a 44 px box; the desktop sizes stay as they were.
 * Also here: the dialog header keeps its Close button in reach when the actions do not fit (390 px wide).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const size = vi.hoisted(() => ({ isCoarsePointer: false }));
vi.mock('@contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => size }));

import { Toggle, TOUCH_TOGGLE } from '../Toggle';
import { ModalHeader } from '@components/ui/ModalHeader';

afterEach(() => { cleanup(); size.isCoarsePointer = false; });

const draw = (coarse: boolean, toggleSize?: 'sm' | 'md') => {
  size.isCoarsePointer = coarse;
  const onChange = vi.fn();
  render(<Toggle label="Filter" value={false} onChange={onChange} size={toggleSize} />);
  const button = screen.getByRole('button', { name: 'Filter' });
  const box = button.parentElement as HTMLElement;
  return { button, box, onChange, width: button.style.width, height: button.style.height, minHeight: box.style.minHeight };
};

describe('Toggle size by pointer', () => {
  it('keeps the desktop sizes with a mouse', () => {
    expect(draw(false)).toMatchObject({ width: '34px', height: '16px', minHeight: '' });
    cleanup();
    const small = draw(false, 'sm');
    expect(small).toMatchObject({ width: '28px', height: '14px', minHeight: '' });
    expect(small.button.className).not.toContain('toggle-touch');
  });

  it('is at least 44 px wide and sits in a 44 px high box with a finger, whatever size was asked for', () => {
    for (const asked of [undefined, 'sm', 'md'] as const) {
      const t = draw(true, asked);
      expect(parseInt(t.width, 10)).toBeGreaterThanOrEqual(44);
      expect(t.height).toBe(`${TOUCH_TOGGLE.height}px`);
      expect(parseInt(t.minHeight, 10)).toBeGreaterThanOrEqual(44);
      expect(t.button.className).toContain('toggle-touch');
      fireEvent.click(t.button);
      expect(t.onChange).toHaveBeenCalledWith(true);
      cleanup();
    }
  });

  it('has a hit box of 44 px or more: track height plus the two sides added by .toggle-touch', () => {
    const css = readFileSync(resolve(__dirname, '../../../index.css'), 'utf8');
    const inset = /\.toggle-touch::after\s*\{[^}]*inset:\s*-(\d+)px/.exec(css);
    expect(inset).not.toBeNull();
    expect(TOUCH_TOGGLE.height + 2 * Number(inset?.[1])).toBeGreaterThanOrEqual(TOUCH_TOGGLE.target);
  });
});

describe('Close and Cancel stay in reach on a narrow screen', () => {
  const src = (path: string) => readFileSync(resolve(__dirname, '../../', path), 'utf8');

  it('ModalHeader wraps its actions and never shrinks or pushes out the Close button', () => {
    render(<ModalHeader title="Master Effects" onClose={() => undefined}><span data-testid="actions" /></ModalHeader>);
    const actions = screen.getByTestId('actions').parentElement as HTMLElement;
    expect(actions.className).toContain('flex-wrap');
    expect(actions.className).toContain('min-w-0');
    expect(screen.getByRole('button', { name: 'Close' }).className).toContain('shrink-0');
    expect(readFileSync(resolve(__dirname, '../../../index.css'), 'utf8'))
      .toMatch(/@media \(pointer: coarse\)\s*\{\s*\[data-ui="modal-close"\]\s*\{\s*min-width: 44px;\s*min-height: 44px;/);
  });

  it('the master effects header actions wrap', () => {
    expect(src('effects/MasterEffectsModal.tsx')).toMatch(/onClose=\{onClose\}\s*>\s*<div className="flex flex-wrap min-w-0 /);
  });

  it('both instrument editor header rows wrap, so Cancel, Add Instrument and Close move to a second line', () => {
    const text = src('instruments/EditInstrumentModal.tsx');
    const rows = text.split('\n').filter((l) => l.includes('justify-between') && l.includes('border-b border-dark-border') && l.includes('bg-dark-bgSecondary') && l.includes('px-4 py-2'));
    expect(rows.length).toBe(2);
    for (const row of rows) expect(row).toContain('flex-wrap');
  });
});
