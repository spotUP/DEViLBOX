/**
 * The instrument editor of a phone held sideways (owner 2026-12-29, layout "A: twelve knobs and the keys"): one top row
 * with the preset button in it, the section tabs in a column at the left, two octaves of keys below that hold a note for
 * as long as the finger is down.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, fireEvent, cleanup, screen, within } from '@testing-library/react';

const { size, engine } = vi.hoisted(() => ({
  size: { isPhone: true, isCoarsePointer: true, width: 844, height: 390 },
  engine: new Proxy({ isContextActuallyRunning: () => true } as Record<string, unknown>, { get: (made, key: string) => (made[key] ??= vi.fn()) }),
}));
vi.mock('@/contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => size, useResponsive: () => size }));
vi.mock('@components/visualization', () => ({
  InstrumentOscilloscope: () => null, InstrumentSpectrum: () => null, InstrumentSpectrogram: () => null, InstrumentLissajous: () => null,
}));
vi.mock('@components/instruments/editors', async () => {
  const { EditorHeader } = await import('../../shared/EditorHeader');
  const { PhoneSectionTabs } = await import('../PhoneSectionTabs');
  return { UnifiedInstrumentEditor: ({ instrument, onChange }: { instrument: InstrumentConfig; onChange: () => void }) => (
    <PhoneSectionTabs enabled>
      <EditorHeader instrument={instrument} onChange={onChange} vizMode="oscilloscope" onVizModeChange={() => {}} />
      <div data-editor-sections>
        <div data-section-tab="Oscillators"><span data-section-title>OSC 1</span></div>
        <div><h3>Filter</h3></div>
      </div>
    </PhoneSectionTabs>
  ) };
});

import { EditInstrumentModal } from '@components/instruments/EditInstrumentModal';
import { ToneEngine } from '@engine/ToneEngine';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useEditorStore } from '@stores/useEditorStore';
import type { InstrumentConfig } from '@typedefs/instrument';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const attack = () => vi.mocked(engine.triggerPolyNoteAttack as (...a: unknown[]) => void).mock.calls;
const release = () => vi.mocked(engine.triggerPolyNoteRelease as (...a: unknown[]) => void).mock.calls;

beforeEach(() => {
  vi.spyOn(ToneEngine, 'getInstance').mockReturnValue(engine as unknown as ToneEngine);
  useEditorStore.setState({ currentOctave: 4 });
  useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Bass line', type: 'synth', synthType: 'Synth', volume: -12, pan: 0, effects: [], parameters: {} } as unknown as InstrumentConfig], currentInstrumentId: 1 });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); Object.assign(size, { width: 844, height: 390 }); });

describe('the instrument editor on a phone held sideways', () => {
  it('has the preset button and Options in the top row, and the sections in a column', () => {
    render(<EditInstrumentModal isOpen onClose={() => {}} />);
    const top = document.querySelector<HTMLElement>('[data-phone-editor-header]')!;
    expect(within(top).getByText('Options')).toBeTruthy();
    expect(top.querySelector('[data-phone-preset]')).not.toBeNull();
    const tabs = screen.getByRole('tablist', { name: 'Section' });
    expect(tabs.getAttribute('aria-orientation')).toBe('vertical');
    expect(within(tabs).getAllByRole('tab').slice(0, 2).map((t) => t.textContent)).toEqual(['Oscillators', 'Filter']);
  });

  it('a key sounds from press to release, and the menu moves the keys an octave', () => {
    render(<EditInstrumentModal isOpen onClose={() => {}} />);
    const presses = attack().length;
    fireEvent.pointerDown(screen.getByLabelText('D#4'));
    expect(attack().length).toBe(presses + 1);
    expect(attack().at(-1)?.[1]).toBe('D#4');
    const releases = release().length;
    fireEvent.pointerUp(screen.getByLabelText('D#4'));
    expect(release().length).toBe(releases + 1);
    fireEvent.click(screen.getByLabelText('More'));
    fireEvent.click(screen.getByText('Keys One Octave Higher'));
    expect(screen.getByLabelText('C5')).toBeTruthy();
    expect(screen.queryByLabelText('C4')).toBeNull();
  });

  it('held upright it keeps the preset row, and has one octave of keys that sound from press to release', () => {
    Object.assign(size, { width: 390, height: 844 });
    render(<EditInstrumentModal isOpen onClose={() => {}} />);
    expect(document.querySelector('[data-sideways-editor]')).toBeNull();
    expect(document.querySelector('[data-phone-editor-header] [data-phone-preset-row]')).toBeNull();
    expect(document.querySelectorAll('[data-piano] button')).toHaveLength(13);
    const presses = attack().length;
    fireEvent.pointerDown(screen.getByLabelText('G4'));
    expect(attack().slice(presses).map((c) => c[1])).toEqual(['G4']);
    fireEvent.pointerUp(screen.getByLabelText('G4'));
    expect(release().at(-1)?.[1]).toBe('G4');
    fireEvent.click(screen.getByLabelText('Octave up'));
    expect(screen.getByLabelText('C6')).toBeTruthy();
    fireEvent.click(screen.getByText('Keyboard'));
    expect(document.querySelector('[data-piano]')).toBeNull();
    fireEvent.click(screen.getByText('Keyboard'));
    expect(document.querySelector('[data-piano]')).not.toBeNull();
  });

  // 2026-12-30: the editor was a fixed layer, and the bar of the views, drawn over it, hid its last row. Since
  // 2027-01-01 it is a page in the flow of the layout, which ends above the bar by itself.
  it('is a page in the flow, upright and sideways: no fixed layer over the view, nothing to move clear of the bar or the rail', () => {
    for (const [width, height] of [[390, 844], [844, 390]]) {
      Object.assign(size, { width, height });
      render(<EditInstrumentModal isOpen onClose={() => {}} />);
      const page = document.querySelector<HTMLElement>('[data-instruments-page]')!;
      expect(page.closest('.fixed'), `${width}x${height}`).toBeNull();
      expect(page.className).not.toMatch(/\bfixed\b|z-\[/);
      expect(page.className).toMatch(/\bflex-1\b/);
      expect(page.getAttribute('style')).toBeNull();
      expect(page.contains(document.querySelector('[data-phone-editor-header]'))).toBe(true);
      cleanup();
    }
  });
});
