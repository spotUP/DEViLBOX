/**
 * Owner 2026-12-16: "a lot of duplicated buttons and info in the pattern editor header that already exists in the
 * ft2 panel". The GT Ultra toolbar's order position and tempo readouts repeat the FT2 panel's Position and Speed,
 * so they show only where TrackerView leaves the FT2 panel out (DAW mode, editor fullscreen).
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { GTToolbar } from '../GTToolbar';
import { useGTUltraStore } from '@/stores/useGTUltraStore';
import { useUIStore } from '@/stores/useUIStore';

describe('GT Ultra toolbar beside the FT2 panel', () => {
  afterEach(() => {
    cleanup();
    useUIStore.setState({ editorFullscreen: false });
    useGTUltraStore.setState({ viewMode: 'pro' });
  });

  it('Pro mode: no Pos or Tempo (the FT2 panel shows Position and Speed); Row stays', () => {
    useGTUltraStore.setState({ viewMode: 'pro' });
    render(<GTToolbar />);
    expect(screen.getByTestId('gt-play-pos').textContent).not.toContain('Pos:');
    expect(screen.getByTestId('gt-play-pos').textContent).toContain('Row:');
    expect(screen.queryByTestId('gt-tempo')).toBeNull();
  });

  it('DAW mode has no FT2 panel: Pos and Tempo show', () => {
    useGTUltraStore.setState({ viewMode: 'daw' });
    render(<GTToolbar />);
    expect(screen.getByTestId('gt-play-pos').textContent).toContain('Pos:');
    expect(screen.getByTestId('gt-tempo')).toBeTruthy();
  });

  it('editor fullscreen hides the FT2 panel: Pos and Tempo show', () => {
    useGTUltraStore.setState({ viewMode: 'studio' });
    useUIStore.setState({ editorFullscreen: true });
    render(<GTToolbar />);
    expect(screen.getByTestId('gt-play-pos').textContent).toContain('Pos:');
    expect(screen.getByTestId('gt-tempo')).toBeTruthy();
  });
});
