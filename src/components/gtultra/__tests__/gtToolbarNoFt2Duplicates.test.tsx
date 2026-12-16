/**
 * Owner 2026-12-16: "a lot of duplicated buttons and info in the pattern editor header that already exists in the
 * ft2 panel", "length is also duplicated in the gt ultra toolbar". The GT Ultra toolbar's order position readout
 * repeats the FT2 panel's Position, so it shows only where TrackerView leaves the FT2 panel out (DAW mode, editor
 * fullscreen). Length, Tempo (never written, always 6) and Jam (read by nothing) are gone in every mode.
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

  it('Pro mode: no Pos (the FT2 panel shows Position); Row stays', () => {
    useGTUltraStore.setState({ viewMode: 'pro' });
    render(<GTToolbar />);
    expect(screen.getByTestId('gt-play-pos').textContent).not.toContain('Pos:');
    expect(screen.getByTestId('gt-play-pos').textContent).toContain('Row:');
  });

  it('DAW mode has no FT2 panel: Pos shows', () => {
    useGTUltraStore.setState({ viewMode: 'daw' });
    render(<GTToolbar />);
    expect(screen.getByTestId('gt-play-pos').textContent).toContain('Pos:');
  });

  it('editor fullscreen hides the FT2 panel: Pos shows', () => {
    useGTUltraStore.setState({ viewMode: 'studio' });
    useUIStore.setState({ editorFullscreen: true });
    render(<GTToolbar />);
    expect(screen.getByTestId('gt-play-pos').textContent).toContain('Pos:');
  });

  it('no Length, Tempo or Jam in any mode', () => {
    for (const viewMode of ['pro', 'studio', 'daw'] as const) {
      useGTUltraStore.setState({ viewMode });
      const { container, unmount } = render(<GTToolbar />);
      expect(container.textContent).not.toMatch(/Length:|Tempo:/);
      expect(screen.queryByRole('button', { name: 'Jam' })).toBeNull();
      unmount();
    }
  });
});

describe('GT pattern length follows the loaded song', () => {
  it('a loaded 32-row pattern sets the last row to 31 and the cursor wraps there', () => {
    const order = new Uint8Array(256); order[0] = 5; order[1] = 0xFF;
    useGTUltraStore.setState({ cursor: { ...useGTUltraStore.getState().cursor, channel: 0, row: 0 },
      playbackPos: { row: 0, position: 0, songPos: 0 }, patternLength: 0x3F });
    useGTUltraStore.getState().updateOrderData(0, order);
    useGTUltraStore.getState().updatePatternData(5, 32, new Uint8Array(32 * 4));
    expect(useGTUltraStore.getState().patternLength).toBe(31);
    useGTUltraStore.getState().moveCursor('up');
    expect(useGTUltraStore.getState().cursor.row).toBe(31);
  });
});
