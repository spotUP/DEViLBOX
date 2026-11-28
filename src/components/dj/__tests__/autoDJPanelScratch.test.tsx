/**
 * SCR-P9.3: the Auto DJ panel's Auto Scratch mode and Scratch Style selects
 * write the store fields `set_auto_dj_config` writes, with full-word labels.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';

vi.mock('@components/common/CustomSelect', () => ({
  CustomSelect: ({ value, onChange, options, title }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; title?: string }) => (
    <select title={title} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}));

import { DJAutoDJPanel } from '../DJAutoDJPanel';
import { useDJStore } from '@/stores/useDJStore';

const byTitle = (c: HTMLElement, start: string) =>
  [...c.querySelectorAll('select')].find((s) => s.title.startsWith(start)) as HTMLSelectElement;

describe('Auto DJ panel - Auto Scratch selects', () => {
  afterEach(() => {
    cleanup();
    useDJStore.getState().setAutoDJConfig({ scratchMode: 'MUSICAL', scratchStyle: 'auto' });
  });

  it('Auto Scratch writes autoDJScratchMode with full-word labels', () => {
    const { container } = render(<DJAutoDJPanel />);
    const sel = byTitle(container, 'Auto Scratch mode');
    expect([...sel.options].map((o) => o.text)).toEqual(['Off', 'Safe', 'Musical', 'Performer', 'Battle']);
    fireEvent.change(sel, { target: { value: 'BATTLE' } });
    expect(useDJStore.getState().autoDJScratchMode).toBe('BATTLE');
  });

  it('Scratch Style writes autoDJScratchStyle', () => {
    const { container } = render(<DJAutoDJPanel />);
    const sel = byTitle(container, 'Auto Scratch style');
    expect([...sel.options].map((o) => o.text)).toContain('Old School');
    fireEvent.change(sel, { target: { value: 'boomBap' } });
    expect(useDJStore.getState().autoDJScratchStyle).toBe('boomBap');
  });
});
