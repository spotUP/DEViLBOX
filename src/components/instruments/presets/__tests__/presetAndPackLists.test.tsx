/**
 * Owner 2026-12-23: "the sample packs list is a mess", "the presets layout is a mess as well".
 * Cause of the spilled rows: a ghost Button has the class .btn-ghost, not .btn, so the list-row exemption
 * `.btn.text-left { height: auto }` missed it and .btn-sm cut every two-line row to 20px.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { Button } from '@components/ui/Button';

vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({}) }));
vi.mock('@components/midi/NKSLibraryBrowser', () => ({ NKSLibraryBrowser: () => null }));

import { LoadPresetModal } from '../LoadPresetModal';

const read = (...p: string[]): string => readFileSync(resolve(import.meta.dirname, '..', '..', '..', '..', ...p), 'utf8');

describe('a left-aligned list-row button', () => {
  it('has no fixed height in any variant, and never gets lower than before', () => {
    const css = read('index.css');
    const rule = css.match(/([^{}]*)\{\s*height: auto;\s*\}/g)?.find((r) => r.includes('.btn.text-left')) ?? '';
    // The class a ghost row really carries is the one the rule must name.
    render(<Button variant="ghost" size="sm" className="text-left">Row</Button>);
    const classes = screen.getByRole('button', { name: 'Row' }).className.split(/\s+/);
    expect(classes).toContain('btn-ghost');
    expect(classes).not.toContain('btn');
    for (const variant of ['btn', 'btn-primary', 'btn-ghost', 'btn-danger']) expect(rule).toContain(`.${variant}.text-left`);
    expect(css).toContain(':is(.btn-primary, .btn-ghost, .btn-danger).btn-sm.text-left {\n    min-height: 20px;');
  });
});

describe('the preset browser of Add Instrument', () => {
  it('marks only the active sub-tab, and offers the categories as one select in place of a chip per category', () => {
    const { container } = render(<LoadPresetModal onClose={() => {}} embedded />);
    const tabs = within(screen.getByRole('tablist', { name: 'Preset source' })).getAllByRole('tab');
    expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false']);
    // No variant class that paints a tab without its state (both were .btn-primary: both solid accent).
    for (const t of tabs) expect(t.className).not.toMatch(/btn-primary|bg-accent/);

    const toolbar = container.querySelector('[data-preset-toolbar]') as HTMLElement;
    expect(toolbar.textContent).toContain('Category:');
    expect(toolbar.textContent).toContain('Bass');
    // Two tabs and the category select: no button per category.
    expect(within(toolbar).getAllByRole('button').length + tabs.length).toBeLessThanOrEqual(4);
    expect(within(toolbar).queryByText('Leads')).toBeNull();

    fireEvent.click(tabs[1]);
    const after = within(screen.getByRole('tablist', { name: 'Preset source' })).getAllByRole('tab');
    expect(after.map((t) => t.getAttribute('aria-selected'))).toEqual(['false', 'true']);
    // Import and export stay, on the User sub-tab.
    for (const name of ['Import JSON', 'Import NKSF', 'Import SysEx', 'Import folder', 'Export JSON', 'Export NKSF']) {
      expect(within(toolbar).getByRole('button', { name })).toBeTruthy();
    }
    expect(toolbar.textContent).toContain('All');
  });

  it('gives factory and user cards one look, darker than the dialog in Modern Dark', () => {
    const src = read('components', 'instruments', 'presets', 'LoadPresetModal.tsx');
    expect(src.split("data-synth-card={isSelected ? undefined : ''}").length).toBe(3);
    expect(src.split('presetCardClass(isSelected)').length).toBe(3);
    expect(src).toContain('data-synth-browser-ground');
    expect(src).not.toMatch(/uppercase|font-black|font-bold|shadow-\[/);
  });
});

describe('a sample pack row', () => {
  const src = read('components', 'instruments', 'SamplePackBrowser.tsx');
  const row = src.slice(src.indexOf('data-pack-row'), src.indexOf('{/* Main Content */}'));

  it('keeps the delete button beside the row button, not inside it', () => {
    expect(row.indexOf('</Button>')).toBeGreaterThan(-1);
    expect(row.indexOf('</Button>')).toBeLessThan(row.indexOf('handleDeletePack(e, pack.id)'));
  });

  it('truncates name, author and count in one column and names the pack in a tooltip', () => {
    expect(row.split('leading-4 truncate').length).toBe(4);
    expect(row).toContain('title={`${pack.name}, by ${pack.author}`}');
    expect(row).toContain("data-synth-card={isSelected ? undefined : ''}");
  });
});
