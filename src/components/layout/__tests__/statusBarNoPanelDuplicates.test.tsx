/**
 * The status bar leaves out Octave and REC/EDIT while the tracker's pattern footer and editor header
 * show them, and brings them back in editor fullscreen, where those panels are hidden.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, screen } from '@testing-library/react';
import { StatusBar } from '../StatusBar';
import { useUIStore } from '@/stores/useUIStore';

afterEach(() => {
  cleanup();
  useUIStore.setState({ editorFullscreen: false });
});

describe('status bar shows no readouts the tracker panels already show', () => {
  it('hides Oct and REC/EDIT next to the panels', () => {
    useUIStore.setState({ activeView: 'tracker', editorFullscreen: false, trackerViewMode: 'tracker' });
    const { container } = render(<StatusBar />);
    expect(container.textContent).toContain('Row');
    expect(container.textContent).not.toContain('Oct');
    expect(screen.queryByTestId('status-rec')).toBeNull();
  });

  it('shows Oct and REC/EDIT in editor fullscreen', () => {
    useUIStore.setState({ activeView: 'tracker', editorFullscreen: true, trackerViewMode: 'tracker' });
    const { container } = render(<StatusBar />);
    expect(container.textContent).toContain('Oct');
    expect(screen.queryByTestId('status-rec')).not.toBeNull();
  });
});
