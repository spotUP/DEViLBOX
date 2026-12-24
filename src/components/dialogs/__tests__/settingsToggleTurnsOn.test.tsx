/** SETTINGS-SMOOTH-SCROLL-TOGGLE: Smooth Scrolling and Ghost Patterns could not be turned on in the settings dialog. */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { SettingsModal } from '../SettingsModal';
import { useSettingsStore } from '@stores/useSettingsStore';

afterEach(cleanup);

/** The toggle button in the row of the given label. Both rows live on the Appearance tab. */
function toggleFor(container: HTMLElement, labelText: string): HTMLButtonElement {
  const tab = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Appearance');
  if (!tab) throw new Error('no Appearance tab');
  fireEvent.click(tab);
  const label = Array.from(container.querySelectorAll('span')).find((l) => l.textContent === labelText);
  const button = label?.closest('.flex.items-center.justify-between')?.querySelector('button');
  if (!button) throw new Error(`no toggle for ${labelText}`);
  return button as HTMLButtonElement;
}

describe('Settings dialog toggles', () => {
  it('has one format theme control, and it follows the song by default', () => {
    const { container } = render(<SettingsModal onClose={() => {}} />);
    expect(toggleFor(container, 'Format theme').textContent).toContain('Follow the song');
    const labels = Array.from(container.querySelectorAll('span')).map((l) => l.textContent ?? '').filter((l) => /^(keep )?format themes?$/i.test(l));
    expect(labels).toEqual(['Format theme']);
  });

  it('Smooth Scrolling turns on in the settings dialog', () => {
    useSettingsStore.getState().setSmoothScrolling(false);
    const { container } = render(<SettingsModal onClose={() => {}} />);
    const toggle = toggleFor(container, 'Smooth Scrolling');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    expect(useSettingsStore.getState().smoothScrolling).toBe(true);
    expect(toggleFor(container, 'Smooth Scrolling').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(toggleFor(container, 'Smooth Scrolling'));
    expect(useSettingsStore.getState().smoothScrolling).toBe(false);
    expect(toggleFor(container, 'Smooth Scrolling').getAttribute('aria-pressed')).toBe('false');
  });

  it('Smooth Scrolling stays on after a reload', async () => {
    useSettingsStore.getState().setSmoothScrolling(false);
    const { container } = render(<SettingsModal onClose={() => {}} />);
    fireEvent.click(toggleFor(container, 'Smooth Scrolling'));
    // Reload: keep only what was written to localStorage, wipe memory, rehydrate from the saved copy.
    const saved = localStorage.getItem('devilbox-settings');
    expect(saved).not.toBeNull();
    useSettingsStore.setState({ smoothScrolling: false });
    localStorage.setItem('devilbox-settings', saved as string);
    await useSettingsStore.persist.rehydrate();
    expect(useSettingsStore.getState().smoothScrolling).toBe(true);
  });

  it('Ghost Patterns turns off and on in the settings dialog', () => {
    useSettingsStore.getState().setShowGhostPatterns(false);
    const { container } = render(<SettingsModal onClose={() => {}} />);
    fireEvent.click(toggleFor(container, 'Ghost Patterns'));
    expect(useSettingsStore.getState().showGhostPatterns).toBe(true);
    expect(toggleFor(container, 'Ghost Patterns').getAttribute('aria-pressed')).toBe('true');
  });

  it('Ghost Patterns stays off after a reload', async () => {
    useSettingsStore.getState().setShowGhostPatterns(true);
    const { container } = render(<SettingsModal onClose={() => {}} />);
    fireEvent.click(toggleFor(container, 'Ghost Patterns'));
    expect(useSettingsStore.getState().showGhostPatterns).toBe(false);
    const saved = localStorage.getItem('devilbox-settings');
    expect(saved).not.toBeNull();
    useSettingsStore.setState({ showGhostPatterns: true });
    localStorage.setItem('devilbox-settings', saved as string);
    await useSettingsStore.persist.rehydrate();
    expect(useSettingsStore.getState().showGhostPatterns).toBe(false);
  });
});
